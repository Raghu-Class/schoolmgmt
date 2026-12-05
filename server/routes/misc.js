const express = require('express');
const { db } = require('../db');
const { authRequired } = require('../auth');

const router = express.Router();

function today() { return new Date().toISOString().slice(0, 10); }

// ---------- Admin / staff dashboard ----------
router.get('/dashboard', authRequired, (req, res) => {
  const t = today();
  const students = db.prepare("SELECT COUNT(*) c FROM students WHERE status='active'").get().c;
  const staffCount = db.prepare("SELECT COUNT(*) c FROM staff WHERE status='active'").get().c;
  const teachers = db.prepare("SELECT COUNT(*) c FROM staff WHERE status='active' AND staff_type='teaching'").get().c;
  const pendingAdmissions = db.prepare("SELECT COUNT(*) c FROM admissions WHERE status IN ('applied','under_review','interview')").get().c;

  const attToday = db.prepare(`SELECT status, COUNT(*) c FROM attendance_student WHERE date=? GROUP BY status`).all(t);
  const staffAttToday = db.prepare(`SELECT status, COUNT(*) c FROM attendance_staff WHERE date=? GROUP BY status`).all(t);

  const fees = db.prepare(`SELECT
    COALESCE(SUM(CASE WHEN i.status='paid' THEN i.amount ELSE 0 END),0) AS collected_invoices,
    (SELECT COALESCE(SUM(amount),0) FROM fee_payments) AS collected,
    COALESCE(SUM(i.amount - COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0)),0) AS outstanding
    FROM fee_invoices i WHERE i.status != 'paid'`).get();
  const totalCollected = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM fee_payments').get().s;

  const upcomingActivities = db.prepare("SELECT * FROM activities WHERE date >= date('now') AND status != 'cancelled' ORDER BY date LIMIT 5").all();
  const announcements = db.prepare('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 5').all();

  const feeByStatus = db.prepare('SELECT status, COUNT(*) c FROM fee_invoices GROUP BY status').all();
  const classStrength = db.prepare(`SELECT c.name || ' ' || c.section AS cls, COUNT(s.id) c FROM classes c
    LEFT JOIN students s ON s.class_id=c.id AND s.status='active' GROUP BY c.id ORDER BY c.name`).all();
  const weeklyAttendance = db.prepare(`SELECT date,
      ROUND(100.0 * SUM(CASE WHEN status='present' THEN 1 ELSE 0 END) / COUNT(*), 1) AS pct
    FROM attendance_student WHERE date >= date('now', '-14 days') GROUP BY date ORDER BY date`).all();
  const admissionPipeline = db.prepare('SELECT status, COUNT(*) c FROM admissions GROUP BY status').all();

  res.json({
    students, staff: staffCount, teachers, pendingAdmissions,
    attToday, staffAttToday, fees: { ...fees, totalCollected }, feeByStatus,
    upcomingActivities, announcements, classStrength, weeklyAttendance, admissionPipeline,
  });
});

// ---------- Parent portal ----------
router.get('/parent/overview', authRequired, (req, res) => {
  if (req.user.role !== 'parent') return res.status(403).json({ error: 'Parent access only' });
  const children = db.prepare(`SELECT s.id, s.name, s.admission_no, s.gender, s.class_id, c.name AS class_name, c.section,
      st.name AS class_teacher
    FROM students s LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN staff st ON st.id=c.class_teacher_id
    WHERE s.parent_user_id=? AND s.status='active'`).all(req.user.id);

  const out = children.map(ch => {
    const att = db.prepare(`SELECT
      SUM(CASE WHEN status='present' THEN 1 ELSE 0 END) present,
      SUM(CASE WHEN status='absent' THEN 1 ELSE 0 END) absent,
      SUM(CASE WHEN status='late' THEN 1 ELSE 0 END) late,
      COUNT(*) total FROM attendance_student WHERE student_id=?`).get(ch.id);
    const attPct = att.total ? Math.round((att.present + att.late * 0.5) / att.total * 1000) / 10 : null;

    const marks = db.prepare(`SELECT m.marks_obtained, e.max_marks FROM marks m JOIN exams e ON e.id=m.exam_id WHERE m.student_id=?`).all(ch.id);
    const obtained = marks.reduce((a, m) => a + m.marks_obtained, 0);
    const possible = marks.reduce((a, m) => a + m.max_marks, 0);
    const acadPct = possible ? Math.round(obtained / possible * 1000) / 10 : null;

    const feesDue = db.prepare(`SELECT COALESCE(SUM(i.amount - COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0)),0) due
      FROM fee_invoices i WHERE i.student_id=? AND i.status != 'paid'`).get(ch.id).due;

    const route = db.prepare(`SELECT r.name AS route_name, r.vehicle_no, r.driver_name, r.driver_phone
      FROM students s JOIN routes r ON r.id=s.route_id WHERE s.id=?`).get(ch.id);

    return { ...ch, attendance_pct: attPct, academics_pct: acadPct, fees_due: feesDue, transport: route || null };
  });
  const announcements = db.prepare("SELECT * FROM announcements WHERE audience IN ('all','parents') ORDER BY created_at DESC LIMIT 5").all();
  res.json({ children: out, announcements });
});

// Detailed child view: attendance history, results, fees
router.get('/parent/child/:id', authRequired, (req, res) => {
  if (req.user.role !== 'parent') return res.status(403).json({ error: 'Parent access only' });
  const own = db.prepare('SELECT 1 FROM students WHERE id=? AND parent_user_id=?').get(req.params.id, req.user.id);
  if (!own) return res.status(403).json({ error: 'Access denied' });
  const student = db.prepare(`SELECT s.*, c.name AS class_name, c.section FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.id=?`).get(req.params.id);
  const attendance = db.prepare('SELECT date, status FROM attendance_student WHERE student_id=? ORDER BY date DESC LIMIT 60').all(req.params.id);
  const fees = db.prepare(`SELECT i.*, COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0) paid_amount
    FROM fee_invoices i WHERE i.student_id=? ORDER BY i.created_at DESC`).all(req.params.id);
  const activities = db.prepare(`SELECT a.title, a.type, a.date, a.venue, p.role, p.result FROM activity_participants p
    JOIN activities a ON a.id=p.activity_id WHERE p.student_id=? ORDER BY a.date DESC`).all(req.params.id);
  res.json({ student, attendance, fees, activities });
});

// ---------- Announcements ----------
router.get('/announcements', authRequired, (req, res) => {
  const aud = req.user.role === 'parent' ? "('all','parents')" : req.user.role === 'teacher' ? "('all','teachers')" : req.user.role === 'staff' ? "('all','staff')" : "('all','parents','teachers','staff')";
  res.json(db.prepare(`SELECT a.*, u.name AS created_by_name FROM announcements a LEFT JOIN users u ON u.id=a.created_by
    WHERE audience IN ${aud} ORDER BY created_at DESC LIMIT 50`).all());
});
router.post('/announcements', authRequired, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  const { title, body, audience = 'all' } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Title is required' });
  const id = db.prepare('INSERT INTO announcements (title, body, audience, created_by) VALUES (?,?,?,?)')
    .run(title, body || null, audience, req.user.id).lastInsertRowid;
  res.status(201).json({ id });
});
router.delete('/announcements/:id', authRequired, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  db.prepare('DELETE FROM announcements WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
