const express = require('express');
const { db, audit } = require('../db');
const { authRequired, canWrite } = require('../auth');

const router = express.Router();

// ---------- Fee structures ----------
router.get('/structures', authRequired, (req, res) => {
  res.json(db.prepare(`SELECT f.*, c.name AS class_name, c.section FROM fee_structures f
    LEFT JOIN classes c ON c.id=f.class_id ORDER BY c.name, f.name`).all());
});
router.post('/structures', authRequired, canWrite('fees'), (req, res) => {
  const { name, class_id, amount, frequency = 'term' } = req.body || {};
  if (!name || !amount) return res.status(400).json({ error: 'Name and amount are required' });
  const id = db.prepare('INSERT INTO fee_structures (name, class_id, amount, frequency) VALUES (?,?,?,?)')
    .run(name, class_id || null, amount, frequency).lastInsertRowid;
  audit(req.user.id, 'create', 'fee_structure', id, { name, amount });
  res.status(201).json({ id });
});
router.delete('/structures/:id', authRequired, canWrite('fees'), (req, res) => {
  db.prepare('DELETE FROM fee_structures WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- Invoices ----------
router.get('/invoices', authRequired, (req, res) => {
  const { status, class_id, student_id } = req.query;
  let sql = `SELECT i.*, s.name AS student_name, s.admission_no, c.name AS class_name, c.section,
    COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0) AS paid_amount
    FROM fee_invoices i JOIN students s ON s.id=i.student_id LEFT JOIN classes c ON c.id=s.class_id`;
  const where = [], params = [];
  if (status) { where.push('i.status=?'); params.push(status); }
  if (class_id) { where.push('s.class_id=?'); params.push(class_id); }
  if (student_id) { where.push('i.student_id=?'); params.push(student_id); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY i.created_at DESC LIMIT 500';
  res.json(db.prepare(sql).all(...params));
});

// Generate invoices for a whole class from a fee structure
router.post('/invoices/generate', authRequired, canWrite('fees'), (req, res) => {
  const { fee_structure_id, term, due_date } = req.body || {};
  const fs_ = db.prepare('SELECT * FROM fee_structures WHERE id=?').get(fee_structure_id);
  if (!fs_) return res.status(404).json({ error: 'Fee structure not found' });
  const students = db.prepare("SELECT id FROM students WHERE class_id=? AND status='active'").all(fs_.class_id);
  const insert = db.prepare('INSERT INTO fee_invoices (student_id, title, term, amount, due_date) VALUES (?,?,?,?,?)');
  const title = `${fs_.name}${term ? ' - ' + term : ''}`;
  db.transaction(() => {
    for (const s of students) insert.run(s.id, title, term || null, fs_.amount, due_date || null);
  })();
  audit(req.user.id, 'generate_invoices', 'fee_structure', fee_structure_id, { count: students.length });
  res.status(201).json({ created: students.length });
});

router.post('/invoices', authRequired, canWrite('fees'), (req, res) => {
  const { student_id, title, term, amount, due_date } = req.body || {};
  if (!student_id || !title || !amount) return res.status(400).json({ error: 'Student, title and amount are required' });
  const id = db.prepare('INSERT INTO fee_invoices (student_id, title, term, amount, due_date) VALUES (?,?,?,?,?)')
    .run(student_id, title, term || null, amount, due_date || null).lastInsertRowid;
  res.status(201).json({ id });
});

// ---------- Payments ----------
router.post('/invoices/:id/pay', authRequired, canWrite('fees'), (req, res) => {
  const inv = db.prepare('SELECT * FROM fee_invoices WHERE id=?').get(req.params.id);
  if (!inv) return res.status(404).json({ error: 'Invoice not found' });
  const { amount, method = 'cash' } = req.body || {};
  const amt = Number(amount);
  if (!amt || amt <= 0) return res.status(400).json({ error: 'Valid amount required' });
  const result = db.transaction(() => {
    const receipt_no = `RCP${Date.now().toString().slice(-8)}`;
    const pid = db.prepare('INSERT INTO fee_payments (invoice_id, amount, method, receipt_no, received_by) VALUES (?,?,?,?,?)')
      .run(inv.id, amt, method, receipt_no, req.user.id).lastInsertRowid;
    const paid = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM fee_payments WHERE invoice_id=?').get(inv.id).s;
    const status = paid >= inv.amount ? 'paid' : 'partial';
    db.prepare('UPDATE fee_invoices SET status=? WHERE id=?').run(status, inv.id);
    return { payment_id: pid, receipt_no, new_status: status, total_paid: paid };
  })();
  audit(req.user.id, 'payment', 'fee_invoice', inv.id, { amount: amt, method });
  res.status(201).json(result);
});

router.get('/invoices/:id/payments', authRequired, (req, res) => {
  res.json(db.prepare('SELECT p.*, u.name AS received_by_name FROM fee_payments p LEFT JOIN users u ON u.id=p.received_by WHERE p.invoice_id=? ORDER BY p.paid_at DESC').all(req.params.id));
});

// Collection summary for dashboard
router.get('/summary', authRequired, (req, res) => {
  const totals = db.prepare(`SELECT
    COALESCE(SUM(amount),0) AS billed,
    COALESCE(SUM(CASE WHEN status='paid' THEN amount END),0) AS settled_amount
    FROM fee_invoices`).get();
  const collected = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM fee_payments').get().s;
  const outstanding = db.prepare(`SELECT COALESCE(SUM(i.amount - COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0)),0) s
    FROM fee_invoices i WHERE i.status != 'paid'`).get().s;
  const byStatus = db.prepare('SELECT status, COUNT(*) c, COALESCE(SUM(amount),0) amount FROM fee_invoices GROUP BY status').all();
  const recent = db.prepare(`SELECT p.*, s.name AS student_name FROM fee_payments p JOIN fee_invoices i ON i.id=p.invoice_id
    JOIN students s ON s.id=i.student_id ORDER BY p.paid_at DESC LIMIT 8`).all();
  res.json({ ...totals, collected, outstanding, byStatus, recent });
});

module.exports = router;
