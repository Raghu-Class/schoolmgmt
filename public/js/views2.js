/* Views part 2: academics, exams, fees, activities, transport, messages, settings, parent portal */

/* ============ ACADEMICS (classes / subjects / curriculum) ============ */
Views.academics = async (root) => {
  let tab = 'classes';
  root.innerHTML = `
    <div class="tabs">
      <button class="tab active" data-tab="classes">Classes</button>
      <button class="tab" data-tab="subjects">Subjects</button>
      <button class="tab" data-tab="curriculum">Curriculum Planner</button>
    </div><div id="acadBody"></div>`;
  $$('.tab', root).forEach((t) => t.addEventListener('click', () => {
    $$('.tab', root).forEach((x) => x.classList.remove('active'));
    t.classList.add('active');
    tab = t.dataset.tab;
    render().catch((e) => toast(e.message, 'error'));
  }));
  const canClasses = App.canWrite('classes');
  const canSubjects = App.canWrite('subjects');
  const canCurriculum = App.canWrite('curriculum');

  function classModal(c, staff) {
    const body = el('div');
    body.innerHTML = `<form id="clsForm">
      <div class="form-row">${fld('Class name', c ? inp('name', c.name, 'required') : sel('name', ['Nursery', 'KG', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12']))}
      ${fld('Section', inp('section', c?.section || 'A', 'required maxlength="10"'))}</div>
      <div class="form-row">${fld('Class teacher', sel('class_teacher_id', [['', '—'], ...staff.map((s) => [s.id, s.name])], c?.class_teacher_id ?? ''))}${fld('Capacity', inp('capacity', c?.capacity ?? 40, 'type="number" min="1" max="2000" required'))}</div></form>`;
    openModal({
      title: c ? `Edit Class — ${c.name} ${c.section}` : 'Add Class',
      body,
      footer: [cancelBtn(), modalSubmit(c ? 'Save changes' : 'Create', '#clsForm', async () => {
        const f = formValues($('#clsForm'));
        f.capacity = Number(f.capacity);
        f.class_teacher_id = f.class_teacher_id ? Number(f.class_teacher_id) : null;
        if (c) await API.put(`/api/classes/${c.id}`, f);
        else await API.post('/api/classes', f);
        closeModal();
        toast(c ? 'Class updated' : 'Class created');
        await renderClasses();
      })],
    });
  }

  async function renderClasses() {
    const [classes, staff] = await Promise.all([API.get('/api/classes'), API.get('/api/staff?type=teaching')]);
    const host = $('#acadBody');
    if (!host) return;
    host.innerHTML = `
      ${canClasses ? `<div class="toolbar"><div class="spacer"></div><button class="btn btn-primary" id="clsNew">${icon('plus', 15)} Add Class</button></div>` : ''}
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))">
      ${classes.map((c) => `<div class="card card-pad">
        <div style="display:flex;justify-content:space-between;align-items:start">
          <div><h3 style="margin:0 0 2px">${esc(c.name)} — ${esc(c.section)}</h3>
          <div style="font-size:12.5px;color:var(--text-muted)">Class teacher: ${esc(c.teacher_name || 'Not assigned')}</div></div>
          ${canClasses ? `<div style="display:flex;gap:2px"><button class="icon-btn" data-edit="${c.id}" title="Edit class">${icon('edit', 15)}</button><button class="icon-btn" data-del="${c.id}" title="Delete">${icon('trash', 15)}</button></div>` : ''}
        </div>
        <div style="margin-top:14px;display:flex;justify-content:space-between;align-items:end">
          <div><b style="font-size:22px">${c.student_count}</b><span style="color:var(--text-muted);font-size:12px"> / ${c.capacity} students</span></div>
          <div class="progress" style="width:80px"><div style="width:${c.capacity > 0 ? Math.min(100, (c.student_count / c.capacity) * 100) : 0}%"></div></div>
        </div></div>`).join('') || emptyState('No classes yet')}
      </div>`;
    $('#clsNew')?.addEventListener('click', () => classModal(null, staff));
    $$('#acadBody [data-edit]').forEach((b) => b.addEventListener('click', () => classModal(classes.find((x) => sameId(x.id, b.dataset.edit)), staff)));
    $$('#acadBody [data-del]').forEach((b) => b.addEventListener('click', () => confirmDialog('Delete this class? All student records must be moved first.', async () => {
      await API.del(`/api/classes/${b.dataset.del}`);
      toast('Deleted');
      await renderClasses();
    })));
  }

  function subjectModal(sub, classes, staff) {
    const body = el('div');
    body.innerHTML = `<form id="subForm">
      <div class="form-row">${fld('Subject name', inp('name', sub?.name || '', 'required maxlength="100"'))}${fld('Code', inp('code', sub?.code || '', 'placeholder="e.g. MATH" maxlength="20"'))}</div>
      <div class="form-row">${fld('Class', sel('class_id', classes.map((c) => [c.id, `${c.name} ${c.section}`]), sub?.class_id || classes[0]?.id, `required ${sub ? 'disabled' : ''}`))}${fld('Teacher', sel('teacher_id', [['', '—'], ...staff.map((s) => [s.id, s.name])], sub?.teacher_id ?? ''))}</div></form>`;
    openModal({
      title: sub ? `Edit Subject — ${sub.name}` : 'Add Subject',
      body,
      footer: [cancelBtn(), modalSubmit(sub ? 'Save changes' : 'Add', '#subForm', async () => {
        const f = formValues($('#subForm'));
        f.teacher_id = f.teacher_id ? Number(f.teacher_id) : null;
        if (sub) await API.put(`/api/subjects/${sub.id}`, f);
        else await API.post('/api/subjects', f);
        closeModal();
        toast(sub ? 'Subject updated' : 'Subject added');
        await renderSubjects();
      })],
    });
  }

  async function renderSubjects() {
    const [subjects, classes, staff] = await Promise.all([API.get('/api/subjects'), API.get('/api/classes'), API.get('/api/staff?type=teaching')]);
    const host = $('#acadBody');
    if (!host) return;
    host.innerHTML = `
      ${canSubjects ? `<div class="toolbar"><div class="spacer"></div><button class="btn btn-primary" id="subNew">${icon('plus', 15)} Add Subject</button></div>` : ''}
      <div class="card">${dataTable([
        { label: 'Subject', render: (r) => `<b>${esc(r.name)}</b> <span style="color:var(--text-muted);font-size:12px">${esc(r.code || '')}</span>` },
        { label: 'Class', render: (r) => `${esc(r.class_name)} ${esc(r.section)}` },
        { label: 'Teacher', key: 'teacher_name' },
        { label: 'Curriculum progress', render: (r) => (r.unit_count ? `<b>${r.units_completed}/${r.unit_count} units</b><div class="progress" style="width:110px;margin-top:4px"><div style="width:${(r.units_completed / r.unit_count) * 100}%"></div></div>` : '<span style="color:var(--text-muted)">No units</span>') },
        {
          label: '',
          render: (r) => (canSubjects ? `<button class="icon-btn" data-edit="${r.id}" title="Edit">${icon('edit', 15)}</button><button class="icon-btn" data-del="${r.id}" title="Delete">${icon('trash', 15)}</button>` : ''),
        },
      ], subjects, { empty: 'No subjects yet' })}</div>`;
    $('#subNew')?.addEventListener('click', () => subjectModal(null, classes, staff));
    $$('#acadBody [data-edit]').forEach((b) => b.addEventListener('click', () => subjectModal(subjects.find((x) => sameId(x.id, b.dataset.edit)), classes, staff)));
    $$('#acadBody [data-del]').forEach((b) => b.addEventListener('click', () => confirmDialog('Delete this subject? Its curriculum units and exams will also be removed.', async () => {
      await API.del(`/api/subjects/${b.dataset.del}`);
      toast('Subject deleted');
      await renderSubjects();
    })));
  }

  async function renderCurriculum() {
    const subjects = await API.get('/api/subjects');
    const body = $('#acadBody');
    if (!body) return;
    if (!subjects.length) { body.innerHTML = emptyState('No subjects yet', 'Add a subject before planning curriculum units'); return; }
    const state = { subject_id: subjects[0].id };
    body.innerHTML = `
      <div class="toolbar">${sel('subject_id', subjects.map((s) => [s.id, `${s.class_name} ${s.section} — ${s.name}`]), state.subject_id, 'id="curSub" style="max-width:320px" aria-label="Subject"')}
      <div class="spacer"></div>${canCurriculum ? `<button class="btn btn-primary" id="unitNew">${icon('plus', 15)} Add Unit</button>` : ''}</div>
      <div class="card" id="curTable"></div>`;
    async function load() {
      const rows = await API.get(`/api/curriculum?subject_id=${$('#curSub').value}`);
      const table = $('#curTable');
      if (!table) return;
      table.innerHTML = dataTable([
        { label: '#', render: (r) => r.order_no },
        { label: 'Unit', render: (r) => `<b>${esc(r.title)}</b><br><span style="font-size:12px;color:var(--text-muted)">${esc(r.description || '')}</span>` },
        { label: 'Planned', render: (r) => `${fmtDate(r.planned_start)} → ${fmtDate(r.planned_end)}` },
        { label: 'Status', render: (r) => (canCurriculum ? sel('st', [['planned', 'Planned'], ['in_progress', 'In progress'], ['completed', 'Completed']], r.status, `data-unit="${r.id}" class="input" style="width:auto;padding:5px 8px;font-size:12.5px"`) : badge(r.status)) },
        { label: '', render: (r) => (canCurriculum ? `<button class="icon-btn" data-del="${r.id}" title="Delete unit">${icon('trash', 15)}</button>` : '') },
      ], rows, { empty: 'No curriculum units for this subject', hint: 'Add units to plan the academic year' });
      $$('#curTable [data-unit]').forEach((s) => s.addEventListener('change', async () => {
        try { await API.put(`/api/curriculum/${s.dataset.unit}`, { status: s.value }); toast('Status updated'); } catch (e) { toast(e.message, 'error'); await load(); }
      }));
      $$('#curTable [data-del]').forEach((b) => b.addEventListener('click', () => confirmDialog('Delete this unit?', async () => {
        await API.del(`/api/curriculum/${b.dataset.del}`);
        await load();
      })));
    }
    $('#curSub').addEventListener('change', () => load().catch((e) => toast(e.message, 'error')));
    $('#unitNew')?.addEventListener('click', () => {
      const b = el('div');
      b.innerHTML = `<form id="unitForm">
        ${fld('Unit title', inp('title', '', 'required maxlength="200"'))}
        ${fld('Description', `<textarea class="input" name="description"></textarea>`)}
        <div class="form-row-3">${fld('Order', inp('order_no', '1', 'type="number" min="0" required'))}${fld('Planned start', inp('planned_start', '', 'type="date"'))}${fld('Planned end', inp('planned_end', '', 'type="date"'))}</div></form>`;
      openModal({
        title: 'Add Curriculum Unit',
        body: b,
        footer: [cancelBtn(), modalSubmit('Add', '#unitForm', async () => {
          const f = formValues($('#unitForm'));
          f.subject_id = $('#curSub').value;
          await API.post('/api/curriculum', f);
          closeModal();
          toast('Unit added');
          await load();
        })],
      });
    });
    await load();
  }

  function render() {
    if (tab === 'classes') return renderClasses();
    if (tab === 'subjects') return renderSubjects();
    return renderCurriculum();
  }
  await render();
};

