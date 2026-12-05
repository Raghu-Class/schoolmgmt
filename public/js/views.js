/* Views: each returns HTML string; wire() functions attach handlers */
/* exported Views, fld, inp, sel, formValues, statCard, sameId */
const Views = {};

function fld(label, inner) { return `<div class="field"><label>${esc(label)}</label>${inner}</div>`; }
function inp(name, value = '', attrs = '') { return `<input class="input" name="${name}" value="${esc(value ?? '')}" ${attrs}>`; }
function sel(name, options, value = '', attrs = '') {
  return `<select class="input" name="${name}" ${attrs}>${options.map((o) => {
    const [v, label] = Array.isArray(o) ? o : [o, o];
    return `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(label)}</option>`;
  }).join('')}</select>`;
}
function formValues(form) {
  const out = {};
  new FormData(form).forEach((v, k) => { out[k] = v === '' ? null : v; });
  return out;
}
function statCard(iconName, color, value, label, sub = '') {
  return `<div class="card stat-card"><div class="stat-icon" style="background:${color}">${icon(iconName, 21)}</div>
    <div><div class="stat-value">${esc(value)}</div><div class="stat-label">${esc(label)}</div>${sub ? `<div class="stat-sub" style="color:var(--text-muted)">${esc(sub)}</div>` : ''}</div></div>`;
}
const sameId = (a, b) => Number(a) === Number(b);

