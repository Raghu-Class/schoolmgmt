const express = require('express');
const path = require('path');
const fs = require('fs');
const { seed } = require('./seed');
const { allSettings } = require('./db');
const { authRequired } = require('./auth');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.disable('x-powered-by');
app.set('trust proxy', true);

// Seed database on first run
seed();

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ---------- API ----------

// Parents are restricted to a strict allowlist of endpoints
const PARENT_ALLOWED = [
  /^\/api\/auth\//, /^\/api\/settings\/branding/, /^\/api\/parent\//,
  /^\/api\/announcements/, /^\/api\/students\/\d+$/, /^\/api\/attendance\/student\/\d+$/,
  /^\/api\/results\/student\/\d+$/,
];
app.use('/api', (req, res, next) => {
  if (req.path === '/auth/login' || req.path === '/settings/branding') return next();
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) {
    try {
      const payload = require('jsonwebtoken').verify(token, require('./auth').JWT_SECRET);
      if (payload.role === 'parent' && !PARENT_ALLOWED.some(rx => rx.test(req.originalUrl.split('?')[0]))) {
        return res.status(403).json({ error: 'Parent accounts can only access the parent portal' });
      }
    } catch { /* let authRequired handle it */ }
  }
  next();
});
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
// eslint-disable-next-line no-unused-vars
app.use('/api', (err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

// ---------- SEO: robots, sitemap ----------
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /$\nAllow: /about\nDisallow: /app\nDisallow: /api\nSitemap: ${req.protocol}://${req.get('host')}/sitemap.xml\n`);
});

app.get('/sitemap.xml', (req, res) => {
  const base = `${req.protocol}://${req.get('host')}`;
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${base}/</loc><changefreq>monthly</changefreq><priority>1.0</priority></url>
</urlset>`);
});

// Landing page with dynamic school branding + SEO meta
app.get('/', (req, res) => {
  const s = allSettings();
  let html = fs.readFileSync(path.join(PUBLIC_DIR, 'landing.html'), 'utf8');
  const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const base = `${req.protocol}://${req.get('host')}`;
  html = html
    .replace(/%%SCHOOL_NAME%%/g, esc(s.school_name || 'School Management Portal'))
    .replace(/%%TAGLINE%%/g, esc(s.tagline || ''))
    .replace(/%%ADDRESS%%/g, esc(s.address || ''))
    .replace(/%%PHONE%%/g, esc(s.phone || ''))
    .replace(/%%EMAIL%%/g, esc(s.email || ''))
    .replace(/%%PRIMARY%%/g, esc(s.primary_color || '#1e40af'))
    .replace(/%%ACCENT%%/g, esc(s.accent_color || '#f59e0b'))
    .replace(/%%LOGO%%/g, esc(s.logo || ''))
    .replace(/%%BASE_URL%%/g, esc(base));
  res.send(html);
});

app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads'), { maxAge: '7d' }));
app.use(express.static(PUBLIC_DIR, { maxAge: '1h', index: false }));

// SPA fallback for /app
app.get(/^\/app(\/.*)?$/, (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => console.log(`School Management System running on http://0.0.0.0:${PORT}`));
}
module.exports = app;