/* ============ EXAMS & RESULTS ============ */
Views.exams = async (root) => {
  const [terms, classes] = await Promise.all([API.get('/api/terms'), API.get('/api/classes')]);
  const canEdit = App.canWrite('exams');
  const canTerms = App.canWrite('exam_terms');
  let tab = 'schedule';
  root.innerHTML = `
    <div class="tabs">
      <button class="tab active" data-tab="schedule">Exam Schedule</button>
      <button class="tab" data-tab="marks">Marks Entry</button>
      <button class="tab" data-tab="results">Results & Report Cards</button>
    </div><div id="examBody"></div>`;
  $$('.tab', root).forEach((t) => t.addEventListener('click', () => {
    $$('.tab', root).forEach((x) => x.classList.remove('active'));
    t.classList.add('active');
    tab = t.dataset.tab;
    render().catch((e) => toast(e.message, 'error'));
  }));

  async function renderSchedule() {
    const exams = await API.get('/api/exams');
    const host = $('#examBody');
    if (!host) return;
    host.innerHTML = `
      ${canEdit ? `<div class="toolbar"><div class="spacer"></div>
        ${canTerms ? `<button class="btn btn-outline" id="termNew">${icon('plus', 14)} New Term</button>` : ''}
        <button class="btn btn-primary" id="examNew">${icon('plus', 15)} Schedule Exam</button></div>` : ''}
      <div class="card">${dataTable([
        { label: 'Term', key: 'term_name' },
        { label: 'Class', render: (r) => `${esc(r.class_name)} ${esc(r.section)}` },
        { label: 'Subject', key: 'subject_name' },
        { label: 'Date', render: (r) => fmtDate(r.date) },
        { label: 'Max', num: true, key: 'max_marks' },
        { label: 'Marks entered', render: (r) => `<span class="badge ${r.marks_entered ? 'green' : 'gray'}">${r.marks_entered}</span>` },
        { label: '', render: (r) => (canEdit ? `<button class="icon-btn" data-del="${r.id}" title="Delete exam">${icon('trash', 15)}</button>` : '') },
      ], exams, { empty: 'No exams scheduled' })}</div>`;
    $('#termNew')?.addEventListener('click', () => {
      const b = el('div');
      b.innerHTML = `<form id="termForm">${fld('Term name', inp('name', '', 'required maxlength="100" placeholder="e.g. Term 3 - Unit Test"'))}
        <div class="form-row">${fld('Start date', inp('start_date', '', 'type="date"'))}${fld('End date', inp('end_date', '', 'type="date"'))}</div></form>`;
      openModal({
        title: 'New Exam Term',
        body: b,
        footer: [cancelBtn(), modalSubmit('Create', '#termForm', async () => {
          await API.post('/api/terms', formValues($('#termForm')));
          closeModal();
          toast('Term created');
          await Views.exams(root);
        })],
      });
    });
    $('#examNew')?.addEventListener('click', async () => {
      const [allSubjects, freshTerms] = await Promise.all([API.get('/api/subjects'), API.get('/api/terms')]);
      if (!freshTerms.length) return toast('Create an exam term first', 'error');
      if (!classes.length) return toast('Create a class first', 'error');
      const b = el('div');
      b.innerHTML = `<form id="examForm">
        <div class="form-row">${fld('Term', sel('term_id', freshTerms.map((t) => [t.id, t.name]), '', 'required'))}${fld('Class', sel('class_id', classes.map((c) => [c.id, `${c.name} ${c.section}`]), classes[0]?.id, 'id="examCls" required'))}</div>
        <div class="form-row">${fld('Subject', sel('subject_id', [], '', 'id="examSub" required'))}${fld('Date', inp('date', '', 'type="date"'))}</div>
        ${fld('Max marks', inp('max_marks', '100', 'type="number" min="1" max="10000" required'))}</form>`;
      const syncSubjects = () => {
        const clsId = $('#examCls', b).value;
        const matched = allSubjects.filter((s) => String(s.class_id) === String(clsId));
        $('#examSub', b).innerHTML = matched.length
          ? matched.map((s) => `<option value="${s.id}">${esc(s.name)}${s.teacher_name ? ` (${esc(s.teacher_name)})` : ''}</option>`).join('')
          : '<option value="">No subjects in this class</option>';
      };
      syncSubjects();
      openModal({
        title: 'Schedule Exam',
        body: b,
        footer: [cancelBtn(), modalSubmit('Schedule', '#examForm', async () => {
          const f = formValues($('#examForm'));
          if (!f.subject_id) throw new Error('Add a subject to this class before scheduling an exam');
          await API.post('/api/exams', f);
          closeModal();
          toast('Exam scheduled');
          await renderSchedule();
        })],
      });
      $('#examCls', b).addEventListener('change', syncSubjects);
    });
    $$('#examBody [data-del]').forEach((b) => b.addEventListener('click', () => confirmDialog('Delete this exam and its marks?', async () => {
      await API.del(`/api/exams/${b.dataset.del}`);
      toast('Exam deleted');
      await renderSchedule();
    })));
  }

  async function renderMarks() {
    const exams = await API.get('/api/exams');
    const host = $('#examBody');
    if (!host) return;
    host.innerHTML = `
      <div class="toolbar">${sel('exam_id', exams.map((e) => [e.id, `${e.term_name} · ${e.class_name} ${e.section} · ${e.subject_name} (${fmtDate(e.date)})`]), '', 'id="markExam" style="max-width:460px" aria-label="Select exam"')}
      ${canEdit ? `<div class="spacer"></div><button class="btn btn-primary" id="saveMarks" type="button">Save Marks</button>` : ''}</div>
      <div id="markMeta" style="margin-bottom:10px;color:var(--text-muted);font-size:13px"></div>
      <div class="card" id="marksTable"></div>`;
    async function loadSheet() {
      const exam_id = $('#markExam').value;
      if (!exam_id) { $('#marksTable').innerHTML = emptyState('No exams scheduled yet'); return; }
      const { exam, students } = await API.get(`/api/exams/${exam_id}/marks`);
      const meta = $('#markMeta'), table = $('#marksTable');
      if (!meta || !table) return;
      meta.innerHTML = `Entering marks out of <b>${exam.max_marks}</b> · ${students.length} students · <i>Clear a value to remove an entered mark</i>`;
      table.innerHTML = dataTable([
        { label: 'Student', render: (r) => personCell(r.name, r.admission_no) },
        {
          label: 'Marks',
          num: true,
          render: (r) => (canEdit
            ? `<input type="number" class="input" aria-label="Marks for ${esc(r.name)}" style="width:90px;text-align:right;padding:6px 9px" min="0" step="0.5" max="${exam.max_marks}" data-stu="${r.id}" value="${r.marks_obtained ?? ''}">`
            : (r.marks_obtained ?? '—')),
        },
      ], students);
    }
    $('#markExam').addEventListener('change', () => loadSheet().catch((e) => toast(e.message, 'error')));
    $('#saveMarks')?.addEventListener('click', async () => {
      const exam_id = $('#markExam').value;
      if (!exam_id) return;
      const inputs = $$('#marksTable input[data-stu]');
      if (inputs.some((i) => !i.checkValidity())) {
        const bad = inputs.find((i) => !i.checkValidity());
        bad.reportValidity();
        return;
      }
      const records = inputs.map((i) => ({ student_id: Number(i.dataset.stu), marks_obtained: i.value === '' ? null : Number(i.value) }));
      const btn = $('#saveMarks');
      btn.disabled = true;
      try {
        const res = await API.post(`/api/exams/${exam_id}/marks`, { records });
        toast(`Marks saved (${res.saved} entered${res.cleared ? `, ${res.cleared} cleared` : ''})`);
        await loadSheet();
      } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
    });
    await loadSheet();
  }

  async function renderResults() {
    const host = $('#examBody');
    if (!host) return;
    if (!terms.length || !classes.length) { host.innerHTML = emptyState('No terms or classes yet'); return; }
    host.innerHTML = `
      <div class="toolbar">
        ${sel('term_id', terms.map((t) => [t.id, t.name]), terms[0]?.id, 'id="resTerm" style="width:auto" aria-label="Term"')}
        ${sel('class_id', classes.map((c) => [c.id, `${c.name} ${c.section}`]), classes[0]?.id, 'id="resClass" style="width:auto" aria-label="Class"')}
        <div class="spacer"></div>
        <button class="btn btn-outline" id="printBtn" type="button">${icon('printer', 15)} Print</button>
      </div>
      <div class="card" id="resTable"></div>`;
    async function loadRes() {
      const data = await API.get(`/api/results/class?term_id=${$('#resTerm').value}&class_id=${$('#resClass').value}`);
      const table = $('#resTable');
      if (!table) return;
      if (!data.students.length) { table.innerHTML = emptyState('No results'); return; }
      table.innerHTML = dataTable([
        { label: 'Rank', num: true, render: (r) => (r.rank ? `<b>${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : ''} ${r.rank}</b>` : '—') },
        { label: 'Student', render: (r) => personCell(r.name, r.admission_no) },
        ...data.exams.map((e) => ({ label: e.subject, num: true, render: (r) => { const s = r.subjects.find((x) => sameId(x.exam_id, e.id)); return s?.marks != null ? `${s.marks}` : '—'; } })),
        { label: 'Total', num: true, render: (r) => `<b>${r.obtained}/${r.possible}</b>` },
        { label: '%', num: true, render: (r) => (r.percentage != null ? `<b>${r.percentage}%</b>` : '—') },
        { label: 'Grade', render: (r) => (r.grade ? `<span class="grade-pill" style="width:34px;height:34px;font-size:14px">${r.grade}</span>` : '—') },
      ], data.students);
    }
    $('#resTerm').addEventListener('change', () => loadRes().catch((e) => toast(e.message, 'error')));
    $('#resClass').addEventListener('change', () => loadRes().catch((e) => toast(e.message, 'error')));
    $('#printBtn').addEventListener('click', () => window.print());
    await loadRes();
  }

  function render() {
    if (tab === 'schedule') return renderSchedule();
    if (tab === 'marks') return renderMarks();
    return renderResults();
  }
  await render();
};

