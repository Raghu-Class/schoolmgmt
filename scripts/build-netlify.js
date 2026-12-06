#!/usr/bin/env node
'use strict';
// Zero-dependency Netlify build: copies public/ into dist-netlify/ and generates
// _redirects so Netlify's CDN serves static assets while proxying the stateful
// Express + SQLite backend (API, uploads, SEO landing, robots, sitemap) same-origin.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pubDir = path.join(root, 'public');
const outDir = process.env.NETLIFY_OUT_DIR
  ? path.resolve(process.env.NETLIFY_OUT_DIR)
  : path.join(root, 'dist-netlify');
if (outDir === root || outDir === pubDir || outDir === path.parse(outDir).root) {
  console.error('[netlify] Refusing unsafe NETLIFY_OUT_DIR:', outDir);
  process.exit(1);
}

const rawBackend = String(process.env.BACKEND_ORIGIN || '').trim().replace(/\/+$/, '');
if (rawBackend && !/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(rawBackend)) {
  console.error('[netlify] BACKEND_ORIGIN must be an https:// origin without a path, e.g. https://schoolmgmt-api.onrender.com');
  process.exit(1);
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.cpSync(pubDir, outDir, { recursive: true });

const lines = [];
if (rawBackend) {
  lines.push(
    `# Proxied to the persistent Node + SQLite backend (${rawBackend})`,
    `/api/* ${rawBackend}/api/:splat 200!`,
    `/uploads/* ${rawBackend}/uploads/:splat 200!`,
    `/robots.txt ${rawBackend}/robots.txt 200!`,
    `/sitemap.xml ${rawBackend}/sitemap.xml 200!`,
    `/ ${rawBackend}/ 200!`,
    '',
    '# SPA shell + hash routes',
    '/app /index.html 200',
    '/app/* /index.html 200',
  );
  console.log(`[netlify] Built dist-netlify/ with same-origin backend proxy -> ${rawBackend}`);
} else {
  lines.push(
    '# BACKEND_ORIGIN is not set: API/login will not work until BACKEND_ORIGIN is configured.',
    '/app /index.html 200',
    '/app/* /index.html 200',
    '/ /index.html 200',
  );
  console.warn('[netlify] WARNING: BACKEND_ORIGIN is not set. Static assets will deploy, but sign-in and the API');
  console.warn('[netlify] require a persistent Node + SQLite backend. Set BACKEND_ORIGIN in Netlify -> Environment variables.');
}

fs.writeFileSync(path.join(outDir, '_redirects'), lines.join('\n') + '\n');
console.log(`[netlify] Wrote ${path.relative(root, path.join(outDir, '_redirects'))}`);
