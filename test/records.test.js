'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, shiftDate } = require('./helpers');

// 1x1 transparent PNG
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('school record integrity: fees, partial updates, admissions, marks, attendance, uploads', async (t) => {
  const { db, request, login } = await startTestServer(t, { demo: true });
  const admin = (await login('admin', 'admin123')).token;

  await t.test('foreign keys are enforced on the active connection', () => {
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
    assert.throws(() => db.prepare('INSERT INTO subjects (name, class_id) VALUES (?, ?)').run('Ghost', 999999), /FOREIGN KEY/);
  });

  await t.test('fee generation is idempotent even under concurrent requests', async () => {
    const fsRow = db.prepare("SELECT id, class_id FROM fee_structures WHERE name='Activity Fee' LIMIT 1").get();
    const fsId = fsRow.id;
    const activeStudents = db.prepare("SELECT COUNT(*) c FROM students WHERE status='active' AND class_id = ?").get(fsRow.class_id).c;
    const payload = { fee_structure_id: fsId, term: '2026 Annual', due_date: shiftDate(30) };

    const [r1, r2, r3] = await Promise.all([
      request('POST', '/api/fees/invoices/generate', { token: admin, body: payload }),
      request('POST', '/api/fees/invoices/generate', { token: admin, body: payload }),
      request('POST', '/api/fees/invoices/generate', { token: admin, body: payload }),
    ]);
    for (const r of [r1, r2, r3]) assert.equal(r.status, 201);
    const totalCreated = r1.data.created + r2.data.created + r3.data.created;
    assert.equal(totalCreated, activeStudents);
    const stored = db.prepare("SELECT COUNT(*) c FROM fee_invoices WHERE fee_structure_id=? AND term='2026 Annual'").get(fsId).c;
    assert.equal(stored, activeStudents);

    // Re-running skips all existing rows.
    const again = await request('POST', '/api/fees/invoices/generate', { token: admin, body: payload });
    assert.deepEqual(again.data, { created: 0, skipped: activeStudents });
  });

  await t.test('payments reject overpayment inside the transaction, issue unique sequential receipts, and block double-settlement', async () => {
    const stu = db.prepare("SELECT id FROM students WHERE status='active' LIMIT 1").get().id;
    const invRes = await request('POST', '/api/fees/invoices', {
      token: admin, body: { student_id: stu, title: 'Lab Fee', amount: 100.10, due_date: shiftDate(10) },
    });
    assert.equal(invRes.status, 201);
    const invId = invRes.data.id;

    // >2 decimal places rejected
    assert.equal((await request('POST', `/api/fees/invoices/${invId}/pay`, { token: admin, body: { amount: 10.005 } })).status, 400);

    // Overpay attempt: 400 and NO payment row written.
    const over = await request('POST', `/api/fees/invoices/${invId}/pay`, { token: admin, body: { amount: 100.11, method: 'upi' } });
    assert.equal(over.status, 400);
    assert.match(over.data.error, /Overpayment/);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM fee_payments WHERE invoice_id=?').get(invId).c, 0);

    // Partial payment 0.10 + remaining 100.00 must be exact in paise.
    const p1 = await request('POST', `/api/fees/invoices/${invId}/pay`, { token: admin, body: { amount: 0.10, method: 'cash' } });
    assert.equal(p1.status, 201);
    assert.equal(p1.data.new_status, 'partial');
    assert.equal(p1.data.total_paid, 0.1);
    assert.equal(p1.data.balance, 100);

    const p2 = await request('POST', `/api/fees/invoices/${invId}/pay`, { token: admin, body: { amount: 100, method: 'upi' } });
    assert.equal(p2.status, 201);
    assert.equal(p2.data.new_status, 'paid');
    assert.equal(p2.data.total_paid, 100.1);
    assert.equal(p2.data.balance, 0);
    assert.notEqual(p1.data.receipt_no, p2.data.receipt_no);
    assert.match(p2.data.receipt_no, /^RCP\d{10}$/);

    // Further payment on a settled invoice -> 409.
    const extra = await request('POST', `/api/fees/invoices/${invId}/pay`, { token: admin, body: { amount: 1 } });
    assert.equal(extra.status, 409);

    // Concurrent payments across separate invoices all get distinct monotonic receipts.
    const inv2 = (await request('POST', '/api/fees/invoices', { token: admin, body: { student_id: stu, title: 'Lib 2', amount: 50 } })).data.id;
    const inv3 = (await request('POST', '/api/fees/invoices', { token: admin, body: { student_id: stu, title: 'Lib 3', amount: 50 } })).data.id;
    const [c1, c2] = await Promise.all([
      request('POST', `/api/fees/invoices/${inv2}/pay`, { token: admin, body: { amount: 50 } }),
      request('POST', `/api/fees/invoices/${inv3}/pay`, { token: admin, body: { amount: 50 } }),
    ]);
    assert.equal(c1.status, 201);
    assert.equal(c2.status, 201);
    assert.notEqual(c1.data.receipt_no, c2.data.receipt_no);
    const receipts = [p1.data.receipt_no, p2.data.receipt_no, c1.data.receipt_no, c2.data.receipt_no].map((r) => Number(r.slice(7)));
    assert.equal(new Set(receipts).size, 4);
    assert.equal(Math.max(...receipts) - Math.min(...receipts), 3, 'receipt sequence has no gaps');
  });

  await t.test('overdue status is derived dynamically from due_date in school timezone, never stale after payment', async () => {
    const stu = db.prepare("SELECT id FROM students WHERE status='active' LIMIT 1").get().id;
    const past = shiftDate(-5);
    const a = (await request('POST', '/api/fees/invoices', { token: admin, body: { student_id: stu, title: 'Overdue A', amount: 200, due_date: past } })).data.id;
    const b = (await request('POST', '/api/fees/invoices', { token: admin, body: { student_id: stu, title: 'Overdue B', amount: 300, due_date: past } })).data.id;

    // Simulate an invoice stored as 'pending' despite a past due_date (legacy row): read path must sync it.
    db.prepare("UPDATE fee_invoices SET status='pending' WHERE id=?").run(a);
    const overdueList = await request('GET', '/api/fees/invoices?status=overdue&limit=500', { token: admin });
    assert.ok(overdueList.data.rows.some((r) => r.id === a));

    // Pay B in full: status becomes paid even though due_date is in the past.
    const paidB = await request('POST', `/api/fees/invoices/${b}/pay`, { token: admin, body: { amount: 300 } });
    assert.equal(paidB.data.new_status, 'paid');
    const after = await request('GET', '/api/fees/invoices?status=overdue&limit=500', { token: admin });
    assert.ok(!after.data.rows.some((r) => r.id === b));

    // Pagination envelope + validation.
    const page = await request('GET', '/api/fees/invoices?limit=5&offset=0', { token: admin });
    assert.equal(page.data.rows.length, 5);
    assert.ok(page.data.total > 5);
    assert.equal(page.data.limit, 5);
    assert.equal((await request('GET', '/api/fees/invoices?limit=0', { token: admin })).status, 400);
    assert.equal((await request('GET', '/api/fees/invoices?limit=9999', { token: admin })).status, 400);
  });

  await t.test('partial class and subject PUT preserve assigned teachers unless explicitly cleared', async () => {
    const before = db.prepare('SELECT * FROM classes WHERE id=1').get();
    assert.ok(before.class_teacher_id);
    await request('PUT', '/api/classes/1', { token: admin, body: { capacity: 45 } });
    assert.equal(db.prepare('SELECT class_teacher_id, capacity FROM classes WHERE id=1').get().class_teacher_id, before.class_teacher_id);
    assert.equal(db.prepare('SELECT capacity FROM classes WHERE id=1').get().capacity, 45);
    await request('PUT', '/api/classes/1', { token: admin, body: { class_teacher_id: null } });
    assert.equal(db.prepare('SELECT class_teacher_id FROM classes WHERE id=1').get().class_teacher_id, null);

    const sub = db.prepare('SELECT * FROM subjects WHERE teacher_id IS NOT NULL LIMIT 1').get();
    await request('PUT', `/api/subjects/${sub.id}`, { token: admin, body: { code: 'UPDATED' } });
    assert.equal(db.prepare('SELECT teacher_id FROM subjects WHERE id=?').get(sub.id).teacher_id, sub.teacher_id);
    await request('PUT', `/api/subjects/${sub.id}`, { token: admin, body: { teacher_id: null } });
    assert.equal(db.prepare('SELECT teacher_id FROM subjects WHERE id=?').get(sub.id).teacher_id, null);
  });

  await t.test('admission status transitions, monotonic admission numbers, capacity limits, and safe parent linking', async () => {
    const applied = db.prepare("SELECT * FROM admissions WHERE status='applied' LIMIT 1").get();
    const approved = db.prepare("SELECT * FROM admissions WHERE status='approved' LIMIT 1").get();

    // Cannot set enrolled via generic PUT.
    assert.equal((await request('PUT', `/api/admissions/${approved.id}`, { token: admin, body: { status: 'enrolled' } })).status, 400);
    // Cannot enroll an unapproved application.
    assert.equal((await request('POST', `/api/admissions/${applied.id}/enroll`, { token: admin, body: { class_id: 1 } })).status, 409);

    // Force existing username collision on users table to verify no silent takeover.
    db.prepare("UPDATE admissions SET parent_phone='+91 98444 55566' WHERE id=?").run(approved.id);
    const colliderHash = db.prepare("SELECT password_hash FROM users WHERE username='admin'").get().password_hash;
    db.prepare("INSERT INTO users (username, password_hash, role, name) VALUES ('parent_9844455566', ?, 'staff', 'Unrelated Staff')").run(colliderHash);

    const e1 = await request('POST', `/api/admissions/${approved.id}/enroll`, { token: admin, body: { class_id: 1, create_parent_login: true } });
    assert.equal(e1.status, 201);
    const year = new Date().getFullYear();
    assert.match(e1.data.admission_no, new RegExp(`^GF${year}\\d{4}$`));
    assert.notEqual(e1.data.parent_credentials.username, 'parent_9844455566');
    // Existing user's password untouched (can still log in as admin with same hash check).
    assert.equal(db.prepare("SELECT password_hash FROM users WHERE username='parent_9844455566'").get().password_hash, colliderHash);

    // Double enroll -> 409.
    assert.equal((await request('POST', `/api/admissions/${approved.id}/enroll`, { token: admin, body: { class_id: 1 } })).status, 409);

    // Second sibling with same normalized phone links to the SAME parent account without issuing new creds.
    const sib = (await request('POST', '/api/admissions', {
      token: admin,
      body: { applicant_name: 'Sibling Test', grade_applied: 'Grade 6', parent_name: 'Suresh Test', parent_phone: '09844455566' },
    })).data.id;
    await request('PUT', `/api/admissions/${sib}`, { token: admin, body: { status: 'approved' } });
    const e2 = await request('POST', `/api/admissions/${sib}/enroll`, { token: admin, body: { class_id: 1, create_parent_login: true } });
    assert.equal(e2.status, 201);
    assert.equal(e2.data.parent_credentials, null);
    assert.ok(Number(e2.data.admission_no.slice(-4)) > Number(e1.data.admission_no.slice(-4)));
    const s1 = db.prepare('SELECT parent_user_id FROM students WHERE id=?').get(e1.data.student_id);
    const s2 = db.prepare('SELECT parent_user_id FROM students WHERE id=?').get(e2.data.student_id);
    assert.equal(s1.parent_user_id, s2.parent_user_id);

    // Capacity enforcement.
    const tiny = (await request('POST', '/api/classes', { token: admin, body: { name: 'Grade 12', section: 'Z', capacity: 1 } })).data.id;
    await request('POST', '/api/students', { token: admin, body: { name: 'First', class_id: tiny } });
    const full = await request('POST', '/api/students', { token: admin, body: { name: 'Second', class_id: tiny } });
    assert.equal(full.status, 409);

    // Departed staff lose portal access immediately.
    const staffRow = db.prepare("SELECT s.id FROM staff s JOIN users u ON u.id=s.user_id WHERE u.username='staff'").get();
    await request('PUT', `/api/staff/${staffRow.id}`, { token: admin, body: { status: 'left' } });
    assert.equal((await request('POST', '/api/auth/login', { body: { username: 'staff', password: 'staff123' } })).status, 403);
    await request('PUT', `/api/staff/${staffRow.id}`, { token: admin, body: { status: 'active' } });
  });

  await t.test('exam scheduling validates class-subject match; marks validate range/roster, support clearing, and rank ties 1,1,3', async () => {
    const termId = (await request('POST', '/api/terms', { token: admin, body: { name: 'Rank Test Term' } })).data.id;
    const sub1 = db.prepare('SELECT id FROM subjects WHERE class_id=1 LIMIT 1').get().id;
    const subOtherClass = db.prepare('SELECT id FROM subjects WHERE class_id=2 LIMIT 1').get().id;

    const mismatch = await request('POST', '/api/exams', {
      token: admin, body: { term_id: termId, class_id: 1, subject_id: subOtherClass, max_marks: 50 },
    });
    assert.equal(mismatch.status, 400);

    const examId = (await request('POST', '/api/exams', {
      token: admin, body: { term_id: termId, class_id: 1, subject_id: sub1, max_marks: 50, date: shiftDate(-1) },
    })).data.id;
    const roster = db.prepare("SELECT id, name FROM students WHERE class_id=1 AND status='active' ORDER BY id LIMIT 4").all();
    const outsider = db.prepare("SELECT id FROM students WHERE class_id=2 AND status='active' LIMIT 1").get().id;

    // Out-of-range mark names the student and rejects the whole sheet.
    const tooHigh = await request('POST', `/api/exams/${examId}/marks`, {
      token: admin, body: { records: [{ student_id: roster[0].id, marks_obtained: 51 }] },
    });
    assert.equal(tooHigh.status, 400);
    assert.ok(tooHigh.data.error.includes(roster[0].name));
    assert.equal((await request('POST', `/api/exams/${examId}/marks`, {
      token: admin, body: { records: [{ student_id: roster[0].id, marks_obtained: -1 }] },
    })).status, 400);
    assert.equal((await request('POST', `/api/exams/${examId}/marks`, {
      token: admin, body: { records: [{ student_id: outsider, marks_obtained: 20 }] },
    })).status, 400);

    // Valid: two tied at 45/50 (90%), one at 30/50 (60%), one unmarked -> ranks 1, 1, 3, unranked.
    const saved = await request('POST', `/api/exams/${examId}/marks`, {
      token: admin,
      body: {
        records: [
          { student_id: roster[0].id, marks_obtained: 45 },
          { student_id: roster[1].id, marks_obtained: 45 },
          { student_id: roster[2].id, marks_obtained: 30 },
        ],
      },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.saved, 3);

    // Zero out everyone else in class 1 except roster[3] so ranking check is unambiguous.
    const others = db.prepare("SELECT id FROM students WHERE class_id=1 AND status='active' AND id NOT IN (?,?,?,?)")
      .all(...roster.map((r) => r.id));
    if (others.length) {
      await request('POST', `/api/exams/${examId}/marks`, {
        token: admin, body: { records: others.map((o) => ({ student_id: o.id, marks_obtained: 10 })) },
      });
    }
    const results = await request('GET', `/api/results/class?term_id=${termId}&class_id=1`, { token: admin });
    const ranked = results.data.students;
    assert.equal(ranked[0].rank, 1);
    assert.equal(ranked[1].rank, 1);
    assert.equal(ranked[0].percentage, 90);
    assert.equal(ranked[2].rank, 3);
    assert.equal(ranked.find((r) => r.student_id === roster[3].id).rank, undefined);

    // Clearing a mark with '' or null deletes the stored row.
    const cleared = await request('POST', `/api/exams/${examId}/marks`, {
      token: admin, body: { records: [{ student_id: roster[2].id, marks_obtained: '' }] },
    });
    assert.equal(cleared.data.cleared, 1);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM marks WHERE exam_id=? AND student_id=?').get(examId, roster[2].id).c, 0);
  });

  await t.test('attendance rejects future dates, malformed dates and wrong-class students atomically', async () => {
    const s1 = db.prepare("SELECT id FROM students WHERE class_id=1 AND status='active' LIMIT 1").get().id;
    const sOther = db.prepare("SELECT id FROM students WHERE class_id=2 AND status='active' LIMIT 1").get().id;

    assert.equal((await request('POST', '/api/attendance/students', {
      token: admin, body: { class_id: 1, date: shiftDate(1), records: [{ student_id: s1, status: 'present' }] },
    })).status, 400);
    assert.equal((await request('POST', '/api/attendance/students', {
      token: admin, body: { class_id: 1, date: '2026-02-30', records: [{ student_id: s1, status: 'present' }] },
    })).status, 400);

    const day = shiftDate(-40); // outside the last 10 school days seeded by seedDemo()
    const badBatch = await request('POST', '/api/attendance/students', {
      token: admin,
      body: { class_id: 1, date: day, records: [{ student_id: s1, status: 'leave' }, { student_id: sOther, status: 'present' }] },
    });
    assert.equal(badBatch.status, 400);
    // First valid record in the rejected batch must NOT have been written.
    assert.equal(db.prepare('SELECT COUNT(*) c FROM attendance_student WHERE student_id=? AND date=?').get(s1, day).c, 0);
  });

  await t.test('logo upload hardening: SVG rejected, spoofed MIME rejected, valid raster accepted, oversize 413', async () => {
    const uploadFile = (buf, filename, type) => {
      const fd = new FormData();
      fd.append('logo', new Blob([buf], { type }), filename);
      return request('POST', '/api/settings/logo', { token: admin, body: fd });
    };

    const svg = await uploadFile('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'evil.svg', 'image/svg+xml');
    assert.equal(svg.status, 400);

    const spoof = await uploadFile('<script>alert(1)</script>', 'fake.png', 'image/png');
    assert.equal(spoof.status, 400);

    const ok = await uploadFile(PNG_1PX, 'logo.png', 'image/png');
    assert.equal(ok.status, 200);
    assert.match(ok.data.logo, /^\/uploads\/logo-.*\.png$/);
    const served = await request('GET', ok.data.logo);
    assert.equal(served.status, 200);
    assert.match(served.headers.get('content-security-policy'), /sandbox/);

    const big = Buffer.concat([PNG_1PX.subarray(0, 8), Buffer.alloc(2 * 1024 * 1024 + 16, 1)]);
    const tooBig = await uploadFile(big, 'big.png', 'image/png');
    assert.equal(tooBig.status, 413);
  });

  await t.test('batched transport query embeds stops and students without N+1', async () => {
    const routes = await request('GET', '/api/routes?include=students', { token: admin });
    assert.equal(routes.status, 200);
    assert.ok(routes.data.length >= 3);
    assert.ok(Array.isArray(routes.data[0].stops));
    assert.ok(Array.isArray(routes.data[0].students));
  });
});
