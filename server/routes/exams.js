const express = require('express');
const { db, audit, gradeFor, getSetting } = require('../db');
const { canRead, canWrite, canReadOwnChild, assertExamScope, assertOwnChild } = require('../auth');
const { httpError, cleanStr, textUpdate, isValidDateStr } = require('../util');

const router = express.Router();
const TERM_STATUSES = ['upcoming', 'ongoing', 'completed'];

function validMaxMarks(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 && n <= 10000 ? n : null;
}

// ---------- Exam terms ----------
router.get('/terms', canRead('exams'), (req, res) => {
  res.json(db.prepare('SELECT * FROM exam_terms ORDER BY start_date DESC, id DESC').all());
});

router.post('/terms', canWrite('exam_terms'), (req, res) => {
  const b = req.body || {};
  const name = cleanStr(b.name);
  if (!name) throw httpError(400, 'Term name is required');
  const status = b.status || 'upcoming';
  if (!TERM_STATUSES.includes(status)) throw httpError(400, 'Invalid term status');
  if ((b.start_date && !isValidDateStr(b.start_date)) || (b.end_date && !isValidDateStr(b.end_date))) {
    throw httpError(400, 'Invalid term date');
  }
  if (b.start_date && b.end_date && b.start_date > b.end_date) throw httpError(400, 'Start date cannot be after end date');
  const id = db.prepare('INSERT INTO exam_terms (name, academic_year, start_date, end_date, status) VALUES (?,?,?,?,?)')
    .run(name, cleanStr(b.academic_year) || getSetting('academic_year', '2025-26'), cleanStr(b.start_date), cleanStr(b.end_date), status).lastInsertRowid;
  audit(req.user.id, 'create', 'exam_term', id, { name });
  res.status(201).json({ id });
});

router.put('/terms/:id', canWrite('exam_terms'), (req, res) => {
  const term = db.prepare('SELECT * FROM exam_terms WHERE id = ?').get(req.params.id);
  if (!term) throw httpError(404, 'Exam term not found');
  const f = req.body || {};
  const name = textUpdate(f.name, term.name);
  if (!name) throw httpError(400, 'Term name cannot be empty');
  const status = f.status ?? term.status;
  if (!TERM_STATUSES.includes(status)) throw httpError(400, 'Invalid term status');
  const start = textUpdate(f.start_date, term.start_date);
  const end = textUpdate(f.end_date, term.end_date);
  if ((start && !isValidDateStr(start)) || (end && !isValidDateStr(end))) throw httpError(400, 'Invalid term date');
  if (start && end && start > end) throw httpError(400, 'Start date cannot be after end date');
  db.prepare('UPDATE exam_terms SET name=?, start_date=?, end_date=?, status=? WHERE id=?')
    .run(name, start, end, status, term.id);
  res.json({ ok: true });
});

