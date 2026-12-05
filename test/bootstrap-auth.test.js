'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');

test('non-demo first boot: forced-change admin, no fabricated branding, token revocation, clean 400s', async (t) => {
  const { db, request } = await startTestServer(t, {
    demo: false,
    extraEnv: { ADMIN_INITIAL_PASSWORD: 'InitialPass!42', SCHOOL_NAME: 'Riverdale High' },
  });

  assert.equal(db.prepare('SELECT COUNT(*) c FROM users').get().c, 1);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM students').get().c, 0);
  assert.equal(db.pragma('user_version', { simple: true }), 2);

  const branding = (await request('GET', '/api/settings/branding')).data;
  assert.equal(branding.demo_mode, false);
  assert.equal(branding.school_name, 'Riverdale High');
  assert.equal(branding.address, '');

  const landing = await request('GET', '/');
  assert.equal(landing.status, 200);
  assert.ok(!/Greenfield|98490|Plot 42/.test(landing.data), 'no demo contact details leak onto public page');
  assert.ok(!landing.data.includes('og:image'), 'no broken og:image when no logo is configured');
  assert.ok(!/%%[A-Z_]+%%/.test(landing.data), 'all template placeholders resolved');
  assert.match(landing.headers.get('content-security-policy'), /script-src 'self' 'nonce-/);

  // SPA shell + assets served with strict CSP and no-cache revalidation.
  const spa = await request('GET', '/app');
  assert.equal(spa.status, 200);
  assert.equal(spa.headers.get('content-security-policy'), "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'");

  // Malformed JSON maps to a clean 400 JSON error (no raw V8 parser internals).
  const bad = await request('POST', '/api/auth/login', {
    headers: { 'Content-Type': 'application/json' }, rawBody: '{broken',
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.error, 'Invalid JSON request body');

  // Demo credentials must NOT work in non-demo mode.
  const demoLogin = await request('POST', '/api/auth/login', { body: { username: 'admin', password: 'admin123' } });
  assert.equal(demoLogin.status, 401);

  const login = await request('POST', '/api/auth/login', { body: { username: 'admin', password: 'InitialPass!42' } });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.must_change_password, true);
  const tempToken = login.data.token;

  // Password-change gate blocks every normal module until the password is changed.
  for (const p of ['/api/students', '/api/dashboard', '/api/fees/summary', '/api/settings']) {
    const blocked = await request('GET', p, { token: tempToken });
    assert.equal(blocked.status, 403, p);
    assert.equal(blocked.data.code, 'PASSWORD_CHANGE_REQUIRED');
  }

  const weak = await request('POST', '/api/auth/change-password', {
    token: tempToken, body: { current_password: 'InitialPass!42', new_password: 'short' },
  });
  assert.equal(weak.status, 400);

  const changed = await request('POST', '/api/auth/change-password', {
    token: tempToken, body: { current_password: 'InitialPass!42', new_password: 'NewStrongPass!99' },
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.user.must_change_password, false);

  // Every previously issued JWT is revoked by token_version bump.
  const oldTokenUse = await request('GET', '/api/students', { token: tempToken });
  assert.equal(oldTokenUse.status, 401);

  const withNew = await request('GET', '/api/students', { token: changed.data.token });
  assert.equal(withNew.status, 200);
  assert.deepEqual(withNew.data, []);

  // Old password no longer works.
  const oldPw = await request('POST', '/api/auth/login', { body: { username: 'admin', password: 'InitialPass!42' } });
  assert.equal(oldPw.status, 401);
});
