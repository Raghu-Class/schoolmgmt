'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');

function configureTestEnv({ demo = false, extraEnv = {} } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schoolmgmt-test-'));
  process.env.NODE_ENV = 'test';
  process.env.ENV_FILE = path.join(tmpDir, 'no-such.env');
  process.env.DB_PATH = path.join(tmpDir, 'school.db');
  process.env.UPLOAD_DIR = path.join(tmpDir, 'uploads');
  process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.RATE_LIMIT_DISABLED = '1';
  delete process.env.SEED_DEMO;
  delete process.env.ADMIN_INITIAL_PASSWORD;
  delete process.env.ADMIN_USERNAME;
  delete process.env.TRUST_PROXY;
  if (demo) process.env.SEED_DEMO = 'true';
  Object.assign(process.env, extraEnv);
  return tmpDir;
}

async function startTestServer(t, options = {}) {
  const tmpDir = configureTestEnv(options);
  const { app, ready } = require('../server/index');
  const { db, closeDb } = require('../server/db');
  await ready;
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function request(method, urlPath, { token, body, headers = {}, rawBody } = {}) {
    const h = { ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    let payload = rawBody;
    if (body !== undefined && !(body instanceof FormData)) {
      h['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    } else if (body instanceof FormData) {
      payload = body;
    }
    const res = await fetch(`${baseUrl}${urlPath}`, { method, headers: h, body: payload });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, headers: res.headers, data };
  }

  async function login(username, password) {
    const res = await request('POST', '/api/auth/login', { body: { username, password } });
    if (res.status !== 200) throw new Error(`Login failed for ${username}: ${res.status} ${JSON.stringify(res.data)}`);
    return res.data;
  }

  return { tmpDir, baseUrl, db, request, login };
}

function shiftDate(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

module.exports = { ROOT, configureTestEnv, startTestServer, shiftDate };
