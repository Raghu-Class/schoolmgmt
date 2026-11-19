const express = require('express');
const bcrypt = require('bcryptjs');
const { db, audit } = require('../db');
const { signToken, authRequired } = require('../auth');

const router = express.Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Username and password are required' });
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim().toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid username or password' });
  }
  if (!user.active) return res.status(403).json({ error: 'This account has been deactivated' });
  audit(user.id, 'login', 'user', user.id);
  res.json({
    token: signToken(user),
    user: { id: user.id, username: user.username, role: user.role, name: user.name, email: user.email, phone: user.phone, must_change_password: !!user.must_change_password },
  });
});

router.get('/me', authRequired, (req, res) => {
  const u = db.prepare('SELECT id, username, role, name, email, phone, must_change_password FROM users WHERE id = ?').get(req.user.id);
  // Attach linked profile ids
  const staff = db.prepare('SELECT id FROM staff WHERE user_id = ?').get(u.id);
  const children = db.prepare('SELECT id, name, class_id FROM students WHERE parent_user_id = ?').all(u.id);
  res.json({ ...u, must_change_password: !!u.must_change_password, staff_id: staff?.id || null, children });
});

router.post('/change-password', authRequired, (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (!new_password || new_password.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(current_password || '', user.password_hash)) return res.status(400).json({ error: 'Current password is incorrect' });
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(bcrypt.hashSync(new_password, 10), user.id);
  audit(user.id, 'change_password', 'user', user.id);
  res.json({ ok: true });
});

// Admin: create a user account (e.g. for a parent or staff member)
router.post('/users', authRequired, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  const { username, password, role, name, email, phone } = req.body || {};
  if (!username || !password || !role || !name) return res.status(400).json({ error: 'username, password, role and name are required' });
  if (!['admin', 'teacher', 'staff', 'parent'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
  try {
    const id = db.prepare('INSERT INTO users (username, password_hash, role, name, email, phone, must_change_password) VALUES (?,?,?,?,?,?,1)')
      .run(String(username).trim().toLowerCase(), bcrypt.hashSync(password, 10), role, name, email || null, phone || null).lastInsertRowid;
    audit(req.user.id, 'create_user', 'user', id, { username, role });
    res.status(201).json({ id });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'Username already exists' });
    throw e;
  }
});

module.exports = router;
