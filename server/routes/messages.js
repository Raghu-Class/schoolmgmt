const express = require('express');
const { db, audit, getSetting, syncOverdueInvoices } = require('../db');
const { canRead, canWrite } = require('../auth');
const { httpError, normalizePhone, cleanStr, todayStr } = require('../util');

const router = express.Router();

function personalize(body, r) {
  // Replacer callbacks avoid JS '$&' / "$'" substitution surprises in names.
  return body
    .replace(/\{name\}/g, () => r.name || '')
    .replace(/\{parent\}/g, () => r.parent || '');
}

// Compose a WhatsApp deep link + log the message. Body: { to_phone, to_name, body, category }
router.post('/whatsapp/send', canWrite('messages'), (req, res) => {
  const { to_phone, to_name, category = 'general' } = req.body || {};
  const body = cleanStr(req.body?.body);
  if (!to_phone || !body) throw httpError(400, 'Recipient phone and message body are required');
  if (body.length > 4000) throw httpError(400, 'Message body must be 4000 characters or fewer');
  const phone = normalizePhone(to_phone);
  if (!phone) throw httpError(400, 'Invalid phone number');
  const link = `https://wa.me/${phone}?text=${encodeURIComponent(body)}`;
  const id = db.prepare('INSERT INTO messages (channel, to_phone, to_name, body, category, status, sent_by) VALUES (?,?,?,?,?,?,?)')
    .run('whatsapp', phone, cleanStr(to_name), body, cleanStr(category) || 'general', 'queued', req.user.id).lastInsertRowid;
  audit(req.user.id, 'whatsapp', 'message', id, { to: phone });
  res.status(201).json({ id, link });
});

// Bulk compose: returns one link per recipient (client opens them)
router.post('/whatsapp/bulk', canWrite('messages'), (req, res) => {
  const { recipients, category = 'general' } = req.body || {};
  const body = cleanStr(req.body?.body);
  if (!Array.isArray(recipients) || !body) throw httpError(400, 'recipients array and body are required');
  if (body.length > 4000) throw httpError(400, 'Message body must be 4000 characters or fewer');
  const insert = db.prepare('INSERT INTO messages (channel, to_phone, to_name, body, category, status, sent_by) VALUES (?,?,?,?,?,?,?)');
  const out = [];
  db.transaction(() => {
    for (const r of recipients.slice(0, 200)) {
      const phone = normalizePhone(r?.phone);
      if (!phone) continue;
      const text = personalize(body, { name: r.name, parent: r.parent });
      const id = insert.run('whatsapp', phone, cleanStr(r.name), text, cleanStr(category) || 'general', 'queued', req.user.id).lastInsertRowid;
      out.push({ id, name: r.name, phone, link: `https://wa.me/${phone}?text=${encodeURIComponent(text)}` });
    }
  })();
  audit(req.user.id, 'whatsapp_bulk', 'message', null, { count: out.length, category });
  res.status(201).json({ messages: out });
});

// Recipients helper: parents of a class, all parents, overdue fee defaulters, staff.
router.get('/whatsapp/recipients', canRead('messages'), (req, res) => {
  const { group, class_id } = req.query;
  let rows = [];
  if (group === 'class_parents' && class_id) {
    rows = db.prepare(`SELECT s.name, s.parent_name AS parent, s.parent_phone AS phone FROM students s
      WHERE s.class_id=? AND s.status='active' AND s.parent_phone IS NOT NULL`).all(class_id);
  } else if (group === 'all_parents') {
    rows = db.prepare(`SELECT s.name, s.parent_name AS parent, s.parent_phone AS phone FROM students s
      WHERE s.status='active' AND s.parent_phone IS NOT NULL`).all();
  } else if (group === 'fee_defaulters') {
    if (!['admin', 'staff'].includes(req.user.role)) throw httpError(403, 'Only admin and office staff can view fee defaulters');
    syncOverdueInvoices();
    rows = db.prepare(`SELECT DISTINCT s.name, s.parent_name AS parent, s.parent_phone AS phone FROM students s
      JOIN fee_invoices i ON i.student_id=s.id
      WHERE s.status='active' AND s.parent_phone IS NOT NULL AND i.due_date IS NOT NULL AND i.due_date < ?
        AND (i.amount - COALESCE((SELECT SUM(p.amount) FROM fee_payments p WHERE p.invoice_id=i.id),0)) > 0`).all(todayStr());
  } else if (group === 'staff') {
    if (!['admin', 'staff'].includes(req.user.role)) throw httpError(403, 'Only admin and office staff can message all staff phone numbers');
    rows = db.prepare("SELECT name, NULL AS parent, phone FROM staff WHERE status='active' AND phone IS NOT NULL").all();
  }
  const seen = new Set();
  return res.json(rows
    .map((r) => ({ name: r.name, parent: r.parent, phone: normalizePhone(r.phone) }))
    .filter((r) => {
      if (!r.phone || seen.has(r.phone)) return false;
      seen.add(r.phone);
      return true;
    }));
});

router.get('/messages', canRead('messages'), (req, res) => {
  const mineOnly = req.user.role !== 'admin';
  const rows = db.prepare(`SELECT m.*, u.name AS sent_by_name FROM messages m LEFT JOIN users u ON u.id=m.sent_by
    ${mineOnly ? 'WHERE m.sent_by = ?' : ''}
    ORDER BY m.created_at DESC, m.id DESC LIMIT 200`).all(...(mineOnly ? [req.user.id] : []));
  res.json(rows);
});

// Update delivery state when staff actually open a wa.me chat in the browser.
router.post('/messages/:id/status', canWrite('messages'), (req, res) => {
  const { status } = req.body || {};
  if (!['queued', 'opened', 'sent', 'failed'].includes(status)) throw httpError(400, 'Invalid message status');
  const msg = db.prepare('SELECT id, sent_by FROM messages WHERE id = ?').get(req.params.id);
  if (!msg) throw httpError(404, 'Message not found');
  if (req.user.role !== 'admin' && msg.sent_by !== req.user.id) throw httpError(403, 'You can only update messages you composed');
  db.prepare('UPDATE messages SET status = ? WHERE id = ?').run(status, msg.id);
  res.json({ ok: true });
});

// Quick templates
router.get('/whatsapp/templates', canRead('messages'), (req, res) => {
  const school = getSetting('school_name', 'our school');
  res.json([
    { id: 'fee_reminder', title: 'Fee Reminder', category: 'fees', body: `Dear Parent, this is a gentle reminder from ${school} that the fee for {name} is overdue. Kindly complete the payment at the earliest. Thank you.` },
    { id: 'absent_alert', title: 'Absence Alert', category: 'attendance', body: `Dear Parent, {name} was marked absent today. If this was planned, kindly inform the class teacher. - ${school}` },
    { id: 'ptm_invite', title: 'PTM Invitation', category: 'general', body: `Dear Parent, you are cordially invited to the Parent-Teacher Meeting at ${school} this Saturday 9 AM - 1 PM. Your presence matters for {name}'s progress.` },
    { id: 'result_ready', title: 'Result Published', category: 'exams', body: `Dear Parent, the results for {name} have been published. You can view the detailed report card in the parent portal. - ${school}` },
    { id: 'event_invite', title: 'Event Invitation', category: 'activities', body: `Dear Parent, ${school} invites you and {name} to our upcoming school event. Details are available in the parent portal. We look forward to seeing you!` },
    { id: 'bus_delay', title: 'Bus Delay', category: 'transport', body: `Dear Parent, the school bus for {name}'s route is running approximately 15 minutes late today. We apologise for the inconvenience. - ${school}` },
  ]);
});

module.exports = router;