/* ============ FEES ============ */
Views.fees = async (root) => {
  const canEdit = App.canWrite('fees');
  const cur = App.settings.currency || '₹';
  let tab = 'invoices';
  root.innerHTML = `
    <div class="tabs">
      <button class="tab active" data-tab="invoices">Invoices</button>
      <button class="tab" data-tab="structures">Fee Structures</button>
      <button class="tab" data-tab="summary">Collections</button>
    </div><div id="feeBody"></div>`;
  $$('.tab', root).forEach((t) => t.addEventListener('click', () => {
    $$('.tab', root).forEach((x) => x.classList.remove('active'));
    t.classList.add('active');
    tab = t.dataset.tab;
    render().catch((e) => toast(e.message, 'error'));
  }));

  async function renderInvoices() {
    const classes = await API.get('/api/classes');
    const PAGE_SIZE = 50;
    const state = { status: '', class_id: '', offset: 0 };
    const host = $('#feeBody');
    if (!host) return;
    host.innerHTML = `
      <div class="toolbar">
        ${sel('st', [['', 'All statuses'], ['pending', 'Pending'], ['partial', 'Partial'], ['paid', 'Paid'], ['overdue', 'Overdue']], '', 'id="invStatus" style="width:auto" aria-label="Invoice status"')}
        ${sel('cl', [['', 'All classes'], ...classes.map((c) => [c.id, `${c.name} ${c.section}`])], '', 'id="invClass" style="width:auto" aria-label="Class"')}
        <div class="spacer"></div>
        ${canEdit ? `<button class="btn btn-primary" id="genInv">${icon('plus', 15)} Generate Invoices</button>` : ''}
      </div>
      <div class="card" id="invTable"></div>
      <div class="toolbar" style="margin-top:12px;margin-bottom:0">
        <span id="invPageInfo" style="font-size:12.5px;color:var(--text-muted)"></span>
        <div class="spacer"></div>
        <button class="btn btn-sm btn-outline" id="invPrev" type="button">← Prev</button>
        <button class="btn btn-sm btn-outline" id="invNext" type="button">Next →</button>
      </div>`;

    async function openReceipts(invoiceId) {
      const pays = await API.get(`/api/fees/invoices/${invoiceId}/payments`);
      const bd = el('div');
      bd.innerHTML = dataTable([
        { label: 'Receipt', render: (r) => `<code>${esc(r.receipt_no)}</code>` },
        { label: 'Amount', num: true, render: (r) => fmtMoney(r.amount, cur) },
        { label: 'Method', key: 'method' },
        { label: 'Date', render: (r) => fmtDateTime(r.paid_at) },
        { label: 'Received by', render: (r) => esc(r.received_by_name || '—') },
      ], pays, { empty: 'No payments yet' });
      openModal({ title: 'Payment History', body: bd, footer: [el('button', { class: 'btn btn-outline', type: 'button', onclick: closeModal }, 'Close')] });
    }

    async function load() {
      const p = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(state.offset) });
      if (state.status) p.set('status', state.status);
      if (state.class_id) p.set('class_id', state.class_id);
      const { rows, total, limit, offset } = await API.get(`/api/fees/invoices?${p}`);
      const table = $('#invTable');
      if (!table) return;
      table.innerHTML = dataTable([
        { label: 'Student', render: (r) => personCell(r.student_name, `${r.admission_no} · ${r.class_name || ''} ${r.section || ''}`) },
        { label: 'Invoice', render: (r) => `<b>${esc(r.title)}</b><br><span style="font-size:12px;color:var(--text-muted)">Due ${fmtDate(r.due_date)}</span>` },
        { label: 'Amount', num: true, render: (r) => fmtMoney(r.amount, cur) },
        { label: 'Paid', num: true, render: (r) => fmtMoney(r.paid_amount, cur) },
        { label: 'Balance', num: true, render: (r) => `<b>${fmtMoney(Math.max(0, r.amount - r.paid_amount), cur)}</b>` },
        { label: 'Status', render: (r) => badge(r.status) },
        {
          label: '',
          render: (r) => {
            const hist = `<button class="btn btn-sm btn-ghost" data-receipt="${r.id}">Receipts</button>`;
            return r.status !== 'paid' && canEdit
              ? `<button class="btn btn-sm btn-primary" data-pay="${r.id}" data-bal="${r.amount - r.paid_amount}" data-name="${esc(r.student_name)}">Collect</button> ${hist}`
              : hist;
          },
        },
      ], rows, { empty: 'No invoices found' });
      $('#invPageInfo').textContent = total ? `Showing ${offset + 1}–${Math.min(offset + rows.length, total)} of ${total} invoices` : '0 invoices';
      $('#invPrev').disabled = offset <= 0;
      $('#invNext').disabled = offset + limit >= total;

      $$('#invTable [data-pay]').forEach((b) => b.addEventListener('click', () => {
        const bal = Number(b.dataset.bal);
        const bd = el('div');
        bd.innerHTML = `<form id="payForm">
          ${fld(`Amount (balance ${fmtMoney(bal, cur)})`, inp('amount', bal, `type="number" min="0.01" step="0.01" max="${bal}" required`))}
          ${fld('Payment method', sel('method', ['cash', 'upi', 'card', 'bank_transfer', 'cheque', 'online']))}</form>`;
        openModal({
          title: `Collect fee — ${b.dataset.name}`,
          body: bd,
          footer: [cancelBtn(), modalSubmit('Record Payment', '#payForm', async () => {
            const f = formValues($('#payForm'));
            f.amount = Number(f.amount);
            const res = await API.post(`/api/fees/invoices/${b.dataset.pay}/pay`, f);
            closeModal();
            toast(`Payment recorded · Receipt ${res.receipt_no}`);
            await load();
          })],
        });
      }));
      $$('#invTable [data-receipt]').forEach((b) => b.addEventListener('click', () => openReceipts(b.dataset.receipt).catch((e) => toast(e.message, 'error'))));
    }

    $('#invStatus').addEventListener('change', (e) => { state.status = e.target.value; state.offset = 0; load().catch((err) => toast(err.message, 'error')); });
    $('#invClass').addEventListener('change', (e) => { state.class_id = e.target.value; state.offset = 0; load().catch((err) => toast(err.message, 'error')); });
    $('#invPrev').addEventListener('click', () => { state.offset = Math.max(0, state.offset - PAGE_SIZE); load().catch((err) => toast(err.message, 'error')); });
    $('#invNext').addEventListener('click', () => { state.offset += PAGE_SIZE; load().catch((err) => toast(err.message, 'error')); });
    $('#genInv')?.addEventListener('click', async () => {
      const structs = await API.get('/api/fees/structures');
      if (!structs.length) return toast('Add a fee structure first', 'error');
      const bd = el('div');
      bd.innerHTML = `<form id="genForm">
        ${fld('Fee structure', sel('fee_structure_id', structs.map((s) => [s.id, `${s.class_name || 'All classes'} ${s.section || ''} — ${s.name} (${fmtMoney(s.amount, cur)})`]), '', 'required'))}
        <div class="form-row">${fld('Term label', inp('term', '', 'required maxlength="60" placeholder="e.g. Term 1"'))}${fld('Due date', inp('due_date', '', 'type="date" required'))}</div>
        <p style="font-size:12.5px;color:var(--text-muted)">Creates one invoice per active student. Re-running for the same structure and term will never duplicate invoices.</p></form>`;
      openModal({
        title: 'Generate Invoices',
        body: bd,
        footer: [cancelBtn(), modalSubmit('Generate', '#genForm', async () => {
          const r = await API.post('/api/fees/invoices/generate', formValues($('#genForm')));
          closeModal();
          toast(`${r.created} invoice(s) created${r.skipped ? ` · ${r.skipped} already existed` : ''}`);
          state.offset = 0;
          await load();
        })],
      });
    });
    await load();
  }

  async function renderStructures() {
    const [rows, classes] = await Promise.all([API.get('/api/fees/structures'), API.get('/api/classes')]);
    const host = $('#feeBody');
    if (!host) return;
    host.innerHTML = `
      ${canEdit ? `<div class="toolbar"><div class="spacer"></div><button class="btn btn-primary" id="fsNew">${icon('plus', 15)} Add Fee Structure</button></div>` : ''}
      <div class="card">${dataTable([
        { label: 'Fee head', render: (r) => `<b>${esc(r.name)}</b>` },
        { label: 'Class', render: (r) => (r.class_name ? `${esc(r.class_name)} ${esc(r.section)}` : 'All classes') },
        { label: 'Frequency', render: (r) => badge(r.frequency) },
        { label: 'Amount', num: true, render: (r) => `<b>${fmtMoney(r.amount, cur)}</b>` },
        { label: '', render: (r) => (canEdit ? `<button class="icon-btn" data-del="${r.id}" title="Delete">${icon('trash', 15)}</button>` : '') },
      ], rows, { empty: 'No fee structures yet' })}</div>`;
    $('#fsNew')?.addEventListener('click', () => {
      const bd = el('div');
      bd.innerHTML = `<form id="fsForm">
        <div class="form-row">${fld('Fee head', inp('name', '', 'required maxlength="100" placeholder="e.g. Tuition Fee"'))}${fld('Amount', inp('amount', '', 'type="number" min="0.01" step="0.01" required'))}</div>
        <div class="form-row">${fld('Class', sel('class_id', [['', 'All classes'], ...classes.map((c) => [c.id, `${c.name} ${c.section}`])]))}${fld('Frequency', sel('frequency', ['term', 'monthly', 'annual', 'one_time']))}</div></form>`;
      openModal({
        title: 'Add Fee Structure',
        body: bd,
        footer: [cancelBtn(), modalSubmit('Add', '#fsForm', async () => {
          const f = formValues($('#fsForm'));
          f.amount = Number(f.amount);
          await API.post('/api/fees/structures', f);
          closeModal();
          toast('Added');
          await renderStructures();
        })],
      });
    });
    $$('#feeBody [data-del]').forEach((b) => b.addEventListener('click', () => confirmDialog('Delete this fee structure? Existing invoices are kept.', async () => {
      await API.del(`/api/fees/structures/${b.dataset.del}`);
      toast('Deleted');
      await renderStructures();
    })));
  }

  async function renderSummary() {
    const s = await API.get('/api/fees/summary');
    const host = $('#feeBody');
    if (!host) return;
    host.innerHTML = `
      <div class="grid stats" style="margin-bottom:18px">
        ${statCard('fees', 'linear-gradient(135deg,#0284c7,#38bdf8)', fmtMoney(s.billed, cur), 'Total billed')}
        ${statCard('fees', 'linear-gradient(135deg,#16a34a,#4ade80)', fmtMoney(s.collected, cur), 'Total collected')}
        ${statCard('fees', 'linear-gradient(135deg,#dc2626,#f87171)', fmtMoney(s.outstanding, cur), 'Outstanding')}
      </div>
      <div class="grid two">
        <div class="card"><div class="card-title"><h3>Invoice status</h3></div><div class="card-pad">${donut(s.byStatus.map((b) => ({ label: b.status, value: b.c, color: { paid: '#16a34a', pending: '#d97706', partial: '#0284c7', overdue: '#dc2626' }[b.status] })))}</div></div>
        <div class="card"><div class="card-title"><h3>Recent payments</h3></div><div class="card-pad" style="padding-top:8px">${dataTable([
          { label: 'Student', key: 'student_name' },
          { label: 'Amount', num: true, render: (r) => `<b>${fmtMoney(r.amount, cur)}</b>` },
          { label: 'Method', key: 'method' },
          { label: 'Date', render: (r) => fmtDateTime(r.paid_at) },
        ], s.recent, { empty: 'No payments yet' })}</div></div>
      </div>`;
  }

  function render() {
    if (tab === 'invoices') return renderInvoices();
    if (tab === 'structures') return renderStructures();
    return renderSummary();
  }
  await render();
};

