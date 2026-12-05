'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, shiftDate } = require('./helpers');

test('RBAC & record ownership matrix', async (t) => {
  const srv = await startTestServer(t, { demo: true });
  const { db, request, login } = srv;

  const admin = (await login('admin', 'admin123')).token;
  const teacher = (await login('teacher', 'teacher123')).token; // Grade 6 class teacher + Math in all classes
  const staff = (await login('staff', 'staff123')).token;
  const parent = (await login('parent', 'parent123')).token;

  await t.test('demo mode flag is exposed and unauthenticated API calls are rejected', async () => {
    const branding = (await request('GET', '/api/settings/branding')).data;
    assert.equal(branding.demo_mode, true);
    for (const p of ['/api/students', '/api/staff', '/api/fees/summary', '/api/dashboard']) {
      assert.equal((await request('GET', p)).status, 401, p);
    }
  });

  await t.test('non-admin staff reads never expose salary, phone or user_id', async () => {
    const asAdmin = await request('GET', '/api/staff', { token: admin });
    assert.equal(asAdmin.status, 200);
    assert.equal(typeof asAdmin.data[0].salary, 'number');
    assert.ok('phone' in asAdmin.data[0]);

    for (const token of [teacher, staff]) {
      const res = await request('GET', '/api/staff', { token });
      assert.equal(res.status, 200);
      assert.ok(res.data.length > 0);
      for (const row of res.data) {
        assert.ok(!('salary' in row), 'salary must be stripped');
        assert.ok(!('phone' in row), 'phone must be stripped');
        assert.ok(!('user_id' in row), 'user_id must be stripped');
      }
    }
  });

  await t.test('fees, settings, staff attendance and HR writes are role-guarded', async () => {
    for (const p of ['/api/fees/summary', '/api/fees/invoices', '/api/fees/structures']) {
      assert.equal((await request('GET', p, { token: teacher })).status, 403, `teacher ${p}`);
      assert.equal((await request('GET', p, { token: parent })).status, 403, `parent ${p}`);
      assert.equal((await request('GET', p, { token: staff })).status, 200, `staff ${p}`);
    }
    for (const token of [teacher, staff, parent]) {
      assert.equal((await request('GET', '/api/settings', { token })).status, 403);
      assert.equal((await request('GET', '/api/attendance/staff', { token })).status, 403);
      assert.equal((await request('POST', '/api/staff', { token, body: { emp_no: 'X1', name: 'X' } })).status, 403);
    }
    // Office staff can view attendance sheets but cannot mark attendance (admin + assigned teachers only).
    const sheet = await request('GET', '/api/attendance/students?class_id=1', { token: staff });
    assert.equal(sheet.status, 200);
    const write = await request('POST', '/api/attendance/students', {
      token: staff,
      body: { class_id: 1, date: shiftDate(-1), records: [{ student_id: sheet.data.students[0].id, status: 'present' }] },
    });
    assert.equal(write.status, 403);
  });

  await t.test('parents can only read their own children across every student endpoint', async () => {
    const overview = await request('GET', '/api/parent/overview', { token: parent });
    assert.equal(overview.status, 200);
    const ownIds = overview.data.children.map((c) => c.id);
    assert.equal(ownIds.length, 2);
    const other = db.prepare(`SELECT id FROM students WHERE id NOT IN (${ownIds.join(',')}) LIMIT 1`).get().id;

    assert.equal((await request('GET', `/api/students/${ownIds[0]}`, { token: parent })).status, 200);
    assert.equal((await request('GET', `/api/parent/child/${ownIds[0]}`, { token: parent })).status, 200);
    assert.equal((await request('GET', `/api/attendance/student/${ownIds[0]}`, { token: parent })).status, 200);
    assert.equal((await request('GET', `/api/results/student/${ownIds[0]}`, { token: parent })).status, 200);

    for (const p of [
      `/api/students/${other}`, `/api/parent/child/${other}`,
      `/api/attendance/student/${other}`, `/api/results/student/${other}`,
      '/api/students', '/api/attendance/students?class_id=1', '/api/dashboard',
    ]) {
      const res = await request('GET', p, { token: parent });
      assert.equal(res.status, 403, `parent should be blocked from ${p}, got ${res.status}`);
    }
  });

  await t.test('teacher writes are scoped to assigned classes and subjects', async () => {
    // Grade 6 (class 1) is teacher's class -> allowed.
    const ownSheet = await request('GET', `/api/attendance/students?class_id=1&date=${shiftDate(-2)}`, { token: teacher });
    const okAtt = await request('POST', '/api/attendance/students', {
      token: teacher,
      body: { class_id: 1, date: shiftDate(-2), records: [{ student_id: ownSheet.data.students[0].id, status: 'present' }] },
    });
    assert.equal(okAtt.status, 200);

    // Class led by another teacher where `teacher` teaches NO subject -> attendance forbidden.
    const otherTeacherStaffId = db.prepare("SELECT s.id FROM staff s JOIN users u ON u.id=s.user_id WHERE u.username='teacher2'").get().id;
    const foreignClass = (await request('POST', '/api/classes', {
      token: admin, body: { name: 'Grade 11', section: 'B', class_teacher_id: otherTeacherStaffId },
    })).data.id;
    const foreignStudent = (await request('POST', '/api/students', {
      token: admin, body: { name: 'Foreign Class Student', class_id: foreignClass },
    })).data.id;
    const badAtt = await request('POST', '/api/attendance/students', {
      token: teacher,
      body: { class_id: foreignClass, date: shiftDate(-2), records: [{ student_id: foreignStudent, status: 'absent' }] },
    });
    assert.equal(badAtt.status, 403);

    // Mathematics in Grade 9 belongs to this teacher -> allowed; English in Grade 9 belongs to teacher2 -> forbidden.
    const math9 = db.prepare("SELECT id FROM subjects WHERE class_id=4 AND name='Mathematics'").get().id;
    const eng9 = db.prepare("SELECT id FROM subjects WHERE class_id=4 AND name='English'").get().id;
    const termRes = await request('POST', '/api/terms', { token: admin, body: { name: 'Unit Test 3' } });
    assert.equal(termRes.status, 201);
    const termId = termRes.data.id;

    const okExam = await request('POST', '/api/exams', {
      token: teacher, body: { term_id: termId, class_id: 4, subject_id: math9, max_marks: 25 },
    });
    assert.equal(okExam.status, 201);
    const badExam = await request('POST', '/api/exams', {
      token: teacher, body: { term_id: termId, class_id: 4, subject_id: eng9, max_marks: 25 },
    });
    assert.equal(badExam.status, 403);

    // Curriculum: own subject allowed, another teacher's subject forbidden.
    const ownUnit = await request('POST', '/api/curriculum', {
      token: teacher, body: { subject_id: math9, title: 'Scoped unit', order_no: 99 },
    });
    assert.equal(ownUnit.status, 201);
    const otherUnit = await request('POST', '/api/curriculum', {
      token: teacher, body: { subject_id: eng9, title: 'Not mine', order_no: 99 },
    });
    assert.equal(otherUnit.status, 403);

    // Admin-only structure writes.
    assert.equal((await request('POST', '/api/classes', { token: teacher, body: { name: 'Grade 11', section: 'A' } })).status, 403);
    assert.equal((await request('POST', '/api/subjects', { token: teacher, body: { name: 'Art', class_id: 1 } })).status, 403);
  });

  await t.test('dashboard and announcements are filtered per role', async () => {
    const tDash = (await request('GET', '/api/dashboard', { token: teacher })).data;
    assert.ok(!('fees' in tDash) && !('feeByStatus' in tDash) && !('admissionPipeline' in tDash));
    assert.ok(!('staff' in tDash));
    const aDash = (await request('GET', '/api/dashboard', { token: admin })).data;
    assert.ok('fees' in aDash && 'admissionPipeline' in aDash && 'staff' in aDash);

    const created = await request('POST', '/api/announcements', {
      token: admin, body: { title: 'Teachers only briefing', body: 'Staff room', audience: 'teachers' },
    });
    assert.equal(created.status, 201);
    const parentAnns = (await request('GET', '/api/announcements', { token: parent })).data;
    assert.ok(!parentAnns.some((a) => a.title === 'Teachers only briefing'));
    const teacherAnns = (await request('GET', '/api/announcements', { token: teacher })).data;
    assert.ok(teacherAnns.some((a) => a.title === 'Teachers only briefing'));
    assert.equal((await request('POST', '/api/announcements', { token: staff, body: { title: 'Nope' } })).status, 403);
  });

  await t.test('WhatsApp defaulter group excludes finance-only targeting for teachers', async () => {
    const staffRecips = await request('GET', '/api/whatsapp/recipients?group=fee_defaulters', { token: staff });
    assert.equal(staffRecips.status, 200);
    const teacherRecips = await request('GET', '/api/whatsapp/recipients?group=fee_defaulters', { token: teacher });
    assert.equal(teacherRecips.status, 403);
  });

  // Runs last because resetting staff's password revokes the shared `staff` token.
  await t.test('admin password reset revokes active sessions and forces password change', async () => {
    const staffUserId = db.prepare("SELECT id FROM users WHERE username='staff'").get().id;
    const reset = await request('POST', `/api/auth/users/${staffUserId}/reset-password`, { token: admin, body: {} });
    assert.equal(reset.status, 200);
    assert.ok(reset.data.temporary_password.length >= 12);
    assert.equal((await request('GET', '/api/students', { token: staff })).status, 401);
    assert.equal((await login('staff', reset.data.temporary_password)).user.must_change_password, true);
    assert.equal((await request('POST', '/api/auth/login', { body: { username: 'staff', password: 'staff123' } })).status, 401);
  });
});
