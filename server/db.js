const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const { normalizePhone, todayStr } = require('./util');

const SCHEMA_VERSION = 2;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'school.db');
if (DB_PATH !== ':memory:') fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');
db.pragma('synchronous = NORMAL');

// Canonical v2 schema. Monetary columns (amount, salary, fare) store integer minor
// units (paise/cents); routes convert to/from major units at the API boundary.
const TABLES = {
  users: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','teacher','staff','parent')),
    name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    phone_digits TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    token_version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  )`,
  settings: `CREATE TABLE %T% (
    key TEXT PRIMARY KEY,
    value TEXT
  )`,
  sequences: `CREATE TABLE %T% (
    name TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  )`,
  staff: `CREATE TABLE %T% (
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
    salary INTEGER CHECK(salary >= 0),
    user_id INTEGER REFERENCES users(id),
    status TEXT DEFAULT 'active' CHECK(status IN ('active','on_leave','left'))
  )`,
  classes: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    section TEXT NOT NULL DEFAULT 'A',
    class_teacher_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
    capacity INTEGER NOT NULL DEFAULT 40 CHECK(capacity > 0),
    academic_year TEXT NOT NULL DEFAULT '2025-26',
    UNIQUE(name, section, academic_year)
  )`,
  subjects: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    code TEXT,
    class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
    teacher_id INTEGER REFERENCES staff(id) ON DELETE SET NULL
  )`,
  curriculum_units: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    order_no INTEGER DEFAULT 0,
    planned_start TEXT,
    planned_end TEXT,
    status TEXT DEFAULT 'planned' CHECK(status IN ('planned','in_progress','completed'))
  )`,
  routes: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    vehicle_no TEXT,
    driver_name TEXT,
    driver_phone TEXT,
    attendant_name TEXT,
    attendant_phone TEXT,
    capacity INTEGER NOT NULL DEFAULT 40 CHECK(capacity > 0),
    status TEXT DEFAULT 'active' CHECK(status IN ('active','inactive'))
  )`,
  route_stops: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    pickup_time TEXT,
    drop_time TEXT,
    fare INTEGER NOT NULL DEFAULT 0 CHECK(fare >= 0),
    order_no INTEGER DEFAULT 0
  )`,
  students: `CREATE TABLE %T% (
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
    route_id INTEGER REFERENCES routes(id) ON DELETE SET NULL,
    status TEXT DEFAULT 'active' CHECK(status IN ('active','alumni','left')),
    enrolled_at TEXT DEFAULT (date('now'))
  )`,
  admissions: `CREATE TABLE %T% (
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
  )`,
  // class_id is a historical snapshot of the class when attendance was taken;
  // student_id is the authoritative foreign key.
  attendance_student: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    class_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('present','absent','late','leave')),
    remarks TEXT,
    marked_by INTEGER,
    UNIQUE(student_id, date)
  )`,
  attendance_staff: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    staff_id INTEGER NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('present','absent','late','leave')),
    remarks TEXT,
    marked_by INTEGER,
    UNIQUE(staff_id, date)
  )`,
  activities: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    type TEXT DEFAULT 'event' CHECK(type IN ('event','sport','club','cultural','academic','trip')),
    description TEXT,
    date TEXT,
    venue TEXT,
    coordinator_id INTEGER REFERENCES staff(id) ON DELETE SET NULL,
    status TEXT DEFAULT 'upcoming' CHECK(status IN ('upcoming','ongoing','completed','cancelled'))
  )`,
  activity_participants: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    activity_id INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    role TEXT DEFAULT 'participant',
    result TEXT,
    UNIQUE(activity_id, student_id)
  )`,
  exam_terms: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    academic_year TEXT DEFAULT '2025-26',
    start_date TEXT,
    end_date TEXT,
    status TEXT DEFAULT 'upcoming' CHECK(status IN ('upcoming','ongoing','completed'))
  )`,
  exams: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    term_id INTEGER NOT NULL REFERENCES exam_terms(id) ON DELETE CASCADE,
    class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    date TEXT,
    max_marks REAL NOT NULL DEFAULT 100 CHECK(max_marks > 0),
    UNIQUE(term_id, class_id, subject_id)
  )`,
  marks: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    marks_obtained REAL CHECK(marks_obtained >= 0),
    remarks TEXT,
    UNIQUE(exam_id, student_id)
  )`,
  fee_structures: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    class_id INTEGER REFERENCES classes(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK(amount >= 0),
    frequency TEXT DEFAULT 'term' CHECK(frequency IN ('one_time','monthly','term','annual'))
  )`,
  fee_invoices: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    fee_structure_id INTEGER REFERENCES fee_structures(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    term TEXT,
    amount INTEGER NOT NULL CHECK(amount >= 0),
    due_date TEXT,
    status TEXT DEFAULT 'pending' CHECK(status IN ('pending','partial','paid','overdue')),
    created_at TEXT DEFAULT (datetime('now'))
  )`,
  fee_payments: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES fee_invoices(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK(amount > 0),
    method TEXT DEFAULT 'cash' CHECK(method IN ('cash','card','upi','bank_transfer','cheque','online')),
    receipt_no TEXT UNIQUE,
    paid_at TEXT DEFAULT (datetime('now')),
    received_by INTEGER
  )`,
  messages: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT DEFAULT 'whatsapp',
    to_phone TEXT NOT NULL,
    to_name TEXT,
    body TEXT NOT NULL,
    category TEXT DEFAULT 'general',
    status TEXT DEFAULT 'queued' CHECK(status IN ('queued','opened','sent','failed')),
    sent_by INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  )`,
  announcements: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT,
    audience TEXT DEFAULT 'all' CHECK(audience IN ('all','parents','teachers','staff')),
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now'))
  )`,
  audit_log: `CREATE TABLE %T% (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    action TEXT,
    entity TEXT,
    entity_id INTEGER,
    detail TEXT,
    created_at TEXT DEFAULT (datetime('now'))
  )`,
};

const INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_att_student_date ON attendance_student(class_id, date);
CREATE INDEX IF NOT EXISTS idx_att_student_student ON attendance_student(student_id, date);
CREATE INDEX IF NOT EXISTS idx_att_staff_date ON attendance_staff(date);
CREATE INDEX IF NOT EXISTS idx_marks_exam ON marks(exam_id);
CREATE INDEX IF NOT EXISTS idx_marks_student ON marks(student_id);
CREATE INDEX IF NOT EXISTS idx_invoice_student ON fee_invoices(student_id);
CREATE INDEX IF NOT EXISTS idx_invoice_due ON fee_invoices(status, due_date);
CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
CREATE INDEX IF NOT EXISTS idx_users_phone_digits ON users(role, phone_digits);
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_structure_term
  ON fee_invoices(student_id, fee_structure_id, COALESCE(term, ''))
  WHERE fee_structure_id IS NOT NULL;
`;

// Legacy v0 -> v2 rebuild rules. Every table is rebuilt from the v2 DDL so foreign keys
// and CHECK constraints are enforced everywhere after migration. Money columns stored as
// REAL major units in v0 are converted to integer minor units (paise).
const MONEY_TO_MINOR = new Set([
  'staff.salary', 'route_stops.fare', 'fee_structures.amount', 'fee_invoices.amount', 'fee_payments.amount',
]);

const ENUM_RULES = {
  'staff.staff_type': [['teaching', 'non_teaching'], 'teaching'],
  'staff.status': [['active', 'on_leave', 'left'], 'active'],
  'students.status': [['active', 'alumni', 'left'], 'active'],
  'routes.status': [['active', 'inactive'], 'active'],
  'fee_structures.frequency': [['one_time', 'monthly', 'term', 'annual'], 'term'],
  'fee_invoices.status': [['pending', 'partial', 'paid', 'overdue'], 'pending'],
  'fee_payments.method': [['cash', 'card', 'upi', 'bank_transfer', 'cheque', 'online'], 'cash'],
  'admissions.status': [['applied', 'under_review', 'interview', 'approved', 'enrolled', 'rejected'], 'applied'],
  'attendance_student.status': [['present', 'absent', 'late', 'leave'], 'present'],
  'attendance_staff.status': [['present', 'absent', 'late', 'leave'], 'present'],
  'exam_terms.status': [['upcoming', 'ongoing', 'completed'], 'upcoming'],
  'activities.type': [['event', 'sport', 'club', 'cultural', 'academic', 'trip'], 'event'],
  'activities.status': [['upcoming', 'ongoing', 'completed', 'cancelled'], 'upcoming'],
  'curriculum_units.status': [['planned', 'in_progress', 'completed'], 'planned'],
  'messages.status': [['queued', 'opened', 'sent', 'failed'], 'queued'],
  'announcements.audience': [['all', 'parents', 'teachers', 'staff'], 'all'],
};

// v0 ran with PRAGMA foreign_keys=OFF; repair optional dangling references before rebuilding.
const OPTIONAL_FK_REPAIRS = [
  ['students', 'route_id', 'routes'],
  ['students', 'class_id', 'classes'],
  ['students', 'parent_user_id', 'users'],
  ['staff', 'user_id', 'users'],
  ['classes', 'class_teacher_id', 'staff'],
  ['subjects', 'class_id', 'classes'],
  ['subjects', 'teacher_id', 'staff'],
  ['fee_structures', 'class_id', 'classes'],
  ['activities', 'coordinator_id', 'staff'],
];

// Child rows whose NOT NULL parent row is already gone cannot be preserved under FK enforcement.
const CASCADE_ORPHAN_PURGES = [
  ['route_stops', 'route_id', 'routes'],
  ['curriculum_units', 'subject_id', 'subjects'],
  ['exams', 'term_id', 'exam_terms'],
  ['exams', 'class_id', 'classes'],
  ['exams', 'subject_id', 'subjects'],
  ['marks', 'exam_id', 'exams'],
  ['marks', 'student_id', 'students'],
  ['attendance_student', 'student_id', 'students'],
  ['attendance_staff', 'staff_id', 'staff'],
  ['activity_participants', 'activity_id', 'activities'],
  ['activity_participants', 'student_id', 'students'],
  ['fee_invoices', 'student_id', 'students'],
  ['fee_payments', 'invoice_id', 'fee_invoices'],
];

function tableExists(name) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
}

function tableHasColumn(table, column) {
  return tableExists(table) && db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
}

function columnSelectExpr(table, col, oldCols) {
  const key = `${table}.${col.name}`;
  // Legacy duplicate receipts would violate the new UNIQUE index during bulk copy;
  // migrateLegacyToV2 replays saved receipt values row-by-row after rebuild.
  if (key === 'fee_payments.receipt_no') return 'NULL';
  if (MONEY_TO_MINOR.has(key)) {
    const nullable = !col.notnull;
    const inner = `CAST(ROUND(COALESCE(${col.name}, 0) * 100) AS INTEGER)`;
    return nullable
      ? `CASE WHEN ${col.name} IS NULL THEN NULL ELSE MAX(0, ${inner}) END`
      : `MAX(${table === 'fee_payments' ? 1 : 0}, ${inner})`;
  }
  if (ENUM_RULES[key]) {
    const [allowed, fallback] = ENUM_RULES[key];
    const list = allowed.map((v) => `'${v}'`).join(',');
    return `CASE WHEN ${col.name} IN (${list}) THEN ${col.name} ELSE '${fallback}' END`;
  }
  if (key === 'users.active') return `COALESCE(${col.name}, 1)`;
  if (key === 'users.must_change_password') return `COALESCE(${col.name}, 0)`;
  if (key === 'exams.max_marks') return `CASE WHEN ${col.name} > 0 THEN ${col.name} ELSE 100 END`;
  if (key === 'marks.marks_obtained') return `CASE WHEN ${col.name} < 0 THEN NULL ELSE ${col.name} END`;
  if (key === 'classes.capacity' || key === 'routes.capacity') return `MAX(1, COALESCE(${col.name}, 40))`;
  if (col.notnull && col.dflt_value != null) return `COALESCE(${col.name}, ${col.dflt_value})`;
  return oldCols.has(col.name) ? col.name : null;
}

function rebuildTableToV2(table) {
  const tmp = `${table}_v2`;
  db.exec(TABLES[table].replace('%T%', tmp));
  const oldCols = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  const newCols = db.prepare(`PRAGMA table_info(${tmp})`).all();
  // Newly added columns absent in v0 are omitted so SQLite applies the v2 DEFAULT (or NULL).
  const copied = newCols.filter((c) => oldCols.has(c.name));
  const colNames = copied.map((c) => c.name).join(', ');
  const selectExprs = copied.map((c) => columnSelectExpr(table, c, oldCols)).join(', ');
  db.exec(`INSERT INTO ${tmp} (${colNames}) SELECT ${selectExprs} FROM ${table}`);
  db.exec(`DROP TABLE ${table}`);
  db.exec(`ALTER TABLE ${tmp} RENAME TO ${table}`);
}

// Keep only the earliest row when a v0 table lacked a UNIQUE index now required by v2.
function dedupeRows(table, keyCols, orderBy = 'id') {
  const rows = db.prepare(`SELECT id, ${keyCols.join(', ')} FROM ${table} ORDER BY ${orderBy}`).all();
  const seen = new Set();
  const duplicates = [];
  for (const r of rows) {
    const k = keyCols.map((c) => `${r[c] === null ? '\u0000' : ''}${r[c]}`).join('|');
    if (seen.has(k)) duplicates.push(r.id);
    else seen.add(k);
  }
  if (duplicates.length) {
    const del = db.prepare(`DELETE FROM ${table} WHERE id = ?`);
    for (const id of duplicates) del.run(id);
  }
}

function initSequences() {
  const maxPaymentId = db.prepare('SELECT COALESCE(MAX(id), 0) m FROM fee_payments').get().m;
  db.prepare('INSERT INTO sequences (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = MAX(value, excluded.value)')
    .run('receipt', Math.max(5000, maxPaymentId));

  const rows = db.prepare("SELECT admission_no FROM students WHERE admission_no GLOB 'GF[0-9][0-9][0-9][0-9]*'").all();
  const byYear = {};
  for (const { admission_no } of rows) {
    const year = admission_no.slice(2, 6);
    const suffix = Number(admission_no.slice(6));
    if (Number.isInteger(suffix)) byYear[year] = Math.max(byYear[year] || 0, suffix);
  }
  const upsert = db.prepare('INSERT INTO sequences (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = MAX(value, excluded.value)');
  for (const [year, value] of Object.entries(byYear)) upsert.run(`admission:${year}`, value);
}

function migrateLegacyToV2() {
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      for (const [table, col, ref] of OPTIONAL_FK_REPAIRS) {
        if (tableHasColumn(table, col) && tableExists(ref)) {
          db.exec(`UPDATE ${table} SET ${col} = NULL WHERE ${col} IS NOT NULL AND ${col} NOT IN (SELECT id FROM ${ref})`);
        }
      }
      for (const [table, col, ref] of CASCADE_ORPHAN_PURGES) {
        if (tableHasColumn(table, col) && tableExists(ref)) {
          db.exec(`DELETE FROM ${table} WHERE ${col} IS NOT NULL AND ${col} NOT IN (SELECT id FROM ${ref})`);
        }
      }
      if (tableExists('fee_invoices') && tableHasColumn('fee_invoices', 'fee_structure_id') && tableExists('fee_structures')) {
        db.exec('UPDATE fee_invoices SET fee_structure_id = NULL WHERE fee_structure_id IS NOT NULL AND fee_structure_id NOT IN (SELECT id FROM fee_structures)');
      }

      // v0 classes had no UNIQUE(name, section, academic_year): preserve both classes (and their
      // students/exams) by suffixing later duplicate sections instead of failing the rebuild.
      if (tableExists('classes')) {
        const groups = db.prepare(`SELECT id, name, COALESCE(section, 'A') AS section, COALESCE(academic_year, '2025-26') AS yr
          FROM classes ORDER BY id`).all();
        const used = new Set();
        const renameSection = db.prepare('UPDATE classes SET section = ? WHERE id = ?');
        for (const g of groups) {
          let sec = g.section;
          let n = 2;
          while (used.has(`${g.name}|${sec}|${g.yr}`)) sec = `${g.section}-${n++}`;
          used.add(`${g.name}|${sec}|${g.yr}`);
          if (sec !== g.section) renameSection.run(sec, g.id);
        }
      }

      // v0 lacked UNIQUE indexes on some tables when legacy clients double-submitted.
      if (tableExists('attendance_student') && tableHasColumn('attendance_student', 'date')) dedupeRows('attendance_student', ['student_id', 'date']);
      if (tableExists('attendance_staff') && tableHasColumn('attendance_staff', 'date')) dedupeRows('attendance_staff', ['staff_id', 'date']);
      if (tableExists('marks')) dedupeRows('marks', ['exam_id', 'student_id']);
      if (tableExists('exams')) dedupeRows('exams', ['term_id', 'class_id', 'subject_id']);
      if (tableExists('activity_participants')) dedupeRows('activity_participants', ['activity_id', 'student_id']);

      const legacyReceipts = tableHasColumn('fee_payments', 'receipt_no')
        ? db.prepare('SELECT id, receipt_no FROM fee_payments ORDER BY id').all()
        : [];

      db.exec(TABLES.sequences.replace('%T%', 'IF NOT EXISTS sequences'));
      for (const name of Object.keys(TABLES)) {
        if (name === 'sequences' || !tableExists(name)) continue;
        rebuildTableToV2(name);
      }
      for (const [name, ddl] of Object.entries(TABLES)) {
        db.exec(ddl.replace('%T%', `IF NOT EXISTS ${name}`));
      }

      // Normalize phone digits for parent-account matching.
      const phoneUpdate = db.prepare('UPDATE users SET phone_digits = ? WHERE id = ?');
      for (const u of db.prepare('SELECT id, phone FROM users').all()) {
        phoneUpdate.run(normalizePhone(u.phone), u.id);
      }

      // Deduplicate colliding legacy receipt numbers (keep earliest row).
      const seenReceipts = new Set();
      let fixSeq = Math.max(5000, db.prepare('SELECT COALESCE(MAX(id), 0) m FROM fee_payments').get().m);
      const fixReceipt = db.prepare('UPDATE fee_payments SET receipt_no = ? WHERE id = ?');
      for (const p of legacyReceipts) {
        let receipt = p.receipt_no;
        if (!receipt || seenReceipts.has(receipt)) {
          do { receipt = `RCP-MIG-${++fixSeq}`; } while (seenReceipts.has(receipt));
        }
        seenReceipts.add(receipt);
        fixReceipt.run(receipt, p.id);
      }

      // Backfill fee_structure_id on generated invoices when it did not exist in v0.
      const structures = db.prepare('SELECT id, name, class_id FROM fee_structures').all();
      const invoices = db.prepare(`SELECT i.id, i.student_id, i.fee_structure_id, i.title, i.term, s.class_id FROM fee_invoices i JOIN students s ON s.id = i.student_id ORDER BY i.id`).all();
      const seenKeys = new Set();
      const link = db.prepare('UPDATE fee_invoices SET fee_structure_id = ? WHERE id = ?');
      for (const inv of invoices) {
        if (inv.fee_structure_id) {
          seenKeys.add(`${inv.student_id}:${inv.fee_structure_id}:${inv.term || ''}`);
          continue;
        }
        const fsMatch = structures.find((f) => (f.class_id === inv.class_id || f.class_id === null)
          && (inv.title === f.name || inv.title === `${f.name} - ${inv.term || ''}`));
        if (!fsMatch) continue;
        const ukey = `${inv.student_id}:${fsMatch.id}:${inv.term || ''}`;
        if (!seenKeys.has(ukey)) {
          seenKeys.add(ukey);
          link.run(fsMatch.id, inv.id);
        }
      }

      initSequences();
      db.exec(INDEXES_SQL);
      db.pragma(`user_version = ${SCHEMA_VERSION}`);
    })();

    const violations = db.pragma('foreign_key_check');
    if (violations.length) {
      throw new Error(`Foreign key check failed after migration: ${JSON.stringify(violations.slice(0, 5))}`);
    }
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

function freshInstall() {
  db.pragma('foreign_keys = ON');
  db.transaction(() => {
    for (const [name, ddl] of Object.entries(TABLES)) db.exec(ddl.replace('%T%', name));
    initSequences();
    db.exec(INDEXES_SQL);
    db.pragma(`user_version = ${SCHEMA_VERSION}`);
  })();
}

const currentVersion = db.pragma('user_version', { simple: true });
if (currentVersion === 0) {
  if (tableExists('users')) migrateLegacyToV2();
  else freshInstall();
} else if (currentVersion !== SCHEMA_VERSION) {
  throw new Error(`Unsupported database schema version ${currentVersion} (expected ${SCHEMA_VERSION})`);
} else {
  db.pragma('foreign_keys = ON');
}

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

function nextSequence(name) {
  return db.prepare(`INSERT INTO sequences (name, value) VALUES (?, 1)
    ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value`).get(name).value;
}

function nextAdmissionNo(year = todayStr().slice(0, 4)) {
  const exists = db.prepare('SELECT 1 FROM students WHERE admission_no = ?');
  let candidate;
  do {
    candidate = `GF${year}${String(nextSequence(`admission:${year}`)).padStart(4, '0')}`;
  } while (exists.get(candidate));
  return candidate;
}

function nextReceiptNo(year = todayStr().slice(0, 4)) {
  const exists = db.prepare('SELECT 1 FROM fee_payments WHERE receipt_no = ?');
  let candidate;
  do {
    candidate = `RCP${year}${String(nextSequence('receipt')).padStart(6, '0')}`;
  } while (exists.get(candidate));
  return candidate;
}

// Recompute overdue <-> pending/partial from due_date in the school timezone.
function syncOverdueInvoices() {
  const today = todayStr();
  db.prepare(`UPDATE fee_invoices SET status = 'overdue'
    WHERE status IN ('pending','partial') AND due_date IS NOT NULL AND due_date < ?`).run(today);
  db.prepare(`UPDATE fee_invoices SET status = CASE
      WHEN COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id = fee_invoices.id), 0) > 0 THEN 'partial'
      ELSE 'pending' END
    WHERE status = 'overdue' AND (due_date IS NULL OR due_date >= ?)`).run(today);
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

function closeDb() {
  if (db.open) db.close();
}

module.exports = {
  db,
  DB_PATH,
  SCHEMA_VERSION,
  getSetting,
  setSetting,
  allSettings,
  audit,
  gradeFor,
  nextAdmissionNo,
  nextReceiptNo,
  syncOverdueInvoices,
  closeDb,
};