/* ============ ACTIVITIES ============ */
Views.activities = async (root) => {
  const canEdit = App.canWrite('activities');
  const state = { type: '' };
  async function load() {
    const p = new URLSearchParams();
    if (state.type) p.set('type', state.type);
    const rows = await API.get(`/api/activities?${p}`);
    const grid = $('#actGrid');
    if (!grid) return;
    grid.innerHTML = rows.length ? `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">` + rows.map((a) => `
      <div class="card card-pad">
        <div style="display:flex;justify-content:space-between;align-items:start;margin-bottom:8px">
          ${badge(a.type)}${badge(a.status)}
        </div>
        <h3 style="margin:0 0 4px">${esc(a.title)}</h3>
        <div style="font-size:13px;color:var(--text-muted);margin-bottom:10px">${esc(a.description || '')}</div>
        <div style="font-size:12.5px;color:var(--text-muted)">📅 ${fmtDate(a.date)} · 📍 ${esc(a.venue || 'TBD')}</div>
        <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:12px">👤 ${esc(a.coordinator_name || '—')} · ${a.participant_count} participants</div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-sm btn-outline" data-part="${a.id}">Participants</button>
          ${canEdit ? `<button class="btn btn-sm btn-outline" data-edit="${a.id}">Edit</button>
          <button class="btn btn-sm btn-ghost" data-del="${a.id}" style="color:var(--danger)">Delete</button>` : ''}
        </div>
      </div>`).join('') + '</div>' : emptyState('No activities yet', 'Create your first event, club or competition');
    $$('#actGrid [data-part]').forEach((b) => b.addEventListener('click', () => manageParticipants(b.dataset.part, rows.find((r) => sameId(r.id, b.dataset.part))).catch((e) => toast(e.message, 'error'))));
    $$('#actGrid [data-edit]').forEach((b) => b.addEventListener('click', () => activityModal(rows.find((r) => sameId(r.id, b.dataset.edit)))));
    $$('#actGrid [data-del]').forEach((b) => b.addEventListener('click', () => confirmDialog('Delete this activity?', async () => {
      await API.del(`/api/activities/${b.dataset.del}`);
      toast('Deleted');
      await load();
    })));
  }

  function activityModal(a) {
    const bd = el('div');
    bd.innerHTML = `<form id="actForm">
      ${fld('Title', inp('title', a?.title, 'required maxlength="200"'))}
      <div class="form-row">${fld('Type', sel('type', ['event', 'sport', 'club', 'cultural', 'academic', 'trip'], a?.type))}${fld('Status', sel('status', ['upcoming', 'ongoing', 'completed', 'cancelled'], a?.status || 'upcoming'))}</div>
      <div class="form-row">${fld('Date', inp('date', a?.date, 'type="date"'))}${fld('Venue', inp('venue', a?.venue))}</div>
      ${fld('Description', `<textarea class="input" name="description">${esc(a?.description || '')}</textarea>`)}</form>`;
    openModal({
      title: a ? 'Edit Activity' : 'New Activity',
      body: bd,
      footer: [cancelBtn(), modalSubmit('Save', '#actForm', async () => {
        const f = formValues($('#actForm'));
        if (a) await API.put(`/api/activities/${a.id}`, f);
        else await API.post('/api/activities', f);
        closeModal();
        toast('Saved');
        await load();
      })],
    });
  }

  async function manageParticipants(actId, act) {
    const [parts, students] = await Promise.all([API.get(`/api/activities/${actId}/participants`), API.get('/api/students')]);
    const bd = el('div');
    const existingIds = new Set(parts.map((p) => Number(p.student_id)));
    const available = students.filter((s) => !existingIds.has(Number(s.id)));
    bd.innerHTML = `
      ${canEdit && available.length ? `<div style="display:flex;gap:8px;margin-bottom:14px">
        ${sel('sid', available.map((s) => [s.id, `${s.name} (${s.class_name} ${s.section})`]), '', 'id="partStu" style="flex:1" aria-label="Student"')}
        <button class="btn btn-primary btn-sm" id="partAdd" type="button">${icon('plus', 13)} Add</button></div>` : ''}
      ${dataTable([
        { label: 'Student', render: (r) => personCell(r.name, `${r.admission_no} · ${r.class_name || ''}`) },
        { label: 'Role', key: 'role' },
        { label: 'Result', render: (r) => (r.result ? `<span class="badge teal">${esc(r.result)}</span>` : '—') },
        { label: '', render: (r) => (canEdit ? `<button class="icon-btn" data-rm="${r.id}" title="Remove">${icon('trash', 14)}</button>` : '') },
      ], parts, { empty: 'No participants yet' })}`;
    openModal({ title: `Participants — ${act.title}`, body: bd, wide: true, footer: [el('button', { class: 'btn btn-outline', type: 'button', onclick: closeModal }, 'Close')] });
    $('#partAdd')?.addEventListener('click', async () => {
      try {
        await API.post(`/api/activities/${actId}/participants`, { student_id: Number($('#partStu').value) });
        closeModal();
        await manageParticipants(actId, act);
        await load();
      } catch (e) { toast(e.message, 'error'); }
    });
    $$('[data-rm]', bd).forEach((b) => b.addEventListener('click', async () => {
      try {
        await API.del(`/api/activities/${actId}/participants/${b.dataset.rm}`);
        closeModal();
        await manageParticipants(actId, act);
        await load();
      } catch (e) { toast(e.message, 'error'); }
    }));
  }

  root.innerHTML = `
    <div class="toolbar">
      ${sel('t', [['', 'All types'], ['event', 'Events'], ['sport', 'Sports'], ['club', 'Clubs'], ['cultural', 'Cultural'], ['academic', 'Academic'], ['trip', 'Trips']], '', 'id="actType" style="width:auto" aria-label="Activity type"')}
      <div class="spacer"></div>
      ${canEdit ? `<button class="btn btn-primary" id="actNew">${icon('plus', 15)} New Activity</button>` : ''}
    </div>
    <div id="actGrid"></div>`;
  $('#actType').addEventListener('change', (e) => { state.type = e.target.value; load().catch((err) => toast(err.message, 'error')); });
  $('#actNew')?.addEventListener('click', () => activityModal(null));
  await load();
};

