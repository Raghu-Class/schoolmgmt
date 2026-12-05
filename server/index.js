require('./env');
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const { rateLimit } = require('express-rate-limit');
const { bootstrap } = require('./seed');
const { allSettings } = require('./db');
const { apiGate } = require('./auth');
const { SCHOOL_TIMEZONE } = require('./util');

function parseTrustProxy(raw) {
  if (raw === undefined || raw === '' || raw === 'false' || raw === '0') return false;
  if (raw === 'true') return 1; // single known reverse-proxy hop
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw; // IP / CIDR / subnet name such as 'loopback'
}

function buildCsp(nonce) {
  return [
    "default-src 'self'",
    `script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ''}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
    "form-action 'self'",
  ].join('; ');
}

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const LANDING_TEMPLATE = fs.readFileSync(path.join(__dirname, 'templates', 'landing.html'), 'utf8');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));
app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', buildCsp(null));
  next();
});

// ---------- API ----------
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.LOGIN_RATE_LIMIT || 20),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => process.env.RATE_LIMIT_DISABLED === '1',
  message: { error: 'Too many sign-in attempts. Please try again in 15 minutes.' },
});

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth/login', loginLimiter);
app.use('/api', apiGate);

app.use('/api/auth', require('./routes/auth'));
app.use('/api/settings', require('./routes/settings'));
app.use('/api', require('./routes/academics'));
app.use('/api', require('./routes/people'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api', require('./routes/exams'));
app.use('/api/fees', require('./routes/fees'));
app.use('/api', require('./routes/activities'));
app.use('/api', require('./routes/messages'));
app.use('/api', require('./routes/misc'));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Consistent 4xx mapping for expected client/data errors instead of opaque 500s.
app.use('/api', (err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'Logo exceeds the 2 MB size limit' : `Upload rejected: ${err.message}`;
    return res.status(status).json({ error: message });
  }
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({ error: 'Invalid JSON request body' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }
  if (err.status && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
  }
  const code = String(err.code || '');
  const msg = String(err.message || '');
  if (code.startsWith('SQLITE_CONSTRAINT') || /Only image files are allowed/.test(msg)) {
    if (code.includes('UNIQUE')) {
      let message = 'A record with these unique details already exists';
      if (msg.includes('users.username')) message = 'Username already exists';
      else if (msg.includes('students.admission_no')) message = 'Admission number already exists';
      else if (msg.includes('staff.emp_no')) message = 'Employee number already exists';
      else if (msg.includes('classes.name')) message = 'This class & section already exists for the academic year';
      else if (msg.includes('exams.term_id')) message = 'An exam for this subject in this class already exists in the term';
      else if (msg.includes('activity_participants')) message = 'Student is already enrolled in this activity';
      return res.status(409).json({ error: message });
    }
    if (code.includes('FOREIGNKEY')) {
      return res.status(409).json({ error: 'A referenced record does not exist or is still in use' });
    }
    return res.status(400).json({ error: 'Invalid or missing required value' });
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
});

// ---------- SEO: robots, sitemap ----------
function requestBase(req) {
  const configured = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  return configured || `${req.protocol}://${req.get('host')}`;
}

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /$\nDisallow: /app\nDisallow: /api\nSitemap: ${requestBase(req)}/sitemap.xml\n`);
});

app.get('/sitemap.xml', (req, res) => {
  const base = requestBase(req).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${base}/</loc><changefreq>monthly</changefreq><priority>1.0</priority></url>
</urlset>`);
});

