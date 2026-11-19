/* App shell, router, login, theme engine */
const App = {
  user: null,
  settings: {},
  canWrite(module) {
    const WRITE = {
      settings: ['admin'], admissions: ['admin', 'staff'], students: ['admin', 'staff'],
      staff: ['admin'], attendance: ['admin', 'teacher', 'staff'], attendance_staff: ['admin'],
      academics: ['admin', 'teacher'], activities: ['admin', 'teacher'], exams: ['admin', 'teacher'],
      fees: ['admin', 'staff'], transport: ['admin', 'staff'], messages: ['admin', 'teacher', 'staff'],
      announcements: ['admin'],
    };
    return (WRITE[module] || ['admin']).includes(this.user?.role);
  },

  async loadBranding() {
    try {
      const b = await API.get('/api/settings/branding');
      this.settings = b;
      this.applyTheme(b);
      document.title = `${b.school_name} — Portal`;
    } catch { /* offline */ }
  },

  applyTheme(s) {
    const r = document.documentElement.style;
    if (s.primary_color) r.setProperty('--primary', s.primary_color);
    if (s.secondary_color) r.setProperty('--secondary', s.secondary_color);
    if (s.accent_color) r.setProperty('--accent', s.accent_color);
    if (s.sidebar_color) r.setProperty('--sidebar-bg', s.sidebar_color);
    if (s.font_family) r.setProperty('--font', `'${s.font_family}', system-ui, sans-serif`);
    const dark = s.dark_mode === true || s.dark_mode === '1';
    document.body.classList.toggle('dark', dark);
  },
};

