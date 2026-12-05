const express = require('express');
const { db, audit, nextReceiptNo, syncOverdueInvoices } = require('../db');
const { canRead, canWrite } = require('../auth');
const { httpError, cleanStr, toMinor, fromMinor, isValidDateStr, todayStr, positiveInt } = require('../util');

const router = express.Router();
const FREQUENCIES = ['one_time', 'monthly', 'term', 'annual'];
const PAYMENT_METHODS = ['cash', 'card', 'upi', 'bank_transfer', 'cheque', 'online'];
const INVOICE_STATUSES = ['pending', 'partial', 'paid', 'overdue'];

const serStructure = (r) => ({ ...r, amount: fromMinor(r.amount) });
const serInvoice = (r) => ({ ...r, amount: fromMinor(r.amount), paid_amount: fromMinor(r.paid_amount) });
const serPayment = (r) => ({ ...r, amount: fromMinor(r.amount) });

// ---------- Fee structures ----------
router.get('/structures', canRead('fees'), (req, res) => {
  const rows = db.prepare(`SELECT f.*, c.name AS class_name, c.section FROM fee_structures f
    LEFT JOIN classes c ON c.id=f.class_id ORDER BY c.name, f.name`).all();
  res.json(rows.map(serStructure));
});

router.post('/structures', canWrite('fees'), (req, res) => {
  const b = req.body || {};
  const name = cleanStr(b.name);
  const amountMinor = toMinor(b.amount);
  const frequency = b.frequency || 'term';
  if (!name) throw httpError(400, 'Fee head name is required');
  if (!amountMinor || amountMinor <= 0) throw httpError(400, 'Amount must be a positive number with at most 2 decimal places');
  if (!FREQUENCIES.includes(frequency)) throw httpError(400, 'Invalid fee frequency');
  const classId = b.class_id || null;
  if (classId && !db.prepare('SELECT 1 FROM classes WHERE id = ?').get(classId)) throw httpError(400, 'Selected class does not exist');

  const id = db.prepare('INSERT INTO fee_structures (name, class_id, amount, frequency) VALUES (?,?,?,?)')
    .run(name, classId, amountMinor, frequency).lastInsertRowid;
  audit(req.user.id, 'create', 'fee_structure', id, { name, amount: fromMinor(amountMinor) });
  res.status(201).json({ id });
});

router.delete('/structures/:id', canWrite('fees'), (req, res) => {
  const existing = db.prepare('SELECT id FROM fee_structures WHERE id=?').get(req.params.id);
  if (!existing) throw httpError(404, 'Fee structure not found');
  db.prepare('DELETE FROM fee_structures WHERE id=?').run(req.params.id);
  audit(req.user.id, 'delete', 'fee_structure', existing.id);
  res.json({ ok: true });
});