/* ============ TRANSPORT ============ */
Views.transport = async (root) => {
  const canEdit = App.canWrite('transport');
  async function load() {
    // Single batched request: routes + stops + assigned students (no N+1 round-trips).
    const routes = await API.get('/api/routes?include=students');
    const list = $('#routeList');
    if (!list) return;
    list.innerHTML = routes.length ? routes.map((r) => `
      <div class="card" style="margin-bottom:16px">
        <div class="card-title"><h3>🚌 ${esc(r.name)}</h3>
          <div>${badge(r.status)} ${canEdit ? `<button class="icon-btn" data-edit="${r.id}" title="Edit route">${icon('edit', 15)}</button><button class="icon-btn" data-del="${r.id}" title="Delete route">${icon('trash', 15)}</button>` : ''}</div></div>
        <div class="card-pad">
          <div style="display:flex;gap:22px;flex-wrap:wrap;font-size:13px;color:var(--text-muted);margin-bottom:14px">
            <span>Vehicle: <b style="color:var(--text)">${esc(r.vehicle_no || '—')}</b></span>
            <span>Driver: <b style="color:var(--text)">${esc(r.driver_name || '—')}</b> ${r.driver_phone ? `(${esc(r.driver_phone)})` : ''}</span>
            <span>Attendant: <b style="color:var(--text)">${esc(r.attendant_name || '—')}</b></span>
            <span>Occupancy: <b style="color:var(--text)">${r.student_count}/${r.capacity}</b></span>
          </div>
          <div class="grid two">
            <div><h4 style="font-size:13px;margin-bottom:8px">Stops & Timings</h4>
              ${dataTable([
                { label: 'Stop', key: 'name' },
                { label: 'Pickup', render: (s) => s.pickup_time || '—' },
                { label: 'Drop', render: (s) => s.drop_time || '—' },
                { label: 'Fare', num: true, render: (s) => (s.fare ? fmtMoney(s.fare, App.settings.currency) : '—') },
                { label: '', render: (s) => (canEdit ? `<button class="icon-btn" data-stop="${s.id}" title="Remove stop">${icon('trash', 13)}</button>` : '') },
              ], r.stops, { empty: 'No stops defined' })}
              ${canEdit ? `<button class="btn btn-sm btn-outline" data-addstop="${r.id}" style="margin-top:8px">${icon('plus', 13)} Add stop</button>` : ''}
            </div>
            <div><h4 style="font-size:13px;margin-bottom:8px">Students on this route (${r.students.length})</h4>
              <div style="font-size:13px;color:var(--text-muted);max-height:260px;overflow-y:auto">${r.students.length
                ? r.students.map((s) => `<div style="padding:4px 0;border-bottom:1px dashed var(--border)">${esc(s.name)} <span style="font-size:11.5px">(${esc(s.class_name || '')} ${esc(s.section || '')})</span></div>`).join('')
                : 'No students assigned'}</div></div>
          </div>
        </div>
      </div>`).join('') : `<div class="card">${emptyState('No transport routes', 'Add your first bus route')}</div>`;

    $$('#routeList [data-del]').forEach((b) => b.addEventListener('click', () => confirmDialog('Delete this route? Students will be unassigned.', async () => {
      await API.del(`/api/routes/${b.dataset.del}`);
      toast('Deleted');
      await load();
    })));
    $$('#routeList [data-edit]').forEach((b) => b.addEventListener('click', () => routeModal(routes.find((r) => sameId(r.id, b.dataset.edit)))));
    $$('#routeList [data-addstop]').forEach((b) => b.addEventListener('click', () => {
      const bd = el('div');
      bd.innerHTML = `<form id="stopForm">${fld('Stop name', inp('name', '', 'required maxlength="120"'))}
        <div class="form-row-3">${fld('Pickup time', inp('pickup_time', '', 'type="time"'))}${fld('Drop time', inp('drop_time', '', 'type="time"'))}${fld('Monthly fare', inp('fare', '0', 'type="number" min="0" step="0.01" required'))}</div></form>`;
      openModal({
        title: 'Add Stop',
        body: bd,
        footer: [cancelBtn(), modalSubmit('Add', '#stopForm', async () => {
          const f = formValues($('#stopForm'));
          f.fare = Number(f.fare || 0);
          await API.post(`/api/routes/${b.dataset.addstop}/stops`, f);
          closeModal();
          toast('Stop added');
          await load();
        })],
      });
    }));
    $$('#routeList [data-stop]').forEach((b) => b.addEventListener('click', () => confirmDialog('Remove this stop?', async () => {
      await API.del(`/api/stops/${b.dataset.stop}`);
      await load();
    })));
  }

  function routeModal(r) {
    const bd = el('div');
    bd.innerHTML = `<form id="routeForm">
      <div class="form-row">${fld('Route name', inp('name', r?.name, 'required maxlength="120"'))}${fld('Vehicle no.', inp('vehicle_no', r?.vehicle_no))}</div>
      <div class="form-row">${fld('Driver name', inp('driver_name', r?.driver_name))}${fld('Driver phone', inp('driver_phone', r?.driver_phone))}</div>
      <div class="form-row">${fld('Attendant name', inp('attendant_name', r?.attendant_name))}${fld('Attendant phone', inp('attendant_phone', r?.attendant_phone))}</div>
      <div class="form-row">${fld('Capacity', inp('capacity', r?.capacity || 40, 'type="number" min="1" max="500" required'))}${r ? fld('Status', sel('status', ['active', 'inactive'], r.status)) : ''}</div></form>`;
    openModal({
      title: r ? 'Edit Route' : 'New Route',
      body: bd,
      footer: [cancelBtn(), modalSubmit('Save', '#routeForm', async () => {
        const f = formValues($('#routeForm'));
        f.capacity = Number(f.capacity || 40);
        if (r) await API.put(`/api/routes/${r.id}`, f);
        else await API.post('/api/routes', f);
        closeModal();
        toast('Saved');
        await load();
      })],
    });
  }

  root.innerHTML = `<div class="toolbar"><div class="spacer"></div>
    ${canEdit ? `<button class="btn btn-primary" id="routeNew">${icon('plus', 15)} New Route</button>` : ''}</div>
    <div id="routeList"></div>`;
  $('#routeNew')?.addEventListener('click', () => routeModal(null));
  await load();
};