/* ============ DASHBOARD ============ */
Views.dashboard = async (root) => {
  const d = await API.get('/api/dashboard');
  const cur = App.settings.currency || '₹';
  const attMap = Object.fromEntries(d.attToday.map((a) => [a.status, a.c]));
  const attTotal = d.attToday.reduce((a, s) => a + s.c, 0);
  const attPct = attTotal ? Math.round(((attMap.present || 0) + (attMap.late || 0) * 0.5) / attTotal * 100) : null;
  const hasFinance = !!d.fees;
  const hasPipeline = Array.isArray(d.admissionPipeline);

  root.innerHTML = `
  <div class="grid stats" style="margin-bottom:20px">
    ${statCard('students', 'linear-gradient(135deg,#1e40af,#3b82f6)', d.students, 'Active Students')}
    ${statCard('staff', 'linear-gradient(135deg,#0f766e,#14b8a6)', d.staff ?? d.teachers, d.staff != null ? 'Staff Members' : 'Teaching Staff', d.staff != null ? `${d.teachers} teaching` : 'Active educators')}
    ${statCard('attendance', 'linear-gradient(135deg,#7c3aed,#a78bfa)', attPct != null ? `${attPct}%` : '—', 'Student Attendance Today', attTotal ? `${attMap.present || 0} present · ${attMap.absent || 0} absent` : 'Not marked yet')}
    ${hasFinance ? statCard('fees', 'linear-gradient(135deg,#b45309,#f59e0b)', fmtMoney(d.fees.totalCollected, cur), 'Fees Collected', `${fmtMoney(d.fees.outstanding, cur)} outstanding`) : ''}
  </div>
  <div class="grid two" style="margin-bottom:20px">
    <div class="card"><div class="card-title"><h3>Attendance trend (14 days)</h3></div>
      <div class="card-pad">${lineChart(d.weeklyAttendance.map((w) => ({ label: w.date.slice(5), value: w.pct })))}</div></div>
    <div class="card"><div class="card-title"><h3>Class strength</h3></div>
      <div class="card-pad">${barChart(d.classStrength.map((c) => ({ label: c.cls, value: c.c })))}</div></div>
  </div>
  <div class="grid two">
    ${hasFinance ? `<div class="card"><div class="card-title"><h3>Fee status</h3></div>
      <div class="card-pad">${donut(d.feeByStatus.map((f) => ({ label: f.status, value: f.c, color: { paid: '#16a34a', pending: '#d97706', partial: '#0284c7', overdue: '#dc2626' }[f.status] })))}</div></div>` : ''}
    ${hasPipeline ? `<div class="card"><div class="card-title"><h3>Admissions pipeline</h3><a class="btn btn-sm btn-outline" href="#/admissions">View all</a></div>
      <div class="card-pad">${donut(d.admissionPipeline.map((a) => ({ label: a.status.replace('_', ' '), value: a.c })))}</div></div>` : ''}
    <div class="card"><div class="card-title"><h3>Upcoming activities</h3><a class="btn btn-sm btn-outline" href="#/activities">All</a></div>
      <div class="card-pad">${d.upcomingActivities.length ? d.upcomingActivities.map((a) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:9px 0;border-bottom:1px solid var(--border)">
          <div><b>${esc(a.title)}</b><div style="font-size:12px;color:var(--text-muted)">${esc(a.venue || '')} · ${fmtDate(a.date)}</div></div>${badge(a.type)}</div>`).join('') : emptyState('No upcoming activities')}</div></div>
    <div class="card"><div class="card-title"><h3>Announcements</h3>${App.canWrite('announcements') ? `<button class="btn btn-sm btn-primary" id="annAdd">${icon('plus', 14)} New</button>` : ''}</div>
      <div class="card-pad"><div class="tl">${d.announcements.length ? d.announcements.map((a) => `
        <div class="tl-item"><div style="font-weight:600">${esc(a.title)}</div>
        <div style="font-size:13px;color:var(--text-muted)">${esc(a.body || '')}</div>
        <div class="when">${fmtDate(a.created_at)} · ${esc(a.audience)}</div></div>`).join('') : emptyState('No announcements')}</div></div></div>
  </div>`;
  $('#annAdd')?.addEventListener('click', () => Views._announcementModal(() => Views.dashboard(root)));
};

/* ============ ADMISSIONS ============ */
Views.admissions = async (root) => {
  const state = { status: '', q: '' };
  const STATUSES = ['applied', 'under_review', 'interview', 'approved', 'enrolled', 'rejected'];

  async function load() {
    const params = new URLSearchParams();
    if (state.status) params.set('status', state.status);
    if (state.q) params.set('q', state.q);
    const rows = await API.get(`/api/admissions?${params}`);
    const table = $('#admTable');
    if (!table) return;
    table.innerHTML = dataTable([
      { label: 'Applicant', render: (r) => personCell(r.applicant_name, `${r.grade_applied} · ${r.gender || ''}`) },
      { label: 'Parent', render: (r) => `<b>${esc(r.parent_name)}</b><br><span style="font-size:12px;color:var(--text-muted)">${esc(r.parent_phone)}</span>` },
      { label: 'Applied', render: (r) => fmtDate(r.applied_at) },
      { label: 'Status', render: (r) => badge(r.status) },
      {
        label: 'Actions',
        render: (r) => {
          let btns = `<button class="btn btn-sm btn-outline" data-act="view" data-id="${r.id}">View</button>`;
          if (App.canWrite('admissions')) {
            btns += ` <button class="btn btn-sm btn-outline" data-act="edit" data-id="${r.id}">Edit</button>`;
            if (r.status === 'approved') btns += ` <button class="btn btn-sm btn-primary" data-act="enroll" data-id="${r.id}">Enroll</button>`;
          }
          return btns;
        },
      },
    ], rows, { empty: 'No applications found' });
    $$('#admTable [data-act]').forEach((b) => b.addEventListener('click', () => handleAction(b.dataset.act, b.dataset.id, rows)));
  }

  async function handleAction(act, id, rows) {
    const app = rows.find((r) => sameId(r.id, id));
    if (!app) return;
    if (act === 'view') return Views._admissionModal(app, false, load);
    if (act === 'edit') return Views._admissionModal(app, true, load);
    if (act === 'enroll') {
      const classes = await API.get('/api/classes');
      const body = el('div');
      body.innerHTML = `
        <p style="margin-top:0;color:var(--text-muted)">Enroll <b>${esc(app.applicant_name)}</b> into a class. A parent portal login can be created automatically.</p>
        <form id="enrollForm">
          ${fld('Class', sel('class_id', classes.map((c) => [c.id, `${c.name} ${c.section} (${c.student_count}/${c.capacity} students)`]), '', 'required'))}
          <label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" name="create_parent_login" checked style="width:16px;height:16px"> Create parent portal account</label>
        </form>`;
      openModal({
        title: 'Enroll Student',
        body,
        footer: [cancelBtn(), modalSubmit('Enroll', '#enrollForm', async () => {
          const f = formValues($('#enrollForm'));
          f.create_parent_login = !!$('#enrollForm [name=create_parent_login]').checked;
          const res = await API.post(`/api/admissions/${id}/enroll`, f);
          closeModal();
          const cred = res.parent_credentials;
          toast(`Enrolled! Admission No: ${res.admission_no}`);
          if (cred) {
            openModal({
              title: 'Parent login created',
              body: el('div', { html: `<p>Share these credentials with the parent — they must set a new password on first sign-in:</p>
                <div class="demo-box">Username: <code>${esc(cred.username)}</code><br>Temporary password: <code>${esc(cred.password)}</code></div>` }),
              footer: [el('button', { class: 'btn btn-primary', type: 'button', onclick: closeModal }, 'Done')],
            });
          }
          await load();
        })],
      });
    }
  };

  root.innerHTML = `
    <div class="toolbar">
      <div class="search-input">${icon('search', 16)}<input class="input" id="admSearch" placeholder="Search applicant or parent…" aria-label="Search applications"></div>
      <select class="input" id="admStatus" style="width:auto" aria-label="Filter by status"><option value="">All statuses</option>${STATUSES.map((s) => `<option value="${s}">${s.replace('_', ' ')}</option>`).join('')}</select>
      <div class="spacer"></div>
      ${App.canWrite('admissions') ? `<button class="btn btn-primary" id="admNew">${icon('plus', 15)} New Application</button>` : ''}
    </div>
    <div class="card" id="admTable"></div>`;
  let deb;
  $('#admSearch').addEventListener('input', (e) => { clearTimeout(deb); deb = setTimeout(() => { state.q = e.target.value; load().catch((err) => toast(err.message, 'error')); }, 300); });
  $('#admStatus').addEventListener('change', (e) => { state.status = e.target.value; load().catch((err) => toast(err.message, 'error')); });
  $('#admNew')?.addEventListener('click', () => Views._admissionModal(null, true, load));
  await load();
};

Views._admissionModal = (app, editable, onDone) => {
  const readOnly = !editable;
  const dis = readOnly ? 'disabled' : '';
  const body = el('div');
  const statusOptions = app?.status === 'enrolled'
    ? ['enrolled']
    : ['applied', 'under_review', 'interview', 'approved', 'rejected'];
  body.innerHTML = `
    <form id="admForm">
      <div class="form-row">${fld('Applicant name', inp('applicant_name', app?.applicant_name, `required maxlength="150" ${dis}`))}${fld('Date of birth', inp('dob', app?.dob, `type="date" ${dis}`))}</div>
      <div class="form-row">${fld('Gender', sel('gender', ['Male', 'Female', 'Other'], app?.gender, dis))}${fld('Grade applied', sel('grade_applied', ['Nursery', 'KG', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10'], app?.grade_applied || 'Grade 6', dis))}</div>
      <div class="form-row">${fld('Parent name', inp('parent_name', app?.parent_name, `required maxlength="150" ${dis}`))}${fld('Parent phone', inp('parent_phone', app?.parent_phone, `required maxlength="20" ${dis}`))}</div>
      <div class="form-row">${fld('Parent email', inp('parent_email', app?.parent_email, `type="email" ${dis}`))}${fld('Previous school', inp('previous_school', app?.previous_school, dis))}</div>
      ${fld('Address', `<textarea class="input" name="address" ${dis}>${esc(app?.address || '')}</textarea>`)}
      <div class="form-row">
        ${app ? fld('Status', sel('status', statusOptions, app.status, app.status === 'enrolled' ? 'disabled' : dis)) : ''}
        ${fld('Notes', inp('notes', app?.notes, dis))}
      </div>
      ${app?.status === 'enrolled' ? '<p style="font-size:12px;color:var(--text-muted)">This application has been enrolled and its status is locked.</p>' : ''}
    </form>`;
  const footer = editable ? [
    cancelBtn(),
    modalSubmit(app ? 'Save changes' : 'Submit application', '#admForm', async () => {
      const f = formValues($('#admForm'));
      if (app) await API.put(`/api/admissions/${app.id}`, f);
      else await API.post('/api/admissions', f);
      closeModal();
      toast(app ? 'Application updated' : 'Application created');
      await onDone?.();
    }),
  ] : [el('button', { class: 'btn btn-outline', type: 'button', onclick: closeModal }, 'Close')];
  openModal({ title: app ? `Application — ${app.applicant_name}` : 'New Admission Application', body, footer });
};

/* ============ STUDENTS ============ */
Views.students = async (root) => {
  const [classes, routes] = await Promise.all([API.get('/api/classes'), API.get('/api/routes')]);
  const state = { class_id: '', q: '', status: 'active' };

  async function load() {
    const p = new URLSearchParams();
    if (state.class_id) p.set('class_id', state.class_id);
    if (state.q) p.set('q', state.q);
    p.set('status', state.status);
    const rows = await API.get(`/api/students?${p}`);
    const table = $('#stuTable');
    if (!table) return;
    table.innerHTML = dataTable([
      { label: 'Student', render: (r) => personCell(r.name, r.admission_no) },
      { label: 'Class', render: (r) => `${esc(r.class_name || '—')} ${esc(r.section || '')}` },
      { label: 'Parent', render: (r) => `<b>${esc(r.parent_name || '—')}</b><br><span style="font-size:12px;color:var(--text-muted)">${esc(r.parent_phone || '')}</span>` },
      { label: 'Transport', render: (r) => (r.route_name ? esc(r.route_name) : '<span style="color:var(--text-muted)">—</span>') },
      { label: 'Status', render: (r) => badge(r.status) },
      {
        label: '',
        render: (r) => (App.canWrite('students')
          ? `<button class="btn btn-sm btn-outline" data-edit="${r.id}">Edit</button> <button class="btn btn-sm btn-ghost" data-prof="${r.id}">Profile</button>`
          : `<button class="btn btn-sm btn-ghost" data-prof="${r.id}">Profile</button>`),
      },
    ], rows, { empty: 'No students found' });
    $$('#stuTable [data-edit]').forEach((b) => b.addEventListener('click', () => Views._studentModal(rows.find((r) => sameId(r.id, b.dataset.edit)), classes, routes, load)));
    $$('#stuTable [data-prof]').forEach((b) => b.addEventListener('click', () => Views._studentProfile(b.dataset.prof).catch((e) => toast(e.message, 'error'))));
  }

  root.innerHTML = `
    <div class="toolbar">
      <div class="search-input">${icon('search', 16)}<input class="input" id="stuSearch" placeholder="Search name / admission no…" aria-label="Search students"></div>
      ${sel('cls', [['', 'All classes'], ...classes.map((c) => [c.id, `${c.name} ${c.section}`])], '', 'id="stuClass" style="width:auto" aria-label="Filter class"')}
      ${sel('status', [['active', 'Active'], ['alumni', 'Alumni'], ['left', 'Left'], ['all', 'All']], 'active', 'id="stuStatus" style="width:auto" aria-label="Filter status"')}
      <div class="spacer"></div>
      ${App.canWrite('students') ? `<button class="btn btn-primary" id="stuNew">${icon('plus', 15)} Add Student</button>` : ''}
    </div>
    <div class="card" id="stuTable"></div>`;
  let deb;
  $('#stuSearch').addEventListener('input', (e) => { clearTimeout(deb); deb = setTimeout(() => { state.q = e.target.value; load().catch((err) => toast(err.message, 'error')); }, 300); });
  $('#stuClass').addEventListener('change', (e) => { state.class_id = e.target.value; load().catch((err) => toast(err.message, 'error')); });
  $('#stuStatus').addEventListener('change', (e) => { state.status = e.target.value; load().catch((err) => toast(err.message, 'error')); });
  $('#stuNew')?.addEventListener('click', () => Views._studentModal(null, classes, routes, load));
  await load();
};

Views._studentModal = (stu, classes, routes, onDone) => {
  const body = el('div');
  body.innerHTML = `
    <form id="stuForm">
      <div class="form-row">${fld('Full name', inp('name', stu?.name, 'required maxlength="150"'))}${fld('Admission no. (auto if blank)', inp('admission_no', stu?.admission_no, stu ? 'disabled' : 'maxlength="30"'))}</div>
      <div class="form-row">${fld('Date of birth', inp('dob', stu?.dob, 'type="date"'))}${fld('Gender', sel('gender', [['', '—'], 'Male', 'Female', 'Other'], stu?.gender))}</div>
      <div class="form-row">${fld('Class', sel('class_id', classes.map((c) => [c.id, `${c.name} ${c.section} (${c.student_count}/${c.capacity})`]), stu?.class_id || classes[0]?.id, 'required'))}${fld('Blood group', sel('blood_group', ['', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'], stu?.blood_group || ''))}</div>
      <div class="form-row">${fld('Parent name', inp('parent_name', stu?.parent_name))}${fld('Parent phone', inp('parent_phone', stu?.parent_phone, 'maxlength="20"'))}</div>
      <div class="form-row">${fld('Parent email', inp('parent_email', stu?.parent_email, 'type="email"'))}${fld('Transport route', sel('route_id', [['', '— No transport —'], ...routes.map((r) => [r.id, r.name])], stu?.route_id ?? ''))}</div>
      ${fld('Address', `<textarea class="input" name="address">${esc(stu?.address || '')}</textarea>`)}
      ${stu ? fld('Status', sel('status', ['active', 'alumni', 'left'], stu.status)) : ''}
    </form>`;
  openModal({
    title: stu ? `Edit — ${stu.name}` : 'Add Student',
    body,
    footer: [cancelBtn(), modalSubmit('Save', '#stuForm', async () => {
      const f = formValues($('#stuForm'));
      f.route_id = f.route_id ? Number(f.route_id) : null;
      if (stu) {
        await API.put(`/api/students/${stu.id}`, f);
        toast('Student updated');
      } else {
        const r = await API.post('/api/students', f);
        toast(`Student added · Admission No: ${r.admission_no}`);
      }
      closeModal();
      await onDone?.();
    })],
  });
};

Views._studentProfile = async (id) => {
  const [stu, att, results] = await Promise.all([
    API.get(`/api/students/${id}`),
    API.get(`/api/attendance/student/${id}`),
    API.get(`/api/results/student/${id}`),
  ]);
  const s = att.summary;
  const pct = s.total ? Math.round((s.present + s.late * 0.5) / s.total * 1000) / 10 : null;
  const body = el('div');
  body.innerHTML = `
    <div style="display:flex;gap:16px;align-items:center;margin-bottom:18px">
      <span class="avatar" style="width:54px;height:54px;font-size:19px">${esc(initials(stu.name))}</span>
      <div><h3 style="margin:0">${esc(stu.name)}</h3>
      <div style="color:var(--text-muted);font-size:13px">${esc(stu.admission_no)} · ${esc(stu.class_name || '')} ${esc(stu.section || '')} · ${badge(stu.status)}</div></div>
    </div>
    <div class="grid stats" style="grid-template-columns:repeat(auto-fit,minmax(140px,1fr));margin-bottom:16px">
      <div class="card card-pad"><div class="stat-value">${pct != null ? `${pct}%` : '—'}</div><div class="stat-label">Attendance</div></div>
      <div class="card card-pad"><div class="stat-value">${s.present || 0}</div><div class="stat-label">Present days</div></div>
      <div class="card card-pad"><div class="stat-value">${s.absent || 0}</div><div class="stat-label">Absent days</div></div>
    </div>
    ${results.terms.length ? results.terms.map((t) => `
      <h4 style="margin:14px 0 8px">${esc(t.term)} ${t.grade ? `· <span class="badge blue">${t.percentage}% · ${t.grade}</span>` : ''}</h4>
      ${dataTable([
        { label: 'Subject', key: 'subject' },
        { label: 'Marks', num: true, render: (r) => (r.marks != null ? `${r.marks}/${r.max}` : '—') },
        { label: 'Grade', render: (r) => (r.grade ? `<span class="badge ${'ABC'.includes(r.grade[0]) ? 'green' : r.grade === 'F' ? 'red' : 'amber'}">${r.grade}</span>` : '—') },
      ], t.subjects)}
    `).join('') : '<p style="color:var(--text-muted)">No results recorded yet.</p>'}
    <h4 style="margin:16px 0 8px">Details</h4>
    <div style="font-size:13.5px;display:grid;grid-template-columns:1fr 1fr;gap:8px">
      <div><b>Parent:</b> ${esc(stu.parent_name || '—')} (${esc(stu.parent_phone || '—')})</div>
      <div><b>DOB:</b> ${fmtDate(stu.dob)} · <b>Gender:</b> ${esc(stu.gender || '—')}</div>
      <div><b>Transport:</b> ${esc(stu.route_name || 'Not availing')}</div>
      <div><b>Address:</b> ${esc(stu.address || '—')}</div>
    </div>`;
  openModal({ title: 'Student Profile', body, wide: true, footer: [el('button', { class: 'btn btn-outline', type: 'button', onclick: closeModal }, 'Close')] });
};

/* ============ STAFF ============ */
Views.staff = async (root) => {
  const state = { type: '', q: '' };
  const isAdmin = App.user.role === 'admin';
  async function load() {
    const p = new URLSearchParams();
    if (state.type) p.set('type', state.type);
    if (state.q) p.set('q', state.q);
    const rows = await API.get(`/api/staff?${p}`);
    const table = $('#staffTable');
    if (!table) return;
    const cols = [
      { label: 'Name', render: (r) => personCell(r.name, r.emp_no) },
      { label: 'Type', render: (r) => badge(r.staff_type) },
      { label: 'Designation', render: (r) => esc(r.designation || '—') + (r.subject ? `<br><span style="font-size:12px;color:var(--text-muted)">${esc(r.subject)}</span>` : '') },
      { label: 'Email', render: (r) => esc(r.email || '—') },
      { label: 'Joined', render: (r) => fmtDate(r.joining_date) },
    ];
    if (isAdmin) {
      cols.push({ label: 'Phone', render: (r) => esc(r.phone || '—') });
      cols.push({ label: 'Salary', num: true, render: (r) => (r.salary != null ? fmtMoney(r.salary, App.settings.currency) : '—') });
    }
    cols.push({ label: 'Status', render: (r) => badge(r.status) });
    cols.push({ label: '', render: (r) => (App.canWrite('staff') ? `<button class="btn btn-sm btn-outline" data-edit="${r.id}">Edit</button>` : '') });
    table.innerHTML = dataTable(cols, rows, { empty: 'No staff found' });
    $$('#staffTable [data-edit]').forEach((b) => b.addEventListener('click', () => Views._staffModal(rows.find((r) => sameId(r.id, b.dataset.edit)), load)));
  }
  root.innerHTML = `
    <div class="toolbar">
      <div class="search-input">${icon('search', 16)}<input class="input" id="staffSearch" placeholder="Search staff…" aria-label="Search staff"></div>
      ${sel('t', [['', 'All types'], ['teaching', 'Teaching'], ['non_teaching', 'Non-teaching']], '', 'id="staffType" style="width:auto" aria-label="Staff type"')}
      <div class="spacer"></div>
      ${App.canWrite('staff') ? `<button class="btn btn-primary" id="staffNew">${icon('plus', 15)} Add Staff</button>` : ''}
    </div>
    <div class="card" id="staffTable"></div>`;
  let deb;
  $('#staffSearch').addEventListener('input', (e) => { clearTimeout(deb); deb = setTimeout(() => { state.q = e.target.value; load().catch((err) => toast(err.message, 'error')); }, 300); });
  $('#staffType').addEventListener('change', (e) => { state.type = e.target.value; load().catch((err) => toast(err.message, 'error')); });
  $('#staffNew')?.addEventListener('click', () => Views._staffModal(null, load));
  await load();
};

Views._staffModal = (st, onDone) => {
  const body = el('div');
  body.innerHTML = `
    <form id="staffForm">
      <div class="form-row">${fld('Employee no.', inp('emp_no', st?.emp_no, 'required maxlength="30"'))}${fld('Full name', inp('name', st?.name, 'required maxlength="150"'))}</div>
      <div class="form-row">${fld('Type', sel('staff_type', [['teaching', 'Teaching'], ['non_teaching', 'Non-teaching']], st?.staff_type || 'teaching'))}${fld('Designation', inp('designation', st?.designation))}</div>
      <div class="form-row">${fld('Subject (teachers)', inp('subject', st?.subject))}${fld('Qualification', inp('qualification', st?.qualification))}</div>
      <div class="form-row">${fld('Phone', inp('phone', st?.phone, 'maxlength="20"'))}${fld('Email', inp('email', st?.email, 'type="email"'))}</div>
      <div class="form-row">${fld('Joining date', inp('joining_date', st?.joining_date, 'type="date"'))}${fld('Monthly salary', inp('salary', st?.salary ?? '', 'type="number" min="0" step="0.01"'))}</div>
      ${st ? fld('Status', sel('status', ['active', 'on_leave', 'left'], st.status)) : `
      <label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" name="create_login" checked style="width:16px;height:16px"> Create portal login for this staff member</label>`}
      ${st ? '<p style="font-size:12px;color:var(--text-muted)">Marking a staff member as "left" immediately disables their portal login.</p>' : ''}
    </form>`;
  openModal({
    title: st ? `Edit — ${st.name}` : 'Add Staff Member',
    body,
    footer: [cancelBtn(), modalSubmit('Save', '#staffForm', async () => {
      const f = formValues($('#staffForm'));
      if (!st) f.create_login = !!$('#staffForm [name=create_login]').checked;
      if (f.salary !== null) f.salary = Number(f.salary);
      const res = st ? await API.put(`/api/staff/${st.id}`, f) : await API.post('/api/staff', f);
      closeModal();
      toast('Saved');
      if (res?.credentials) {
        openModal({
          title: 'Portal login created',
          body: el('div', { html: `<p style="margin-top:0;font-size:13px;color:var(--text-muted)">They must set a new password on first sign-in.</p><div class="demo-box">Username: <code>${esc(res.credentials.username)}</code><br>Temporary password: <code>${esc(res.credentials.password)}</code></div>` }),
          footer: [el('button', { class: 'btn btn-primary', type: 'button', onclick: closeModal }, 'Done')],
        });
      }
      await onDone?.();
    })],
  });
};

/* ============ ATTENDANCE ============ */
const ATT_STATUSES = [
  ['present', 'P', 'Present', 'on-P'],
  ['absent', 'A', 'Absent', 'on-A'],
  ['late', 'Lt', 'Late', 'on-LT'],
  ['leave', 'Lv', 'Leave', 'on-LV'],
];

function attButtonsHtml(id, current) {
  return ATT_STATUSES.map(([s, short, full, cls]) => {
    const on = current === s;
    return `<button type="button" class="att-btn ${on ? cls : ''}" data-stu="${id}" data-s="${s}" title="${full}" aria-label="${full}" aria-pressed="${on}" style="${on ? '' : 'background:transparent;color:var(--text-muted)'}">${short}</button>`;
  }).join(' ');
}

function paintAttButtons(container, id, status) {
  $$(`${container} .att-btn`).forEach((x) => {
    if (x.dataset.stu !== String(id)) return;
    const on = x.dataset.s === status;
    const cls = ATT_STATUSES.find(([s]) => s === x.dataset.s)[3];
    x.classList.toggle(cls, on);
    x.setAttribute('aria-pressed', String(on));
    x.style.background = on ? '' : 'transparent';
    x.style.color = on ? '' : 'var(--text-muted)';
  });
}

Views.attendance = async (root) => {
  const classes = await API.get('/api/classes');
  const canMark = App.canWrite('attendance');
  const canSeeStaff = App.canRead('attendance_staff');
  const canMarkStaff = App.canWrite('attendance_staff');
  let tab = 'students';
  let guardTabSwitch = () => true;

  root.innerHTML = `
    <div class="tabs">
      <button class="tab active" data-tab="students">Student Attendance</button>
      ${canSeeStaff ? '<button class="tab" data-tab="staff">Staff Attendance</button>' : ''}
      <button class="tab" data-tab="report">Monthly Report</button>
    </div>
    <div id="attBody"></div>`;
  $$('.tab', root).forEach((t) => t.addEventListener('click', () => {
    if (t.dataset.tab === tab || !guardTabSwitch()) return;
    $$('.tab', root).forEach((x) => x.classList.remove('active'));
    t.classList.add('active');
    tab = t.dataset.tab;
    renderTab().catch((e) => toast(e.message, 'error'));
  }));

  async function renderStudents() {
    guardTabSwitch = () => true;
    const body = $('#attBody');
    if (!classes.length) { body.innerHTML = emptyState('No classes configured yet'); return; }
    body.innerHTML = `
      <div class="toolbar">
        ${sel('class_id', classes.map((c) => [c.id, `${c.name} ${c.section}`]), classes[0]?.id, 'id="attClass" style="width:auto" aria-label="Class"')}
        <input type="date" class="input" id="attDate" value="${todayStr()}" max="${todayStr()}" style="width:auto" aria-label="Attendance date">
        <div class="spacer"></div>
        <div id="attSummary" style="font-size:13px;color:var(--text-muted)"></div>
      </div>
      <div class="card" id="attTable"></div>
      ${canMark ? `<div style="margin-top:14px;display:flex;justify-content:flex-end;gap:10px;align-items:center;flex-wrap:wrap">
        <span style="font-size:12px;color:var(--text-muted);margin-right:auto">P = Present · A = Absent · Lt = Late · Lv = Leave</span>
        <button class="btn btn-outline" id="allPresent" type="button">Mark all present</button>
        <button class="btn btn-primary" id="saveAtt" type="button">Save Attendance</button></div>` : ''}`;
    const marks = {};
    let totalStudents = 0;
    let dirty = false;
    let loadedKey = '';
    guardTabSwitch = () => !dirty || window.confirm('Discard unsaved attendance changes?');

    function updateSummary() {
      const vals = Object.values(marks).filter(Boolean);
      const c = (s) => vals.filter((v) => v === s).length;
      const unmarked = totalStudents - vals.length;
      $('#attSummary').innerHTML = `<b style="color:#16a34a">${c('present')} present</b> · <b style="color:#dc2626">${c('absent')} absent</b> · <b style="color:#d97706">${c('late')} late</b> · <b style="color:#7c3aed">${c('leave')} leave</b>${unmarked ? ` · <b>${unmarked} unmarked</b>` : ''}${dirty ? ' · <i>unsaved</i>' : ''}`;
    }

    async function loadSheet(force = false) {
      const class_id = $('#attClass').value, date = $('#attDate').value;
      const nextKey = `${class_id}:${date}`;
      if (!force && dirty && nextKey !== loadedKey) {
        if (!window.confirm('Discard unsaved attendance changes?')) return false;
      }
      Object.keys(marks).forEach((k) => delete marks[k]);
      const data = await API.get(`/api/attendance/students?class_id=${class_id}&date=${date}`);
      totalStudents = data.students.length;
      loadedKey = nextKey;
      dirty = false;
      const table = $('#attTable');
      if (!table) return true;
      table.innerHTML = dataTable([
        { label: 'Student', render: (r) => personCell(r.name, r.admission_no) },
        {
          label: 'Status (unmarked until tapped)',
          render: (r) => {
            const cur = r.status || null; // never fabricate 'present' before staff mark it
            if (cur) marks[r.id] = cur;
            return canMark ? attButtonsHtml(r.id, cur) : (cur ? badge(cur) : '<span style="color:var(--text-muted)">Unmarked</span>');
          },
        },
      ], data.students, { empty: 'No active students in this class' });
      updateSummary();
      $$('#attTable .att-btn').forEach((b) => b.addEventListener('click', () => {
        marks[b.dataset.stu] = b.dataset.s;
        dirty = true;
        paintAttButtons('#attTable', b.dataset.stu, b.dataset.s);
        updateSummary();
      }));
      return true;
    }

    $('#attClass').addEventListener('change', async (e) => {
      const prev = loadedKey.split(':')[0];
      if (!(await loadSheet())) e.target.value = prev;
    });
    $('#attDate').addEventListener('change', async (e) => {
      const prev = loadedKey.split(':')[1];
      if (!(await loadSheet())) e.target.value = prev;
    });
    $('#allPresent')?.addEventListener('click', () => {
      const unmarked = $$('#attTable [data-stu]').map((b) => b.dataset.stu);
      [...new Set(unmarked)].forEach((id) => { marks[id] = 'present'; paintAttButtons('#attTable', id, 'present'); });
      if (unmarked.length) dirty = true;
      updateSummary();
    });
    $('#saveAtt')?.addEventListener('click', async () => {
      const records = Object.entries(marks).map(([student_id, status]) => ({ student_id: Number(student_id), status }));
      if (records.length < totalStudents) {
        return toast(`${totalStudents - records.length} student(s) are still unmarked. Tap a status or use "Mark all present".`, 'error');
      }
      const btn = $('#saveAtt');
      btn.disabled = true;
      try {
        const res = await API.post('/api/attendance/students', { class_id: Number($('#attClass').value), date: $('#attDate').value, records });
        dirty = false;
        updateSummary();
        toast(`Attendance saved for ${res.marked} students`);
      } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
    });
    await loadSheet(true);
  }

  async function renderStaff() {
    guardTabSwitch = () => true;
    const body = $('#attBody');
    body.innerHTML = `
      <div class="toolbar"><input type="date" class="input" id="sAttDate" value="${todayStr()}" max="${todayStr()}" style="width:auto" aria-label="Staff attendance date">
      <div class="spacer"></div><div id="sAttSummary" style="font-size:13px;color:var(--text-muted)"></div></div>
      <div class="card" id="sAttTable"></div>
      ${canMarkStaff ? `<div style="margin-top:14px;display:flex;justify-content:flex-end;gap:10px;align-items:center">
        <span style="font-size:12px;color:var(--text-muted);margin-right:auto">P = Present · A = Absent · Lt = Late · Lv = Leave</span>
        <button class="btn btn-primary" id="saveSAtt" type="button">Save Staff Attendance</button></div>` : ''}`;
    const marks = {};
    let totalStaff = 0;
    let dirty = false;
    let loadedDate = todayStr();
    guardTabSwitch = () => !dirty || window.confirm('Discard unsaved staff attendance changes?');

    function upd() {
      const vals = Object.values(marks).filter(Boolean);
      const unmarked = totalStaff - vals.length;
      $('#sAttSummary').innerHTML = `<b style="color:#16a34a">${vals.filter((v) => v === 'present').length} present</b> · <b style="color:#dc2626">${vals.filter((v) => v === 'absent').length} absent</b>${unmarked ? ` · <b>${unmarked} unmarked</b>` : ''}${dirty ? ' · <i>unsaved</i>' : ''}`;
    }

    async function loadSheet(force = false) {
      const date = $('#sAttDate').value;
      if (!force && dirty && date !== loadedDate && !window.confirm('Discard unsaved staff attendance changes?')) return false;
      Object.keys(marks).forEach((k) => delete marks[k]);
      const data = await API.get(`/api/attendance/staff?date=${date}`);
      loadedDate = date;
      totalStaff = data.staff.length;
      dirty = false;
      const table = $('#sAttTable');
      if (!table) return true;
      table.innerHTML = dataTable([
        { label: 'Staff', render: (r) => personCell(r.name, `${r.emp_no} · ${r.designation || r.staff_type}`) },
        { label: 'Type', render: (r) => badge(r.staff_type) },
        {
          label: 'Status',
          render: (r) => {
            const cur = r.status || null;
            if (cur) marks[r.id] = cur;
            return canMarkStaff ? attButtonsHtml(r.id, cur) : (cur ? badge(cur) : '<span style="color:var(--text-muted)">Unmarked</span>');
          },
        },
      ], data.staff, { empty: 'No active staff' });
      upd();
      $$('#sAttTable .att-btn').forEach((b) => b.addEventListener('click', () => {
        marks[b.dataset.stu] = b.dataset.s;
        dirty = true;
        paintAttButtons('#sAttTable', b.dataset.stu, b.dataset.s);
        upd();
      }));
      return true;
    }
    $('#sAttDate').addEventListener('change', async (e) => {
      const prev = loadedDate;
      if (!(await loadSheet())) e.target.value = prev;
    });
    $('#saveSAtt')?.addEventListener('click', async () => {
      const records = Object.entries(marks).map(([staff_id, status]) => ({ staff_id: Number(staff_id), status }));
      if (records.length < totalStaff) return toast(`${totalStaff - records.length} staff member(s) are still unmarked.`, 'error');
      const btn = $('#saveSAtt');
      btn.disabled = true;
      try {
        await API.post('/api/attendance/staff', { date: $('#sAttDate').value, records });
        dirty = false; upd(); toast('Staff attendance saved');
      } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
    });
    await loadSheet(true);
  }

  async function renderReport() {
    guardTabSwitch = () => true;
    const body = $('#attBody');
    if (!classes.length) { body.innerHTML = emptyState('No classes configured yet'); return; }
    const month = todayStr().slice(0, 7);
    body.innerHTML = `
      <div class="toolbar">
        ${sel('class_id', classes.map((c) => [c.id, `${c.name} ${c.section}`]), classes[0]?.id, 'id="repClass" style="width:auto" aria-label="Class"')}
        <input type="month" class="input" id="repMonth" value="${month}" max="${month}" style="width:auto" aria-label="Report month">
      </div>
      <div class="card" id="repTable"></div>`;
    async function loadRep() {
      const rows = await API.get(`/api/attendance/report?class_id=${$('#repClass').value}&month=${$('#repMonth').value}`);
      const table = $('#repTable');
      if (!table) return;
      table.innerHTML = dataTable([
        { label: 'Student', render: (r) => personCell(r.name, r.admission_no) },
        { label: 'Present', num: true, render: (r) => `<b style="color:#16a34a">${r.present || 0}</b>` },
        { label: 'Absent', num: true, render: (r) => `<b style="color:#dc2626">${r.absent || 0}</b>` },
        { label: 'Late', num: true, key: 'late' },
        { label: 'Leave', num: true, key: 'leave' },
        {
          label: 'Attendance %',
          num: true,
          render: (r) => {
            const pct = r.total_marked ? Math.round((r.present + r.late * 0.5) / r.total_marked * 100) : null;
            return pct != null ? `<b>${pct}%</b><div class="progress" style="width:90px;margin-top:4px"><div style="width:${pct}%"></div></div>` : '—';
          },
        },
      ], rows, { empty: 'No data for this month' });
    }
    $('#repClass').addEventListener('change', () => loadRep().catch((e) => toast(e.message, 'error')));
    $('#repMonth').addEventListener('change', () => loadRep().catch((e) => toast(e.message, 'error')));
    await loadRep();
  }

  async function renderTab() {
    if (tab === 'students') return renderStudents();
    if (tab === 'staff') return renderStaff();
    return renderReport();
  }
  await renderTab();
};