/* ---------- NAV CONFIG (role-filtered) ---------- */
const NAV = [
  { section: 'Overview' },
  { hash: '#/', label: 'Dashboard', icon: 'dashboard', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/', label: 'My Children', icon: 'students', roles: ['parent'] },
  { section: 'People' },
  { hash: '#/admissions', label: 'Admissions', icon: 'admissions', roles: ['admin', 'staff'] },
  { hash: '#/students', label: 'Students', icon: 'students', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/staff', label: 'Staff', icon: 'staff', roles: ['admin', 'teacher', 'staff'] },
  { section: 'Operations' },
  { hash: '#/attendance', label: 'Attendance', icon: 'attendance', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/academics', label: 'Academics', icon: 'academics', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/exams', label: 'Exams & Results', icon: 'exams', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/fees', label: 'Fees', icon: 'fees', roles: ['admin', 'staff'] },
  { hash: '#/activities', label: 'Activities', icon: 'activities', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/transport', label: 'Transport', icon: 'transport', roles: ['admin', 'teacher', 'staff'] },
  { section: 'Engagement' },
  { hash: '#/messages', label: 'WhatsApp', icon: 'whatsapp', roles: ['admin', 'teacher', 'staff'] },
  { section: 'System' },
  { hash: '#/settings', label: 'Settings & Branding', icon: 'settings', roles: ['admin'] },
];

const TITLES = {
  '#/': 'Dashboard', '#/admissions': 'Admissions', '#/students': 'Students', '#/staff': 'Staff Management',
  '#/attendance': 'Attendance', '#/academics': 'Academics & Curriculum', '#/exams': 'Exams & Results',
  '#/fees': 'Fee Management', '#/activities': 'Activities & Events', '#/transport': 'Transport',
  '#/messages': 'WhatsApp Messaging', '#/settings': 'Settings & Branding',
};

/* ---------- LOGIN ---------- */
function renderLogin() {
  const s = App.settings;
  document.getElementById('root').innerHTML = `
  <div class="login-wrap">
    <div class="login-hero">
      <div style="display:flex;align-items:center;gap:12px">
        ${s.logo ? `<img src="${esc(s.logo)}" style="width:52px;height:52px;border-radius:12px;background:#fff;padding:4px">` : `<div class="brand-mark" style="width:52px;height:52px;font-size:22px">${esc(initials(s.school_name))}</div>`}
        <div><div style="font-weight:800;font-size:18px">${esc(s.school_name || 'School Portal')}</div>
        <div style="opacity:.75;font-size:13px">${esc(s.tagline || '')}</div></div>
      </div>
      <h1>One portal for the entire school.</h1>
      <p>Admissions, attendance, exams, fees, transport and parent communication — beautifully organised in one secure place.</p>
      <div class="feat">${icon('attendance')} Real-time attendance & absence alerts</div>
      <div class="feat">${icon('exams')} Digital report cards & analytics</div>
      <div class="feat">${icon('whatsapp')} WhatsApp updates for parents</div>
      <div class="feat">${icon('transport')} Smart bus & route management</div>
    </div>
    <div class="login-form-side">
      <div class="login-card">
        <div class="logo-row">
          ${s.logo ? `<img src="${esc(s.logo)}">` : `<div class="brand-mark" style="width:46px;height:46px">${esc(initials(s.school_name))}</div>`}
          <div><b style="font-size:16px">${esc(s.school_name || 'School Portal')}</b><div style="font-size:12.5px;color:var(--text-muted)">Sign in to continue</div></div>
        </div>
        <div class="card card-pad">
          <form id="loginForm">
            ${fld('Username', inp('username', '', 'required autocomplete="username" placeholder="e.g. admin"'))}
            ${fld('Password', inp('password', '', 'required type="password" autocomplete="current-password" placeholder="••••••••"'))}
            <button class="btn btn-primary" style="width:100%;padding:11px" type="submit" id="loginBtn">Sign in</button>
          </form>
          <div id="loginErr" style="color:var(--danger);font-size:13px;margin-top:10px;display:none"></div>
        </div>
        <div class="demo-box">
          <b>Demo accounts</b><br>
          Admin: <code>admin / admin123</code> · Teacher: <code>teacher / teacher123</code><br>
          Staff: <code>staff / staff123</code> · Parent: <code>parent / parent123</code>
        </div>
        <div style="margin-top:14px;font-size:12.5px;color:var(--text-muted)"><a href="/" target="_blank">← Visit public website</a></div>
      </div>
    </div>
  </div>`;
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#loginBtn'); btn.disabled = true; btn.textContent = 'Signing in…';
    try {
      const res = await API.post('/api/auth/login', formValues($('#loginForm')));
      API.setToken(res.token);
      App.user = res.user;
      location.hash = '#/';
      boot();
    } catch (err) {
      const e2 = $('#loginErr'); e2.textContent = err.message; e2.style.display = 'block';
      btn.disabled = false; btn.textContent = 'Sign in';
    }
  });
}

/* ---------- SHELL ---------- */
function renderShell() {
  const role = App.user.role;
  const s = App.settings;
  const visible = NAV.filter(n => !n.roles || n.roles.includes(role));
  const navHtml = visible.map((n, i) => {
    if (!n.section) {
      return `<button class="nav-item" data-nav="${n.hash}">${icon(n.icon)}<span>${n.label}</span></button>`;
    }
    // Only render a section header if an item immediately follows it
    return visible[i + 1] && !visible[i + 1].section ? `<div class="nav-section">${n.section}</div>` : '';
  }).join('');

  document.getElementById('root').innerHTML = `
  <div class="app-shell">
    <aside class="sidebar" id="sidebar">
      <div class="sidebar-brand">
        ${s.logo ? `<img src="${esc(s.logo)}" alt="logo">` : `<div class="brand-mark">${esc(initials(s.school_name))}</div>`}
        <div><div class="brand-name">${esc(s.school_name || 'School')}</div><div class="brand-sub">${esc(s.tagline || '')}</div></div>
      </div>
      <nav id="sideNav">${navHtml}</nav>
      <div class="sidebar-footer">${esc(s.academic_year || '')} · ${esc(App.user.role)} portal</div>
    </aside>
    <div class="backdrop" id="backdrop"></div>
    <div class="main">
      <div class="topbar">
        <button class="hamburger" id="hamBtn">${icon('menu', 22)}</button>
        <h1 id="pageTitle"></h1>
        <div class="topbar-spacer"></div>
        <button class="icon-btn" id="darkToggle" title="Toggle dark mode">${icon(document.body.classList.contains('dark') ? 'sun' : 'moon', 18)}</button>
        <div class="user-chip" id="userChip">
          <span class="avatar">${esc(initials(App.user.name))}</span>
          <div class="uname"><div style="font-size:13px;font-weight:600">${esc(App.user.name)}</div><div class="role">${esc(App.user.role)}</div></div>
        </div>
        <button class="btn btn-outline btn-sm" id="logoutBtn">${icon('logout', 14)} <span class="uname">Logout</span></button>
      </div>
      <div class="content" id="view"></div>
    </div>
  </div>`;

  $('#hamBtn').addEventListener('click', () => { $('#sidebar').classList.add('open'); $('#backdrop').style.display = 'block'; });
  $('#backdrop').addEventListener('click', () => { $('#sidebar').classList.remove('open'); $('#backdrop').style.display = 'none'; });
  $('#logoutBtn').addEventListener('click', () => { API.setToken(null); location.hash = '#/login'; boot(); });
  $('#darkToggle').addEventListener('click', () => {
    document.body.classList.toggle('dark');
    $('#darkToggle').innerHTML = icon(document.body.classList.contains('dark') ? 'sun' : 'moon', 18);
  });
  $$('#sideNav .nav-item').forEach(b => b.addEventListener('click', () => {
    location.hash = b.dataset.nav;
    $('#sidebar').classList.remove('open'); $('#backdrop').style.display = 'none';
  }));
}

/* ---------- ROUTER ---------- */
async function route() {
  const hash = location.hash || '#/';
  const view = $('#view');
  // highlight nav
  $$('#sideNav .nav-item').forEach(b => b.classList.toggle('active', b.dataset.nav === hash || (hash === '#/' && b.dataset.nav === '#/')));
  $('#pageTitle').textContent = TITLES[hash] || (hash.startsWith('#/child') ? 'Student Progress' : 'Dashboard');

  try {
    if (App.user.role === 'parent') {
      if (hash.startsWith('#/child/')) return await Views.parentChild(view, hash.split('/')[2]);
      return await Views.parentHome(view);
    }
    switch (hash) {
      case '#/': return await Views.dashboard(view);
      case '#/admissions': return await Views.admissions(view);
      case '#/students': return await Views.students(view);
      case '#/staff': return await Views.staff(view);
      case '#/attendance': return await Views.attendance(view);
      case '#/academics': return await Views.academics(view);
      case '#/exams': return await Views.exams(view);
      case '#/fees': return await Views.fees(view);
      case '#/activities': return await Views.activities(view);
      case '#/transport': return await Views.transport(view);
      case '#/messages': return await Views.messages(view);
      case '#/settings': return App.user.role === 'admin' ? await Views.settings(view) : (view.innerHTML = emptyState('Admin only'));
      default: return await Views.dashboard(view);
    }
  } catch (e) {
    view.innerHTML = `<div class="card">${emptyState('Something went wrong', e.message)}</div>`;
  }
}

/* ---------- BOOT ---------- */
async function boot() {
  await App.loadBranding();
  if (!API.hasToken()) { location.hash = '#/login'; renderLogin(); return; }
  if (!App.user) {
    try { App.user = await API.get('/api/auth/me'); }
    catch { renderLogin(); return; }
  }
  if (location.hash === '#/login' || !location.hash) location.hash = '#/';
  renderShell();
  route();
}

window.addEventListener('hashchange', () => {
  if (location.hash === '#/login') { API.setToken(null); App.user = null; renderLogin(); return; }
  if (App.user && $('#view')) route();
});

boot();