/* ============ MESSAGES (WhatsApp) ============ */
Views.messages = async (root) => {
  const [templates, history, classes] = await Promise.all([
    API.get('/api/whatsapp/templates'), API.get('/api/messages'), API.get('/api/classes'),
  ]);
  let recipients = [];
  const canSeeFinance = App.canRead('fees');
  const groupOptions = [
    ['class_parents', 'Parents of a class'],
    ['all_parents', 'All parents'],
    ...(canSeeFinance ? [['fee_defaulters', 'Overdue fee defaulters'], ['staff', 'All staff']] : []),
  ];

  root.innerHTML = `
    <div class="grid two" style="align-items:start">
      <div class="card card-pad">
        <h3 style="margin-top:0">💬 Compose WhatsApp Message</h3>
        ${fld('Recipient group', sel('group', groupOptions, 'class_parents', 'id="msgGroup"'))}
        <div id="clsWrap">${fld('Class', sel('class_id', classes.map((c) => [c.id, `${c.name} ${c.section}`]), classes[0]?.id, 'id="msgClass"'))}</div>
        ${fld('Template', sel('tpl', [['', '— Custom message —'], ...templates.map((t) => [t.id, t.title])], '', 'id="msgTpl"'))}
        ${fld('Message', `<textarea class="input" id="msgBody" rows="5" maxlength="4000" placeholder="Type your message… Use {name} and {parent} for personalisation"></textarea>`)}
        <div id="recipCount" style="font-size:12.5px;color:var(--text-muted);margin-bottom:12px"></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn btn-wa" id="waSend" type="button">${icon('whatsapp', 15)} Open in WhatsApp</button>
          <button class="btn btn-outline" id="waList" type="button">Preview recipients</button>
        </div>
        <p style="font-size:12px;color:var(--text-muted);margin-top:14px">Messages open in WhatsApp (wa.me) one by one — each is logged to the history on the right. Overdue defaulters only include unpaid invoices past their due date.</p>
      </div>
      <div class="card"><div class="card-title"><h3>Message history</h3></div>
        <div class="card-pad" id="msgHistory" style="padding-top:8px;max-height:600px;overflow-y:auto"></div>
      </div>
    </div>`;

  function renderHistory(list) {
    const host = $('#msgHistory');
    if (!host) return;
    host.innerHTML = list.length ? list.map((m) => `
      <div style="border-bottom:1px solid var(--border);padding:10px 0">
        <div style="display:flex;justify-content:space-between;gap:8px;font-size:12.5px">
          <b>${esc(m.to_name || m.to_phone)}</b><span>${badge(m.status)}</span></div>
        <div style="font-size:11.5px;color:var(--text-muted)">${fmtDateTime(m.created_at)} · ${esc(m.category)}</div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:3px">${esc(m.body.slice(0, 140))}${m.body.length > 140 ? '…' : ''}</div>
      </div>`).join('') : emptyState('No messages sent yet');
  }
  renderHistory(history);

  function markOpened(id) {
    API.post(`/api/messages/${id}/status`, { status: 'opened' }).catch(() => {});
  }

  async function loadRecipients() {
    const group = $('#msgGroup').value;
    $('#clsWrap').style.display = group === 'class_parents' ? '' : 'none';
    const p = new URLSearchParams({ group });
    if (group === 'class_parents') p.set('class_id', $('#msgClass').value || '');
    recipients = await API.get(`/api/whatsapp/recipients?${p}`);
    $('#recipCount').textContent = `${recipients.length} recipient${recipients.length === 1 ? '' : 's'} with valid phone numbers`;
  }
  $('#msgGroup').addEventListener('change', () => loadRecipients().catch((e) => { recipients = []; $('#recipCount').textContent = e.message; }));
  $('#msgClass').addEventListener('change', () => loadRecipients().catch((e) => toast(e.message, 'error')));
  $('#msgTpl').addEventListener('change', (e) => {
    const t = templates.find((x) => x.id === e.target.value);
    if (t) $('#msgBody').value = t.body;
  });
  $('#waList').addEventListener('click', () => {
    const bd = el('div');
    bd.innerHTML = dataTable([
      { label: 'Student / Staff', key: 'name' },
      { label: 'Parent', key: 'parent' },
      { label: 'Phone', key: 'phone' },
    ], recipients, { empty: 'No recipients' });
    openModal({ title: `Recipients (${recipients.length})`, body: bd, wide: true, footer: [el('button', { class: 'btn btn-outline', type: 'button', onclick: closeModal }, 'Close')] });
  });
  $('#waSend').addEventListener('click', async () => {
    const body = $('#msgBody').value.trim();
    if (!body) return toast('Please write a message first', 'error');
    if (!recipients.length) return toast('No recipients with valid phone numbers', 'error');
    const btn = $('#waSend');
    btn.disabled = true;
    try {
      const res = await API.post('/api/whatsapp/bulk', {
        recipients: recipients.map((r) => ({ name: r.name, parent: r.parent, phone: r.phone })),
        body,
        category: $('#msgTpl').value || 'general',
      });
      if (!res.messages.length) return toast('No valid recipients', 'error');
      toast(`${res.messages.length} message(s) queued — opening WhatsApp…`);
      markOpened(res.messages[0].id);
      window.open(res.messages[0].link, '_blank', 'noopener');
      if (res.messages.length > 1) {
        const bd = el('div');
        bd.innerHTML = `<p style="margin-top:0;color:var(--text-muted)">Click each recipient to open their WhatsApp chat:</p>` +
          res.messages.map((m) => `<a class="btn btn-sm btn-wa" data-mid="${m.id}" style="margin:3px 4px 3px 0" href="${m.link}" target="_blank" rel="noopener">${icon('whatsapp', 13)} ${esc(m.name)}</a>`).join('');
        openModal({ title: 'Send to remaining recipients', body: bd, wide: true, footer: [el('button', { class: 'btn btn-outline', type: 'button', onclick: closeModal }, 'Done')] });
        $$('[data-mid]', bd).forEach((a) => a.addEventListener('click', () => markOpened(a.dataset.mid)));
      }
      renderHistory(await API.get('/api/messages'));
    } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
  });
  await loadRecipients();
};

/* ============ ANNOUNCEMENTS modal (shared) ============ */
Views._announcementModal = (onDone) => {
  const bd = el('div');
  bd.innerHTML = `<form id="annForm">
    ${fld('Title', inp('title', '', 'required maxlength="200"'))}
    ${fld('Message', `<textarea class="input" name="body" rows="3"></textarea>`)}
    ${fld('Audience', sel('audience', ['all', 'parents', 'teachers', 'staff']))}</form>`;
  openModal({
    title: 'New Announcement',
    body: bd,
    footer: [cancelBtn(), modalSubmit('Publish', '#annForm', async () => {
      await API.post('/api/announcements', formValues($('#annForm')));
      closeModal();
      toast('Published');
      await onDone?.();
    })],
  });
};

