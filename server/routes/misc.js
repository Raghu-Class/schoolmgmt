const express = require('express');
const { db, syncOverdueInvoices, audit } = require('../db');
const { canRead, canWrite, assertOwnChild } = require('../auth');
const { httpError, cleanStr, fromMinor, todayStr } = require('../util');

const router = express.Router();
const AUDIENCES = ['all', 'parents', 'teachers', 'staff'];

function audienceSqlFor(role) {
  if (role === 'parent') return "('all','parents')";
  if (role === 'teacher') return "('all','teachers')";
  if (role === 'staff') return "('all','staff')";
  return "('all','parents','teachers','staff')";
}

// ---------- Role-filtered dashboard ----------
router.get('/dashboard', canRead('dashboard'), (req, res) => {
  const t = todayStr();
  const role = req.user.role;
  const students = db.prepare("SELECT COUNT(*) c FROM students WHERE status='active'").get().c;
  const teachers = db.prepare("SELECT COUNT(*) c FROM staff WHERE status='active' AND staff_type='teaching'").get().c;
  const attToday = db.prepare('SELECT status, COUNT(*) c FROM attendance_student WHERE date=? GROUP BY status').all(t);
  const upcomingActivities = db.prepare("SELECT * FROM activities WHERE date >= ? AND status != 'cancelled' ORDER BY date LIMIT 5").all(t);
  const announcements = db.prepare(`SELECT * FROM announcements WHERE audience IN ${audienceSqlFor(role)} ORDER BY created_at DESC, id DESC LIMIT 5`).all();
  const classStrength = db.prepare(`SELECT c.name || ' ' || c.section AS cls, COUNT(s.id) c FROM classes c
    LEFT JOIN students s ON s.class_id=c.id AND s.status='active' GROUP BY c.id ORDER BY c.name`).all();
  // Same attendance rule everywhere: late counts as 0.5, leave/absent count in the denominator.
  const weeklyAttendance = db.prepare(`SELECT date,
      ROUND(100.0 * (SUM(CASE WHEN status='present' THEN 1.0 WHEN status='late' THEN 0.5 ELSE 0 END)) / COUNT(*), 1) AS pct
    FROM attendance_student WHERE date >= date(?, '-14 days') GROUP BY date ORDER BY date`).all(t);

  const payload = {
    role,
    students,
    teachers,
    attToday,
    upcomingActivities,
    announcements,
    classStrength,
    weeklyAttendance,
  };

  if (role === 'admin') {
    payload.staff = db.prepare("SELECT COUNT(*) c FROM staff WHERE status='active'").get().c;
    payload.staffAttToday = db.prepare('SELECT status, COUNT(*) c FROM attendance_staff WHERE date=? GROUP BY status').all(t);
  }

  // Financials and admissions pipeline are restricted to admin + office staff.
  if (role === 'admin' || role === 'staff') {
    syncOverdueInvoices();
    const feeTotals = db.prepare(`SELECT
      COALESCE(SUM(MAX(0, i.amount - COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0))),0) AS outstanding_minor
      FROM fee_invoices i`).get();
    const totalCollectedMinor = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM fee_payments').get().s;
    payload.fees = {
      totalCollected: fromMinor(totalCollectedMinor),
      outstanding: fromMinor(feeTotals.outstanding_minor),
    };
    payload.feeByStatus = db.prepare('SELECT status, COUNT(*) c FROM fee_invoices GROUP BY status').all();
    payload.pendingAdmissions = db.prepare("SELECT COUNT(*) c FROM admissions WHERE status IN ('applied','under_review','interview')").get().c;
    payload.admissionPipeline = db.prepare('SELECT status, COUNT(*) c FROM admissions GROUP BY status').all();
  }

  res.json(payload);
});

