const express = require('express');
const { db, audit, getSetting } = require('../db');
const { canRead, canWrite, assertSubjectScope } = require('../auth');
const { httpError, cleanStr, textUpdate, positiveInt, isValidDateStr } = require('../util');

const router = express.Router();

function assertTeacherExists(teacherId) {
  if (teacherId && !db.prepare("SELECT 1 FROM staff WHERE id = ? AND staff_type = 'teaching'").get(teacherId)) {
    throw httpError(400, 'Selected teacher does not exist');
  }
}

// ---------- Classes ----------
router.get('/classes', canRead('academics'), (req, res) => {
  const rows = db.prepare(`
    SELECT c.*, s.name AS teacher_name,
      (SELECT COUNT(*) FROM students st WHERE st.class_id = c.id AND st.status='active') AS student_count
    FROM classes c LEFT JOIN staff s ON s.id = c.class_teacher_id
    ORDER BY c.name, c.section`).all();
  res.json(rows);
});

router.post('/classes', canWrite('classes'), (req, res) => {
  const b = req.body || {};
  const name = cleanStr(b.name);
  const section = cleanStr(b.section) || 'A';
  if (!name) throw httpError(400, 'Class name is required');
  const capacity = b.capacity === undefined || b.capacity === null || b.capacity === '' ? 40 : positiveInt(b.capacity, { min: 1, max: 2000 });
  if (!capacity) throw httpError(400, 'Capacity must be a whole number between 1 and 2000');
  const teacherId = b.class_teacher_id || null;
  assertTeacherExists(teacherId);
  const academicYear = getSetting('academic_year', '2025-26');

  const id = db.prepare('INSERT INTO classes (name, section, class_teacher_id, capacity, academic_year) VALUES (?,?,?,?,?)')
    .run(name, section, teacherId, capacity, academicYear).lastInsertRowid;
  audit(req.user.id, 'create', 'class', id, { name, section });
  res.status(201).json({ id });
});

router.put('/classes/:id', canWrite('classes'), (req, res) => {
  const existing = db.prepare('SELECT * FROM classes WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Class not found');
  const f = req.body || {};
  const name = textUpdate(f.name, existing.name);
  const section = textUpdate(f.section, existing.section);
  if (!name || !section) throw httpError(400, 'Class name and section cannot be empty');

  let capacity = existing.capacity;
  if (f.capacity !== undefined && f.capacity !== null && f.capacity !== '') {
    capacity = positiveInt(f.capacity, { min: 1, max: 2000 });
    if (!capacity) throw httpError(400, 'Capacity must be a whole number between 1 and 2000');
  }
  const activeCount = db.prepare("SELECT COUNT(*) c FROM students WHERE class_id = ? AND status = 'active'").get(existing.id).c;
  if (capacity < activeCount) {
    throw httpError(400, `Capacity cannot be lower than current active enrollment (${activeCount})`);
  }
  // Omitted class_teacher_id preserves the current teacher; explicit null/'' unassigns.
  const teacherId = f.class_teacher_id !== undefined ? (f.class_teacher_id || null) : existing.class_teacher_id;
  assertTeacherExists(teacherId);

  db.prepare('UPDATE classes SET name=?, section=?, class_teacher_id=?, capacity=? WHERE id=?')
    .run(name, section, teacherId, capacity, existing.id);
  audit(req.user.id, 'update', 'class', existing.id);
  res.json({ ok: true });
});

router.delete('/classes/:id', canWrite('classes'), (req, res) => {
  const existing = db.prepare('SELECT id FROM classes WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Class not found');
  const count = db.prepare('SELECT COUNT(*) c FROM students WHERE class_id=?').get(req.params.id).c;
  if (count > 0) throw httpError(409, `Cannot delete: ${count} student record(s) (including alumni/former students) reference this class`);
  db.prepare('DELETE FROM classes WHERE id=?').run(req.params.id);
  audit(req.user.id, 'delete', 'class', req.params.id);
  res.json({ ok: true });
});

// ---------- Subjects ----------
router.get('/subjects', canRead('academics'), (req, res) => {
  const { class_id } = req.query;
  let sql = `SELECT s.*, c.name AS class_name, c.section, st.name AS teacher_name,
      (SELECT COUNT(*) FROM curriculum_units cu WHERE cu.subject_id = s.id) AS unit_count,
      (SELECT COUNT(*) FROM curriculum_units cu WHERE cu.subject_id = s.id AND cu.status='completed') AS units_completed
    FROM subjects s JOIN classes c ON c.id = s.class_id LEFT JOIN staff st ON st.id = s.teacher_id`;
  const params = [];
  if (class_id) { sql += ' WHERE s.class_id = ?'; params.push(class_id); }
  sql += ' ORDER BY c.name, s.name';
  res.json(db.prepare(sql).all(...params));
});

router.post('/subjects', canWrite('subjects'), (req, res) => {
  const b = req.body || {};
  const name = cleanStr(b.name);
  if (!name || !b.class_id) throw httpError(400, 'Subject name and class are required');
  if (!db.prepare('SELECT 1 FROM classes WHERE id = ?').get(b.class_id)) throw httpError(400, 'Selected class does not exist');
  const teacherId = b.teacher_id || null;
  assertTeacherExists(teacherId);
  const id = db.prepare('INSERT INTO subjects (name, code, class_id, teacher_id) VALUES (?,?,?,?)')
    .run(name, cleanStr(b.code), b.class_id, teacherId).lastInsertRowid;
  audit(req.user.id, 'create', 'subject', id, { name });
  res.status(201).json({ id });
});

