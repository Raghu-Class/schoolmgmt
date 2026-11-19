const express = require('express');
const { db, audit } = require('../db');
const { authRequired, canWrite } = require('../auth');

const router = express.Router();

// ---------- Activities ----------
router.get('/activities', authRequired, (req, res) => {
  const { type, status } = req.query;
  let sql = `SELECT a.*, s.name AS coordinator_name,
    (SELECT COUNT(*) FROM activity_participants p WHERE p.activity_id=a.id) AS participant_count
    FROM activities a LEFT JOIN staff s ON s.id=a.coordinator_id`;
  const where = [], params = [];
  if (type) { where.push('a.type=?'); params.push(type); }
  if (status) { where.push('a.status=?'); params.push(status); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY a.date DESC';
  res.json(db.prepare(sql).all(...params));
});

router.post('/activities', authRequired, canWrite('activities'), (req, res) => {
  const { title, type = 'event', description, date, venue, coordinator_id, status = 'upcoming' } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Title is required' });
  const id = db.prepare('INSERT INTO activities (title, type, description, date, venue, coordinator_id, status) VALUES (?,?,?,?,?,?,?)')
    .run(title, type, description || null, date || null, venue || null, coordinator_id || null, status).lastInsertRowid;
  audit(req.user.id, 'create', 'activity', id, { title });
  res.status(201).json({ id });
});

router.put('/activities/:id', authRequired, canWrite('activities'), (req, res) => {
  const a = db.prepare('SELECT * FROM activities WHERE id=?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Activity not found' });
  const f = req.body || {};
  db.prepare('UPDATE activities SET title=?, type=?, description=?, date=?, venue=?, coordinator_id=?, status=? WHERE id=?')
    .run(f.title ?? a.title, f.type ?? a.type, f.description ?? a.description, f.date ?? a.date,
      f.venue ?? a.venue, f.coordinator_id !== undefined ? f.coordinator_id : a.coordinator_id, f.status ?? a.status, a.id);
  res.json({ ok: true });
});

router.delete('/activities/:id', authRequired, canWrite('activities'), (req, res) => {
  db.prepare('DELETE FROM activities WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

router.get('/activities/:id/participants', authRequired, (req, res) => {
  res.json(db.prepare(`SELECT p.*, s.name, s.admission_no, c.name AS class_name, c.section
    FROM activity_participants p JOIN students s ON s.id=p.student_id LEFT JOIN classes c ON c.id=s.class_id
    WHERE p.activity_id=? ORDER BY s.name`).all(req.params.id));
});

router.post('/activities/:id/participants', authRequired, canWrite('activities'), (req, res) => {
  const { student_id, role = 'participant', result } = req.body || {};
  if (!student_id) return res.status(400).json({ error: 'student_id required' });
  try {
    const id = db.prepare('INSERT INTO activity_participants (activity_id, student_id, role, result) VALUES (?,?,?,?)')
      .run(req.params.id, student_id, role, result || null).lastInsertRowid;
    res.status(201).json({ id });
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'Student already enrolled in this activity' });
    throw e;
  }
});

router.delete('/activities/:id/participants/:pid', authRequired, canWrite('activities'), (req, res) => {
  db.prepare('DELETE FROM activity_participants WHERE id=? AND activity_id=?').run(req.params.pid, req.params.id);
  res.json({ ok: true });
});

// ---------- Transport ----------
router.get('/routes', authRequired, (req, res) => {
  const routes = db.prepare(`SELECT r.*, (SELECT COUNT(*) FROM students s WHERE s.route_id=r.id AND s.status='active') AS student_count
    FROM routes r ORDER BY r.name`).all();
  const stops = db.prepare('SELECT * FROM route_stops ORDER BY route_id, order_no').all();
  const byRoute = {};
  for (const s of stops) (byRoute[s.route_id] ||= []).push(s);
  res.json(routes.map(r => ({ ...r, stops: byRoute[r.id] || [] })));
});

router.post('/routes', authRequired, canWrite('transport'), (req, res) => {
  const { name, vehicle_no, driver_name, driver_phone, attendant_name, attendant_phone, capacity = 40 } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Route name is required' });
  const id = db.prepare('INSERT INTO routes (name, vehicle_no, driver_name, driver_phone, attendant_name, attendant_phone, capacity) VALUES (?,?,?,?,?,?,?)')
    .run(name, vehicle_no || null, driver_name || null, driver_phone || null, attendant_name || null, attendant_phone || null, capacity).lastInsertRowid;
  audit(req.user.id, 'create', 'route', id, { name });
  res.status(201).json({ id });
});

router.put('/routes/:id', authRequired, canWrite('transport'), (req, res) => {
  const r = db.prepare('SELECT * FROM routes WHERE id=?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Route not found' });
  const f = req.body || {};
  db.prepare('UPDATE routes SET name=?, vehicle_no=?, driver_name=?, driver_phone=?, attendant_name=?, attendant_phone=?, capacity=?, status=? WHERE id=?')
    .run(f.name ?? r.name, f.vehicle_no ?? r.vehicle_no, f.driver_name ?? r.driver_name, f.driver_phone ?? r.driver_phone,
      f.attendant_name ?? r.attendant_name, f.attendant_phone ?? r.attendant_phone, f.capacity ?? r.capacity, f.status ?? r.status, r.id);
  res.json({ ok: true });
});

router.delete('/routes/:id', authRequired, canWrite('transport'), (req, res) => {
  db.prepare('UPDATE students SET route_id=NULL WHERE route_id=?').run(req.params.id);
  db.prepare('DELETE FROM routes WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

router.post('/routes/:id/stops', authRequired, canWrite('transport'), (req, res) => {
  const { name, pickup_time, drop_time, fare = 0, order_no = 0 } = req.body || {};
  if (!name) return res.status(400).json({ error: 'Stop name is required' });
  const id = db.prepare('INSERT INTO route_stops (route_id, name, pickup_time, drop_time, fare, order_no) VALUES (?,?,?,?,?,?)')
    .run(req.params.id, name, pickup_time || null, drop_time || null, fare, order_no).lastInsertRowid;
  res.status(201).json({ id });
});

router.delete('/stops/:id', authRequired, canWrite('transport'), (req, res) => {
  db.prepare('DELETE FROM route_stops WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

router.get('/routes/:id/students', authRequired, (req, res) => {
  res.json(db.prepare(`SELECT s.id, s.name, s.admission_no, s.parent_phone, c.name AS class_name, c.section
    FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.route_id=? AND s.status='active' ORDER BY s.name`).all(req.params.id));
});

module.exports = router;
