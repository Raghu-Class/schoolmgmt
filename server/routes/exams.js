const express = require('express');
const { db, audit, gradeFor } = require('../db');
const { authRequired, canWrite } = require('../auth');

const router = express.Router();

// ---------- Exam terms ----------
router.get('/terms', authRequired, (req, res) => {
  res.json(db.prepare('SELECT * FROM exam_terms ORDER BY start_date DESC').all());
});
router.post('/terms', authRequired, canWrite('exams'), (req, res) => {
  const { name, academic_year, start_date, end_date, status = 'upcoming' } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Term name is required' });
  const id = db.prepare('INSERT INTO exam_terms (name, academic_year, start_date, end_date, status) VALUES (?,?,?,?,?)')
    .run(name, academic_year || null, start_date || null, end_date || null, status).lastInsertRowid;
  audit(req.user.id, 'create', 'exam_term', id, { name });
  res.status(201).json({ id });
});
router.put('/terms/:id', authRequired, canWrite('exams'), (req, res) => {
  const { name, start_date, end_date, status } = req.body || {};
  db.prepare('UPDATE exam_terms SET name=COALESCE(?,name), start_date=COALESCE(?,start_date), end_date=COALESCE(?,end_date), status=COALESCE(?,status) WHERE id=?')
    .run(name ?? null, start_date ?? null, end_date ?? null, status ?? null, req.params.id);
  res.json({ ok: true });
});

// ---------- Exam schedule ----------
router.get('/exams', authRequired, (req, res) => {
  const { term_id, class_id } = req.query;
  let sql = `SELECT e.*, t.name AS term_name, c.name AS class_name, c.section, s.name AS subject_name,
    (SELECT COUNT(*) FROM marks m WHERE m.exam_id = e.id) AS marks_entered
    FROM exams e JOIN exam_terms t ON t.id=e.term_id JOIN classes c ON c.id=e.class_id JOIN subjects s ON s.id=e.subject_id`;
  const where = [], params = [];
  if (term_id) { where.push('e.term_id=?'); params.push(term_id); }
  if (class_id) { where.push('e.class_id=?'); params.push(class_id); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY e.date, c.name';
  res.json(db.prepare(sql).all(...params));
});

router.post('/exams', authRequired, canWrite('exams'), (req, res) => {
  const { term_id, class_id, subject_id, date, max_marks = 100 } = req.body || {};
  if (!term_id || !class_id || !subject_id) return res.status(400).json({ error: 'term, class and subject are required' });
  try {
    const id = db.prepare('INSERT INTO exams (term_id, class_id, subject_id, date, max_marks) VALUES (?,?,?,?,?)')
      .run(term_id, class_id, subject_id, date || null, max_marks).lastInsertRowid;
    audit(req.user.id, 'create', 'exam', id);
    res.status(201).json({ id });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'An exam for this subject in this class already exists in the term' });
    throw e;
  }
});

