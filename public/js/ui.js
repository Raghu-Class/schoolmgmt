/* UI helpers: dom, toast, modal, badges, icons, formatting */
/* exported $, $$, el, esc, toast, openModal, closeModal, modalSubmit, cancelBtn, confirmDialog, badge, fmtDate, fmtDateTime, fmtMoney, todayStr, initials, personCell, emptyState, dataTable, barChart, lineChart, donut, icon */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined) continue;
    node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(c) : c);
  }
  return node;
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function toast(msg, type = 'success') {
  const t = el('div', { class: `toast ${type}`, role: 'status' }, msg);
  $('#toasts').appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(() => t.remove(), 320); }, 3400);
}

let modalKeyHandler = null;

function openModal({ title, body, footer, wide }) {
  closeModal();
  const backdrop = el('div', { class: 'modal-backdrop', onclick: (e) => { if (e.target === backdrop) closeModal(); } });
  const modal = el('div', { class: `modal${wide ? ' modal-lg' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
  modal.append(
    el('div', { class: 'modal-head' }, el('h3', {}, title), el('button', { class: 'icon-btn', type: 'button', onclick: closeModal, 'aria-label': 'Close' }, icon('x'))),
    el('div', { class: 'modal-body' }, body),
  );
  if (footer) modal.append(el('div', { class: 'modal-foot' }, footer));
  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);
  modalKeyHandler = (e) => { if (e.key === 'Escape') closeModal(); };
  document.addEventListener('keydown', modalKeyHandler);
  setTimeout(() => modal.querySelector('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button')?.focus(), 0);
  return modal;
}

function closeModal() {
  if (modalKeyHandler) { document.removeEventListener('keydown', modalKeyHandler); modalKeyHandler = null; }
  $$('.modal-backdrop').forEach((m) => m.remove());
}

// Creates a modal primary action button that enforces native form validation and
// disables itself while the async request is in flight (prevents double-submits).
function modalSubmit(label, formSelector, onSubmit, { danger = false } = {}) {
  const btn = el('button', {
    class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`,
    type: 'button',
    onclick: async () => {
      const form = typeof formSelector === 'string' ? $(formSelector) : formSelector;
      if (form && !form.reportValidity()) return;
      if (btn.disabled) return;
      const original = btn.textContent;
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      btn.textContent = 'Saving…';
      try {
        await onSubmit();
      } catch (e) {
        toast(e.message, 'error');
      } finally {
        btn.disabled = false;
        btn.removeAttribute('aria-busy');
        btn.textContent = original;
      }
    },
  }, label);
  return btn;
}

const cancelBtn = () => el('button', { class: 'btn btn-outline', type: 'button', onclick: closeModal }, 'Cancel');

function confirmDialog(message, onYes, danger = true) {
  const run = modalSubmit('Confirm', null, async () => { closeModal(); await onYes(); }, { danger });
  openModal({
    title: 'Please confirm',
    body: el('p', { style: { margin: '4px 0 6px', color: 'var(--text-muted)' } }, message),
    footer: [cancelBtn(), run],
  });
}

/* status -> badge color map */
const BADGE_MAP = {
  present: 'green', absent: 'red', late: 'amber', leave: 'purple',
  active: 'green', inactive: 'gray', on_leave: 'amber', left: 'gray', alumni: 'blue',
  applied: 'blue', under_review: 'amber', interview: 'purple', approved: 'teal', enrolled: 'green', rejected: 'red',
  pending: 'amber', partial: 'blue', paid: 'green', overdue: 'red',
  upcoming: 'blue', ongoing: 'amber', completed: 'green', cancelled: 'red',
  planned: 'gray', in_progress: 'amber',
  queued: 'gray', opened: 'blue', sent: 'green', failed: 'red',
  teaching: 'blue', non_teaching: 'gray',
  term: 'blue', monthly: 'teal', annual: 'purple', one_time: 'gray',
  event: 'blue', sport: 'green', club: 'purple', cultural: 'amber', academic: 'teal', trip: 'red',
  admin: 'red', teacher: 'blue', staff: 'gray', parent: 'teal',
};
function badge(status) {
  const label = String(status ?? '—').replace(/_/g, ' ');
  return `<span class="badge ${BADGE_MAP[status] || 'gray'}">${esc(label)}</span>`;
}

// Date-only strings (YYYY-MM-DD) render without timezone shifting; SQLite UTC
// timestamps ("YYYY-MM-DD HH:MM:SS") are parsed explicitly as UTC.
function parseStoredDate(d) {
  if (!d) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return new Date(`${d}T00:00:00`);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(d)) return new Date(`${d.replace(' ', 'T')}Z`);
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function fmtDate(d) {
  if (!d) return '—';
  const dt = parseStoredDate(d);
  return dt ? dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : esc(d);
}