const escHtml = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escColor = (v, fallback) => (/^#[0-9a-fA-F]{3,8}$/.test(String(v || '')) ? v : fallback);

// Landing page with dynamic school branding + SEO meta (template cached in memory)
app.get('/', (req, res) => {
  const s = allSettings();
  const base = requestBase(req);
  const nonce = crypto.randomBytes(16).toString('base64');
  const logo = /^\/(uploads|img)\/[A-Za-z0-9._-]+$/.test(String(s.logo || '')) ? s.logo : '';
  const schoolName = s.school_name || 'School Management Portal';
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'School',
    name: schoolName,
    slogan: s.tagline || undefined,
    url: `${base}/`,
    logo: logo ? `${base}${logo}` : undefined,
    telephone: s.phone || undefined,
    email: s.email || undefined,
    address: s.address ? { '@type': 'PostalAddress', streetAddress: s.address } : undefined,
  }).replace(/</g, '\\u003c');

  const stats = [
    ['stat_students', 'Students'],
    ['stat_teachers', 'Expert Educators'],
    ['stat_pass_rate', 'Board Pass Rate'],
    ['stat_clubs', 'Clubs & Sports'],
  ].filter(([k]) => s[k]).map(([k, label]) => `<div><b>${escHtml(s[k])}</b><span>${escHtml(label)}</span></div>`).join('');

  const footerContact = [
    ['Visit', s.address],
    ['Call', s.phone],
    ['Email', s.email],
  ].filter(([, v]) => v).map(([label, v]) => `<div><b>${label}</b><span>${escHtml(v)}</span></div>`).join('\n    ');

  const html = LANDING_TEMPLATE
    .replace(/%%SCHOOL_NAME%%/g, escHtml(schoolName))
    .replace(/%%TAGLINE%%/g, escHtml(s.tagline || ''))
    .replace(/%%ADDRESS%%/g, escHtml(s.address || ''))
    .replace(/%%PHONE%%/g, escHtml(s.phone || ''))
    .replace(/%%EMAIL%%/g, escHtml(s.email || ''))
    .replace(/%%ACADEMIC_YEAR%%/g, escHtml(s.academic_year || ''))
    .replace(/%%PRIMARY%%/g, escColor(s.primary_color, '#1e40af'))
    .replace(/%%ACCENT%%/g, escColor(s.accent_color, '#f59e0b'))
    .replace(/%%LOGO%%/g, escHtml(logo))
    .replace(/%%LOGO_IMG%%/g, logo ? `<img src="${escHtml(logo)}" alt="${escHtml(schoolName)} logo">` : '')
    .replace(/%%FAVICON%%/g, logo ? `<link rel="icon" href="${escHtml(logo)}">` : '')
    .replace(/%%STATS%%/g, stats)
    .replace(/%%FOOTER_CONTACT%%/g, footerContact)
    .replace(/%%OG_IMAGE%%/g, logo ? `<meta property="og:image" content="${escHtml(`${base}${logo}`)}">` : '')
    .replace(/%%NONCE%%/g, nonce)
    .replace(/%%JSON_LD%%/g, jsonLd)
    .replace(/%%BASE_URL%%/g, escHtml(base));
  res.setHeader('Content-Security-Policy', buildCsp(nonce));
  res.send(html);
});

app.use('/uploads', express.static(path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', 'uploads')), {
  maxAge: '7d',
  dotfiles: 'deny',
  setHeaders: (res) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Content-Disposition', 'inline');
  },
}));

app.use(express.static(PUBLIC_DIR, {
  index: false,
  etag: true,
  setHeaders: (res, filePath) => {
    if (/\.(png|jpe?g|webp|gif|svg|ico)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else {
      // Revalidate HTML/JS/CSS via ETag so deploys never leave stale clients behind.
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));

// SPA fallback for /app
app.get(/^\/app(\/.*)?$/, (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

const ready = bootstrap();

function start(port = process.env.PORT || 3000) {
  return ready.then(() => new Promise((resolve) => {
    const server = app.listen(port, '0.0.0.0', () => {
      console.log(`School Management System running on http://0.0.0.0:${port} (school timezone: ${SCHOOL_TIMEZONE})`);
      resolve(server);
    });
  }));
}

if (require.main === module) {
  start().catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
}

module.exports = { app, ready, start };
