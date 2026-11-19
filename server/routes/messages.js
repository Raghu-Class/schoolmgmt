const express = require('express');
const { db, audit, getSetting } = require('../db');
const { authRequired, canWrite } = require('../auth');

const router = express.Router();

// Normalize a phone number into international digits for wa.me links.
// Assumes India (+91) when a 10-digit local number is supplied.
function normalizePhone(phone) {
  if (!phone) return null;
  let digits = String(phone).replace(/\D/g, '');
  if (digits.length === 10) digits = '91' + digits;
  if (digits.length === 11 && digits.startsWith('0')) digits = '91' + digits.slice(1);
  return digits.length >= 11 ? digits : null;
}

// Compose a WhatsApp deep link + log the message. Body: { to_phone, to_name, body, category }
router.post('/whatsapp/send', authRequired, canWrite('messages'), (req, res) => {
  const { to_phone, to_name, body, category = 'general' } = req.body || {};
  if (!to_phone || !body) return res.status(400).json({ error: 'Recipient phone and message body are required' });
  const phone = normalizePhone(to_phone);
  if (!phone) return res.status(400).json({ error: 'Invalid phone number' });
  const link = `https://wa.me/${phone}?text=${encodeURIComponent(body)}`;
  const id = db.prepare('INSERT INTO messages (channel, to_phone, to_name, body, category, status, sent_by) VALUES (?,?,?,?,?,?,?)')
    .run('whatsapp', phone, to_name || null, body, category, 'opened', req.user.id).lastInsertRowid;
  audit(req.user.id, 'whatsapp', 'message', id, { to: phone });
  res.status(201).json({ id, link });
});

// Bulk compose: returns one link per recipient (client opens them or downloads list)
router.post('/whatsapp/bulk', authRequired, canWrite('messages'), (req, res) => {
  const { recipients, body, category = 'general' } = req.body || {};
  if (!Array.isArray(recipients) || !body) return res.status(400).json({ error: 'recipients array and body are required' });
  const insert = db.prepare('INSERT INTO messages (channel, to_phone, to_name, body, category, status, sent_by) VALUES (?,?,?,?,?,?,?)');
  const out = [];
  db.transaction(() => {
    for (const r of recipients.slice(0, 200)) {
      const phone = normalizePhone(r.phone);
      if (!phone) continue;
      const personalized = body.replace(/\{name\}/g, r.name || '').replace(/\{parent\}/g, r.parent || '');
      const id = insert.run('whatsapp', phone, r.name || null, personalized, category, 'queued', req.user.id).lastInsertRowid;
      out.push({ id, name: r.name, phone, link: `https://wa.me/${phone}?text=${encodeURIComponent(personalized)}` });
    }
  })();
  audit(req.user.id, 'whatsapp_bulk', 'message', null, { count: out.length, category });
  res.status(201).json({ messages: out });
});

// Recipients helper: parents of a class, all parents, defaulters etc.
router.get('/whatsapp/recipients', authRequired, canWrite('messages'), (req, res) => {
  const { group, class_id } = req.query;
  let rows = [];
  if (group === 'class_parents' && class_id) {
    rows = db.prepare(`SELECT s.name, s.parent_name AS parent, s.parent_phone AS phone FROM students s
      WHERE s.class_id=? AND s.status='active' AND s.parent_phone IS NOT NULL`).all(class_id);
  } else if (group === 'all_parents') {
    rows = db.prepare(`SELECT s.name, s.parent_name AS parent, s.parent_phone AS phone FROM students s
      WHERE s.status='active' AND s.parent_phone IS NOT NULL`).all();
  } else if (group === 'fee_defaulters') {
    rows = db.prepare(`SELECT DISTINCT s.name, s.parent_name AS parent, s.parent_phone AS phone FROM students s
      JOIN fee_invoices i ON i.student_id=s.id
      WHERE i.status IN ('pending','overdue','partial') AND s.parent_phone IS NOT NULL`).all();
  } else if (group === 'staff') {
    rows = db.prepare("SELECT name, NULL AS parent, phone FROM staff WHERE status='active' AND phone IS NOT NULL").all();
  }
  res.json(rows.map(r => ({ name: r.name, parent: r.parent, phone: normalizePhone(r.phone) })).filter(r => r.phone));
});

router.get('/messages', authRequired, canWrite('messages'), (req, res) => {
  const rows = db.prepare(`SELECT m.*, u.name AS sent_by_name FROM messages m LEFT JOIN users u ON u.id=m.sent_by
    ORDER BY m.created_at DESC LIMIT 200`).all();
  res.json(rows);
});

// Quick templates
router.get('/whatsapp/templates', authRequired, (req, res) => {
  const school = getSetting('school_name', 'our school');
  res.json([
    { id: 'fee_reminder', title: 'Fee Reminder', category: 'fees', body: `Dear Parent, this is a gentle reminder from ${school} that the Term 2 fee for {name} is due. Kindly complete the payment at the earliest. Thank you.` },
    { id: 'absent_alert', title: 'Absence Alert', category: 'attendance', body: `Dear Parent, {name} was marked absent today. If this was planned, kindly inform the class teacher. - ${school}` },
    { id: 'ptm_invite', title: 'PTM Invitation', category: 'general', body: `Dear Parent, you are cordially invited to the Parent-Teacher Meeting at ${school} this Saturday 9 AM - 1 PM. Your presence matters for {name}'s progress.` },
    { id: 'result_ready', title: 'Result Published', category: 'exams', body: `Dear Parent, the results for {name} have been published. You can view the detailed report card in the parent portal. - ${school}` },
    { id: 'event_invite', title: 'Event Invitation', category: 'activities', body: `Dear Parent, ${school} invites you and {name} to our upcoming school event. Details are available in the parent portal. We look forward to seeing you!` },
    { id: 'bus_delay', title: 'Bus Delay', category: 'transport', body: `Dear Parent, the school bus for {name}'s route is running approximately 15 minutes late today. We apologise for the inconvenience. - ${school}` },
  ]);
});

module.exports = router;
