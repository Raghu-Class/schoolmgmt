'use strict';
process.env.NODE_ENV = 'test';
process.env.ENV_FILE = '/nonexistent-schoolmgmt-test.env';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT } = require('./helpers');
const { toMinor, fromMinor, normalizePhone, isValidDateStr, isValidMonthStr, currentAcademicYear } = require('../server/util');

test('money conversion uses exact integer minor units and rejects >2 decimal places', () => {
  assert.equal(toMinor(0.1), 10);
  assert.equal(toMinor('0.29'), 29);
  assert.equal(toMinor(18000), 1_800_000);
  assert.equal(toMinor('1234.56'), 123_456);
  assert.equal(toMinor('10.005'), null);
  assert.equal(toMinor(-5), null);
  assert.equal(toMinor('abc'), null);
  assert.equal(toMinor(null), null);
  assert.equal(fromMinor(29), 0.29);
  assert.equal(fromMinor(0), 0);
  assert.equal(fromMinor(1_800_000), 18000);
});

test('Indian and international phone normalization', () => {
  assert.equal(normalizePhone('+91 98490 12345'), '919849012345');
  assert.equal(normalizePhone('09849012345'), '919849012345');
  assert.equal(normalizePhone('98490-12345'), '919849012345');
  assert.equal(normalizePhone('+1 (415) 555-2671'), '14155552671');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone(''), null);
});

test('strict calendar date and month validation', () => {
  assert.equal(isValidDateStr('2026-02-28'), true);
  assert.equal(isValidDateStr('2026-02-29'), false);
  assert.equal(isValidDateStr('2024-02-29'), true);
  assert.equal(isValidDateStr('2026-13-01'), false);
  assert.equal(isValidDateStr('2026-1-5'), false);
  assert.equal(isValidMonthStr('2026-12'), true);
  assert.equal(isValidMonthStr('2026-00'), false);
  assert.match(currentAcademicYear(), /^\d{4}-\d{2}$/);
});

test('production boot fails closed without a strong JWT_SECRET', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'schoolmgmt-prod-'));
  try {
    for (const secret of ['', 'short-secret', 'please-change-in-production-' + 'x'.repeat(40)]) {
      const script = `
        process.env.NODE_ENV = 'production';
        process.env.JWT_SECRET = ${JSON.stringify(secret)};
        process.env.DB_PATH = ${JSON.stringify(path.join(tmpDir, 'prod.db'))};
        process.env.ENV_FILE = ${JSON.stringify(path.join(tmpDir, 'missing.env'))};
        require('./server/auth');
        console.log('BOOTED');
      `;
      const out = spawnSync(process.execPath, ['-e', script], { cwd: ROOT, encoding: 'utf8' });
      assert.notEqual(out.status, 0, `expected boot failure for secret "${secret}"`);
      assert.ok(!out.stdout.includes('BOOTED'));
      assert.match(out.stderr, /JWT_SECRET/);
    }

    const good = spawnSync(process.execPath, ['-e', `
      process.env.NODE_ENV = 'production';
      process.env.JWT_SECRET = '${'a'.repeat(64)}';
      process.env.DB_PATH = ${JSON.stringify(path.join(tmpDir, 'prod-ok.db'))};
      process.env.ENV_FILE = ${JSON.stringify(path.join(tmpDir, 'missing.env'))};
      require('./server/auth');
      console.log('BOOTED');
    `], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(good.status, 0, good.stderr);
    assert.match(good.stdout, /BOOTED/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