// ---------- Invoices ----------
router.get('/invoices', canRead('fees'), (req, res) => {
  syncOverdueInvoices();
  const { status, class_id, student_id } = req.query;
  const limit = req.query.limit === undefined ? 100 : positiveInt(req.query.limit, { min: 1, max: 500 });
  const offset = req.query.offset === undefined ? 0 : positiveInt(req.query.offset, { min: 0, max: 10_000_000 });
  if (limit === null || offset === null) throw httpError(400, 'Invalid pagination parameters');
  if (status && !INVOICE_STATUSES.includes(status)) throw httpError(400, 'Invalid invoice status');

  const fromSql = `FROM fee_invoices i JOIN students s ON s.id=i.student_id LEFT JOIN classes c ON c.id=s.class_id`;
  const where = [], params = [];
  if (status) { where.push('i.status=?'); params.push(status); }
  if (class_id) { where.push('s.class_id=?'); params.push(class_id); }
  if (student_id) { where.push('i.student_id=?'); params.push(student_id); }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';

  const total = db.prepare(`SELECT COUNT(*) c ${fromSql}${whereSql}`).get(...params).c;
  const rows = db.prepare(`SELECT i.*, s.name AS student_name, s.admission_no, c.name AS class_name, c.section,
    COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0) AS paid_amount
    ${fromSql}${whereSql} ORDER BY i.created_at DESC, i.id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
  res.json({ rows: rows.map(serInvoice), total, limit, offset });
});

// Generate invoices for a class (or all classes when structure has no class) — idempotent.
router.post('/invoices/generate', canWrite('fees'), (req, res) => {
  const { fee_structure_id, due_date } = req.body || {};
  const term = cleanStr(req.body?.term);
  const fs_ = db.prepare('SELECT * FROM fee_structures WHERE id=?').get(fee_structure_id);
  if (!fs_) throw httpError(404, 'Fee structure not found');
  if (due_date && !isValidDateStr(due_date)) throw httpError(400, 'Invalid due date');

  const students = fs_.class_id
    ? db.prepare("SELECT id FROM students WHERE class_id=? AND status='active'").all(fs_.class_id)
    : db.prepare("SELECT id FROM students WHERE status='active'").all();
  const title = `${fs_.name}${term ? ' - ' + term : ''}`;
  const initialStatus = due_date && due_date < todayStr() ? 'overdue' : 'pending';
  // uq_invoice_structure_term enforces one invoice per (student, structure, term).
  const insert = db.prepare(`INSERT INTO fee_invoices (student_id, fee_structure_id, title, term, amount, due_date, status)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`);
  let created = 0;
  db.transaction(() => {
    for (const s of students) {
      created += insert.run(s.id, fs_.id, title, term, fs_.amount, due_date || null, initialStatus).changes;
    }
  })();
  const skipped = students.length - created;
  audit(req.user.id, 'generate_invoices', 'fee_structure', fee_structure_id, { created, skipped, term });
  res.status(201).json({ created, skipped });
});

router.post('/invoices', canWrite('fees'), (req, res) => {
  const b = req.body || {};
  const title = cleanStr(b.title);
  const amountMinor = toMinor(b.amount);
  if (!b.student_id || !title) throw httpError(400, 'Student and title are required');
  if (!amountMinor || amountMinor <= 0) throw httpError(400, 'Amount must be a positive number with at most 2 decimal places');
  if (!db.prepare('SELECT 1 FROM students WHERE id = ?').get(b.student_id)) throw httpError(400, 'Student does not exist');
  if (b.due_date && !isValidDateStr(b.due_date)) throw httpError(400, 'Invalid due date');
  const status = b.due_date && b.due_date < todayStr() ? 'overdue' : 'pending';
  const id = db.prepare('INSERT INTO fee_invoices (student_id, title, term, amount, due_date, status) VALUES (?,?,?,?,?,?)')
    .run(b.student_id, title, cleanStr(b.term), amountMinor, cleanStr(b.due_date), status).lastInsertRowid;
  audit(req.user.id, 'create', 'fee_invoice', id, { title, amount: fromMinor(amountMinor) });
  res.status(201).json({ id });
});

// ---------- Payments ----------
router.post('/invoices/:id/pay', canWrite('fees'), (req, res) => {
  const { method = 'cash' } = req.body || {};
  const amtMinor = toMinor(req.body?.amount);
  if (!amtMinor || amtMinor <= 0) throw httpError(400, 'Payment amount must be a positive number with at most 2 decimal places');
  if (!PAYMENT_METHODS.includes(method)) throw httpError(400, 'Invalid payment method');

  const result = db.transaction(() => {
    const inv = db.prepare('SELECT * FROM fee_invoices WHERE id=?').get(req.params.id);
    if (!inv) throw httpError(404, 'Invoice not found');
    // Read paid total inside the same write transaction so concurrent requests cannot overpay.
    const paidMinor = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM fee_payments WHERE invoice_id=?').get(inv.id).s;
    const remainingMinor = inv.amount - paidMinor;
    if (remainingMinor <= 0) throw httpError(409, 'This invoice is already fully paid');
    if (amtMinor > remainingMinor) {
      throw httpError(400, `Overpayment is not allowed. Remaining balance is ${fromMinor(remainingMinor)}.`);
    }

    const receipt_no = nextReceiptNo();
    const pid = db.prepare('INSERT INTO fee_payments (invoice_id, amount, method, receipt_no, received_by) VALUES (?,?,?,?,?)')
      .run(inv.id, amtMinor, method, receipt_no, req.user.id).lastInsertRowid;
    const newPaidMinor = paidMinor + amtMinor;
    const status = newPaidMinor >= inv.amount
      ? 'paid'
      : (inv.due_date && inv.due_date < todayStr() ? 'overdue' : 'partial');
    db.prepare('UPDATE fee_invoices SET status=? WHERE id=?').run(status, inv.id);
    return {
      payment_id: pid,
      receipt_no,
      new_status: status,
      total_paid: fromMinor(newPaidMinor),
      balance: fromMinor(inv.amount - newPaidMinor),
    };
  })();
  audit(req.user.id, 'payment', 'fee_invoice', Number(req.params.id), { amount: fromMinor(amtMinor), method, receipt_no: result.receipt_no });
  res.status(201).json(result);
});

router.get('/invoices/:id/payments', canRead('fees'), (req, res) => {
  if (!db.prepare('SELECT 1 FROM fee_invoices WHERE id = ?').get(req.params.id)) throw httpError(404, 'Invoice not found');
  const rows = db.prepare('SELECT p.*, u.name AS received_by_name FROM fee_payments p LEFT JOIN users u ON u.id=p.received_by WHERE p.invoice_id=? ORDER BY p.paid_at DESC, p.id DESC').all(req.params.id);
  res.json(rows.map(serPayment));
});

// Collection summary for dashboard
router.get('/summary', canRead('fees'), (req, res) => {
  syncOverdueInvoices();
  const totals = db.prepare(`SELECT
    COALESCE(SUM(amount),0) AS billed_minor,
    COALESCE(SUM(MAX(0, amount - COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0))),0) AS outstanding_minor
    FROM fee_invoices i`).get();
  const collectedMinor = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM fee_payments').get().s;
  const byStatus = db.prepare('SELECT status, COUNT(*) c, COALESCE(SUM(amount),0) amount_minor FROM fee_invoices GROUP BY status').all();
  const recent = db.prepare(`SELECT p.*, s.name AS student_name FROM fee_payments p JOIN fee_invoices i ON i.id=p.invoice_id
    JOIN students s ON s.id=i.student_id ORDER BY p.paid_at DESC, p.id DESC LIMIT 8`).all();
  res.json({
    billed: fromMinor(totals.billed_minor),
    collected: fromMinor(collectedMinor),
    outstanding: fromMinor(totals.outstanding_minor),
    byStatus: byStatus.map((b) => ({ status: b.status, c: b.c, amount: fromMinor(b.amount_minor) })),
    recent: recent.map(serPayment),
  });
});

module.exports = router;
