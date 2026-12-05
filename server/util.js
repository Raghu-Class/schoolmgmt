require('./env');
const crypto = require('crypto');

const DEFAULT_TIMEZONE = 'Asia/Kolkata';
const BCRYPT_ROUNDS = process.env.NODE_ENV === 'test' ? 4 : 12;

function currentAcademicYear() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: SCHOOL_TIMEZONE, year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const year = Number(parts.find((p) => p.type === 'year').value);
  const month = Number(parts.find((p) => p.type === 'month').value);
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

function resolveTimezone(tz) {
  const candidate = String(tz || DEFAULT_TIMEZONE).trim();
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

const SCHOOL_TIMEZONE = resolveTimezone(process.env.SCHOOL_TIMEZONE);

// School-local calendar date (YYYY-MM-DD) in the configured school timezone.
function todayStr(date = new Date(), timeZone = SCHOOL_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function isValidDateStr(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function isValidMonthStr(value) {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

// Money is persisted in integer minor units (paise/cents) to avoid float drift;
// JSON API payloads continue to use major units (rupees/dollars).
function toMinor(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || n < 0 || n > 1e10) return null;
  const scaled = n * 100;
  const minor = Math.round(scaled);
  if (Math.abs(scaled - minor) > 1e-6) return null;
  return minor;
}

function fromMinor(minor) {
  if (minor === null || minor === undefined) return 0;
  return Math.round(Number(minor)) / 100;
}

// Normalize phone numbers into international digits (defaults 10-digit numbers to India +91).
function normalizePhone(phone) {
  if (!phone) return null;
  let digits = String(phone).replace(/\D/g, '');
  if (digits.length === 10) digits = '91' + digits;
  else if (digits.length === 11 && digits.startsWith('0')) digits = '91' + digits.slice(1);
  return digits.length >= 11 && digits.length <= 15 ? digits : null;
}

function generatePassword() {
  return crypto.randomBytes(9).toString('base64url');
}

function httpError(status, message, code) {
  const err = new Error(message);
  err.status = status;
  if (code) err.code = code;
  return err;
}

function cleanStr(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

// For PUT/PATCH updates: `undefined` keeps the stored value, `null`/'' clears nullable text.
function textUpdate(bodyValue, currentValue) {
  return bodyValue === undefined ? currentValue : cleanStr(bodyValue);
}

function positiveInt(value, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

module.exports = {
  SCHOOL_TIMEZONE,
  BCRYPT_ROUNDS,
  currentAcademicYear,
  resolveTimezone,
  todayStr,
  isValidDateStr,
  isValidMonthStr,
  toMinor,
  fromMinor,
  normalizePhone,
  generatePassword,
  httpError,
  cleanStr,
  textUpdate,
  positiveInt,
};