// ---------- Parent portal ----------
router.get('/parent/overview', (req, res) => {
  if (req.user.role !== 'parent') throw httpError(403, 'Parent access only');
  const children = db.prepare(`SELECT s.id, s.name, s.admission_no, s.gender, s.class_id, c.name AS class_name, c.section,
      st.name AS class_teacher
    FROM students s LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN staff st ON st.id=c.class_teacher_id
    WHERE s.parent_user_id=? AND s.status='active'`).all(req.user.id);

  syncOverdueInvoices();
  const out = children.map((ch) => {
    const att = db.prepare(`SELECT
      SUM(CASE WHEN status='present' THEN 1 ELSE 0 END) present,
      SUM(CASE WHEN status='absent' THEN 1 ELSE 0 END) absent,
      SUM(CASE WHEN status='late' THEN 1 ELSE 0 END) late,
      COUNT(*) total FROM attendance_student WHERE student_id=?`).get(ch.id);
    const attPct = att.total ? Math.round((att.present + att.late * 0.5) / att.total * 1000) / 10 : null;

    const marks = db.prepare(`SELECT m.marks_obtained, e.max_marks FROM marks m JOIN exams e ON e.id=m.exam_id
      WHERE m.student_id=? AND m.marks_obtained IS NOT NULL`).all(ch.id);
    const obtained = marks.reduce((a, m) => a + m.marks_obtained, 0);
    const possible = marks.reduce((a, m) => a + m.max_marks, 0);
    const acadPct = possible ? Math.round(obtained / possible * 1000) / 10 : null;

    const feesDueMinor = db.prepare(`SELECT COALESCE(SUM(MAX(0, i.amount - COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0))),0) due
      FROM fee_invoices i WHERE i.student_id=?`).get(ch.id).due;

    const route = db.prepare(`SELECT r.name AS route_name, r.vehicle_no, r.driver_name, r.driver_phone
      FROM students s JOIN routes r ON r.id=s.route_id WHERE s.id=?`).get(ch.id);

    return {
      ...ch,
      attendance_pct: attPct,
      academics_pct: acadPct,
      fees_due: fromMinor(feesDueMinor),
      transport: route || null,
    };
  });
  const announcements = db.prepare("SELECT * FROM announcements WHERE audience IN ('all','parents') ORDER BY created_at DESC, id DESC LIMIT 5").all();
  res.json({ children: out, announcements });
});

// Detailed child view: attendance history, results, fees
router.get('/parent/child/:id', (req, res) => {
  if (req.user.role !== 'parent') throw httpError(403, 'Parent access only');
  assertOwnChild(req.user, req.params.id);
  const student = db.prepare(`SELECT s.*, c.name AS class_name, c.section FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?`).get(req.params.id);
  if (!student) throw httpError(404, 'Student not found');
  syncOverdueInvoices();
  const attendance = db.prepare('SELECT date, status FROM attendance_student WHERE student_id=? ORDER BY date DESC LIMIT 120').all(req.params.id);
  const fees = db.prepare(`SELECT i.*, COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0) paid_amount
    FROM fee_invoices i WHERE i.student_id=? ORDER BY i.created_at DESC, i.id DESC`).all(req.params.id)
    .map((f) => ({ ...f, amount: fromMinor(f.amount), paid_amount: fromMinor(f.paid_amount) }));
  const activities = db.prepare(`SELECT a.title, a.type, a.date, a.venue, p.role, p.result FROM activity_participants p
    JOIN activities a ON a.id=p.activity_id WHERE p.student_id=? ORDER BY a.date DESC`).all(req.params.id);
  res.json({ student, attendance, fees, activities });
});

// ---------- Announcements ----------
router.get('/announcements', (req, res) => {
  res.json(db.prepare(`SELECT a.*, u.name AS created_by_name FROM announcements a LEFT JOIN users u ON u.id=a.created_by
    WHERE audience IN ${audienceSqlFor(req.user.role)} ORDER BY created_at DESC, a.id DESC LIMIT 50`).all());
});

router.post('/announcements', canWrite('announcements'), (req, res) => {
  const { audience = 'all' } = req.body || {};
  const title = cleanStr(req.body?.title);
  if (!title) throw httpError(400, 'Title is required');
  if (!AUDIENCES.includes(audience)) throw httpError(400, 'Invalid audience');
  const id = db.prepare('INSERT INTO announcements (title, body, audience, created_by) VALUES (?,?,?,?)')
    .run(title, cleanStr(req.body?.body), audience, req.user.id).lastInsertRowid;
  audit(req.user.id, 'create', 'announcement', id, { title, audience });
  res.status(201).json({ id });
});

router.delete('/announcements/:id', canWrite('announcements'), (req, res) => {
  const existing = db.prepare('SELECT id FROM announcements WHERE id=?').get(req.params.id);
  if (!existing) throw httpError(404, 'Announcement not found');
  db.prepare('DELETE FROM announcements WHERE id=?').run(req.params.id);
  audit(req.user.id, 'delete', 'announcement', existing.id);
  res.json({ ok: true });
});

module.exports = router;
