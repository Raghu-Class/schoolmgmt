const express = require('express');
const { db, audit } = require('../db');
const { authRequired, canWrite } = require('../auth');

const router = express.Router();

// ---------- Classes ----------
router.get('/classes', authRequired, (req, res) => {
  const rows = db.prepare(`
    SELECT c.*, s.name AS teacher_name,
      (SELECT COUNT(*) FROM students st WHERE st.class_id = c.id AND st.status='active') AS student_count
    FROM classes c LEFT JOIN staff s ON s.id = c.class_teacher_id
    ORDER BY c.name, c.section`).all();
  res.json(rows);
});

router.post('/classes', authRequired, canWrite('academics'), (req, res) => {
  const { name, section = 'A', class_teacher_id = null, capacity = 40 } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Class name is required' });
  try {
    const id = db.prepare('INSERT INTO classes (name, section, class_teacher_id, capacity, academic_year) VALUES (?,?,?,?,?)')
      .run(name, section, class_teacher_id, capacity, db.prepare("SELECT value FROM settings WHERE key='academic_year'").get()?.value || '2025-26').lastInsertRowid;
    audit(req.user.id, 'create', 'class', id, { name, section });
    res.status(201).json({ id });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'This class & section already exists for the academic year' });
    throw e;
  }
});

router.put('/classes/:id', authRequired, canWrite('academics'), (req, res) => {
  const { name, section, class_teacher_id, capacity } = req.body || {};
  db.prepare('UPDATE classes SET name=COALESCE(?,name), section=COALESCE(?,section), class_teacher_id=?, capacity=COALESCE(?,capacity) WHERE id=?')
    .run(name ?? null, section ?? null, class_teacher_id ?? null, capacity ?? null, req.params.id);
  audit(req.user.id, 'update', 'class', req.params.id);
  res.json({ ok: true });
});

router.delete('/classes/:id', authRequired, canWrite('academics'), (req, res) => {
  const count = db.prepare("SELECT COUNT(*) c FROM students WHERE class_id=? AND status='active'").get(req.params.id).c;
  if (count > 0) return res.status(409).json({ error: `Cannot delete: ${count} students are enrolled in this class` });
  db.prepare('DELETE FROM classes WHERE id=?').run(req.params.id);
  audit(req.user.id, 'delete', 'class', req.params.id);
  res.json({ ok: true });
});

// ---------- Subjects ----------
router.get('/subjects', authRequired, (req, res) => {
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

router.post('/subjects', authRequired, canWrite('academics'), (req, res) => {
  const { name, code, class_id, teacher_id } = req.body || {};
  if (!name || !class_id) return res.status(400).json({ error: 'Subject name and class are required' });
  const id = db.prepare('INSERT INTO subjects (name, code, class_id, teacher_id) VALUES (?,?,?,?)')
    .run(name, code || null, class_id, teacher_id || null).lastInsertRowid;
  audit(req.user.id, 'create', 'subject', id, { name });
  res.status(201).json({ id });
});

router.put('/subjects/:id', authRequired, canWrite('academics'), (req, res) => {
  const { name, code, teacher_id } = req.body || {};
  db.prepare('UPDATE subjects SET name=COALESCE(?,name), code=COALESCE(?,code), teacher_id=? WHERE id=?')
    .run(name ?? null, code ?? null, teacher_id ?? null, req.params.id);
  res.json({ ok: true });
});

router.delete('/subjects/:id', authRequired, canWrite('academics'), (req, res) => {
  db.prepare('DELETE FROM subjects WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- Curriculum units ----------
router.get('/curriculum', authRequired, (req, res) => {
  const { subject_id } = req.query;
  let sql = `SELECT cu.*, s.name AS subject_name, c.name AS class_name, c.section
    FROM curriculum_units cu JOIN subjects s ON s.id = cu.subject_id JOIN classes c ON c.id = s.class_id`;
  const params = [];
  if (subject_id) { sql += ' WHERE cu.subject_id = ?'; params.push(subject_id); }
  sql += ' ORDER BY cu.subject_id, cu.order_no';
  res.json(db.prepare(sql).all(...params));
});

router.post('/curriculum', authRequired, canWrite('academics'), (req, res) => {
  const { subject_id, title, description, order_no = 0, planned_start, planned_end } = req.body || {};
  if (!subject_id || !title) return res.status(400).json({ error: 'Subject and title are required' });
  const id = db.prepare('INSERT INTO curriculum_units (subject_id, title, description, order_no, planned_start, planned_end) VALUES (?,?,?,?,?,?)')
    .run(subject_id, title, description || null, order_no, planned_start || null, planned_end || null).lastInsertRowid;
  audit(req.user.id, 'create', 'curriculum_unit', id, { title });
  res.status(201).json({ id });
});

router.put('/curriculum/:id', authRequired, canWrite('academics'), (req, res) => {
  const { title, description, order_no, planned_start, planned_end, status } = req.body || {};
  db.prepare(`UPDATE curriculum_units SET title=COALESCE(?,title), description=COALESCE(?,description),
    order_no=COALESCE(?,order_no), planned_start=COALESCE(?,planned_start), planned_end=COALESCE(?,planned_end),
    status=COALESCE(?,status) WHERE id=?`)
    .run(title ?? null, description ?? null, order_no ?? null, planned_start ?? null, planned_end ?? null, status ?? null, req.params.id);
  res.json({ ok: true });
});

router.delete('/curriculum/:id', authRequired, canWrite('academics'), (req, res) => {
  db.prepare('DELETE FROM curriculum_units WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
