const express = require('express');
const { db, audit } = require('../db');
const { canRead, canWrite, canReadOwnChild, assertClassScope, assertOwnChild } = require('../auth');
const { httpError, todayStr, isValidDateStr, isValidMonthStr } = require('../util');

const router = express.Router();
const STATUSES = ['present', 'absent', 'late', 'leave'];

function assertSheetDate(date) {
  if (!isValidDateStr(date)) throw httpError(400, 'Date must be a valid YYYY-MM-DD value');
  if (date > todayStr()) throw httpError(400, 'Attendance cannot be marked for a future date');
}

// GET student attendance sheet: /attendance/students?class_id=1&date=2025-11-17
router.get('/students', canRead('attendance'), (req, res) => {
  const { class_id, date = todayStr() } = req.query;
  if (!class_id) throw httpError(400, 'class_id is required');
  if (!isValidDateStr(date)) throw httpError(400, 'Invalid date');
  const students = db.prepare(`SELECT s.id, s.name, s.admission_no, a.status, a.remarks
    FROM students s LEFT JOIN attendance_student a ON a.student_id = s.id AND a.date = ?
    WHERE s.class_id = ? AND s.status='active' ORDER BY s.name`).all(date, class_id);
  res.json({ date, class_id: Number(class_id), students });
});

// Bulk mark student attendance. Body: { class_id, date, records: [{student_id, status, remarks}] }
router.post('/students', canWrite('attendance'), (req, res) => {
  const { class_id, date = todayStr(), records } = req.body || {};
  if (!class_id || !Array.isArray(records)) throw httpError(400, 'class_id and records are required');
  if (records.length === 0 || records.length > 500) throw httpError(400, 'records must contain between 1 and 500 entries');
  assertSheetDate(date);
  if (!db.prepare('SELECT 1 FROM classes WHERE id = ?').get(class_id)) throw httpError(404, 'Class not found');
  assertClassScope(req.user, class_id);

  const roster = new Map(
    db.prepare("SELECT id, name FROM students WHERE class_id = ? AND status = 'active'").all(class_id)
      .map((s) => [Number(s.id), s.name]),
  );
  // Validate the entire batch before writing anything: no partial/silent drops.
  for (const r of records) {
    const sid = Number(r?.student_id);
    if (!roster.has(sid)) {
      throw httpError(400, `Student ${r?.student_id ?? ''} is not an active student in the selected class`);
    }
    if (!STATUSES.includes(r?.status)) {
      throw httpError(400, `Invalid attendance status for ${roster.get(sid)}`);
    }
  }

  const upsert = db.prepare(`INSERT INTO attendance_student (student_id, class_id, date, status, remarks, marked_by)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(student_id, date) DO UPDATE SET status=excluded.status, remarks=excluded.remarks, marked_by=excluded.marked_by`);
  db.transaction(() => {
    for (const r of records) {
      upsert.run(Number(r.student_id), class_id, date, r.status, r.remarks ? String(r.remarks) : null, req.user.id);
    }
  })();
  audit(req.user.id, 'mark_attendance', 'attendance_student', null, { class_id, date, count: records.length });
  res.json({ ok: true, marked: records.length });
});

// Staff attendance (HR data): admin only.
router.get('/staff', canRead('attendance_staff'), (req, res) => {
  const { date = todayStr(), type } = req.query;
  if (!isValidDateStr(date)) throw httpError(400, 'Invalid date');
  let sql = `SELECT s.id, s.name, s.emp_no, s.designation, s.staff_type, a.status, a.remarks
    FROM staff s LEFT JOIN attendance_staff a ON a.staff_id = s.id AND a.date = ?`;
  const params = [date];
  sql += " WHERE s.status='active'";
  if (type) { sql += ' AND s.staff_type = ?'; params.push(type); }
  sql += ' ORDER BY s.staff_type, s.name';
  res.json({ date, staff: db.prepare(sql).all(...params) });
});

router.post('/staff', canWrite('attendance_staff'), (req, res) => {
  const { date = todayStr(), records } = req.body || {};
  if (!Array.isArray(records) || records.length > 1000) throw httpError(400, 'records array is required');
  assertSheetDate(date);
  const activeStaff = new Set(db.prepare("SELECT id FROM staff WHERE status = 'active'").all().map((s) => Number(s.id)));
  for (const r of records) {
    if (!activeStaff.has(Number(r?.staff_id))) throw httpError(400, `Staff member ${r?.staff_id ?? ''} is not active`);
    if (!STATUSES.includes(r?.status)) throw httpError(400, 'Invalid attendance status');
  }

  const upsert = db.prepare(`INSERT INTO attendance_staff (staff_id, date, status, remarks, marked_by)
    VALUES (?,?,?,?,?)
    ON CONFLICT(staff_id, date) DO UPDATE SET status=excluded.status, remarks=excluded.remarks, marked_by=excluded.marked_by`);
  db.transaction(() => {
    for (const r of records) {
      upsert.run(Number(r.staff_id), date, r.status, r.remarks ? String(r.remarks) : null, req.user.id);
    }
  })();
  audit(req.user.id, 'mark_attendance', 'attendance_staff', null, { date, count: records.length });
  res.json({ ok: true, marked: records.length });
});

// Summary for a class over a month: /attendance/report?class_id=1&month=2025-11
router.get('/report', canRead('attendance'), (req, res) => {
  const { class_id, month } = req.query;
  if (!class_id || !isValidMonthStr(month)) throw httpError(400, 'class_id and a valid month (YYYY-MM) are required');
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
router.get('/student/:id', canReadOwnChild('attendance'), (req, res) => {
  assertOwnChild(req.user, req.params.id);
  if (!db.prepare('SELECT 1 FROM students WHERE id = ?').get(req.params.id)) throw httpError(404, 'Student not found');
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
