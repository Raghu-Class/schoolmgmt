const express = require('express');
const bcrypt = require('bcryptjs');
const { db, audit } = require('../db');
const { authRequired, canWrite, requireRole } = require('../auth');

const router = express.Router();

// ---------- Admissions ----------
router.get('/admissions', authRequired, (req, res) => {
  const { status, q } = req.query;
  let sql = 'SELECT * FROM admissions';
  const where = [], params = [];
  if (status) { where.push('status = ?'); params.push(status); }
  if (q) { where.push('(applicant_name LIKE ? OR parent_name LIKE ? OR parent_phone LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY applied_at DESC';
  res.json(db.prepare(sql).all(...params));
});

router.post('/admissions', authRequired, canWrite('admissions'), (req, res) => {
  const { applicant_name, dob, gender, grade_applied, parent_name, parent_phone, parent_email, address, previous_school, notes } = req.body || {};
  if (!applicant_name || !grade_applied || !parent_name || !parent_phone) {
    return res.status(400).json({ error: 'Applicant name, grade, parent name and phone are required' });
  }
  const id = db.prepare(`INSERT INTO admissions (applicant_name, dob, gender, grade_applied, parent_name, parent_phone, parent_email, address, previous_school, notes)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(applicant_name, dob || null, gender || null, grade_applied, parent_name, parent_phone, parent_email || null, address || null, previous_school || null, notes || null).lastInsertRowid;
  audit(req.user.id, 'create', 'admission', id, { applicant_name });
  res.status(201).json({ id });
});

router.put('/admissions/:id', authRequired, canWrite('admissions'), (req, res) => {
  const a = db.prepare('SELECT * FROM admissions WHERE id=?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Application not found' });
  const { applicant_name, dob, gender, grade_applied, parent_name, parent_phone, parent_email, address, previous_school, status, notes } = req.body || {};
  db.prepare(`UPDATE admissions SET applicant_name=?, dob=?, gender=?, grade_applied=?, parent_name=?, parent_phone=?, parent_email=?, address=?, previous_school=?, status=?, notes=?, updated_at=datetime('now') WHERE id=?`)
    .run(applicant_name ?? a.applicant_name, dob ?? a.dob, gender ?? a.gender, grade_applied ?? a.grade_applied,
      parent_name ?? a.parent_name, parent_phone ?? a.parent_phone, parent_email ?? a.parent_email,
      address ?? a.address, previous_school ?? a.previous_school, status ?? a.status, notes ?? a.notes, a.id);
  audit(req.user.id, 'update', 'admission', a.id, { status: status ?? a.status });
  res.json({ ok: true });
});

// Enroll an approved application -> creates student + optional parent login
router.post('/admissions/:id/enroll', authRequired, requireRole('admin', 'staff'), (req, res) => {
  const a = db.prepare('SELECT * FROM admissions WHERE id=?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Application not found' });
  if (a.status === 'enrolled') return res.status(409).json({ error: 'Already enrolled' });
  const { class_id, create_parent_login = true } = req.body || {};
  if (!class_id) return res.status(400).json({ error: 'Please select a class' });

  const result = db.transaction(() => {
    const year = new Date().getFullYear();
    const seq = db.prepare('SELECT COUNT(*) c FROM students').get().c + 1;
    const admission_no = `GF${year}${String(seq).padStart(4, '0')}`;

    let parentUserId = null;
    let parentCredentials = null;
    if (create_parent_login) {
      const existing = db.prepare('SELECT id FROM users WHERE phone = ? AND role = ?').get(a.parent_phone, 'parent');
      if (existing) {
        parentUserId = existing.id;
      } else {
        const uname = `parent_${a.parent_phone.replace(/\D/g, '').slice(-10)}`;
        const tempPassword = 'parent' + Math.floor(1000 + Math.random() * 9000);
        try {
          parentUserId = db.prepare('INSERT INTO users (username, password_hash, role, name, email, phone, must_change_password) VALUES (?,?,?,?,?,?,1)')
            .run(uname, bcrypt.hashSync(tempPassword, 10), 'parent', a.parent_name, a.parent_email, a.parent_phone).lastInsertRowid;
          parentCredentials = { username: uname, password: tempPassword };
        } catch {
          parentUserId = db.prepare('SELECT id FROM users WHERE username = ?').get(uname)?.id || null;
        }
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
router.get('/students', authRequired, (req, res) => {
  const { class_id, q, status = 'active' } = req.query;
  let sql = `SELECT s.*, c.name AS class_name, c.section, r.name AS route_name FROM students s
    LEFT JOIN classes c ON c.id = s.class_id LEFT JOIN routes r ON r.id = s.route_id`;
  const where = [], params = [];
  if (status !== 'all') { where.push('s.status = ?'); params.push(status); }
  if (class_id) { where.push('s.class_id = ?'); params.push(class_id); }
  if (q) { where.push('(s.name LIKE ? OR s.admission_no LIKE ? OR s.parent_name LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY c.name, s.name';
  res.json(db.prepare(sql).all(...params));
});

router.get('/students/:id', authRequired, (req, res) => {
  const s = db.prepare(`SELECT s.*, c.name AS class_name, c.section, r.name AS route_name
    FROM students s LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN routes r ON r.id=s.route_id WHERE s.id=?`).get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Student not found' });
  // Parents may only view their own children
  if (req.user.role === 'parent') {
    const own = db.prepare('SELECT 1 FROM students WHERE id=? AND parent_user_id=?').get(s.id, req.user.id);
    if (!own) return res.status(403).json({ error: 'Access denied' });
  }
  res.json(s);
});

router.post('/students', authRequired, canWrite('students'), (req, res) => {
  const { name, dob, gender, blood_group, class_id, parent_name, parent_phone, parent_email, address, route_id, admission_no } = req.body || {};
  if (!name || !class_id) return res.status(400).json({ error: 'Name and class are required' });
  const year = new Date().getFullYear();
  const adm = admission_no || `GF${year}${String(db.prepare('SELECT COUNT(*) c FROM students').get().c + 1).padStart(4, '0')}`;
  const id = db.prepare(`INSERT INTO students (admission_no, name, dob, gender, blood_group, class_id, parent_name, parent_phone, parent_email, address, route_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(adm, name, dob || null, gender || null, blood_group || null, class_id, parent_name || null, parent_phone || null, parent_email || null, address || null, route_id || null).lastInsertRowid;
  audit(req.user.id, 'create', 'student', id, { name });
  res.status(201).json({ id, admission_no: adm });
});

router.put('/students/:id', authRequired, canWrite('students'), (req, res) => {
  const s = db.prepare('SELECT * FROM students WHERE id=?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Student not found' });
  const f = req.body || {};
  db.prepare(`UPDATE students SET name=?, dob=?, gender=?, blood_group=?, class_id=?, parent_user_id=?, parent_name=?, parent_phone=?, parent_email=?, address=?, route_id=?, status=? WHERE id=?`)
    .run(f.name ?? s.name, f.dob ?? s.dob, f.gender ?? s.gender, f.blood_group ?? s.blood_group, f.class_id ?? s.class_id,
      f.parent_user_id !== undefined ? f.parent_user_id : s.parent_user_id, f.parent_name ?? s.parent_name, f.parent_phone ?? s.parent_phone,
      f.parent_email ?? s.parent_email, f.address ?? s.address, f.route_id !== undefined ? f.route_id : s.route_id, f.status ?? s.status, s.id);
  audit(req.user.id, 'update', 'student', s.id);
  res.json({ ok: true });
});

// ---------- Staff ----------
router.get('/staff', authRequired, (req, res) => {
  const { type, q } = req.query;
  let sql = 'SELECT * FROM staff';
  const where = [], params = [];
  if (type) { where.push('staff_type = ?'); params.push(type); }
  if (q) { where.push('(name LIKE ? OR emp_no LIKE ? OR designation LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY staff_type, name';
  res.json(db.prepare(sql).all(...params));
});

router.post('/staff', authRequired, canWrite('staff'), (req, res) => {
  const { emp_no, name, staff_type = 'teaching', designation, subject, qualification, phone, email, joining_date, salary, create_login } = req.body || {};
  if (!emp_no || !name) return res.status(400).json({ error: 'Employee number and name are required' });
  let userId = null, credentials = null;
  if (create_login) {
    const uname = String(email || emp_no).toLowerCase().replace(/[^a-z0-9@._-]/g, '');
    const tempPassword = 'staff' + Math.floor(1000 + Math.random() * 9000);
    try {
      userId = db.prepare('INSERT INTO users (username, password_hash, role, name, email, phone, must_change_password) VALUES (?,?,?,?,?,?,1)')
        .run(uname, bcrypt.hashSync(tempPassword, 10), staff_type === 'teaching' ? 'teacher' : 'staff', name, email, phone).lastInsertRowid;
      credentials = { username: uname, password: tempPassword };
    } catch { /* username clash — proceed without login */ }
  }
  const id = db.prepare(`INSERT INTO staff (emp_no, name, staff_type, designation, subject, qualification, phone, email, joining_date, salary, user_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(emp_no, name, staff_type, designation || null, subject || null, qualification || null, phone || null, email || null, joining_date || null, salary || null, userId).lastInsertRowid;
  audit(req.user.id, 'create', 'staff', id, { name });
  res.status(201).json({ id, credentials });
});

router.put('/staff/:id', authRequired, canWrite('staff'), (req, res) => {
  const s = db.prepare('SELECT * FROM staff WHERE id=?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'Staff member not found' });
  const f = req.body || {};
  db.prepare(`UPDATE staff SET emp_no=?, name=?, staff_type=?, designation=?, subject=?, qualification=?, phone=?, email=?, joining_date=?, salary=?, status=? WHERE id=?`)
    .run(f.emp_no ?? s.emp_no, f.name ?? s.name, f.staff_type ?? s.staff_type, f.designation ?? s.designation, f.subject ?? s.subject,
      f.qualification ?? s.qualification, f.phone ?? s.phone, f.email ?? s.email, f.joining_date ?? s.joining_date,
      f.salary ?? s.salary, f.status ?? s.status, s.id);
  audit(req.user.id, 'update', 'staff', s.id);
  res.json({ ok: true });
});

module.exports = router;