router.delete('/exams/:id', authRequired, canWrite('exams'), (req, res) => {
  db.prepare('DELETE FROM exams WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- Marks ----------
// Sheet for entry: /exams/:id/marks -> all class students + existing marks
router.get('/exams/:id/marks', authRequired, (req, res) => {
  const exam = db.prepare(`SELECT e.*, c.name AS class_name, c.section, s.name AS subject_name, t.name AS term_name
    FROM exams e JOIN classes c ON c.id=e.class_id JOIN subjects s ON s.id=e.subject_id JOIN exam_terms t ON t.id=e.term_id WHERE e.id=?`).get(req.params.id);
  if (!exam) return res.status(404).json({ error: 'Exam not found' });
  const students = db.prepare(`SELECT st.id, st.name, st.admission_no, m.marks_obtained, m.remarks
    FROM students st LEFT JOIN marks m ON m.exam_id = ? AND m.student_id = st.id
    WHERE st.class_id = ? AND st.status='active' ORDER BY st.name`).all(exam.id, exam.class_id);
  res.json({ exam, students });
});

router.post('/exams/:id/marks', authRequired, canWrite('exams'), (req, res) => {
  const exam = db.prepare('SELECT * FROM exams WHERE id=?').get(req.params.id);
  if (!exam) return res.status(404).json({ error: 'Exam not found' });
  const { records } = req.body || {};
  if (!Array.isArray(records)) return res.status(400).json({ error: 'records array is required' });
  const upsert = db.prepare(`INSERT INTO marks (exam_id, student_id, marks_obtained, remarks) VALUES (?,?,?,?)
    ON CONFLICT(exam_id, student_id) DO UPDATE SET marks_obtained=excluded.marks_obtained, remarks=excluded.remarks`);
  db.transaction(() => {
    for (const r of records) {
      if (r.marks_obtained === null || r.marks_obtained === '' || r.marks_obtained === undefined) continue;
      const val = Number(r.marks_obtained);
      if (Number.isNaN(val) || val < 0 || val > exam.max_marks) continue;
      upsert.run(exam.id, r.student_id, val, r.remarks || null);
    }
  })();
  audit(req.user.id, 'enter_marks', 'exam', exam.id, { count: records.length });
  res.json({ ok: true });
});

// ---------- Results ----------
// Class results grid for a term: /results/class?term_id=&class_id=
router.get('/results/class', authRequired, (req, res) => {
  const { term_id, class_id } = req.query;
  if (!term_id || !class_id) return res.status(400).json({ error: 'term_id and class_id are required' });
  const exams = db.prepare(`SELECT e.id, e.max_marks, s.name AS subject FROM exams e JOIN subjects s ON s.id=e.subject_id
    WHERE e.term_id=? AND e.class_id=? ORDER BY s.name`).all(term_id, class_id);
  const students = db.prepare("SELECT id, name, admission_no FROM students WHERE class_id=? AND status='active' ORDER BY name").all(class_id);
  const marks = db.prepare(`SELECT m.exam_id, m.student_id, m.marks_obtained FROM marks m JOIN exams e ON e.id=m.exam_id
    WHERE e.term_id=? AND e.class_id=?`).all(term_id, class_id);
  const markMap = {};
  for (const m of marks) markMap[`${m.exam_id}:${m.student_id}`] = m.marks_obtained;
  const grid = students.map(st => {
    const subjects = exams.map(e => {
      const val = markMap[`${e.id}:${st.id}`];
      return { exam_id: e.id, subject: e.subject, max: e.max_marks, marks: val ?? null };
    });
    const obtained = subjects.reduce((a, s) => a + (s.marks ?? 0), 0);
    const possible = subjects.reduce((a, s) => a + (s.marks != null ? s.max : 0), 0);
    const pct = possible ? Math.round((obtained / possible) * 1000) / 10 : null;
    return { student_id: st.id, name: st.name, admission_no: st.admission_no, subjects, obtained, possible, percentage: pct, grade: pct != null ? gradeFor(pct) : null };
  });
  grid.sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1));
  grid.forEach((g, i) => { if (g.percentage != null) g.rank = i + 1; });
  res.json({ exams, students: grid });
});

// Report card for one student in a term
router.get('/results/student/:id', authRequired, (req, res) => {
  if (req.user.role === 'parent') {
    const own = db.prepare('SELECT 1 FROM students WHERE id=? AND parent_user_id=?').get(req.params.id, req.user.id);
    if (!own) return res.status(403).json({ error: 'Access denied' });
  }
  const { term_id } = req.query;
  let sql = `SELECT e.id AS exam_id, e.max_marks, e.date, s.name AS subject, t.name AS term_name, t.id AS term_id, m.marks_obtained
    FROM exams e JOIN subjects s ON s.id=e.subject_id JOIN exam_terms t ON t.id=e.term_id
    LEFT JOIN marks m ON m.exam_id=e.id AND m.student_id=?
    WHERE e.class_id = (SELECT class_id FROM students WHERE id=?)`;
  const params = [req.params.id, req.params.id];
  if (term_id) { sql += ' AND e.term_id=?'; params.push(term_id); }
  sql += ' ORDER BY t.start_date, s.name';
  const rows = db.prepare(sql).all(...params);
  const terms = {};
  for (const r of rows) {
    if (!terms[r.term_id]) terms[r.term_id] = { term: r.term_name, term_id: r.term_id, subjects: [] };
    terms[r.term_id].subjects.push({
      subject: r.subject, max: r.max_marks, marks: r.marks_obtained, date: r.date,
      grade: r.marks_obtained != null ? gradeFor((r.marks_obtained / r.max_marks) * 100) : null,
    });
  }
  for (const t of Object.values(terms)) {
    const withMarks = t.subjects.filter(s => s.marks != null);
    const obtained = withMarks.reduce((a, s) => a + s.marks, 0);
    const possible = withMarks.reduce((a, s) => a + s.max, 0);
    t.total = obtained; t.max_total = possible;
    t.percentage = possible ? Math.round((obtained / possible) * 1000) / 10 : null;
    t.grade = t.percentage != null ? gradeFor(t.percentage) : null;
  }
  res.json({ terms: Object.values(terms) });
});

module.exports = router;