/* ============ SETTINGS / BRANDING ============ */
Views.settings = async (root) => {
  const s = await API.get('/api/settings');
  const PRESETS = [
    { name: 'Classic Blue', primary: '#1e40af', secondary: '#0f766e', accent: '#f59e0b', sidebar: '#0f172a' },
    { name: 'Forest', primary: '#166534', secondary: '#0d9488', accent: '#eab308', sidebar: '#052e16' },
    { name: 'Royal Purple', primary: '#6d28d9', secondary: '#0e7490', accent: '#f97316', sidebar: '#1e1b4b' },
    { name: 'Crimson', primary: '#b91c1c', secondary: '#9a3412', accent: '#fbbf24', sidebar: '#1c0a0a' },
    { name: 'Slate Pro', primary: '#334155', secondary: '#0f766e', accent: '#06b6d4', sidebar: '#020617' },
    { name: 'Sunrise', primary: '#c2410c', secondary: '#b45309', accent: '#0ea5e9', sidebar: '#292524' },
  ];

  root.innerHTML = `
    <div class="grid two" style="align-items:start">
      <div class="card card-pad">
        <h3 style="margin-top:0">School Identity</h3>
        <form id="setForm">
          ${fld('School name', inp('school_name', s.school_name, 'required maxlength="200"'))}
          ${fld('Tagline', inp('tagline', s.tagline, 'maxlength="300"'))}
          ${fld('Address', `<textarea class="input" name="address" rows="2">${esc(s.address || '')}</textarea>`)}
          <div class="form-row">${fld('Phone', inp('phone', s.phone))}${fld('Email', inp('email', s.email, 'type="email"'))}</div>
          <div class="form-row">${fld('Website (https://…)', inp('website', s.website, 'type="url" placeholder="https://"'))}${fld('Academic year', inp('academic_year', s.academic_year, 'required maxlength="20"'))}</div>
          ${fld('Currency symbol', inp('currency', s.currency || '₹', 'maxlength="3" style="width:90px"'))}
          <div class="field"><label>School logo</label>
            <div style="display:flex;gap:14px;align-items:center">
              <div id="logoPreview" style="width:64px;height:64px;border:1px solid var(--border);border-radius:12px;display:grid;place-items:center;overflow:hidden;background:#fff">
                ${s.logo ? `<img src="${esc(s.logo)}" style="width:100%;height:100%;object-fit:contain">` : '<span style="font-size:11px;color:var(--text-muted)">No logo</span>'}
              </div>
              <label class="btn btn-outline btn-sm" style="cursor:pointer">${icon('upload', 14)} Upload logo<input type="file" id="logoFile" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>
            </div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:4px">PNG, JPEG, WebP or GIF up to 2 MB (SVG is blocked for security).</div>
          </div>
          <button class="btn btn-primary" type="submit" id="saveIdentity">Save identity</button>
        </form>
      </div>

      <div class="card card-pad">
        <h3 style="margin-top:0">Theme & Personalisation</h3>
        <div class="field"><label>Quick presets</label>
          <div class="swatches">${PRESETS.map((p, i) => `<div class="swatch" role="button" tabindex="0" data-preset="${i}" title="${p.name}" aria-label="${p.name}" style="background:linear-gradient(135deg,${p.primary} 50%,${p.accent} 50%)"></div>`).join('')}</div>
        </div>
        <div class="form-row">
          ${fld('Primary color', `<input type="color" class="input" id="c_primary" value="${esc(s.primary_color || '#1e40af')}">`)}
          ${fld('Secondary color', `<input type="color" class="input" id="c_secondary" value="${esc(s.secondary_color || '#0f766e')}">`)}
        </div>
        <div class="form-row">
          ${fld('Accent color', `<input type="color" class="input" id="c_accent" value="${esc(s.accent_color || '#f59e0b')}">`)}
          ${fld('Sidebar color', `<input type="color" class="input" id="c_sidebar" value="${esc(s.sidebar_color || '#0f172a')}">`)}
        </div>
        ${fld('Font', sel('font_family', ['Inter', 'Georgia', 'Verdana', 'system-ui'], s.font_family || 'Inter', 'id="c_font"'))}
        <label style="display:flex;gap:8px;align-items:center;font-size:13.5px;margin-bottom:16px">
          <input type="checkbox" id="c_dark" ${s.dark_mode === '1' ? 'checked' : ''} style="width:16px;height:16px"> Dark mode by default for all users</label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-primary" id="saveTheme" type="button">Apply & save theme</button>
          <button class="btn btn-outline" id="revertTheme" type="button">Revert unsaved</button>
        </div>
      </div>

      <div class="card card-pad">
        <h3 style="margin-top:0">Public Website Stats (optional)</h3>
        <p style="font-size:12.5px;color:var(--text-muted)">Shown on the public landing page only when filled in — no fabricated numbers are displayed.</p>
        <form id="statsForm">
          <div class="form-row">${fld('Students (e.g. 1,400+)', inp('stat_students', s.stat_students, 'maxlength="20"'))}${fld('Educators (e.g. 90+)', inp('stat_teachers', s.stat_teachers, 'maxlength="20"'))}</div>
          <div class="form-row">${fld('Board pass rate (e.g. 100%)', inp('stat_pass_rate', s.stat_pass_rate, 'maxlength="20"'))}${fld('Clubs & sports (e.g. 15+)', inp('stat_clubs', s.stat_clubs, 'maxlength="20"'))}</div>
          <button class="btn btn-primary" type="submit" id="saveStats">Save website stats</button>
        </form>
      </div>

      <div class="card card-pad">
        <h3 style="margin-top:0">Access & Security</h3>
        <p style="font-size:13.5px;color:var(--text-muted)">Enforced server-side on every request:</p>
        ${dataTable([
          { label: 'Module', key: 'm' },
          { label: 'Who can view', render: (r) => r.r.map((w) => badge(w)).join(' ') },
          { label: 'Who can edit', render: (r) => esc(r.w) },
        ], [
          { m: 'Settings & branding', r: ['admin'], w: 'admin' },
          { m: 'Admissions', r: ['admin', 'staff'], w: 'admin, staff (approved only for enrolment)' },
          { m: 'Students & transport', r: ['admin', 'teacher', 'staff'], w: 'admin, staff' },
          { m: 'Staff directory', r: ['admin', 'teacher', 'staff'], w: 'admin (salary & phone visible to admin only)' },
          { m: 'Student attendance', r: ['admin', 'teacher', 'staff'], w: 'admin, teachers (assigned classes only)' },
          { m: 'Staff attendance (HR)', r: ['admin'], w: 'admin' },
          { m: 'Classes & subjects', r: ['admin', 'teacher', 'staff'], w: 'admin' },
          { m: 'Curriculum', r: ['admin', 'teacher', 'staff'], w: 'admin, teachers (assigned subjects only)' },
          { m: 'Exams & marks', r: ['admin', 'teacher', 'staff'], w: 'admin, teachers (assigned subjects only)' },
          { m: 'Fees & payments', r: ['admin', 'staff'], w: 'admin, staff (no overpayment)' },
          { m: 'Parent portal', r: ['parent'], w: 'Own children only' },
        ])}
      </div>
    </div>`;

  $('#setForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#saveIdentity');
    btn.disabled = true;
    try {
      await API.put('/api/settings', formValues($('#setForm')));
      toast('Identity saved');
      await App.loadBranding();
    } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
  });

  $('#statsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#saveStats');
    btn.disabled = true;
    try { await API.put('/api/settings', formValues($('#statsForm'))); toast('Website stats saved'); } catch (err) { toast(err.message, 'error'); } finally { btn.disabled = false; }
  });

  $('#logoFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('logo', file);
    try {
      const r = await API.upload('/api/settings/logo', fd);
      s.logo = r.logo;
      App.settings.logo = r.logo;
      toast('Logo uploaded');
      $('#logoPreview').innerHTML = `<img src="${esc(r.logo)}" style="width:100%;height:100%;object-fit:contain">`;
      await App.loadBranding();
    } catch (err) { toast(err.message, 'error'); } finally { e.target.value = ''; }
  });

  function themeFromInputs() {
    return {
      primary_color: $('#c_primary').value,
      secondary_color: $('#c_secondary').value,
      accent_color: $('#c_accent').value,
      sidebar_color: $('#c_sidebar').value,
      font_family: $('#c_font').value,
      dark_mode: $('#c_dark').checked ? '1' : '0',
    };
  }
  function fillInputs(t) {
    $('#c_primary').value = t.primary_color || '#1e40af';
    $('#c_secondary').value = t.secondary_color || '#0f766e';
    $('#c_accent').value = t.accent_color || '#f59e0b';
    $('#c_sidebar').value = t.sidebar_color || '#0f172a';
    $('#c_font').value = t.font_family || 'Inter';
    $('#c_dark').checked = t.dark_mode === '1' || t.dark_mode === true;
  }
  $$('.swatch').forEach((sw) => {
    const apply = () => {
      const p = PRESETS[Number(sw.dataset.preset)];
      $('#c_primary').value = p.primary;
      $('#c_secondary').value = p.secondary;
      $('#c_accent').value = p.accent;
      $('#c_sidebar').value = p.sidebar;
      App.applyTheme(themeFromInputs(), { persistOverride: true });
      $$('.swatch').forEach((x) => x.classList.remove('sel'));
      sw.classList.add('sel');
    };
    sw.addEventListener('click', apply);
    sw.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); apply(); } });
  });
  ['c_primary', 'c_secondary', 'c_accent', 'c_sidebar', 'c_font', 'c_dark'].forEach((id) => $('#' + id).addEventListener('input', () => App.applyTheme(themeFromInputs(), { persistOverride: true })));
  $('#revertTheme').addEventListener('click', () => {
    fillInputs(s);
    App.applyTheme(App.settings, { persistOverride: true });
    $$('.swatch').forEach((x) => x.classList.remove('sel'));
    toast('Reverted to saved theme', 'info');
  });
  $('#saveTheme').addEventListener('click', async () => {
    const t = themeFromInputs();
    const btn = $('#saveTheme');
    btn.disabled = true;
    try {
      await API.put('/api/settings', t);
      Object.assign(s, t);
      localStorage.removeItem('sms_dark');
      await App.loadBranding();
      toast('Theme saved');
    } catch (e) { toast(e.message, 'error'); } finally { btn.disabled = false; }
  });
};

