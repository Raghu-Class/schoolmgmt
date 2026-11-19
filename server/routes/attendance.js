const express = require('express');
const { db, audit } = require('../db');
const { authRequired, canWrite } = require('../auth');

const router = express.Router();

function today() { return new Date().toISOString().slice(0, 10); }

// GET student attendance sheet: /attendance/students?class_id=1&date=2025-11-17
router.get('/students', authRequired, (req, res) => {
  const { class_id, date = today() } = req.query;
  if (!class_id) return res.status(400).json({ error: 'class_id is required' });
  const students = db.prepare(`SELECT s.id, s.name, s.admission_no, a.status, a.remarks
    FROM students s LEFT JOIN attendance_student a ON a.student_id = s.id AND a.date = ?
    WHERE s.class_id = ? AND s.status='active' ORDER BY s.name`).all(date, class_id);
  res.json({ date, class_id: Number(class_id), students });
});

// Bulk mark student attendance. Body: { class_id, date, records: [{student_id, status, remarks}] }
router.post('/students', authRequired, canWrite('attendance'), (req, res) => {
  const { class_id, date = today(), records } = req.body || {};
  if (!class_id || !Array.isArray(records)) return res.status(400).json({ error: 'class_id and records are required' });
  const upsert = db.prepare(`INSERT INTO attendance_student (student_id, class_id, date, status, remarks, marked_by)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(student_id, date) DO UPDATE SET status=excluded.status, remarks=excluded.remarks, marked_by=excluded.marked_by`);
  const run = db.transaction(() => {
    for (const r of records) {
      if (!['present', 'absent', 'late', 'leave'].includes(r.status)) continue;
      upsert.run(r.student_id, class_id, date, r.status, r.remarks || null, req.user.id);
    }
  });
  run();
  audit(req.user.id, 'mark_attendance', 'attendance_student', null, { class_id, date, count: records.length });
  res.json({ ok: true, marked: records.length });
});

// Staff attendance sheet: /attendance/staff?date=...
router.get('/staff', authRequired, (req, res) => {
  const { date = today(), type } = req.query;
  let sql = `SELECT s.id, s.name, s.emp_no, s.designation, s.staff_type, a.status, a.remarks
    FROM staff s LEFT JOIN attendance_staff a ON a.staff_id = s.id AND a.date = ?`;
  const params = [date];
  sql += " WHERE s.status='active'";
  if (type) { sql += ' AND s.staff_type = ?'; params.push(type); }
  sql += ' ORDER BY s.staff_type, s.name';
  res.json({ date, staff: db.prepare(sql).all(...params) });
});

router.post('/staff', authRequired, canWrite('attendance_staff'), (req, res) => {
  const { date = today(), records } = req.body || {};
  if (!Array.isArray(records)) return res.status(400).json({ error: 'records array is required' });
  const upsert = db.prepare(`INSERT INTO attendance_staff (staff_id, date, status, remarks, marked_by)
    VALUES (?,?,?,?,?)
    ON CONFLICT(staff_id, date) DO UPDATE SET status=excluded.status, remarks=excluded.remarks, marked_by=excluded.marked_by`);
  db.transaction(() => {
    for (const r of records) {
      if (!['present', 'absent', 'late', 'leave'].includes(r.status)) continue;
      upsert.run(r.staff_id, date, r.status, r.remarks || null, req.user.id);
    }
  })();
  audit(req.user.id, 'mark_attendance', 'attendance_staff', null, { date, count: records.length });
  res.json({ ok: true });
});

// Summary for a class over a month: /attendance/report?class_id=1&month=2025-11
router.get('/report', authRequired, (req, res) => {
  const { class_id, month } = req.query;
  if (!class_id || !month) return res.status(400).json({ error: 'class_id and month (YYYY-MM) are required' });
  const rows = db.prepare(`
    SELECT s.id, s.name, s.admission_no,
      SUM(CASE WHEN a.status='present' THEN 1 ELSE 0 END) present,
      SUM(CASE WHEN a.status='absent' THEN 1 ELSE 0 END) absent,
      SUM(CASE WHEN a.status='late' THEN 1 ELSE 0 END) late,
      SUM(CASE WHEN a.status='leave' THEN 1 ELSE 0 END) leave,
      COUNT(a.id) total_marked
    FROM students s LEFT JOIN attendance_student a ON a.student_id = s.id AND strftime('%Y-%m', a.date) = ?
    WHERE s.class_id = ? AND s.status='active' GROUP BY s.id ORDER BY s.name`).all(month, class_id);
  res.json(rows);
});

// Individual student attendance history (used by parent portal / student profile)
router.get('/student/:id', authRequired, (req, res) => {
  if (req.user.role === 'parent') {
    const own = db.prepare('SELECT 1 FROM students WHERE id=? AND parent_user_id=?').get(req.params.id, req.user.id);
    if (!own) return res.status(403).json({ error: 'Access denied' });
  }
  const rows = db.prepare('SELECT date, status, remarks FROM attendance_student WHERE student_id=? ORDER BY date DESC LIMIT 90').all(req.params.id);
  const summary = db.prepare(`SELECT
    SUM(CASE WHEN status='present' THEN 1 ELSE 0 END) present,
    SUM(CASE WHEN status='absent' THEN 1 ELSE 0 END) absent,
    SUM(CASE WHEN status='late' THEN 1 ELSE 0 END) late,
    SUM(CASE WHEN status='leave' THEN 1 ELSE 0 END) leave,
    COUNT(*) total FROM attendance_student WHERE student_id=?`).get(req.params.id);
  res.json({ history: rows, summary });
});

module.exports = router;
