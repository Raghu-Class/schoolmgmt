/* App shell, router, login, forced password change, theme engine */
const App = {
  user: null,
  settings: {},
  perms: null,

  setSession(payload) {
    this.user = payload.user;
    this.perms = payload.permissions || this.perms;
  },

  canRead(module) {
    if (this.perms?.read) return !!this.perms.read[module];
    return (NAV_READ_FALLBACK[module] || ['admin']).includes(this.user?.role);
  },

  canWrite(module) {
    if (this.perms?.write) return !!this.perms.write[module];
    return (NAV_WRITE_FALLBACK[module] || ['admin']).includes(this.user?.role);
  },

  async loadBranding() {
    try {
      const b = await API.get('/api/settings/branding');
      this.settings = b;
      this.applyTheme(b);
      document.title = `${b.school_name || 'School'} — Portal`;
    } catch { /* offline */ }
  },

  applyTheme(s, { persistOverride = false } = {}) {
    const r = document.documentElement.style;
    if (s.primary_color) r.setProperty('--primary', s.primary_color);
    if (s.secondary_color) r.setProperty('--secondary', s.secondary_color);
    if (s.accent_color) r.setProperty('--accent', s.accent_color);
    if (s.sidebar_color) r.setProperty('--sidebar-bg', s.sidebar_color);
    if (s.font_family) r.setProperty('--font', `'${s.font_family}', system-ui, sans-serif`);
    const savedOverride = localStorage.getItem('sms_dark');
    const dark = !persistOverride && savedOverride !== null
      ? savedOverride === '1'
      : (s.dark_mode === true || s.dark_mode === '1');
    document.body.classList.toggle('dark', dark);
  },
};

// Fallbacks used only before /auth/me returns; server permissions are authoritative.
const NAV_READ_FALLBACK = {
  dashboard: ['admin', 'teacher', 'staff'], admissions: ['admin', 'staff'], students: ['admin', 'teacher', 'staff'],
  staff: ['admin', 'teacher', 'staff'], attendance: ['admin', 'teacher', 'staff'], attendance_staff: ['admin'],
  academics: ['admin', 'teacher', 'staff'], exams: ['admin', 'teacher', 'staff'], fees: ['admin', 'staff'],
  activities: ['admin', 'teacher', 'staff'], transport: ['admin', 'teacher', 'staff'],
  messages: ['admin', 'teacher', 'staff'], settings: ['admin'],
};
const NAV_WRITE_FALLBACK = {
  settings: ['admin'], admissions: ['admin', 'staff'], students: ['admin', 'staff'],
  staff: ['admin'], attendance: ['admin', 'teacher'], attendance_staff: ['admin'],
  classes: ['admin'], subjects: ['admin'], curriculum: ['admin', 'teacher'],
  exams: ['admin', 'teacher'], exam_terms: ['admin'], activities: ['admin', 'teacher'],
  fees: ['admin', 'staff'], transport: ['admin', 'staff'], messages: ['admin', 'teacher', 'staff'],
  announcements: ['admin'],
};