/* ============ PARENT PORTAL ============ */
Views.parentHome = async (root) => {
  const data = await API.get('/api/parent/overview');
  const cur = App.settings.currency || '₹';
  if (!data.children.length) {
    root.innerHTML = `<div class="card">${emptyState('No children linked to your account', 'Please contact the school office')}</div>`;
    return;
  }
  root.innerHTML = `
    <div class="grid two" style="margin-bottom:20px">
      ${data.children.map((c) => `
        <div class="card card-pad">
          <div style="display:flex;gap:14px;align-items:center;margin-bottom:14px">
            <span class="avatar" style="width:52px;height:52px;font-size:18px">${esc(initials(c.name))}</span>
            <div><h3 style="margin:0">${esc(c.name)}</h3>
            <div style="font-size:13px;color:var(--text-muted)">${esc(c.class_name || '')} ${esc(c.section || '')} · Class teacher: ${esc(c.class_teacher || '—')}</div></div>
          </div>
          <div class="grid" style="grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px">
            <div style="text-align:center;background:var(--surface-2);border-radius:10px;padding:10px">
              <div style="font-size:19px;font-weight:800;color:${c.attendance_pct == null ? 'var(--text-muted)' : c.attendance_pct >= 90 ? '#16a34a' : c.attendance_pct >= 75 ? '#d97706' : '#dc2626'}">${c.attendance_pct != null ? `${c.attendance_pct}%` : '—'}</div>
              <div style="font-size:11px;color:var(--text-muted)">Attendance</div></div>
            <div style="text-align:center;background:var(--surface-2);border-radius:10px;padding:10px">
              <div style="font-size:19px;font-weight:800;color:var(--primary)">${c.academics_pct != null ? `${c.academics_pct}%` : '—'}</div>
              <div style="font-size:11px;color:var(--text-muted)">Academics</div></div>
            <div style="text-align:center;background:var(--surface-2);border-radius:10px;padding:10px">
              <div style="font-size:19px;font-weight:800;color:${c.fees_due > 0 ? '#dc2626' : '#16a34a'}">${fmtMoney(c.fees_due, cur)}</div>
              <div style="font-size:11px;color:var(--text-muted)">Fees due</div></div>
          </div>
          ${c.transport ? `<div style="font-size:12.5px;color:var(--text-muted);margin-bottom:12px">🚌 ${esc(c.transport.route_name)} · ${esc(c.transport.vehicle_no || '')} · Driver: ${esc(c.transport.driver_name || '')}</div>` : ''}
          <button class="btn btn-primary btn-sm" data-child="${c.id}">View full report →</button>
        </div>`).join('')}
    </div>
    <div class="card"><div class="card-title"><h3>School announcements</h3></div>
      <div class="card-pad"><div class="tl">${data.announcements.length ? data.announcements.map((a) => `
        <div class="tl-item"><div style="font-weight:600">${esc(a.title)}</div>
        <div style="font-size:13px;color:var(--text-muted)">${esc(a.body || '')}</div>
        <div class="when">${fmtDate(a.created_at)}</div></div>`).join('') : emptyState('No announcements')}</div></div></div>`;
  $$('[data-child]', root).forEach((b) => b.addEventListener('click', () => { location.hash = `#/child/${b.dataset.child}`; }));
};

Views.parentChild = async (root, childId) => {
  if (!Number.isInteger(childId) || childId <= 0) { root.innerHTML = emptyState('Invalid student'); return; }
  const [detail, results] = await Promise.all([
    API.get(`/api/parent/child/${childId}`),
    API.get(`/api/results/student/${childId}`),
  ]);
  const cur = App.settings.currency || '₹';
  const st = detail.student;
  const attMap = {};
  detail.attendance.forEach((a) => { attMap[a.date] = a.status; });
  let monthOffset = 0;

  function buildCalendar(offset) {
    const now = new Date();
    const ref = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const startDow = (ref.getDay() + 6) % 7; // Monday start
    const daysInMonth = new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate();
    let calHtml = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="dow">${d}</div>`).join('');
    for (let i = 0; i < startDow; i++) calHtml += `<div class="day blank"></div>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      calHtml += `<div class="day ${attMap[ds] || ''}" title="${attMap[ds] || 'No record'}">${d}</div>`;
    }
    return { calHtml, label: ref.toLocaleString('en-IN', { month: 'long', year: 'numeric' }) };
  }

  function renderPage() {
    if (!document.contains(root)) return;
    const { calHtml, label } = buildCalendar(monthOffset);
    root.innerHTML = `
    <div style="margin-bottom:16px" class="no-print"><a href="#/" style="font-size:13px">← Back to overview</a></div>
    <div class="card card-pad" style="margin-bottom:18px;display:flex;gap:16px;align-items:center;flex-wrap:wrap">
      <span class="avatar" style="width:56px;height:56px;font-size:19px">${esc(initials(st.name))}</span>
      <div><h2 style="margin:0">${esc(st.name)}</h2>
      <div style="color:var(--text-muted)">${esc(st.class_name || '')} ${esc(st.section || '')} · ${esc(st.admission_no)}</div></div>
      <div class="spacer" style="flex:1"></div>
      <button class="btn btn-outline" id="printReportBtn" type="button">${icon('printer', 15)} Print report</button>
    </div>
    <div class="grid two" style="align-items:start">
      <div class="card"><div class="card-title"><h3>Attendance — ${label}</h3>
        <div class="no-print" style="display:flex;gap:6px">
          <button class="btn btn-sm btn-outline" id="calPrev" type="button">← Prev</button>
          <button class="btn btn-sm btn-outline" id="calNext" type="button" ${monthOffset >= 0 ? 'disabled' : ''}>Next →</button>
        </div></div>
        <div class="card-pad"><div class="cal">${calHtml}</div>
        <div style="display:flex;gap:12px;margin-top:12px;font-size:11.5px;color:var(--text-muted);flex-wrap:wrap">
          <span><span class="badge green" style="padding:1px 8px">Present</span></span>
          <span><span class="badge red" style="padding:1px 8px">Absent</span></span>
          <span><span class="badge amber" style="padding:1px 8px">Late</span></span>
          <span><span class="badge purple" style="padding:1px 8px">Leave</span></span>
        </div></div></div>
      <div class="card"><div class="card-title"><h3>Fees</h3></div>
        <div class="card-pad" style="padding-top:8px">${dataTable([
          { label: 'Invoice', render: (r) => `<b>${esc(r.title)}</b><br><span style="font-size:11.5px;color:var(--text-muted)">Due ${fmtDate(r.due_date)}</span>` },
          { label: 'Amount', num: true, render: (r) => fmtMoney(r.amount, cur) },
          { label: 'Balance', num: true, render: (r) => `<b>${fmtMoney(Math.max(0, r.amount - r.paid_amount), cur)}</b>` },
          { label: 'Status', render: (r) => badge(r.status) },
        ], detail.fees, { empty: 'No fee records' })}</div></div>
      <div class="card" style="grid-column:1/-1"><div class="card-title"><h3>Report cards</h3></div>
        <div class="card-pad">${results.terms.length ? results.terms.map((t) => `
          <div class="report-card" style="margin-bottom:16px">
            <div class="report-head" style="display:flex;justify-content:space-between;align-items:center">
              <div><b style="font-size:15px">${esc(t.term)}</b></div>
              ${t.grade ? `<div style="text-align:right"><div style="font-size:20px;font-weight:800">${t.percentage}%</div><div style="font-size:11.5px;opacity:.85">Grade ${t.grade} · ${t.total}/${t.max_total}</div></div>` : ''}
            </div>
            ${dataTable([
              { label: 'Subject', key: 'subject' },
              { label: 'Marks', num: true, render: (r) => (r.marks != null ? `<b>${r.marks}</b> / ${r.max}` : '—') },
              { label: 'Grade', render: (r) => (r.grade ? `<span class="badge ${['A+', 'A', 'B+', 'B'].includes(r.grade) ? 'green' : r.grade === 'F' ? 'red' : 'amber'}">${r.grade}</span>` : '—') },
            ], t.subjects)}
          </div>`).join('') : emptyState('No results published yet')}</div></div>
      ${detail.activities.length ? `<div class="card" style="grid-column:1/-1"><div class="card-title"><h3>Activities & achievements</h3></div>
        <div class="card-pad" style="padding-top:8px">${dataTable([
          { label: 'Activity', key: 'title' },
          { label: 'Type', render: (r) => badge(r.type) },
          { label: 'Date', render: (r) => fmtDate(r.date) },
          { label: 'Role', key: 'role' },
          { label: 'Result', render: (r) => (r.result ? `<span class="badge teal">${esc(r.result)}</span>` : '—') },
        ], detail.activities)}</div></div>` : ''}
    </div>`;
    $('#printReportBtn').addEventListener('click', () => window.print());
    $('#calPrev').disabled = monthOffset <= -5;
    $('#calPrev').addEventListener('click', () => { if (monthOffset > -5) { monthOffset -= 1; renderPage(); } });
    $('#calNext').addEventListener('click', () => { if (monthOffset < 0) { monthOffset += 1; renderPage(); } });
  }
  renderPage();
};
