'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('node:child_process');
const Database = require('better-sqlite3');
const { ROOT, configureTestEnv } = require('./helpers');

test('unversioned (v0) database migrates to v2 preserving records and converting major units to paise', (t) => {
  const tmpDir = configureTestEnv({ demo: false });
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const fixture = new Database(process.env.DB_PATH);
  fixture.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
      role TEXT NOT NULL, name TEXT NOT NULL, email TEXT, phone TEXT, active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE staff (id INTEGER PRIMARY KEY AUTOINCREMENT, emp_no TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      staff_type TEXT DEFAULT 'teaching', designation TEXT, subject TEXT, qualification TEXT, phone TEXT, email TEXT,
      joining_date TEXT, salary REAL DEFAULT 0, user_id INTEGER, status TEXT DEFAULT 'active');
    CREATE TABLE classes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, section TEXT DEFAULT 'A',
      class_teacher_id INTEGER, capacity INTEGER DEFAULT 40, academic_year TEXT DEFAULT '2025-26');
    CREATE TABLE subjects (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, code TEXT, class_id INTEGER, teacher_id INTEGER);
    CREATE TABLE routes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, vehicle_no TEXT, driver_name TEXT,
      driver_phone TEXT, attendant_name TEXT, attendant_phone TEXT, capacity INTEGER DEFAULT 40, status TEXT DEFAULT 'active');
    CREATE TABLE students (id INTEGER PRIMARY KEY AUTOINCREMENT, admission_no TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      dob TEXT, gender TEXT, blood_group TEXT, class_id INTEGER, parent_user_id INTEGER, parent_name TEXT, parent_phone TEXT,
      parent_email TEXT, address TEXT, route_id INTEGER, status TEXT DEFAULT 'active', enrolled_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE fee_structures (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, class_id INTEGER, amount REAL NOT NULL, frequency TEXT DEFAULT 'term');
    CREATE TABLE fee_invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, student_id INTEGER NOT NULL, title TEXT NOT NULL,
      term TEXT, amount REAL NOT NULL, due_date TEXT, status TEXT DEFAULT 'pending', created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE fee_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL, amount REAL NOT NULL,
      method TEXT DEFAULT 'cash', receipt_no TEXT, paid_at TEXT DEFAULT (datetime('now')), received_by INTEGER);
  `);
  fixture.prepare("INSERT INTO users (id, username, password_hash, role, name, phone) VALUES (1,'admin','x','admin','Admin',NULL),(2,'parent','x','parent','Parent','+91 98490 11111')").run();
  fixture.prepare("INSERT INTO staff (id, emp_no, name, salary) VALUES (1,'E1','Teacher One',58000.50)").run();
  fixture.prepare("INSERT INTO classes (id, name, section, class_teacher_id) VALUES (1,'Grade 6','A',999)").run(); // dangling teacher
  fixture.prepare("INSERT INTO subjects (id, name, class_id, teacher_id) VALUES (1,'Math',1,1)").run();
  const year = new Date().getFullYear();
  fixture.prepare(`INSERT INTO students (id, admission_no, name, class_id, parent_user_id, route_id) VALUES (1,'GF${year}0007','Legacy Kid',1,2,555)`).run(); // dangling route
  fixture.prepare("INSERT INTO fee_structures (id, name, class_id, amount) VALUES (1,'Tuition Fee',1,18000)").run();
  fixture.prepare("INSERT INTO fee_invoices (id, student_id, title, term, amount, due_date) VALUES (1,1,'Tuition Fee - Term 1','Term 1',18000,'2026-01-10')").run();
  fixture.prepare("INSERT INTO fee_payments (id, invoice_id, amount, receipt_no) VALUES (1,1,9000,'RCP-DUP'),(2,1,100.25,'RCP-DUP')").run();
  fixture.close();

  const { db, closeDb, nextReceiptNo, nextAdmissionNo, SCHEMA_VERSION } = require('../server/db');
  t.after(() => closeDb());

  assert.equal(db.pragma('user_version', { simple: true }), SCHEMA_VERSION);
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  assert.deepEqual(db.pragma('foreign_key_check'), []);

  assert.equal(db.prepare('SELECT salary FROM staff WHERE id=1').get().salary, 5_800_050);
  assert.equal(db.prepare('SELECT class_teacher_id FROM classes WHERE id=1').get().class_teacher_id, null);
  assert.equal(db.prepare('SELECT route_id FROM students WHERE id=1').get().route_id, null);
  assert.equal(db.prepare("SELECT phone_digits FROM users WHERE username='parent'").get().phone_digits, '919849011111');

  const inv = db.prepare('SELECT amount, fee_structure_id FROM fee_invoices WHERE id=1').get();
  assert.equal(inv.amount, 1_800_000);
  assert.equal(inv.fee_structure_id, 1);

  const pays = db.prepare('SELECT amount, receipt_no FROM fee_payments ORDER BY id').all();
  assert.equal(pays[0].amount, 900_000);
  assert.equal(pays[1].amount, 10_025);
  assert.equal(pays[0].receipt_no, 'RCP-DUP');
  assert.notEqual(pays[1].receipt_no, 'RCP-DUP');

  const newReceipt = nextReceiptNo();
  assert.ok(!pays.some((p) => p.receipt_no === newReceipt));
  assert.equal(nextAdmissionNo(), `GF${year}0008`, 'admission sequence continues after highest existing number');
});

test('unsupported future schema version fails closed instead of silently mutating data', () => {
  const tmpDir = configureTestEnv({ demo: false });
  try {
    const dbFile = path.join(tmpDir, 'future.db');
    const fixture = new Database(dbFile);
    fixture.pragma('user_version = 99');
    fixture.close();

    const out = spawnSync(process.execPath, ['-e', `
      process.env.DB_PATH = ${JSON.stringify(dbFile)};
      process.env.ENV_FILE = ${JSON.stringify(path.join(tmpDir, 'missing.env'))};
      require('./server/db');
    `], { cwd: ROOT, encoding: 'utf8' });
    assert.notEqual(out.status, 0);
    assert.match(out.stderr, /Unsupported database schema version 99/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