/* ---------- NAV CONFIG (role-filtered) ---------- */
const NAV = [
  { section: 'Overview' },
  { hash: '#/', label: 'Dashboard', icon: 'dashboard', module: 'dashboard', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/', label: 'My Children', icon: 'students', roles: ['parent'] },
  { section: 'People' },
  { hash: '#/admissions', label: 'Admissions', icon: 'admissions', module: 'admissions', roles: ['admin', 'staff'] },
  { hash: '#/students', label: 'Students', icon: 'students', module: 'students', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/staff', label: 'Staff Directory', icon: 'staff', module: 'staff', roles: ['admin', 'teacher', 'staff'] },
  { section: 'Operations' },
  { hash: '#/attendance', label: 'Attendance', icon: 'attendance', module: 'attendance', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/academics', label: 'Academics', icon: 'academics', module: 'academics', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/exams', label: 'Exams & Results', icon: 'exams', module: 'exams', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/fees', label: 'Fees', icon: 'fees', module: 'fees', roles: ['admin', 'staff'] },
  { hash: '#/activities', label: 'Activities', icon: 'activities', module: 'activities', roles: ['admin', 'teacher', 'staff'] },
  { hash: '#/transport', label: 'Transport', icon: 'transport', module: 'transport', roles: ['admin', 'teacher', 'staff'] },
  { section: 'Engagement' },
  { hash: '#/messages', label: 'WhatsApp', icon: 'whatsapp', module: 'messages', roles: ['admin', 'teacher', 'staff'] },
  { section: 'System' },
  { hash: '#/settings', label: 'Settings & Branding', icon: 'settings', module: 'settings', roles: ['admin'] },
];

const TITLES = {
  '#/': 'Dashboard', '#/admissions': 'Admissions', '#/students': 'Students', '#/staff': 'Staff Directory',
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
        ${s.logo ? `<img src="${esc(s.logo)}" alt="" style="width:52px;height:52px;border-radius:12px;background:#fff;padding:4px">` : `<div class="brand-mark" style="width:52px;height:52px;font-size:22px">${esc(initials(s.school_name))}</div>`}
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
          ${s.logo ? `<img src="${esc(s.logo)}" alt="">` : `<div class="brand-mark" style="width:46px;height:46px">${esc(initials(s.school_name))}</div>`}
          <div><b style="font-size:16px">${esc(s.school_name || 'School Portal')}</b><div style="font-size:12.5px;color:var(--text-muted)">Sign in to continue</div></div>
        </div>
        <div class="card card-pad">
          <form id="loginForm">
            ${fld('Username', inp('username', '', 'required maxlength="150" autocomplete="username" placeholder="Enter your username"'))}
            ${fld('Password', inp('password', '', 'required maxlength="128" type="password" autocomplete="current-password" placeholder="••••••••"'))}
            <button class="btn btn-primary" style="width:100%;padding:11px" type="submit" id="loginBtn">Sign in</button>
          </form>
          <div id="loginErr" role="alert" style="color:var(--danger);font-size:13px;margin-top:10px;display:none"></div>
        </div>
        ${s.demo_mode ? `<div class="demo-box">
          <b>Demo accounts</b><br>
          Admin: <code>admin / admin123</code> · Teacher: <code>teacher / teacher123</code><br>
          Staff: <code>staff / staff123</code> · Parent: <code>parent / parent123</code>
        </div>` : ''}
        <div style="margin-top:14px;font-size:12.5px;color:var(--text-muted)"><a href="/">← Visit public website</a></div>
      </div>
    </div>
  </div>`;
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#loginBtn'); btn.disabled = true; btn.textContent = 'Signing in…';
    $('#loginErr').style.display = 'none';
    try {
      const res = await API.post('/api/auth/login', formValues($('#loginForm')));
      API.setToken(res.token);
      App.setSession(res);
      if (res.user.must_change_password) {
        location.hash = '#/change-password';
        renderChangePassword(true);
      } else {
        location.hash = '#/';
        boot();
      }
    } catch (err) {
      const e2 = $('#loginErr'); e2.textContent = err.message; e2.style.display = 'block';
    } finally {
      btn.disabled = false; btn.textContent = 'Sign in';
    }
  });
}

/* ---------- PASSWORD CHANGE (forced on temp passwords + self-service) ---------- */
function changePasswordFormHtml(forced) {
  return `
    ${forced ? `<p style="margin-top:0;color:var(--text-muted);font-size:13.5px">Your account uses a temporary password. Choose a new password to continue.</p>` : ''}
    <form id="pwForm">
      ${fld('Current password', inp('current_password', '', 'required type="password" maxlength="128" autocomplete="current-password"'))}
      ${fld('New password (min 8 characters)', inp('new_password', '', 'required type="password" minlength="8" maxlength="128" autocomplete="new-password"'))}
      ${fld('Confirm new password', inp('confirm_password', '', 'required type="password" minlength="8" maxlength="128" autocomplete="new-password"'))}
      <div id="pwErr" role="alert" style="color:var(--danger);font-size:13px;display:none"></div>
      <button class="btn btn-primary" id="pwSubmit" type="submit" style="width:100%;margin-top:6px">Update password</button>
    </form>
    ${!forced ? `<button class="btn btn-outline" id="pwCancel" type="button" style="width:100%;margin-top:8px">Cancel</button>` : `<button class="btn btn-outline" id="pwLogout" type="button" style="width:100%;margin-top:8px">Sign out</button>`}`;
}

function wirePasswordForm(root, { onCancel }) {
  $('#pwForm', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('#pwErr', root);
    errBox.style.display = 'none';
    const f = formValues($('#pwForm', root));
    if (f.new_password !== f.confirm_password) {
      errBox.textContent = 'New passwords do not match';
      errBox.style.display = 'block';
      return;
    }
    const btn = $('#pwSubmit', root);
    btn.disabled = true; btn.textContent = 'Updating…';
    try {
      const res = await API.post('/api/auth/change-password', {
        current_password: f.current_password, new_password: f.new_password,
      });
      API.setToken(res.token); // rotate token; all other sessions are revoked
      App.setSession(res);
      closeModal();
      toast('Password updated. Other sessions have been signed out.');
      location.hash = '#/';
      boot();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.style.display = 'block';
    } finally {
      btn.disabled = false; btn.textContent = 'Update password';
    }
  });
  $('#pwCancel', root)?.addEventListener('click', () => (onCancel ? onCancel() : closeModal()));
  $('#pwLogout', root)?.addEventListener('click', logout);
}

function renderChangePassword(forced = true) {
  closeModal();
  const s = App.settings;
  document.getElementById('root').innerHTML = `
    <div class="login-wrap" style="grid-template-columns:1fr">
      <div class="login-form-side" style="min-height:100vh">
        <div class="login-card">
          <div class="logo-row">
            <div class="brand-mark" style="width:46px;height:46px">${icon('lock', 20)}</div>
            <div><b style="font-size:16px">${esc(s.school_name || 'School Portal')}</b><div style="font-size:12.5px;color:var(--text-muted)">Account security</div></div>
          </div>
          <div class="card card-pad" id="pwCard">${changePasswordFormHtml(forced)}</div>
        </div>
      </div>
    </div>`;
  wirePasswordForm($('#pwCard'), {
    onCancel: () => { location.hash = '#/'; boot(); },
  });
}

function openAccountModal() {
  const u = App.user;
  const bd = el('div');
  bd.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px">
      <span class="avatar">${esc(initials(u.name))}</span>
      <div><b>${esc(u.name)}</b><div style="font-size:12.5px;color:var(--text-muted)">${esc(u.username)} · ${esc(u.role)}</div></div>
    </div>
    <div id="acctPw" style="display:none;margin-bottom:12px">${changePasswordFormHtml(false)}</div>
    <button class="btn btn-outline" id="acctChangePw" type="button" style="width:100%">${icon('lock', 14)} Change password</button>`;
  openModal({
    title: 'My Account',
    body: bd,
    footer: [cancelBtn()],
  });
  $('#acctChangePw').addEventListener('click', () => {
    $('#acctPw').style.display = '';
    $('#acctChangePw').style.display = 'none';
    wirePasswordForm($('#acctPw'), {});
  });
}

async function logout() {
  try { if (API.hasToken()) await API.post('/api/auth/logout'); } catch { /* best effort */ }
  API.setToken(null);
  App.user = null;
  App.perms = null;
  closeModal();
  location.hash = '#/login';
  renderLogin();
}

/* ---------- SHELL ---------- */
function renderShell() {
  const role = App.user.role;
  const s = App.settings;
  const visible = NAV.filter((n) => !n.roles || (n.roles.includes(role) && (!n.module || App.canRead(n.module))));
  const navHtml = visible.map((n, i) => {
    if (!n.section) {
      return `<button class="nav-item" type="button" data-nav="${n.hash}">${icon(n.icon)}<span>${n.label}</span></button>`;
    }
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
        <button class="hamburger" id="hamBtn" type="button" aria-label="Open navigation">${icon('menu', 22)}</button>
        <h1 id="pageTitle"></h1>
        <div class="topbar-spacer"></div>
        <button class="icon-btn" id="darkToggle" type="button" title="Toggle dark mode" aria-label="Toggle dark mode">${icon(document.body.classList.contains('dark') ? 'sun' : 'moon', 18)}</button>
        <button class="user-chip" id="userChip" type="button" title="Account & password" style="background:none;border:none;cursor:pointer;text-align:left">
          <span class="avatar">${esc(initials(App.user.name))}</span>
          <div class="uname"><div style="font-size:13px;font-weight:600">${esc(App.user.name)}</div><div class="role">${esc(App.user.role)}</div></div>
        </button>
        <button class="btn btn-outline btn-sm" id="logoutBtn" type="button">${icon('logout', 14)} <span class="uname">Logout</span></button>
      </div>
      <div class="content" id="view"></div>
    </div>
  </div>`;

  $('#hamBtn').addEventListener('click', () => { $('#sidebar').classList.add('open'); $('#backdrop').style.display = 'block'; });
  $('#backdrop').addEventListener('click', () => { $('#sidebar').classList.remove('open'); $('#backdrop').style.display = 'none'; });
  $('#logoutBtn').addEventListener('click', logout);
  $('#userChip').addEventListener('click', openAccountModal);
  $('#darkToggle').addEventListener('click', () => {
    const dark = document.body.classList.toggle('dark');
    localStorage.setItem('sms_dark', dark ? '1' : '0');
    $('#darkToggle').innerHTML = icon(dark ? 'sun' : 'moon', 18);
  });
  $$('#sideNav .nav-item').forEach((b) => b.addEventListener('click', () => {
    location.hash = b.dataset.nav;
    $('#sidebar').classList.remove('open'); $('#backdrop').style.display = 'none';
  }));
}

/* ---------- ROUTER ---------- */
let routeSeq = 0;
async function route() {
  const seq = ++routeSeq;
  const hash = location.hash || '#/';
  const view = $('#view');
  if (!view) return;
  $$('#sideNav .nav-item').forEach((b) => b.classList.toggle('active', b.dataset.nav === hash));
  $('#pageTitle').textContent = TITLES[hash] || (hash.startsWith('#/child') ? 'Student Progress' : 'Dashboard');

  try {
    if (App.user.role === 'parent') {
      if (hash.startsWith('#/child/')) return await Views.parentChild(view, Number(hash.split('/')[2]));
      return await Views.parentHome(view);
    }
    const navItem = NAV.find((n) => n.hash === hash && n.module);
    if (navItem && !App.canRead(navItem.module)) {
      view.innerHTML = `<div class="card">${emptyState('Access restricted', 'Your role does not have access to this module.')}</div>`;
      return;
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
      case '#/settings': return await Views.settings(view);
      default: return await Views.dashboard(view);
    }
  } catch (e) {
    if (seq !== routeSeq || !document.contains(view) || e.status === 401 || e.code === 'PASSWORD_CHANGE_REQUIRED') return;
    view.innerHTML = `<div class="card">${emptyState('Something went wrong', e.message)}</div>`;
  }
}

/* ---------- BOOT ---------- */
let booted = false;
async function boot() {
  await App.loadBranding();
  if (!API.hasToken()) { location.hash = '#/login'; renderLogin(); return; }
  if (!App.user) {
    try {
      const me = await API.get('/api/auth/me');
      App.setSession({ user: me, permissions: me.permissions });
    } catch { renderLogin(); return; }
  }
  if (App.user.must_change_password || location.hash === '#/change-password') {
    renderChangePassword(!!App.user.must_change_password);
    return;
  }
  if (location.hash === '#/login' || !location.hash) location.hash = '#/';
  renderShell();
  route();
  booted = true;
}

window.addEventListener('hashchange', () => {
  if (!booted) return;
  if (location.hash === '#/login') {
    if (App.user) { logout(); } else { renderLogin(); }
    return;
  }
  if (location.hash === '#/change-password') { renderChangePassword(!!App.user?.must_change_password); return; }
  if (App.user?.must_change_password) { renderChangePassword(true); return; }
  if (App.user && $('#view')) route();
});

boot();
