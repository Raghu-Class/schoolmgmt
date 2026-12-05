const express = require('express');
const { db, audit } = require('../db');
const { canRead, canWrite } = require('../auth');
const { httpError, cleanStr, textUpdate, toMinor, fromMinor, positiveInt, isValidDateStr } = require('../util');

const router = express.Router();
const ACTIVITY_TYPES = ['event', 'sport', 'club', 'cultural', 'academic', 'trip'];
const ACTIVITY_STATUSES = ['upcoming', 'ongoing', 'completed', 'cancelled'];

// ---------- Activities ----------
router.get('/activities', canRead('activities'), (req, res) => {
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

router.post('/activities', canWrite('activities'), (req, res) => {
  const b = req.body || {};
  const title = cleanStr(b.title);
  if (!title) throw httpError(400, 'Title is required');
  const type = b.type || 'event';
  const status = b.status || 'upcoming';
  if (!ACTIVITY_TYPES.includes(type)) throw httpError(400, 'Invalid activity type');
  if (!ACTIVITY_STATUSES.includes(status)) throw httpError(400, 'Invalid activity status');
  if (b.date && !isValidDateStr(b.date)) throw httpError(400, 'Invalid activity date');
  const id = db.prepare('INSERT INTO activities (title, type, description, date, venue, coordinator_id, status) VALUES (?,?,?,?,?,?,?)')
    .run(title, type, cleanStr(b.description), cleanStr(b.date), cleanStr(b.venue), b.coordinator_id || null, status).lastInsertRowid;
  audit(req.user.id, 'create', 'activity', id, { title });
  res.status(201).json({ id });
});

router.put('/activities/:id', canWrite('activities'), (req, res) => {
  const a = db.prepare('SELECT * FROM activities WHERE id=?').get(req.params.id);
  if (!a) throw httpError(404, 'Activity not found');
  const f = req.body || {};
  const title = textUpdate(f.title, a.title);
  if (!title) throw httpError(400, 'Title cannot be empty');
  const type = f.type ?? a.type;
  const status = f.status ?? a.status;
  if (!ACTIVITY_TYPES.includes(type)) throw httpError(400, 'Invalid activity type');
  if (!ACTIVITY_STATUSES.includes(status)) throw httpError(400, 'Invalid activity status');
  const date = textUpdate(f.date, a.date);
  if (date && !isValidDateStr(date)) throw httpError(400, 'Invalid activity date');
  db.prepare('UPDATE activities SET title=?, type=?, description=?, date=?, venue=?, coordinator_id=?, status=? WHERE id=?')
    .run(title, type, textUpdate(f.description, a.description), date, textUpdate(f.venue, a.venue),
      f.coordinator_id !== undefined ? (f.coordinator_id || null) : a.coordinator_id, status, a.id);
  res.json({ ok: true });
});

router.delete('/activities/:id', canWrite('activities'), (req, res) => {
  const existing = db.prepare('SELECT id FROM activities WHERE id=?').get(req.params.id);
  if (!existing) throw httpError(404, 'Activity not found');
  db.prepare('DELETE FROM activities WHERE id=?').run(req.params.id);
  audit(req.user.id, 'delete', 'activity', existing.id);
  res.json({ ok: true });
});

router.get('/activities/:id/participants', canRead('activities'), (req, res) => {
  res.json(db.prepare(`SELECT p.*, s.name, s.admission_no, c.name AS class_name, c.section
    FROM activity_participants p JOIN students s ON s.id=p.student_id LEFT JOIN classes c ON c.id=s.class_id
    WHERE p.activity_id=? ORDER BY s.name`).all(req.params.id));
});

router.post('/activities/:id/participants', canWrite('activities'), (req, res) => {
  const { student_id, role = 'participant', result } = req.body || {};
  if (!student_id) throw httpError(400, 'student_id required');
  if (!db.prepare('SELECT 1 FROM activities WHERE id = ?').get(req.params.id)) throw httpError(404, 'Activity not found');
  if (!db.prepare('SELECT 1 FROM students WHERE id = ?').get(student_id)) throw httpError(400, 'Student does not exist');
  const id = db.prepare('INSERT INTO activity_participants (activity_id, student_id, role, result) VALUES (?,?,?,?)')
    .run(req.params.id, student_id, cleanStr(role) || 'participant', cleanStr(result)).lastInsertRowid;
  res.status(201).json({ id });
});

router.delete('/activities/:id/participants/:pid', canWrite('activities'), (req, res) => {
  db.prepare('DELETE FROM activity_participants WHERE id=? AND activity_id=?').run(req.params.pid, req.params.id);
  res.json({ ok: true });
});

// ---------- Transport ----------
const serStop = (s) => ({ ...s, fare: fromMinor(s.fare) });

router.get('/routes', canRead('transport'), (req, res) => {
  const routes = db.prepare(`SELECT r.*, (SELECT COUNT(*) FROM students s WHERE s.route_id=r.id AND s.status='active') AS student_count
    FROM routes r ORDER BY r.name`).all();
  const stops = db.prepare('SELECT * FROM route_stops ORDER BY route_id, order_no, id').all();
  const byRoute = {};
  for (const s of stops) (byRoute[s.route_id] ||= []).push(serStop(s));

  let studentsByRoute = null;
  if (req.query.include === 'students') {
    studentsByRoute = {};
    for (const s of db.prepare(`SELECT s.id, s.name, s.admission_no, s.route_id, c.name AS class_name, c.section
      FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.route_id IS NOT NULL AND s.status='active' ORDER BY s.name`).all()) {
      (studentsByRoute[s.route_id] ||= []).push(s);
    }
  }
  res.json(routes.map((r) => ({
    ...r,
    stops: byRoute[r.id] || [],
    ...(studentsByRoute ? { students: studentsByRoute[r.id] || [] } : {}),
  })));
});

router.post('/routes', canWrite('transport'), (req, res) => {
  const b = req.body || {};
  const name = cleanStr(b.name);
  if (!name) throw httpError(400, 'Route name is required');
  const capacity = b.capacity === undefined || b.capacity === null || b.capacity === '' ? 40 : positiveInt(b.capacity, { min: 1, max: 500 });
  if (!capacity) throw httpError(400, 'Capacity must be a whole number between 1 and 500');
  const id = db.prepare('INSERT INTO routes (name, vehicle_no, driver_name, driver_phone, attendant_name, attendant_phone, capacity) VALUES (?,?,?,?,?,?,?)')
    .run(name, cleanStr(b.vehicle_no), cleanStr(b.driver_name), cleanStr(b.driver_phone), cleanStr(b.attendant_name), cleanStr(b.attendant_phone), capacity).lastInsertRowid;
  audit(req.user.id, 'create', 'route', id, { name });
  res.status(201).json({ id });
});

router.put('/routes/:id', canWrite('transport'), (req, res) => {
  const r = db.prepare('SELECT * FROM routes WHERE id=?').get(req.params.id);
  if (!r) throw httpError(404, 'Route not found');
  const f = req.body || {};
  const name = textUpdate(f.name, r.name);
  if (!name) throw httpError(400, 'Route name cannot be empty');
  let capacity = r.capacity;
  if (f.capacity !== undefined) {
    capacity = positiveInt(f.capacity, { min: 1, max: 500 });
    if (!capacity) throw httpError(400, 'Capacity must be a whole number between 1 and 500');
  }
  const status = f.status ?? r.status;
  if (!['active', 'inactive'].includes(status)) throw httpError(400, 'Invalid route status');
  db.prepare('UPDATE routes SET name=?, vehicle_no=?, driver_name=?, driver_phone=?, attendant_name=?, attendant_phone=?, capacity=?, status=? WHERE id=?')
    .run(name, textUpdate(f.vehicle_no, r.vehicle_no), textUpdate(f.driver_name, r.driver_name), textUpdate(f.driver_phone, r.driver_phone),
      textUpdate(f.attendant_name, r.attendant_name), textUpdate(f.attendant_phone, r.attendant_phone), capacity, status, r.id);
  res.json({ ok: true });
});

router.delete('/routes/:id', canWrite('transport'), (req, res) => {
  const existing = db.prepare('SELECT id FROM routes WHERE id=?').get(req.params.id);
  if (!existing) throw httpError(404, 'Route not found');
  // students.route_id has ON DELETE SET NULL; wrapped in an explicit transaction for atomicity.
  db.transaction(() => {
    db.prepare('UPDATE students SET route_id=NULL WHERE route_id=?').run(req.params.id);
    db.prepare('DELETE FROM routes WHERE id=?').run(req.params.id);
  })();
  audit(req.user.id, 'delete', 'route', existing.id);
  res.json({ ok: true });
});

router.post('/routes/:id/stops', canWrite('transport'), (req, res) => {
  const b = req.body || {};
  if (!db.prepare('SELECT 1 FROM routes WHERE id = ?').get(req.params.id)) throw httpError(404, 'Route not found');
  const name = cleanStr(b.name);
  if (!name) throw httpError(400, 'Stop name is required');
  const fareMinor = b.fare === undefined || b.fare === null || b.fare === '' ? 0 : toMinor(b.fare);
  if (fareMinor === null) throw httpError(400, 'Fare must be a non-negative number with at most 2 decimal places');
  const orderNo = b.order_no === undefined || b.order_no === null || b.order_no === '' ? 0 : positiveInt(b.order_no, { min: 0, max: 100000 });
  if (orderNo === null) throw httpError(400, 'Order must be a non-negative integer');
  const id = db.prepare('INSERT INTO route_stops (route_id, name, pickup_time, drop_time, fare, order_no) VALUES (?,?,?,?,?,?)')
    .run(req.params.id, name, cleanStr(b.pickup_time), cleanStr(b.drop_time), fareMinor, orderNo).lastInsertRowid;
  res.status(201).json({ id });
});

router.delete('/stops/:id', canWrite('transport'), (req, res) => {
  const existing = db.prepare('SELECT id FROM route_stops WHERE id=?').get(req.params.id);
  if (!existing) throw httpError(404, 'Stop not found');
  db.prepare('DELETE FROM route_stops WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

router.get('/routes/:id/students', canRead('transport'), (req, res) => {
  res.json(db.prepare(`SELECT s.id, s.name, s.admission_no, s.parent_phone, c.name AS class_name, c.section
    FROM students s LEFT JOIN classes c ON c.id=s.class_id WHERE s.route_id=? AND s.status='active' ORDER BY s.name`).all(req.params.id));
});

module.exports = router;
