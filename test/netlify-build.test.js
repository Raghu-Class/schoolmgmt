'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('node:child_process');
const { ROOT } = require('./helpers');

test('Netlify build script generates static bundle and same-origin backend redirects', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'netlify-build-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const script = path.join(ROOT, 'scripts', 'build-netlify.js');

  const runBuild = (backendOrigin, outDir) => spawnSync(process.execPath, [script], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      BACKEND_ORIGIN: backendOrigin ?? '',
      NETLIFY_OUT_DIR: outDir,
    },
  });

  const outWithBackend = path.join(tmpDir, 'with-backend');
  const ok = runBuild('https://schoolmgmt-api.onrender.com/', outWithBackend);
  assert.equal(ok.status, 0, ok.stderr);
  const redirects = fs.readFileSync(path.join(outWithBackend, '_redirects'), 'utf8');
  assert.match(redirects, /^\/api\/\* https:\/\/schoolmgmt-api\.onrender\.com\/api\/:splat 200!$/m);
  assert.match(redirects, /^\/uploads\/\* https:\/\/schoolmgmt-api\.onrender\.com\/uploads\/:splat 200!$/m);
  assert.match(redirects, /^\/ https:\/\/schoolmgmt-api\.onrender\.com\/ 200!$/m);
  assert.match(redirects, /^\/app\/\* \/index\.html 200$/m);
  for (const rel of ['index.html', 'css/app.css', 'js/app.js', 'js/views.js', 'js/views2.js']) {
    assert.ok(fs.existsSync(path.join(outWithBackend, rel)), `missing ${rel}`);
  }

  const outNoBackend = path.join(tmpDir, 'no-backend');
  const warn = runBuild('', outNoBackend);
  assert.equal(warn.status, 0);
  assert.match(warn.stderr, /BACKEND_ORIGIN is not set/);
  assert.ok(!fs.readFileSync(path.join(outNoBackend, '_redirects'), 'utf8').includes('/api/*'));

  const bad = runBuild('http://localhost:3000', path.join(tmpDir, 'bad'));
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /must be an https:\/\/ origin/);

  const unsafe = runBuild('https://api.example.com', ROOT);
  assert.notEqual(unsafe.status, 0);
  assert.match(unsafe.stderr, /Refusing unsafe NETLIFY_OUT_DIR/);
});