// ---------- Exam schedule ----------
router.get('/exams', canRead('exams'), (req, res) => {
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

router.post('/exams', canWrite('exams'), (req, res) => {
  const b = req.body || {};
  const termId = Number(b.term_id), classId = Number(b.class_id), subjectId = Number(b.subject_id);
  if (!termId || !classId || !subjectId) throw httpError(400, 'term, class and subject are required');
  if (!db.prepare('SELECT 1 FROM exam_terms WHERE id = ?').get(termId)) throw httpError(400, 'Selected exam term does not exist');
  if (!db.prepare('SELECT 1 FROM classes WHERE id = ?').get(classId)) throw httpError(400, 'Selected class does not exist');
  const subject = db.prepare('SELECT * FROM subjects WHERE id = ?').get(subjectId);
  if (!subject) throw httpError(400, 'Selected subject does not exist');
  if (Number(subject.class_id) !== classId) {
    throw httpError(400, `${subject.name} does not belong to the selected class`);
  }
  assertExamScope(req.user, { subject_id: subjectId, class_id: classId });

  const maxMarks = b.max_marks === undefined || b.max_marks === null || b.max_marks === '' ? 100 : validMaxMarks(b.max_marks);
  if (!maxMarks) throw httpError(400, 'Max marks must be a positive number up to 10000');
  if (b.date && !isValidDateStr(b.date)) throw httpError(400, 'Invalid exam date');

  const id = db.prepare('INSERT INTO exams (term_id, class_id, subject_id, date, max_marks) VALUES (?,?,?,?,?)')
    .run(termId, classId, subjectId, cleanStr(b.date), maxMarks).lastInsertRowid;
  audit(req.user.id, 'create', 'exam', id);
  res.status(201).json({ id });
});

router.delete('/exams/:id', canWrite('exams'), (req, res) => {
  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(req.params.id);
  if (!exam) throw httpError(404, 'Exam not found');
  assertExamScope(req.user, exam);
  db.prepare('DELETE FROM exams WHERE id=?').run(req.params.id);
  audit(req.user.id, 'delete', 'exam', exam.id);
  res.json({ ok: true });
});

// ---------- Marks ----------
router.get('/exams/:id/marks', canRead('exams'), (req, res) => {
  const exam = db.prepare(`SELECT e.*, c.name AS class_name, c.section, s.name AS subject_name, t.name AS term_name
    FROM exams e JOIN classes c ON c.id=e.class_id JOIN subjects s ON s.id=e.subject_id JOIN exam_terms t ON t.id=e.term_id WHERE e.id=?`).get(req.params.id);
  if (!exam) throw httpError(404, 'Exam not found');
  const students = db.prepare(`SELECT st.id, st.name, st.admission_no, m.marks_obtained, m.remarks
    FROM students st LEFT JOIN marks m ON m.exam_id = ? AND m.student_id = st.id
    WHERE st.class_id = ? AND st.status='active' ORDER BY st.name`).all(exam.id, exam.class_id);
  res.json({ exam, students });
});

router.post('/exams/:id/marks', canWrite('exams'), (req, res) => {
  const exam = db.prepare('SELECT * FROM exams WHERE id=?').get(req.params.id);
  if (!exam) throw httpError(404, 'Exam not found');
  assertExamScope(req.user, exam);
  const { records } = req.body || {};
  if (!Array.isArray(records) || records.length > 500) throw httpError(400, 'records must be an array of up to 500 entries');

  const roster = new Map(
    db.prepare("SELECT id, name FROM students WHERE class_id = ? AND status = 'active'").all(exam.class_id)
      .map((s) => [Number(s.id), s.name]),
  );

  // Validate the whole sheet first so invalid entries return 400 instead of being silently dropped.
  const prepared = records.map((r) => {
    const sid = Number(r?.student_id);
    if (!roster.has(sid)) throw httpError(400, `Student ${r?.student_id ?? ''} is not an active student in this exam's class`);
    const raw = r.marks_obtained;
    if (raw === null || raw === undefined || raw === '') return { sid, val: null, remarks: null };
    const val = typeof raw === 'number' ? raw : Number(String(raw).trim());
    if (!Number.isFinite(val) || val < 0 || val > exam.max_marks) {
      throw httpError(400, `Marks for ${roster.get(sid)} must be between 0 and ${exam.max_marks}`);
    }
    return { sid, val, remarks: cleanStr(r.remarks) };
  });

  const upsert = db.prepare(`INSERT INTO marks (exam_id, student_id, marks_obtained, remarks) VALUES (?,?,?,?)
    ON CONFLICT(exam_id, student_id) DO UPDATE SET marks_obtained=excluded.marks_obtained, remarks=excluded.remarks`);
  const remove = db.prepare('DELETE FROM marks WHERE exam_id = ? AND student_id = ?');
  let saved = 0, cleared = 0;
  db.transaction(() => {
    for (const p of prepared) {
      if (p.val === null) {
        cleared += remove.run(exam.id, p.sid).changes;
      } else {
        upsert.run(exam.id, p.sid, p.val, p.remarks);
        saved += 1;
      }
    }
  })();
  audit(req.user.id, 'enter_marks', 'exam', exam.id, { saved, cleared });
  res.json({ ok: true, saved, cleared });
});

// ---------- Results ----------
// Class results grid for a term: /results/class?term_id=&class_id=
router.get('/results/class', canRead('exams'), (req, res) => {
  const { term_id, class_id } = req.query;
  if (!term_id || !class_id) throw httpError(400, 'term_id and class_id are required');
  const exams = db.prepare(`SELECT e.id, e.max_marks, s.name AS subject FROM exams e JOIN subjects s ON s.id=e.subject_id
    WHERE e.term_id=? AND e.class_id=? ORDER BY s.name`).all(term_id, class_id);
  const students = db.prepare("SELECT id, name, admission_no FROM students WHERE class_id=? AND status='active' ORDER BY name").all(class_id);
  const marks = db.prepare(`SELECT m.exam_id, m.student_id, m.marks_obtained FROM marks m JOIN exams e ON e.id=m.exam_id
    WHERE e.term_id=? AND e.class_id=?`).all(term_id, class_id);
  const markMap = {};
  for (const m of marks) markMap[`${m.exam_id}:${m.student_id}`] = m.marks_obtained;
  const grid = students.map((st) => {
    const subjects = exams.map((e) => {
      const val = markMap[`${e.id}:${st.id}`];
      return { exam_id: e.id, subject: e.subject, max: e.max_marks, marks: val ?? null };
    });
    const obtained = subjects.reduce((a, s) => a + (s.marks ?? 0), 0);
    const possible = subjects.reduce((a, s) => a + (s.marks != null ? s.max : 0), 0);
    const pct = possible ? Math.round((obtained / possible) * 1000) / 10 : null;
    return {
      student_id: st.id, name: st.name, admission_no: st.admission_no,
      subjects, obtained, possible, percentage: pct, grade: pct != null ? gradeFor(pct) : null,
    };
  });
  grid.sort((a, b) => (b.percentage ?? -1) - (a.percentage ?? -1) || a.name.localeCompare(b.name));
  // Competition ranking: equal percentages share a rank (1, 1, 3), students without marks unranked.
  let lastPct = null;
  let currentRank = 0;
  grid.forEach((g, i) => {
    if (g.percentage == null) return;
    if (g.percentage !== lastPct) {
      currentRank = i + 1;
      lastPct = g.percentage;
    }
    g.rank = currentRank;
  });
  res.json({ exams, students: grid });
});

// Report card for one student in a term
router.get('/results/student/:id', canReadOwnChild('exams'), (req, res) => {
  assertOwnChild(req.user, req.params.id);
  if (!db.prepare('SELECT 1 FROM students WHERE id = ?').get(req.params.id)) throw httpError(404, 'Student not found');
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
      subject: r.subject,
      max: r.max_marks,
      marks: r.marks_obtained,
      date: r.date,
      grade: r.marks_obtained != null ? gradeFor((r.marks_obtained / r.max_marks) * 100) : null,
    });
  }
  for (const t of Object.values(terms)) {
    const withMarks = t.subjects.filter((s) => s.marks != null);
    const obtained = withMarks.reduce((a, s) => a + s.marks, 0);
    const possible = withMarks.reduce((a, s) => a + s.max, 0);
    t.total = Math.round(obtained * 100) / 100;
    t.max_total = possible;
    t.percentage = possible ? Math.round((obtained / possible) * 1000) / 10 : null;
    t.grade = t.percentage != null ? gradeFor(t.percentage) : null;
  }
  res.json({ terms: Object.values(terms) });
});

module.exports = router;