function fmtDateTime(d) {
  if (!d) return '—';
  const dt = parseStoredDate(d);
  if (!dt) return esc(d);
  return dt.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

function fmtMoney(n, currency = '₹') {
  const num = Number(n || 0);
  const hasPaise = Math.abs(num % 1) > 1e-9;
  return currency + num.toLocaleString('en-IN', { minimumFractionDigits: hasPaise ? 2 : 0, maximumFractionDigits: 2 });
}

// Local calendar date (never UTC-shifted early in the morning).
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function initials(name) {
  return String(name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
}
function personCell(name, sub) {
  return `<div class="person"><span class="avatar-sm">${esc(initials(name))}</span><div class="meta"><b>${esc(name)}</b><span>${esc(sub || '')}</span></div></div>`;
}

function emptyState(msg, hint) {
  return `<div class="empty">${icon('inbox')}<div><b>${esc(msg)}</b></div>${hint ? `<div style="font-size:12.5px;margin-top:4px">${esc(hint)}</div>` : ''}</div>`;
}

/* Table builder */
function dataTable(columns, rows, opts = {}) {
  if (!rows.length) return emptyState(opts.empty || 'Nothing here yet', opts.hint);
  const thead = columns.map((c) => `<th class="${c.num ? 'num' : ''}">${esc(c.label)}</th>`).join('');
  const tbody = rows.map((r) => `<tr>${columns.map((c) => `<td class="${c.num ? 'num' : ''}">${c.render ? c.render(r) : esc(r[c.key] ?? '—')}</td>`).join('')}</tr>`).join('');
  return `<div class="table-wrap"><table class="tbl"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table></div>`;
}

/* Tiny SVG chart helpers */
function barChart(data, { height = 160, color = 'var(--primary)', format = (v) => v } = {}) {
  if (!data.length) return emptyState('No data');
  const max = Math.max(...data.map((d) => d.value), 1);
  const w = Math.max(data.length * 56, 240);
  const bars = data.map((d, i) => {
    const h = Math.max((d.value / max) * (height - 34), 3);
    const x = i * 56 + 14;
    return `<g>
      <rect x="${x}" y="${height - 20 - h}" width="30" height="${h}" rx="5" fill="${color}"></rect>
      <text x="${x + 15}" y="${height - 4}" text-anchor="middle" font-size="9.5" fill="var(--text-muted)">${esc(String(d.label).slice(0, 7))}</text>
      <text x="${x + 15}" y="${height - 26 - h}" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--text)">${esc(format(d.value))}</text>
    </g>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${height}" width="100%" style="max-width:100%" role="img">${bars}</svg>`;
}
function lineChart(data, { height = 160, color = 'var(--secondary)' } = {}) {
  if (data.length < 2) return emptyState('Not enough data');
  const w = 560, pad = 26;
  const max = Math.max(...data.map((d) => d.value), 1);
  const min = Math.min(...data.map((d) => d.value), 0);
  const span = max - min || 1;
  const pts = data.map((d, i) => [pad + (i * (w - pad * 2)) / (data.length - 1), height - 24 - ((d.value - min) / span) * (height - 50)]);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const dots = pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="${color}"><title>${esc(data[i].label)}: ${esc(data[i].value)}</title></circle>`).join('');
  return `<svg viewBox="0 0 ${w} ${height}" width="100%" role="img">
    <path d="${path}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round"/>${dots}
  </svg>`;
}
function donut(segments, { size = 150 } = {}) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  if (!total) return emptyState('No data');
  const r = 55, cx = 70, cy = 70, C = 2 * Math.PI * r;
  let offset = 0;
  const colors = ['#16a34a', '#dc2626', '#d97706', '#7c3aed', '#0284c7', '#6b7280'];
  const circles = segments.map((s, i) => {
    const frac = s.value / total;
    const dash = `${frac * C} ${C}`;
    const circle = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${s.color || colors[i % colors.length]}" stroke-width="20"
      stroke-dasharray="${dash}" stroke-dashoffset="${-offset * C}" transform="rotate(-90 ${cx} ${cy})"/>`;
    offset += frac;
    return circle;
  }).join('');
  const legend = segments.map((s, i) => `<div style="display:flex;align-items:center;gap:7px;font-size:12.5px">
    <span style="width:10px;height:10px;border-radius:3px;background:${s.color || colors[i % colors.length]}"></span>${esc(s.label)} — <b>${esc(s.value)}</b></div>`).join('');
  return `<div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap">
    <svg viewBox="0 0 ${size - 10} ${size - 10}" width="${size - 10}">${circles}<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="20" font-weight="800" fill="var(--text)">${esc(total)}</text></svg>
    <div style="display:flex;flex-direction:column;gap:6px">${legend}</div>
  </div>`;
}

/* Inline SVG icons (stroke style) */
const ICONS = {
  dashboard: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  admissions: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zM14 2v6h6M9 13h6M9 17h6',
  students: 'M22 10L12 5 2 10l10 5 10-5zM6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5M22 10v6',
  staff: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  attendance: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  academics: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5v15z',
  exams: 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z',
  fees: 'M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  activities: 'M22 12h-4l-3 9L9 3l-3 9H2',
  transport: 'M4 16V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10M4 16h16M4 16v3a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-1h10v1a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-3M7 8h10M7 12h.01M17 12h.01M8 20v2M16 20v2',
  messages: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  announcements: 'M3 11l18-5v7l-18-5zM3 11v6a1 1 0 0 0 1 1h2l2 4h2v-4M3 11h7m11 0a3 3 0 0 1 0 6',
  search: 'M11 19v-2a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  plus: 'M12 5v14M5 12h14',
  x: 'M18 6L6 18M6 6l12 12',
  edit: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z',
  trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14zM10 11v6M14 11v6',
  menu: 'M3 12h18M3 6h18M3 18h18',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  whatsapp: 'M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.4A8.5 8.5 0 1 1 21 11.5zM9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .5c-.8-.4-1.6-1.2-2-2l.5-1-1-2H9z',
  printer: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6v-8z',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm0-15v2m0 16v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42',
  moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
};
function icon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none" aria-hidden="true"><path d="${ICONS[name] || ICONS.inbox}"/></svg>`;
}
