const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { db, DB_PATH } = require('./db');
const { httpError } = require('./util');

const TOKEN_TTL = '12h';
const MIN_SECRET_LENGTH = 32;

function resolveJwtSecret() {
  const configured = String(process.env.JWT_SECRET || '').trim();
  const isProd = process.env.NODE_ENV === 'production';
  if (configured) {
    if (isProd && (configured.length < MIN_SECRET_LENGTH || configured.includes('change-in-production'))) {
      throw new Error(`JWT_SECRET must be a strong random value of at least ${MIN_SECRET_LENGTH} characters in production.`);
    }
    return configured;
  }
  if (isProd) {
    throw new Error('JWT_SECRET is required in production. Generate one with: openssl rand -hex 32');
  }
  // Non-production only: persist a random per-install secret beside the database so
  // restarts keep sessions without ever falling back to a publicly known key.
  if (DB_PATH === ':memory:') return crypto.randomBytes(32).toString('hex');
  const secretPath = path.join(path.dirname(DB_PATH), '.jwt-secret');
  try {
    const existing = fs.readFileSync(secretPath, 'utf8').trim();
    if (existing.length >= MIN_SECRET_LENGTH) return existing;
  } catch { /* create below */ }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretPath, `${generated}\n`, { mode: 0o600 });
  if (process.env.NODE_ENV !== 'test') {
    console.warn(`[auth] JWT_SECRET not set; generated a development-only secret at ${secretPath}. Set JWT_SECRET for any shared or production deployment.`);
  }
  return generated;
}

const JWT_SECRET = resolveJwtSecret();

const USER_COLUMNS = 'id, username, role, name, email, phone, active, must_change_password, token_version';

function signToken(user) {
  return jwt.sign(
    { id: user.id, role: user.role, name: user.name, tv: user.token_version || 0 },
    JWT_SECRET,
    { expiresIn: TOKEN_TTL },
  );
}

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    name: user.name,
    email: user.email,
    phone: user.phone,
    must_change_password: !!user.must_change_password,
  };
}

function extractToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
}

function resolveUser(req) {
  const token = extractToken(req);
  if (!token) throw httpError(401, 'Authentication required');
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch {
    throw httpError(401, 'Session expired, please sign in again');
  }
  const user = db.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).get(payload.id);
  if (!user || !user.active) throw httpError(401, 'Account disabled or removed');
  if (Number(payload.tv || 0) !== user.token_version) {
    throw httpError(401, 'Session expired, please sign in again');
  }
  return user;
}

function authRequired(req, res, next) {
  try {
    if (!req.user) req.user = resolveUser(req);
    next();
  } catch (err) {
    next(err);
  }
}

// Allowlists applied centrally using the fresh database role (never the stale JWT claim).
const PASSWORD_CHANGE_ALLOWED = [
  { method: 'GET', rx: /^\/auth\/me\/?$/ },
  { method: 'POST', rx: /^\/auth\/change-password\/?$/ },
  { method: 'POST', rx: /^\/auth\/logout\/?$/ },
  { method: 'GET', rx: /^\/settings\/branding\/?$/ },
];

const PARENT_ALLOWED = [
  ...PASSWORD_CHANGE_ALLOWED,
  { method: 'GET', rx: /^\/parent\/overview\/?$/ },
  { method: 'GET', rx: /^\/parent\/child\/\d+\/?$/ },
  { method: 'GET', rx: /^\/announcements\/?$/ },
  { method: 'GET', rx: /^\/students\/\d+\/?$/ },
  { method: 'GET', rx: /^\/attendance\/student\/\d+\/?$/ },
  { method: 'GET', rx: /^\/results\/student\/\d+\/?$/ },
];

// Mounted at /api: authenticates everything except explicitly public endpoints.
function apiGate(req, res, next) {
  const p = req.path;
  if ((p === '/auth/login' && req.method === 'POST')
    || (p === '/settings/branding' && req.method === 'GET')
    || (p === '/health' && req.method === 'GET')) {
    return next();
  }
  try {
    req.user = resolveUser(req);
    if (req.user.must_change_password
      && !PASSWORD_CHANGE_ALLOWED.some((r) => r.method === req.method && r.rx.test(p))) {
      throw httpError(403, 'You must change your temporary password before continuing', 'PASSWORD_CHANGE_REQUIRED');
    }
    if (req.user.role === 'parent'
      && !PARENT_ALLOWED.some((r) => r.method === req.method && r.rx.test(p))) {
      throw httpError(403, 'Parent accounts can only access the parent portal');
    }
    next();
  } catch (err) {
    next(err);
  }
}

