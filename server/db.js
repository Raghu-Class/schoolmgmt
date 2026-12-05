const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'school.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','teacher','staff','parent')),
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  active INTEGER DEFAULT 1,
  must_change_password INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT 'A',
  class_teacher_id INTEGER,
  capacity INTEGER DEFAULT 40,
  academic_year TEXT DEFAULT '2025-26',
  UNIQUE(name, section, academic_year)
);

CREATE TABLE IF NOT EXISTS subjects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT,
  class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
  teacher_id INTEGER
);

CREATE TABLE IF NOT EXISTS curriculum_units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  order_no INTEGER DEFAULT 0,
  planned_start TEXT,
  planned_end TEXT,
  status TEXT DEFAULT 'planned' CHECK(status IN ('planned','in_progress','completed'))
);

CREATE TABLE IF NOT EXISTS admissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  applicant_name TEXT NOT NULL,
  dob TEXT,
  gender TEXT,
  grade_applied TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  parent_phone TEXT NOT NULL,
  parent_email TEXT,
  address TEXT,
  previous_school TEXT,
  status TEXT DEFAULT 'applied' CHECK(status IN ('applied','under_review','interview','approved','enrolled','rejected')),
  notes TEXT,
  applied_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admission_no TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  dob TEXT,
  gender TEXT,
  blood_group TEXT,
  class_id INTEGER REFERENCES classes(id),
  parent_user_id INTEGER REFERENCES users(id),
  parent_name TEXT,
  parent_phone TEXT,
  parent_email TEXT,
  address TEXT,
  route_id INTEGER,
  status TEXT DEFAULT 'active' CHECK(status IN ('active','alumni','left')),
  enrolled_at TEXT DEFAULT (date('now'))
);

CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  emp_no TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  staff_type TEXT DEFAULT 'teaching' CHECK(staff_type IN ('teaching','non_teaching')),
  designation TEXT,
  subject TEXT,
  qualification TEXT,
  phone TEXT,
  email TEXT,
  joining_date TEXT,
  salary REAL,
  user_id INTEGER REFERENCES users(id),
  status TEXT DEFAULT 'active' CHECK(status IN ('active','on_leave','left'))
);

CREATE TABLE IF NOT EXISTS attendance_student (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('present','absent','late','leave')),
  remarks TEXT,
  marked_by INTEGER,
  UNIQUE(student_id, date)
);

CREATE TABLE IF NOT EXISTS attendance_staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('present','absent','late','leave')),
  remarks TEXT,
  marked_by INTEGER,
  UNIQUE(staff_id, date)
);

CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  type TEXT DEFAULT 'event' CHECK(type IN ('event','sport','club','cultural','academic','trip')),
  description TEXT,
  date TEXT,
  venue TEXT,
  coordinator_id INTEGER,
  status TEXT DEFAULT 'upcoming' CHECK(status IN ('upcoming','ongoing','completed','cancelled'))
);

CREATE TABLE IF NOT EXISTS activity_participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'participant',
  result TEXT,
  UNIQUE(activity_id, student_id)
);

CREATE TABLE IF NOT EXISTS exam_terms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  academic_year TEXT DEFAULT '2025-26',
  start_date TEXT,
  end_date TEXT,
  status TEXT DEFAULT 'upcoming' CHECK(status IN ('upcoming','ongoing','completed'))
);

CREATE TABLE IF NOT EXISTS exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id INTEGER NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  date TEXT,
  max_marks REAL DEFAULT 100,
  UNIQUE(term_id, class_id, subject_id)
);

CREATE TABLE IF NOT EXISTS marks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  marks_obtained REAL,
  remarks TEXT,
  UNIQUE(exam_id, student_id)
);

CREATE TABLE IF NOT EXISTS fee_structures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  frequency TEXT DEFAULT 'term' CHECK(frequency IN ('one_time','monthly','term','annual'))
);

CREATE TABLE IF NOT EXISTS fee_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  term TEXT,
  amount REAL NOT NULL,
  due_date TEXT,
  status TEXT DEFAULT 'pending' CHECK(status IN ('pending','partial','paid','overdue')),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fee_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES fee_invoices(id) ON DELETE CASCADE,
  amount REAL NOT NULL,
  method TEXT DEFAULT 'cash' CHECK(method IN ('cash','card','upi','bank_transfer','cheque','online')),
  receipt_no TEXT,
  paid_at TEXT DEFAULT (datetime('now')),
  received_by INTEGER
);

CREATE TABLE IF NOT EXISTS routes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  vehicle_no TEXT,
  driver_name TEXT,
  driver_phone TEXT,
  attendant_name TEXT,
  attendant_phone TEXT,
  capacity INTEGER DEFAULT 40,
  status TEXT DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS route_stops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  pickup_time TEXT,
  drop_time TEXT,
  fare REAL DEFAULT 0,
  order_no INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT DEFAULT 'whatsapp',
  to_phone TEXT NOT NULL,
  to_name TEXT,
  body TEXT NOT NULL,
  category TEXT DEFAULT 'general',
  status TEXT DEFAULT 'queued' CHECK(status IN ('queued','opened','sent','failed')),
  sent_by INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT,
  audience TEXT DEFAULT 'all' CHECK(audience IN ('all','parents','teachers','staff')),
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  action TEXT,
  entity TEXT,
  entity_id INTEGER,
  detail TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_att_student_date ON attendance_student(class_id, date);
CREATE INDEX IF NOT EXISTS idx_att_staff_date ON attendance_staff(date);
CREATE INDEX IF NOT EXISTS idx_marks_exam ON marks(exam_id);
CREATE INDEX IF NOT EXISTS idx_invoice_student ON fee_invoices(student_id);
CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
`);

// Helpers ----------------------------------------------------------------
function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value == null ? null : String(value));
}
function allSettings() {
  const out = {};
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}
function audit(userId, action, entity, entityId, detail) {
  db.prepare('INSERT INTO audit_log (user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?)')
    .run(userId, action, entity, entityId, detail ? JSON.stringify(detail).slice(0, 500) : null);
}

// Grade helper: converts percentage -> grade letter
function gradeFor(pct) {
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B+';
  if (pct >= 60) return 'B';
  if (pct >= 50) return 'C';
  if (pct >= 40) return 'D';
  return 'F';
}

module.exports = { db, getSetting, setSetting, allSettings, audit, gradeFor };
