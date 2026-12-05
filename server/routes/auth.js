const express = require('express');
const bcrypt = require('bcryptjs');
const { db, audit } = require('../db');
const { signToken, publicUser, requireRole, permissionsForRole } = require('../auth');
const { httpError, cleanStr, normalizePhone, generatePassword, BCRYPT_ROUNDS } = require('../util');

const router = express.Router();
// Real bcrypt hash computed once at boot to equalize timing when a username does not exist.
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer-not-a-user', BCRYPT_ROUNDS);

function validatePassword(password, username) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw httpError(400, 'Password must be between 8 and 128 characters');
  }
  if (username && password.trim().toLowerCase() === String(username).toLowerCase()) {
    throw httpError(400, 'Password cannot be the same as the username');
  }
}

router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password
    || username.length > 150 || password.length > 128) {
    throw httpError(400, 'Username and password are required');
  }
  const uname = username.trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(uname);
  const matches = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !matches) throw httpError(401, 'Invalid username or password');
  if (!user.active) throw httpError(403, 'This account has been deactivated');
  audit(user.id, 'login', 'user', user.id);
  res.json({
    token: signToken(user),
    user: publicUser(user),
    permissions: permissionsForRole(user.role),
  });
});

router.get('/me', (req, res) => {
  const staff = db.prepare('SELECT id FROM staff WHERE user_id = ?').get(req.user.id);
  const children = req.user.role === 'parent'
    ? db.prepare("SELECT id, name, class_id FROM students WHERE parent_user_id = ? AND status = 'active'").all(req.user.id)
    : [];
  res.json({
    ...publicUser(req.user),
    staff_id: staff?.id || null,
    children,
    permissions: permissionsForRole(req.user.role),
  });
});

router.post('/change-password', async (req, res) => {
  const { current_password, new_password } = req.body || {};
  validatePassword(new_password, req.user.username);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const ok = await bcrypt.compare(String(current_password || ''), user.password_hash);
  if (!ok) throw httpError(400, 'Current password is incorrect');
  if (current_password === new_password) throw httpError(400, 'New password must be different from the current password');

  const newHash = await bcrypt.hash(new_password, BCRYPT_ROUNDS);
  // Bumping token_version revokes every previously issued JWT for this account.
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?')
    .run(newHash, user.id);
  audit(user.id, 'change_password', 'user', user.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  res.json({
    ok: true,
    token: signToken(updated),
    user: publicUser(updated),
    permissions: permissionsForRole(updated.role),
  });
});

router.post('/logout', (req, res) => {
  audit(req.user.id, 'logout', 'user', req.user.id);
  res.json({ ok: true });
});

// Admin: create a user account (e.g. for a parent or staff member)
router.post('/users', requireRole('admin'), async (req, res) => {
  const { password, role, name, email, phone } = req.body || {};
  const username = cleanStr(req.body?.username)?.toLowerCase();
  const displayName = cleanStr(name);
  if (!username || !/^[a-z0-9@._-]{3,100}$/.test(username) || !displayName) {
    throw httpError(400, 'A valid username (3-100 chars: a-z, 0-9, @ . _ -) and name are required');
  }
  if (!['admin', 'teacher', 'staff', 'parent'].includes(role)) throw httpError(400, 'Invalid role');
  validatePassword(password, username);
  if (phone && !normalizePhone(phone)) throw httpError(400, 'Invalid phone number');

  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const id = db.prepare(`INSERT INTO users (username, password_hash, role, name, email, phone, phone_digits, must_change_password)
    VALUES (?,?,?,?,?,?,?,1)`)
    .run(username, hash, role, displayName, cleanStr(email), cleanStr(phone), normalizePhone(phone)).lastInsertRowid;
  audit(req.user.id, 'create_user', 'user', id, { username, role });
  res.status(201).json({ id });
});

// Admin: reset a user's password, revoking all existing sessions immediately.
router.post('/users/:id/reset-password', requireRole('admin'), async (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) throw httpError(404, 'User not found');
  if (target.id === req.user.id) throw httpError(400, 'Use change-password for your own account');
  const supplied = req.body?.new_password;
  if (supplied !== undefined) validatePassword(supplied, target.username);
  const tempPassword = supplied || generatePassword();
  const hash = await bcrypt.hash(tempPassword, BCRYPT_ROUNDS);
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1 WHERE id = ?')
    .run(hash, target.id);
  audit(req.user.id, 'reset_password', 'user', target.id);
  res.json({ ok: true, temporary_password: supplied ? undefined : tempPassword });
});

module.exports = router;
