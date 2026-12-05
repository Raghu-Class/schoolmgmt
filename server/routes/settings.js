const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { allSettings, setSetting, audit } = require('../db');
const { authRequired, canWrite } = require('../auth');

const router = express.Router();

const uploadDir = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `logo-${Date.now()}${ext}`);
    },
  }),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/^image\/(png|jpe?g|webp|svg\+xml|gif)$/.test(file.mimetype)) cb(null, true);
    else cb(new Error('Only image files are allowed'));
  },
});

const EDITABLE_KEYS = [
  'school_name', 'tagline', 'address', 'phone', 'email', 'website', 'logo',
  'primary_color', 'secondary_color', 'accent_color', 'sidebar_color',
  'font_family', 'dark_mode', 'academic_year', 'currency', 'whatsapp_enabled',
];

// Public branding (used by login page + SEO landing page, no auth)
router.get('/branding', (req, res) => {
  const s = allSettings();
  res.json({
    school_name: s.school_name, tagline: s.tagline, logo: s.logo,
    primary_color: s.primary_color, secondary_color: s.secondary_color,
    accent_color: s.accent_color, sidebar_color: s.sidebar_color,
    font_family: s.font_family, dark_mode: s.dark_mode === '1',
    address: s.address, phone: s.phone, email: s.email, website: s.website,
    currency: s.currency || '₹',
  });
});

router.get('/', authRequired, (req, res) => {
  res.json(allSettings());
});

router.put('/', authRequired, canWrite('settings'), (req, res) => {
  const body = req.body || {};
  for (const key of EDITABLE_KEYS) {
    if (body[key] !== undefined) setSetting(key, body[key]);
  }
  audit(req.user.id, 'update_settings', 'settings', null, Object.keys(body));
  res.json(allSettings());
});

router.post('/logo', authRequired, canWrite('settings'), upload.single('logo'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const rel = `/uploads/${req.file.filename}`;
  const old = allSettings().logo;
  if (old && old.startsWith('/uploads/')) {
    const oldPath = path.join(__dirname, '..', '..', old);
    fs.promises.unlink(oldPath).catch(() => {});
  }
  setSetting('logo', rel);
  audit(req.user.id, 'upload_logo', 'settings', null, { file: rel });
  res.json({ logo: rel });
});

module.exports = router;
