const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { db, allSettings, setSetting, audit } = require('../db');
const { canRead, canWrite } = require('../auth');
const { httpError, cleanStr, SCHOOL_TIMEZONE } = require('../util');

const router = express.Router();

const uploadDir = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads'));
fs.mkdirSync(uploadDir, { recursive: true });

// Raster formats only: uploaded SVG/HTML payloads are rejected to avoid active content hosting.
const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const EXT_BY_MIME = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };

function sniffImageType(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.length >= 6 && ['GIF87a', 'GIF89a'].includes(buf.toString('ascii', 0, 6))) return 'image/gif';
  return null;
}

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => {
      const ext = EXT_BY_MIME[file.mimetype] || '.png';
      cb(null, `logo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
    },
  }),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIMES.has(file.mimetype)) cb(null, true);
    else cb(httpError(400, 'Only PNG, JPEG, WebP or GIF images are allowed (SVG is not accepted)'));
  },
});

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const LOGO_PATH = /^\/(uploads|img)\/[A-Za-z0-9._-]+$/;
const VALIDATORS = {
  school_name: (v) => { const s = cleanStr(v); if (!s || s.length > 200) throw httpError(400, 'School name is required (max 200 chars)'); return s; },
  tagline: (v) => cleanStr(v)?.slice(0, 300) ?? '',
  address: (v) => cleanStr(v)?.slice(0, 500) ?? '',
  phone: (v) => cleanStr(v)?.slice(0, 40) ?? '',
  email: (v) => { const s = cleanStr(v) || ''; if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw httpError(400, 'Invalid school email'); return s; },
  website: (v) => { const s = cleanStr(v) || ''; if (s && !/^https?:\/\//i.test(s)) throw httpError(400, 'Website must start with http:// or https://'); return s; },
  logo: (v) => { const s = cleanStr(v) || ''; if (s && !LOGO_PATH.test(s)) throw httpError(400, 'Invalid logo path'); return s; },
  primary_color: (v) => { if (!HEX_COLOR.test(v)) throw httpError(400, 'primary_color must be a 6-digit hex color'); return v; },
  secondary_color: (v) => { if (!HEX_COLOR.test(v)) throw httpError(400, 'secondary_color must be a 6-digit hex color'); return v; },
  accent_color: (v) => { if (!HEX_COLOR.test(v)) throw httpError(400, 'accent_color must be a 6-digit hex color'); return v; },
  sidebar_color: (v) => { if (!HEX_COLOR.test(v)) throw httpError(400, 'sidebar_color must be a 6-digit hex color'); return v; },
  font_family: (v) => { if (!['Inter', 'Georgia', 'Verdana', 'system-ui'].includes(v)) throw httpError(400, 'Unsupported font family'); return v; },
  dark_mode: (v) => (v === true || v === '1' || v === 1 ? '1' : '0'),
  academic_year: (v) => { const s = cleanStr(v); if (!s || s.length > 20) throw httpError(400, 'Academic year is required (max 20 chars)'); return s; },
  currency: (v) => { const s = cleanStr(v) || '₹'; if ([...s].length > 3) throw httpError(400, 'Currency symbol must be at most 3 characters'); return s; },
  whatsapp_enabled: (v) => (v === true || v === '1' || v === 1 ? '1' : '0'),
  stat_students: (v) => cleanStr(v)?.slice(0, 20) ?? '',
  stat_teachers: (v) => cleanStr(v)?.slice(0, 20) ?? '',
  stat_pass_rate: (v) => cleanStr(v)?.slice(0, 20) ?? '',
  stat_clubs: (v) => cleanStr(v)?.slice(0, 20) ?? '',
};

// Public branding (used by login page + SPA theme, no auth)
router.get('/branding', (req, res) => {
  const s = allSettings();
  res.json({
    school_name: s.school_name,
    tagline: s.tagline,
    logo: s.logo,
    primary_color: s.primary_color,
    secondary_color: s.secondary_color,
    accent_color: s.accent_color,
    sidebar_color: s.sidebar_color,
    font_family: s.font_family,
    dark_mode: s.dark_mode === '1',
    address: s.address,
    phone: s.phone,
    email: s.email,
    website: s.website,
    academic_year: s.academic_year || '',
    currency: s.currency || '₹',
    demo_mode: s.demo_mode === '1',
    timezone: SCHOOL_TIMEZONE,
  });
});

router.get('/', canRead('settings'), (req, res) => {
  res.json(allSettings());
});

router.put('/', canWrite('settings'), (req, res) => {
  const body = req.body || {};
  const updates = {};
  for (const [key, validate] of Object.entries(VALIDATORS)) {
    if (body[key] !== undefined) updates[key] = validate(body[key]);
  }
  db.transaction(() => {
    for (const [key, value] of Object.entries(updates)) setSetting(key, value);
  })();
  audit(req.user.id, 'update_settings', 'settings', null, Object.keys(updates));
  res.json(allSettings());
});

router.post('/logo', canWrite('settings'), upload.single('logo'), (req, res) => {
  if (!req.file) throw httpError(400, 'No file uploaded');
  const filePath = req.file.path;
  try {
    const buf = fs.readFileSync(filePath);
    const actualType = sniffImageType(buf);
    if (!actualType || actualType !== req.file.mimetype) {
      throw httpError(400, 'Uploaded file content does not match a valid PNG, JPEG, WebP or GIF image');
    }
  } catch (err) {
    fs.promises.unlink(filePath).catch(() => {});
    throw err;
  }

  const rel = `/uploads/${req.file.filename}`;
  const old = allSettings().logo;
  if (old && LOGO_PATH.test(old) && old.startsWith('/uploads/')) {
    // Basename + resolved directory check prevents path traversal outside uploads/.
    const oldPath = path.resolve(uploadDir, path.basename(old));
    if (oldPath.startsWith(uploadDir + path.sep)) fs.promises.unlink(oldPath).catch(() => {});
  }
  setSetting('logo', rel);
  audit(req.user.id, 'upload_logo', 'settings', null, { file: rel });
  res.json({ logo: rel });
});

module.exports = router;
