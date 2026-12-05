'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');

test('random bootstrap password when unset + login IP rate limiting', async (t) => {
  const { db, request } = await startTestServer(t, {
    demo: false,
    extraEnv: { RATE_LIMIT_DISABLED: '0', LOGIN_RATE_LIMIT: '4' },
  });

  const admin = db.prepare("SELECT * FROM users WHERE role='admin'").get();
  assert.ok(admin);
  assert.equal(admin.must_change_password, 1);
  assert.notEqual(admin.password_hash, 'admin123');
  assert.equal((await request('POST', '/api/auth/login', { body: { username: 'admin', password: 'admin123' } })).status, 401);

  for (let i = 0; i < 2; i++) {
    const res = await request('POST', '/api/auth/login', { body: { username: 'nobody', password: 'wrong-password' } });
    assert.equal(res.status, 401);
  }
  // 1 (admin123 above) + 2 = 3 attempts; 4th still passes through limiter, 5th is blocked.
  const fourth = await request('POST', '/api/auth/login', { body: { username: 'admin', password: 'wrong-password' } });
  assert.equal(fourth.status, 401);

  const limited = await request('POST', '/api/auth/login', { body: { username: 'admin', password: 'wrong-password' } });
  assert.equal(limited.status, 429);
  assert.match(limited.data.error, /Too many sign-in attempts/i);
  assert.ok(limited.headers.get('ratelimit'));
});
