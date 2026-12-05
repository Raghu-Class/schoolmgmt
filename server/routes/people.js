const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { db, audit, nextAdmissionNo } = require('../db');
const { canRead, canWrite, canReadOwnChild, requireRole, assertOwnChild } = require('../auth');
const {
  httpError, cleanStr, textUpdate, normalizePhone, generatePassword, toMinor, fromMinor, isValidDateStr, BCRYPT_ROUNDS,
} = require('../util');

const router = express.Router();
const ADMISSION_STATUSES = ['applied', 'under_review', 'interview', 'approved', 'enrolled', 'rejected'];
const STUDENT_STATUSES = ['active', 'alumni', 'left'];
const GENDERS = ['Male', 'Female', 'Other'];

function uniqueUsername(base) {
  const clean = String(base).toLowerCase().replace(/[^a-z0-9@._-]/g, '').slice(0, 90) || `user${Date.now()}`;
  const exists = db.prepare('SELECT 1 FROM users WHERE username = ?');
  if (!exists.get(clean)) return clean;
  let candidate;
  do {
    candidate = `${clean}-${crypto.randomBytes(2).toString('hex')}`;
  } while (exists.get(candidate));
  return candidate;
}

function validateStudentClass(classId, excludeStudentId = null) {
  const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
  if (!cls) throw httpError(400, 'Selected class does not exist');
  const count = db.prepare(`SELECT COUNT(*) c FROM students WHERE class_id = ? AND status = 'active'${excludeStudentId ? ' AND id != ?' : ''}`)
    .get(...(excludeStudentId ? [classId, excludeStudentId] : [classId])).c;
  if (count >= cls.capacity) {
    throw httpError(409, `${cls.name} ${cls.section} is at full capacity (${cls.capacity} students)`);
  }
  return cls;
}

