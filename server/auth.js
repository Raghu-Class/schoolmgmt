const jwt = require('jsonwebtoken');
const { db, audit } = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || 'schoolmgmt-dev-secret-change-in-production';
const TOKEN_TTL = '12h';

function signToken(user) {
  return jwt.sign({ id: user.id, role: user.role, name: user.name }, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare('SELECT id, username, role, name, email, phone, active FROM users WHERE id = ?').get(payload.id);
    if (!user || !user.active) return res.status(401).json({ error: 'Account disabled or removed' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Session expired, please sign in again' });
  }
}

// Role-based access control. Usage: requireRole('admin') or requireRole('admin','teacher')
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action' });
    }
    next();
  };
}

// Which roles may WRITE to each module (everyone authenticated may read what's relevant)
const WRITE_ACCESS = {
  settings: ['admin'],
  admissions: ['admin', 'staff'],
  students: ['admin', 'staff'],
  staff: ['admin'],
  attendance: ['admin', 'teacher', 'staff'],
  attendance_staff: ['admin'],
  academics: ['admin', 'teacher'],
  activities: ['admin', 'teacher'],
  exams: ['admin', 'teacher'],
  fees: ['admin', 'staff'],
  transport: ['admin', 'staff'],
  messages: ['admin', 'teacher', 'staff'],
  announcements: ['admin'],
};

function canWrite(module) {
  return (req, res, next) => {
    const allowed = WRITE_ACCESS[module] || ['admin'];
    if (!allowed.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}

module.exports = { signToken, authRequired, requireRole, canWrite, JWT_SECRET };