router.put('/subjects/:id', canWrite('subjects'), (req, res) => {
  const existing = db.prepare('SELECT * FROM subjects WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Subject not found');
  const f = req.body || {};
  const name = textUpdate(f.name, existing.name);
  if (!name) throw httpError(400, 'Subject name cannot be empty');
  // Omitted teacher_id preserves the current teacher; explicit null/'' unassigns.
  const teacherId = f.teacher_id !== undefined ? (f.teacher_id || null) : existing.teacher_id;
  assertTeacherExists(teacherId);
  db.prepare('UPDATE subjects SET name=?, code=?, teacher_id=? WHERE id=?')
    .run(name, textUpdate(f.code, existing.code), teacherId, existing.id);
  audit(req.user.id, 'update', 'subject', existing.id);
  res.json({ ok: true });
});

router.delete('/subjects/:id', canWrite('subjects'), (req, res) => {
  const existing = db.prepare('SELECT id FROM subjects WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Subject not found');
  db.prepare('DELETE FROM subjects WHERE id=?').run(req.params.id);
  audit(req.user.id, 'delete', 'subject', existing.id);
  res.json({ ok: true });
});

// ---------- Curriculum units ----------
router.get('/curriculum', canRead('academics'), (req, res) => {
  const { subject_id } = req.query;
  let sql = `SELECT cu.*, s.name AS subject_name, c.name AS class_name, c.section
    FROM curriculum_units cu JOIN subjects s ON s.id = cu.subject_id JOIN classes c ON c.id = s.class_id`;
  const params = [];
  if (subject_id) { sql += ' WHERE cu.subject_id = ?'; params.push(subject_id); }
  sql += ' ORDER BY cu.subject_id, cu.order_no';
  res.json(db.prepare(sql).all(...params));
});

router.post('/curriculum', canWrite('curriculum'), (req, res) => {
  const b = req.body || {};
  const title = cleanStr(b.title);
  if (!b.subject_id || !title) throw httpError(400, 'Subject and title are required');
  if (!db.prepare('SELECT 1 FROM subjects WHERE id = ?').get(b.subject_id)) throw httpError(400, 'Selected subject does not exist');
  assertSubjectScope(req.user, b.subject_id);
  if ((b.planned_start && !isValidDateStr(b.planned_start)) || (b.planned_end && !isValidDateStr(b.planned_end))) {
    throw httpError(400, 'Invalid planned date');
  }
  if (b.planned_start && b.planned_end && b.planned_start > b.planned_end) {
    throw httpError(400, 'Planned start cannot be after planned end');
  }
  const orderNo = b.order_no === undefined || b.order_no === null || b.order_no === '' ? 0 : positiveInt(b.order_no, { min: 0, max: 100000 });
  if (orderNo === null) throw httpError(400, 'Order must be a non-negative integer');

  const id = db.prepare('INSERT INTO curriculum_units (subject_id, title, description, order_no, planned_start, planned_end) VALUES (?,?,?,?,?,?)')
    .run(b.subject_id, title, cleanStr(b.description), orderNo, cleanStr(b.planned_start), cleanStr(b.planned_end)).lastInsertRowid;
  audit(req.user.id, 'create', 'curriculum_unit', id, { title });
  res.status(201).json({ id });
});

router.put('/curriculum/:id', canWrite('curriculum'), (req, res) => {
  const unit = db.prepare('SELECT * FROM curriculum_units WHERE id = ?').get(req.params.id);
  if (!unit) throw httpError(404, 'Curriculum unit not found');
  assertSubjectScope(req.user, unit.subject_id);
  const f = req.body || {};
  const title = textUpdate(f.title, unit.title);
  if (!title) throw httpError(400, 'Title cannot be empty');
  const status = f.status ?? unit.status;
  if (!['planned', 'in_progress', 'completed'].includes(status)) throw httpError(400, 'Invalid unit status');
  const start = textUpdate(f.planned_start, unit.planned_start);
  const end = textUpdate(f.planned_end, unit.planned_end);
  if ((start && !isValidDateStr(start)) || (end && !isValidDateStr(end))) throw httpError(400, 'Invalid planned date');
  if (start && end && start > end) throw httpError(400, 'Planned start cannot be after planned end');
  let orderNo = unit.order_no;
  if (f.order_no !== undefined) {
    orderNo = positiveInt(f.order_no, { min: 0, max: 100000 });
    if (orderNo === null) throw httpError(400, 'Order must be a non-negative integer');
  }

  db.prepare(`UPDATE curriculum_units SET title=?, description=?, order_no=?, planned_start=?, planned_end=?, status=? WHERE id=?`)
    .run(title, textUpdate(f.description, unit.description), orderNo, start, end, status, unit.id);
  res.json({ ok: true });
});

router.delete('/curriculum/:id', canWrite('curriculum'), (req, res) => {
  const unit = db.prepare('SELECT * FROM curriculum_units WHERE id = ?').get(req.params.id);
  if (!unit) throw httpError(404, 'Curriculum unit not found');
  assertSubjectScope(req.user, unit.subject_id);
  db.prepare('DELETE FROM curriculum_units WHERE id=?').run(req.params.id);
  audit(req.user.id, 'delete', 'curriculum_unit', unit.id);
  res.json({ ok: true });
});

module.exports = router;