// ---------- Admissions ----------
router.get('/admissions', canRead('admissions'), (req, res) => {
  const { status, q } = req.query;
  let sql = 'SELECT * FROM admissions';
  const where = [], params = [];
  if (status) {
    if (!ADMISSION_STATUSES.includes(status)) throw httpError(400, 'Invalid status filter');
    where.push('status = ?');
    params.push(status);
  }
  if (q) {
    where.push('(applicant_name LIKE ? OR parent_name LIKE ? OR parent_phone LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY applied_at DESC LIMIT 1000';
  res.json(db.prepare(sql).all(...params));
});

router.post('/admissions', canWrite('admissions'), (req, res) => {
  const b = req.body || {};
  const applicantName = cleanStr(b.applicant_name);
  const gradeApplied = cleanStr(b.grade_applied);
  const parentName = cleanStr(b.parent_name);
  const parentPhone = cleanStr(b.parent_phone);
  if (!applicantName || !gradeApplied || !parentName || !parentPhone) {
    throw httpError(400, 'Applicant name, grade, parent name and phone are required');
  }
  if (!normalizePhone(parentPhone)) throw httpError(400, 'Enter a valid parent phone number');
  if (b.dob && !isValidDateStr(b.dob)) throw httpError(400, 'Invalid date of birth');
  if (b.gender && !GENDERS.includes(b.gender)) throw httpError(400, 'Invalid gender');

  const id = db.prepare(`INSERT INTO admissions (applicant_name, dob, gender, grade_applied, parent_name, parent_phone, parent_email, address, previous_school, notes)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(applicantName, cleanStr(b.dob), cleanStr(b.gender), gradeApplied, parentName, parentPhone,
      cleanStr(b.parent_email), cleanStr(b.address), cleanStr(b.previous_school), cleanStr(b.notes)).lastInsertRowid;
  audit(req.user.id, 'create', 'admission', id, { applicant_name: applicantName });
  res.status(201).json({ id });
});

router.put('/admissions/:id', canWrite('admissions'), (req, res) => {
  const a = db.prepare('SELECT * FROM admissions WHERE id=?').get(req.params.id);
  if (!a) throw httpError(404, 'Application not found');
  const f = req.body || {};

  if (f.status !== undefined) {
    if (!ADMISSION_STATUSES.includes(f.status)) throw httpError(400, 'Invalid admission status');
    // Enrolment must go through /enroll so a student record and parent link are always created.
    if (f.status === 'enrolled' && a.status !== 'enrolled') {
      throw httpError(400, 'Use the Enroll action on an approved application to enrol a student');
    }
    if (a.status === 'enrolled' && f.status !== 'enrolled') {
      throw httpError(409, 'An enrolled application cannot be moved back into the pipeline');
    }
  }

  const applicantName = textUpdate(f.applicant_name, a.applicant_name);
  const gradeApplied = textUpdate(f.grade_applied, a.grade_applied);
  const parentName = textUpdate(f.parent_name, a.parent_name);
  const parentPhone = textUpdate(f.parent_phone, a.parent_phone);
  if (!applicantName || !gradeApplied || !parentName || !parentPhone) {
    throw httpError(400, 'Applicant name, grade, parent name and phone cannot be empty');
  }
  if (!normalizePhone(parentPhone)) throw httpError(400, 'Enter a valid parent phone number');
  const dob = textUpdate(f.dob, a.dob);
  if (dob && !isValidDateStr(dob)) throw httpError(400, 'Invalid date of birth');

  db.prepare(`UPDATE admissions SET applicant_name=?, dob=?, gender=?, grade_applied=?, parent_name=?, parent_phone=?, parent_email=?, address=?, previous_school=?, status=?, notes=?, updated_at=datetime('now') WHERE id=?`)
    .run(applicantName, dob, textUpdate(f.gender, a.gender), gradeApplied, parentName, parentPhone,
      textUpdate(f.parent_email, a.parent_email), textUpdate(f.address, a.address), textUpdate(f.previous_school, a.previous_school),
      f.status ?? a.status, textUpdate(f.notes, a.notes), a.id);
  audit(req.user.id, 'update', 'admission', a.id, { status: f.status ?? a.status });
  res.json({ ok: true });
});

// Enroll an approved application -> creates student + optional parent login atomically.
router.post('/admissions/:id/enroll', requireRole('admin', 'staff'), async (req, res) => {
  const a = db.prepare('SELECT * FROM admissions WHERE id=?').get(req.params.id);
  if (!a) throw httpError(404, 'Application not found');
  if (a.status === 'enrolled') throw httpError(409, 'Application is already enrolled');
  if (a.status !== 'approved') throw httpError(409, 'Only approved applications can be enrolled');

  const { class_id, create_parent_login = true } = req.body || {};
  if (!class_id) throw httpError(400, 'Please select a class');

  // Hash outside the SQLite transaction so the event loop and write lock stay free.
  const tempPassword = create_parent_login ? generatePassword() : null;
  const tempHash = tempPassword ? await bcrypt.hash(tempPassword, BCRYPT_ROUNDS) : null;

  const result = db.transaction(() => {
    validateStudentClass(class_id);
    const admission_no = nextAdmissionNo();
    const phoneDigits = normalizePhone(a.parent_phone);

    let parentUserId = null;
    let parentCredentials = null;
    if (create_parent_login) {
      const existing = phoneDigits
        ? db.prepare("SELECT id FROM users WHERE role = 'parent' AND phone_digits = ? AND active = 1").get(phoneDigits)
        : null;
      if (existing) {
        parentUserId = existing.id;
      } else {
        // uniqueUsername never attaches a child to an unrelated account holding the same username.
        const uname = uniqueUsername(`parent_${phoneDigits ? phoneDigits.slice(-10) : crypto.randomBytes(4).toString('hex')}`);
        parentUserId = db.prepare(`INSERT INTO users (username, password_hash, role, name, email, phone, phone_digits, must_change_password)
          VALUES (?,?,?,?,?,?,?,1)`)
          .run(uname, tempHash, 'parent', a.parent_name, a.parent_email, a.parent_phone, phoneDigits).lastInsertRowid;
        parentCredentials = { username: uname, password: tempPassword };
      }
    }

    const studentId = db.prepare(`INSERT INTO students (admission_no, name, dob, gender, class_id, parent_user_id, parent_name, parent_phone, parent_email, address)
      VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(admission_no, a.applicant_name, a.dob, a.gender, class_id, parentUserId, a.parent_name, a.parent_phone, a.parent_email, a.address).lastInsertRowid;
    db.prepare("UPDATE admissions SET status='enrolled', updated_at=datetime('now') WHERE id=?").run(a.id);
    audit(req.user.id, 'enroll', 'student', studentId, { from_admission: a.id });
    return { student_id: studentId, admission_no, parent_credentials: parentCredentials };
  })();
  res.status(201).json(result);
});

// ---------- Students ----------
router.get('/students', canRead('students'), (req, res) => {
  const { class_id, q, status = 'active' } = req.query;
  let sql = `SELECT s.*, c.name AS class_name, c.section, r.name AS route_name FROM students s
    LEFT JOIN classes c ON c.id = s.class_id LEFT JOIN routes r ON r.id = s.route_id`;
  const where = [], params = [];
  if (status !== 'all') {
    if (!STUDENT_STATUSES.includes(status)) throw httpError(400, 'Invalid student status');
    where.push('s.status = ?');
    params.push(status);
  }
  if (class_id) { where.push('s.class_id = ?'); params.push(class_id); }
  if (q) {
    where.push('(s.name LIKE ? OR s.admission_no LIKE ? OR s.parent_name LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY c.name, s.name LIMIT 2000';
  res.json(db.prepare(sql).all(...params));
});

router.get('/students/:id', canReadOwnChild('students'), (req, res) => {
  assertOwnChild(req.user, req.params.id);
  const s = db.prepare(`SELECT s.*, c.name AS class_name, c.section, r.name AS route_name
    FROM students s LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN routes r ON r.id=s.route_id WHERE s.id=?`).get(req.params.id);
  if (!s) throw httpError(404, 'Student not found');
  res.json(s);
});

router.post('/students', canWrite('students'), (req, res) => {
  const b = req.body || {};
  const name = cleanStr(b.name);
  if (!name || !b.class_id) throw httpError(400, 'Name and class are required');
  if (b.dob && !isValidDateStr(b.dob)) throw httpError(400, 'Invalid date of birth');
  if (b.parent_phone && !normalizePhone(b.parent_phone)) throw httpError(400, 'Invalid parent phone number');
  if (b.route_id && !db.prepare('SELECT 1 FROM routes WHERE id = ?').get(b.route_id)) throw httpError(400, 'Selected route does not exist');

  const customAdm = cleanStr(b.admission_no);
  const id = db.transaction(() => {
    validateStudentClass(b.class_id);
    const adm = customAdm || nextAdmissionNo();
    return db.prepare(`INSERT INTO students (admission_no, name, dob, gender, blood_group, class_id, parent_name, parent_phone, parent_email, address, route_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(adm, name, cleanStr(b.dob), cleanStr(b.gender), cleanStr(b.blood_group), b.class_id, cleanStr(b.parent_name),
        cleanStr(b.parent_phone), cleanStr(b.parent_email), cleanStr(b.address), b.route_id || null).lastInsertRowid;
  })();
  const adm = db.prepare('SELECT admission_no FROM students WHERE id = ?').get(id).admission_no;
  audit(req.user.id, 'create', 'student', id, { name });
  res.status(201).json({ id, admission_no: adm });
});

router.put('/students/:id', canWrite('students'), (req, res) => {
  const s = db.prepare('SELECT * FROM students WHERE id=?').get(req.params.id);
  if (!s) throw httpError(404, 'Student not found');
  const f = req.body || {};
  const name = textUpdate(f.name, s.name);
  if (!name) throw httpError(400, 'Student name cannot be empty');
  const classId = f.class_id !== undefined ? Number(f.class_id) : s.class_id;
  const dob = textUpdate(f.dob, s.dob);
  if (dob && !isValidDateStr(dob)) throw httpError(400, 'Invalid date of birth');
  const status = f.status ?? s.status;
  if (!STUDENT_STATUSES.includes(status)) throw httpError(400, 'Invalid student status');
  const routeId = f.route_id !== undefined ? (f.route_id || null) : s.route_id;
  if (routeId && !db.prepare('SELECT 1 FROM routes WHERE id = ?').get(routeId)) throw httpError(400, 'Selected route does not exist');
  const parentUserId = f.parent_user_id !== undefined ? (f.parent_user_id || null) : s.parent_user_id;
  const parentPhone = textUpdate(f.parent_phone, s.parent_phone);
  if (parentPhone && !normalizePhone(parentPhone)) throw httpError(400, 'Invalid parent phone number');

  db.transaction(() => {
    if (classId !== s.class_id && status === 'active') validateStudentClass(classId, s.id);
    db.prepare(`UPDATE students SET name=?, dob=?, gender=?, blood_group=?, class_id=?, parent_user_id=?, parent_name=?, parent_phone=?, parent_email=?, address=?, route_id=?, status=? WHERE id=?`)
      .run(name, dob, textUpdate(f.gender, s.gender), textUpdate(f.blood_group, s.blood_group), classId,
        parentUserId, textUpdate(f.parent_name, s.parent_name), parentPhone,
        textUpdate(f.parent_email, s.parent_email), textUpdate(f.address, s.address), routeId, status, s.id);
  })();
  audit(req.user.id, 'update', 'student', s.id);
  res.json({ ok: true });
});

// ---------- Staff ----------
const STAFF_PUBLIC_COLUMNS = 'id, emp_no, name, staff_type, designation, subject, qualification, email, joining_date, status';

router.get('/staff', canRead('staff'), (req, res) => {
  const { type, q } = req.query;
  const isAdmin = req.user.role === 'admin';
  // Non-admins get the staff directory only — never salary, personal phone or linked user_id.
  let sql = `SELECT ${isAdmin ? '*' : STAFF_PUBLIC_COLUMNS} FROM staff`;
  const where = [], params = [];
  if (type) { where.push('staff_type = ?'); params.push(type); }
  if (q) {
    where.push('(name LIKE ? OR emp_no LIKE ? OR designation LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY staff_type, name';
  const rows = db.prepare(sql).all(...params);
  res.json(isAdmin ? rows.map((r) => ({ ...r, salary: r.salary == null ? null : fromMinor(r.salary) })) : rows);
});

router.post('/staff', canWrite('staff'), async (req, res) => {
  const b = req.body || {};
  const empNo = cleanStr(b.emp_no);
  const name = cleanStr(b.name);
  if (!empNo || !name) throw httpError(400, 'Employee number and name are required');
  const staffType = b.staff_type || 'teaching';
  if (!['teaching', 'non_teaching'].includes(staffType)) throw httpError(400, 'Invalid staff type');
  const salaryMinor = b.salary === null || b.salary === '' || b.salary === undefined ? null : toMinor(b.salary);
  if (b.salary !== null && b.salary !== '' && b.salary !== undefined && salaryMinor === null) {
    throw httpError(400, 'Salary must be a non-negative number');
  }
  if (b.phone && !normalizePhone(b.phone)) throw httpError(400, 'Invalid phone number');

  const wantLogin = !!b.create_login;
  const tempPassword = wantLogin ? generatePassword() : null;
  const tempHash = tempPassword ? await bcrypt.hash(tempPassword, BCRYPT_ROUNDS) : null;

  const outcome = db.transaction(() => {
    let userId = null;
    let credentials = null;
    if (wantLogin) {
      const uname = uniqueUsername(b.email || empNo);
      userId = db.prepare(`INSERT INTO users (username, password_hash, role, name, email, phone, phone_digits, must_change_password)
        VALUES (?,?,?,?,?,?,?,1)`)
        .run(uname, tempHash, staffType === 'teaching' ? 'teacher' : 'staff', name, cleanStr(b.email), cleanStr(b.phone), normalizePhone(b.phone)).lastInsertRowid;
      credentials = { username: uname, password: tempPassword };
    }
    const id = db.prepare(`INSERT INTO staff (emp_no, name, staff_type, designation, subject, qualification, phone, email, joining_date, salary, user_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(empNo, name, staffType, cleanStr(b.designation), cleanStr(b.subject), cleanStr(b.qualification),
        cleanStr(b.phone), cleanStr(b.email), cleanStr(b.joining_date), salaryMinor, userId).lastInsertRowid;
    return { id, credentials };
  })();
  audit(req.user.id, 'create', 'staff', outcome.id, { name });
  res.status(201).json(outcome);
});

router.put('/staff/:id', canWrite('staff'), (req, res) => {
  const s = db.prepare('SELECT * FROM staff WHERE id=?').get(req.params.id);
  if (!s) throw httpError(404, 'Staff member not found');
  const f = req.body || {};
  const empNo = textUpdate(f.emp_no, s.emp_no);
  const name = textUpdate(f.name, s.name);
  if (!empNo || !name) throw httpError(400, 'Employee number and name cannot be empty');
  const staffType = f.staff_type ?? s.staff_type;
  if (!['teaching', 'non_teaching'].includes(staffType)) throw httpError(400, 'Invalid staff type');
  const status = f.status ?? s.status;
  if (!['active', 'on_leave', 'left'].includes(status)) throw httpError(400, 'Invalid staff status');

  let salaryMinor = s.salary;
  if (f.salary !== undefined) {
    salaryMinor = f.salary === null || f.salary === '' ? null : toMinor(f.salary);
    if (f.salary !== null && f.salary !== '' && salaryMinor === null) throw httpError(400, 'Salary must be a non-negative number');
  }
  const phone = textUpdate(f.phone, s.phone);
  if (phone && !normalizePhone(phone)) throw httpError(400, 'Invalid phone number');

  db.transaction(() => {
    db.prepare(`UPDATE staff SET emp_no=?, name=?, staff_type=?, designation=?, subject=?, qualification=?, phone=?, email=?, joining_date=?, salary=?, status=? WHERE id=?`)
      .run(empNo, name, staffType, textUpdate(f.designation, s.designation), textUpdate(f.subject, s.subject),
        textUpdate(f.qualification, s.qualification), phone, textUpdate(f.email, s.email), textUpdate(f.joining_date, s.joining_date),
        salaryMinor, status, s.id);
    // Departed staff immediately lose portal access and any active sessions.
    if (status === 'left' && s.user_id) {
      db.prepare('UPDATE users SET active = 0, token_version = token_version + 1 WHERE id = ?').run(s.user_id);
    } else if (status !== 'left' && s.status === 'left' && s.user_id) {
      db.prepare('UPDATE users SET active = 1 WHERE id = ?').run(s.user_id);
    }
  })();
  audit(req.user.id, 'update', 'staff', s.id, { status });
  res.json({ ok: true });
});

module.exports = router;