const READ_ACCESS = {
  dashboard: ['admin', 'teacher', 'staff'],
  admissions: ['admin', 'staff'],
  students: ['admin', 'teacher', 'staff'],
  staff: ['admin', 'teacher', 'staff'],
  attendance: ['admin', 'teacher', 'staff'],
  attendance_staff: ['admin'],
  academics: ['admin', 'teacher', 'staff'],
  exams: ['admin', 'teacher', 'staff'],
  fees: ['admin', 'staff'],
  activities: ['admin', 'teacher', 'staff'],
  transport: ['admin', 'teacher', 'staff'],
  messages: ['admin', 'teacher', 'staff'],
  settings: ['admin'],
};

const WRITE_ACCESS = {
  settings: ['admin'],
  admissions: ['admin', 'staff'],
  students: ['admin', 'staff'],
  staff: ['admin'],
  attendance: ['admin', 'teacher'],
  attendance_staff: ['admin'],
  classes: ['admin'],
  subjects: ['admin'],
  curriculum: ['admin', 'teacher'],
  exams: ['admin', 'teacher'],
  exam_terms: ['admin'],
  activities: ['admin', 'teacher'],
  fees: ['admin', 'staff'],
  transport: ['admin', 'staff'],
  messages: ['admin', 'teacher', 'staff'],
  announcements: ['admin'],
};

function permissionsForRole(role) {
  const read = {};
  const write = {};
  for (const [mod, roles] of Object.entries(READ_ACCESS)) read[mod] = roles.includes(role);
  for (const [mod, roles] of Object.entries(WRITE_ACCESS)) write[mod] = roles.includes(role);
  return { read, write };
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(httpError(401, 'Authentication required'));
    if (!roles.includes(req.user.role)) return next(httpError(403, 'You do not have permission to perform this action'));
    next();
  };
}

function canRead(module) {
  return (req, res, next) => {
    const allowed = READ_ACCESS[module] || ['admin'];
    if (!req.user || !allowed.includes(req.user.role)) return next(httpError(403, 'Insufficient permissions'));
    next();
  };
}

function canWrite(module) {
  return (req, res, next) => {
    const allowed = WRITE_ACCESS[module] || ['admin'];
    if (!req.user || !allowed.includes(req.user.role)) return next(httpError(403, 'Insufficient permissions'));
    next();
  };
}

// ---------- Scoped teacher authorization ----------
function teacherStaffId(user) {
  if (user.role !== 'teacher') return null;
  return db.prepare("SELECT id FROM staff WHERE user_id = ? AND staff_type = 'teaching'").get(user.id)?.id || null;
}

function teacherTeachesClass(staffId, classId) {
  return !!db.prepare(`SELECT 1 FROM classes c WHERE c.id = ? AND (
    c.class_teacher_id = ? OR EXISTS (SELECT 1 FROM subjects s WHERE s.class_id = c.id AND s.teacher_id = ?)
  )`).get(classId, staffId, staffId);
}

function assertClassScope(user, classId) {
  if (user.role === 'admin') return;
  if (user.role !== 'teacher') throw httpError(403, 'Insufficient permissions');
  const sid = teacherStaffId(user);
  if (!sid || !teacherTeachesClass(sid, classId)) {
    throw httpError(403, 'You can only update attendance for classes you teach or lead');
  }
}

function assertSubjectScope(user, subjectId) {
  if (user.role === 'admin') return;
  if (user.role !== 'teacher') throw httpError(403, 'Insufficient permissions');
  const sid = teacherStaffId(user);
  const owns = sid && db.prepare('SELECT 1 FROM subjects WHERE id = ? AND teacher_id = ?').get(subjectId, sid);
  if (!owns) throw httpError(403, 'You can only modify curriculum for subjects assigned to you');
}

function assertExamScope(user, exam) {
  if (user.role === 'admin') return;
  if (user.role !== 'teacher') throw httpError(403, 'Insufficient permissions');
  const sid = teacherStaffId(user);
  const owns = sid && db.prepare('SELECT 1 FROM subjects WHERE id = ? AND class_id = ? AND teacher_id = ?')
    .get(exam.subject_id, exam.class_id, sid);
  if (!owns) throw httpError(403, 'You can only manage exams and marks for subjects assigned to you');
}

function assertOwnChild(user, studentId) {
  if (user.role !== 'parent') return;
  const own = db.prepare('SELECT 1 FROM students WHERE id = ? AND parent_user_id = ?').get(studentId, user.id);
  if (!own) throw httpError(403, 'Access denied');
}

// Staff/teacher/admin module read OR parent reading their own child (:id param).
function canReadOwnChild(module) {
  const staffCheck = canRead(module);
  return (req, res, next) => {
    if (req.user?.role === 'parent') {
      try {
        assertOwnChild(req.user, req.params.id);
        return next();
      } catch (err) {
        return next(err);
      }
    }
    return staffCheck(req, res, next);
  };
}

module.exports = {
  signToken,
  publicUser,
  authRequired,
  apiGate,
  requireRole,
  canRead,
  canWrite,
  canReadOwnChild,
  permissionsForRole,
  teacherStaffId,
  assertClassScope,
  assertSubjectScope,
  assertExamScope,
  assertOwnChild,
  JWT_SECRET,
};
