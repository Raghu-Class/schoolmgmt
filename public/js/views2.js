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
  $$('.tab', root).forEach(t => t.addEventListener('click', () => {
    $$('.tab', root).forEach(x => x.classList.remove('active')); t.classList.add('active'); tab = t.dataset.tab; render();
  }));
  const canEdit = App.canWrite('academics');

  async function renderClasses() {
    const [classes, staff] = await Promise.all([API.get('/api/classes'), API.get('/api/staff?type=teaching')]);
    $('#acadBody').innerHTML = `
      ${canEdit ? `<div class="toolbar"><div class="spacer"></div><button class="btn btn-primary" id="clsNew">${icon('plus', 15)} Add Class</button></div>` : ''}
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))">
      ${classes.map(c => `<div class="card card-pad">
        <div style="display:flex;justify-content:space-between;align-items:start">
          <div><h3 style="margin:0 0 2px">${esc(c.name)} — ${esc(c.section)}</h3>
          <div style="font-size:12.5px;color:var(--text-muted)">Class teacher: ${esc(c.teacher_name || 'Not assigned')}</div></div>
          ${canEdit ? `<button class="icon-btn" data-del="${c.id}" title="Delete">${icon('trash', 15)}</button>` : ''}
        </div>
        <div style="margin-top:14px;display:flex;justify-content:space-between;align-items:end">
          <div><b style="font-size:22px">${c.student_count}</b><span style="color:var(--text-muted);font-size:12px"> / ${c.capacity} students</span></div>
          <div class="progress" style="width:80px"><div style="width:${Math.min(100, c.student_count / c.capacity * 100)}%"></div></div>
        </div></div>`).join('') || emptyState('No classes yet')}
      </div>`;
    $('#clsNew')?.addEventListener('click', () => {
      const body = el('div');
      body.innerHTML = `<form id="clsForm">
        <div class="form-row">${fld('Class name', sel('name', ['Nursery', 'KG', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12']))}
        ${fld('Section', inp('section', 'A'))}</div>
        <div class="form-row">${fld('Class teacher', sel('class_teacher_id', [['', '—'], ...staff.map(s => [s.id, s.name])]))}${fld('Capacity', inp('capacity', '40', 'type="number" min="1"'))}</div></form>`;
      openModal({
        title: 'Add Class', body,
        footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
        el('button', {
          class: 'btn btn-primary', onclick: async () => {
            try { await API.post('/api/classes', formValues($('#clsForm'))); closeModal(); toast('Class created'); renderClasses(); }
            catch (e) { toast(e.message, 'error'); }
          }
        }, 'Create')],
      });
    });
    $$('#acadBody [data-del]').forEach(b => b.addEventListener('click', () => confirmDialog('Delete this class? Students must be moved first.', async () => {
      try { await API.del(`/api/classes/${b.dataset.del}`); toast('Deleted'); renderClasses(); } catch (e) { toast(e.message, 'error'); }
    })));
  }

  async function renderSubjects() {
    const [subjects, classes, staff] = await Promise.all([API.get('/api/subjects'), API.get('/api/classes'), API.get('/api/staff?type=teaching')]);
    $('#acadBody').innerHTML = `
      ${canEdit ? `<div class="toolbar"><div class="spacer"></div><button class="btn btn-primary" id="subNew">${icon('plus', 15)} Add Subject</button></div>` : ''}
      <div class="card">${dataTable([
        { label: 'Subject', render: r => `<b>${esc(r.name)}</b> <span style="color:var(--text-muted);font-size:12px">${esc(r.code || '')}</span>` },
        { label: 'Class', render: r => `${esc(r.class_name)} ${esc(r.section)}` },
        { label: 'Teacher', key: 'teacher_name' },
        { label: 'Curriculum progress', render: r => r.unit_count ? `<b>${r.units_completed}/${r.unit_count} units</b><div class="progress" style="width:110px;margin-top:4px"><div style="width:${r.units_completed / r.unit_count * 100}%"></div></div>` : '<span style="color:var(--text-muted)">No units</span>' },
        { label: '', render: () => '' },
      ], subjects)}</div>`;
    $('#subNew')?.addEventListener('click', () => {
      const body = el('div');
      body.innerHTML = `<form id="subForm">
        <div class="form-row">${fld('Subject name', inp('name', '', 'required'))}${fld('Code', inp('code', '', 'placeholder="e.g. MATH"'))}</div>
        <div class="form-row">${fld('Class', sel('class_id', classes.map(c => [c.id, `${c.name} ${c.section}`])))}${fld('Teacher', sel('teacher_id', [['', '—'], ...staff.map(s => [s.id, s.name])]))}</div></form>`;
      openModal({
        title: 'Add Subject', body,
        footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
        el('button', {
          class: 'btn btn-primary', onclick: async () => {
            try { await API.post('/api/subjects', formValues($('#subForm'))); closeModal(); toast('Subject added'); renderSubjects(); }
            catch (e) { toast(e.message, 'error'); }
          }
        }, 'Add')],
      });
    });
  }

  async function renderCurriculum() {
    const subjects = await API.get('/api/subjects');
    const state = { subject_id: subjects[0]?.id };
    const body = $('#acadBody');
    body.innerHTML = `
      <div class="toolbar">${sel('subject_id', subjects.map(s => [s.id, `${s.class_name} ${s.section} — ${s.name}`]), state.subject_id, 'id="curSub" style="max-width:320px"')}
      <div class="spacer"></div>${canEdit ? `<button class="btn btn-primary" id="unitNew">${icon('plus', 15)} Add Unit</button>` : ''}</div>
      <div class="card" id="curTable"></div>`;
    async function load() {
      const rows = await API.get(`/api/curriculum?subject_id=${$('#curSub').value}`);
      $('#curTable').innerHTML = dataTable([
        { label: '#', render: r => r.order_no },
        { label: 'Unit', render: r => `<b>${esc(r.title)}</b><br><span style="font-size:12px;color:var(--text-muted)">${esc(r.description || '')}</span>` },
        { label: 'Planned', render: r => `${fmtDate(r.planned_start)} → ${fmtDate(r.planned_end)}` },
        { label: 'Status', render: r => canEdit ? sel('st', [['planned', 'Planned'], ['in_progress', 'In progress'], ['completed', 'Completed']], r.status, `data-unit="${r.id}" class="input" style="width:auto;padding:5px 8px;font-size:12.5px"`) : badge(r.status) },
        { label: '', render: r => canEdit ? `<button class="icon-btn" data-del="${r.id}">${icon('trash', 15)}</button>` : '' },
      ], rows, { empty: 'No curriculum units for this subject', hint: 'Add units to plan the academic year' });
      $$('#curTable [data-unit]').forEach(s => s.addEventListener('change', async () => {
        await API.put(`/api/curriculum/${s.dataset.unit}`, { status: s.value }); toast('Status updated');
      }));
      $$('#curTable [data-del]').forEach(b => b.addEventListener('click', () => confirmDialog('Delete this unit?', async () => {
        await API.del(`/api/curriculum/${b.dataset.del}`); load();
      })));
    }
    $('#curSub').addEventListener('change', load);
    $('#unitNew')?.addEventListener('click', () => {
      const b = el('div');
      b.innerHTML = `<form id="unitForm">
        ${fld('Unit title', inp('title', '', 'required'))}
        ${fld('Description', `<textarea class="input" name="description"></textarea>`)}
        <div class="form-row-3">${fld('Order', inp('order_no', '1', 'type="number"'))}${fld('Planned start', inp('planned_start', '', 'type="date"'))}${fld('Planned end', inp('planned_end', '', 'type="date"'))}</div></form>`;
      openModal({
        title: 'Add Curriculum Unit', body: b,
        footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
        el('button', {
          class: 'btn btn-primary', onclick: async () => {
            const f = formValues($('#unitForm')); f.subject_id = $('#curSub').value;
            try { await API.post('/api/curriculum', f); closeModal(); toast('Unit added'); load(); } catch (e) { toast(e.message, 'error'); }
          }
        }, 'Add')],
      });
    });
    load();
  }

  function render() { tab === 'classes' ? renderClasses() : tab === 'subjects' ? renderSubjects() : renderCurriculum(); }
  render();
};

/* ============ EXAMS & RESULTS ============ */
Views.exams = async (root) => {
  const [terms, classes] = await Promise.all([API.get('/api/terms'), API.get('/api/classes')]);
  const canEdit = App.canWrite('exams');
  let tab = 'schedule';
  root.innerHTML = `
    <div class="tabs">
      <button class="tab active" data-tab="schedule">Exam Schedule</button>
      <button class="tab" data-tab="marks">Marks Entry</button>
      <button class="tab" data-tab="results">Results & Report Cards</button>
    </div><div id="examBody"></div>`;
  $$('.tab', root).forEach(t => t.addEventListener('click', () => {
    $$('.tab', root).forEach(x => x.classList.remove('active')); t.classList.add('active'); tab = t.dataset.tab; render();
  }));

  async function renderSchedule() {
    const exams = await API.get('/api/exams');
    $('#examBody').innerHTML = `
      ${canEdit ? `<div class="toolbar"><div class="spacer"></div>
        <button class="btn btn-outline" id="termNew">${icon('plus', 14)} New Term</button>
        <button class="btn btn-primary" id="examNew">${icon('plus', 14)} Schedule Exam</button></div>` : ''}
      <div class="card">${dataTable([
        { label: 'Term', key: 'term_name' },
        { label: 'Class', render: r => `${esc(r.class_name)} ${esc(r.section)}` },
        { label: 'Subject', key: 'subject_name' },
        { label: 'Date', render: r => fmtDate(r.date) },
        { label: 'Max', num: true, key: 'max_marks' },
        { label: 'Marks entered', render: r => `<span class="badge ${r.marks_entered ? 'green' : 'gray'}">${r.marks_entered}</span>` },
        { label: '', render: r => canEdit ? `<button class="icon-btn" data-del="${r.id}">${icon('trash', 15)}</button>` : '' },
      ], exams, { empty: 'No exams scheduled' })}</div>`;
    $('#termNew')?.addEventListener('click', () => {
      const b = el('div');
      b.innerHTML = `<form id="termForm">${fld('Term name', inp('name', '', 'required placeholder="e.g. Term 3 - Unit Test"'))}
        <div class="form-row">${fld('Start date', inp('start_date', '', 'type="date"'))}${fld('End date', inp('end_date', '', 'type="date"'))}</div></form>`;
      openModal({
        title: 'New Exam Term', body: b,
        footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
        el('button', {
          class: 'btn btn-primary', onclick: async () => {
            try { await API.post('/api/terms', formValues($('#termForm'))); closeModal(); toast('Term created'); Views.exams(root); } catch (e) { toast(e.message, 'error'); }
          }
        }, 'Create')],
      });
    });
    $('#examNew')?.addEventListener('click', async () => {
      const subjects = await API.get('/api/subjects');
      const b = el('div');
      b.innerHTML = `<form id="examForm">
        <div class="form-row">${fld('Term', sel('term_id', terms.map(t => [t.id, t.name])))}${fld('Class', sel('class_id', classes.map(c => [c.id, `${c.name} ${c.section}`]), '', 'id="examCls"'))}</div>
        <div class="form-row">${fld('Subject', sel('subject_id', subjects.map(s => [s.id, `${s.class_name} ${s.section} — ${s.name}`])))}${fld('Date', inp('date', '', 'type="date"'))}</div>
        ${fld('Max marks', inp('max_marks', '100', 'type="number" min="1"'))}</form>`;
      openModal({
        title: 'Schedule Exam', body: b,
        footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
        el('button', {
          class: 'btn btn-primary', onclick: async () => {
            const f = formValues($('#examForm'));
            try { await API.post('/api/exams', f); closeModal(); toast('Exam scheduled'); renderSchedule(); } catch (e) { toast(e.message, 'error'); }
          }
        }, 'Schedule')],
      });
    });
    $$('#examBody [data-del]').forEach(b => b.addEventListener('click', () => confirmDialog('Delete this exam and its marks?', async () => {
      await API.del(`/api/exams/${b.dataset.del}`); renderSchedule();
    })));
  }

  async function renderMarks() {
    const exams = await API.get('/api/exams');
    $('#examBody').innerHTML = `
      <div class="toolbar">${sel('exam_id', exams.map(e => [e.id, `${e.term_name} · ${e.class_name} ${e.section} · ${e.subject_name} (${fmtDate(e.date)})`]), '', 'id="markExam" style="max-width:460px"')}
      ${canEdit ? `<div class="spacer"></div><button class="btn btn-primary" id="saveMarks">Save Marks</button>` : ''}</div>
      <div id="markMeta" style="margin-bottom:10px;color:var(--text-muted);font-size:13px"></div>
      <div class="card" id="marksTable"></div>`;
    async function loadSheet() {
      const exam_id = $('#markExam').value;
      if (!exam_id) { $('#marksTable').innerHTML = emptyState('Select an exam'); return; }
      const { exam, students } = await API.get(`/api/exams/${exam_id}/marks`);
      $('#markMeta').innerHTML = `Entering marks out of <b>${exam.max_marks}</b> · ${students.length} students`;
      $('#marksTable').innerHTML = dataTable([
        { label: 'Student', render: r => personCell(r.name, r.admission_no) },
        {
          label: 'Marks', num: true, render: r => canEdit
            ? `<input type="number" class="input" style="width:90px;text-align:right;padding:6px 9px" min="0" max="${exam.max_marks}" data-stu="${r.id}" value="${r.marks_obtained ?? ''}">`
            : (r.marks_obtained ?? '—')
        },
      ], students);
    }
    $('#markExam').addEventListener('change', loadSheet);
    $('#saveMarks')?.addEventListener('click', async () => {
      const exam_id = $('#markExam').value;
      const records = $$('#marksTable input[data-stu]').map(i => ({ student_id: Number(i.dataset.stu), marks_obtained: i.value === '' ? null : Number(i.value) }));
      try { await API.post(`/api/exams/${exam_id}/marks`, { records }); toast('Marks saved'); } catch (e) { toast(e.message, 'error'); }
    });
    loadSheet();
  }

  async function renderResults() {
    $('#examBody').innerHTML = `
      <div class="toolbar">
        ${sel('term_id', terms.map(t => [t.id, t.name]), terms[0]?.id, 'id="resTerm" style="width:auto"')}
        ${sel('class_id', classes.map(c => [c.id, `${c.name} ${c.section}`]), classes[0]?.id, 'id="resClass" style="width:auto"')}
        <div class="spacer"></div>
        <button class="btn btn-outline" id="printBtn">${icon('printer', 15)} Print</button>
      </div>
      <div class="card" id="resTable"></div>`;
    async function loadRes() {
      const data = await API.get(`/api/results/class?term_id=${$('#resTerm').value}&class_id=${$('#resClass').value}`);
      if (!data.students.length) { $('#resTable').innerHTML = emptyState('No results'); return; }
      $('#resTable').innerHTML = dataTable([
        { label: 'Rank', num: true, render: r => r.rank ? `<b>${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : ''} ${r.rank}</b>` : '—' },
        { label: 'Student', render: r => personCell(r.name, r.admission_no) },
        ...data.exams.map(e => ({ label: e.subject, num: true, render: r => { const s = r.subjects.find(x => x.exam_id === e.id); return s?.marks != null ? `${s.marks}` : '—'; } })),
        { label: 'Total', num: true, render: r => `<b>${r.obtained}/${r.possible}</b>` },
        { label: '%', num: true, render: r => r.percentage != null ? `<b>${r.percentage}%</b>` : '—' },
        { label: 'Grade', render: r => r.grade ? `<span class="grade-pill" style="width:34px;height:34px;font-size:14px">${r.grade}</span>` : '—' },
      ], data.students);
    }
    $('#resTerm').addEventListener('change', loadRes);
    $('#resClass').addEventListener('change', loadRes);
    $('#printBtn').addEventListener('click', () => window.print());
    loadRes();
  }

  function render() { tab === 'schedule' ? renderSchedule() : tab === 'marks' ? renderMarks() : renderResults(); }
  render();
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
  $$('.tab', root).forEach(t => t.addEventListener('click', () => {
    $$('.tab', root).forEach(x => x.classList.remove('active')); t.classList.add('active'); tab = t.dataset.tab; render();
  }));

  async function renderInvoices() {
    const classes = await API.get('/api/classes');
    const state = { status: '', class_id: '' };
    $('#feeBody').innerHTML = `
      <div class="toolbar">
        ${sel('st', [['', 'All statuses'], ['pending', 'Pending'], ['partial', 'Partial'], ['paid', 'Paid'], ['overdue', 'Overdue']], '', 'id="invStatus" style="width:auto"')}
        ${sel('cl', [['', 'All classes'], ...classes.map(c => [c.id, `${c.name} ${c.section}`])], '', 'id="invClass" style="width:auto"')}
        <div class="spacer"></div>
        ${canEdit ? `<button class="btn btn-primary" id="genInv">${icon('plus', 15)} Generate Invoices</button>` : ''}
      </div>
      <div class="card" id="invTable"></div>`;
    async function load() {
      const p = new URLSearchParams();
      if (state.status) p.set('status', state.status);
      if (state.class_id) p.set('class_id', state.class_id);
      const rows = await API.get('/api/fees/invoices?' + p);
      $('#invTable').innerHTML = dataTable([
        { label: 'Student', render: r => personCell(r.student_name, `${r.admission_no} · ${r.class_name || ''} ${r.section || ''}`) },
        { label: 'Invoice', render: r => `<b>${esc(r.title)}</b><br><span style="font-size:12px;color:var(--text-muted)">Due ${fmtDate(r.due_date)}</span>` },
        { label: 'Amount', num: true, render: r => fmtMoney(r.amount, cur) },
        { label: 'Paid', num: true, render: r => fmtMoney(r.paid_amount, cur) },
        { label: 'Balance', num: true, render: r => `<b>${fmtMoney(r.amount - r.paid_amount, cur)}</b>` },
        { label: 'Status', render: r => badge(r.status) },
        { label: '', render: r => r.status !== 'paid' && canEdit ? `<button class="btn btn-sm btn-primary" data-pay="${r.id}" data-bal="${r.amount - r.paid_amount}" data-name="${esc(r.student_name)}">Collect</button>` : `<button class="btn btn-sm btn-ghost" data-receipt="${r.id}">Receipts</button>` },
      ], rows, { empty: 'No invoices found' });
      $$('#invTable [data-pay]').forEach(b => b.addEventListener('click', () => {
        const bal = Number(b.dataset.bal);
        const bd = el('div');
        bd.innerHTML = `<form id="payForm">
          ${fld('Amount', inp('amount', bal, `type="number" min="1" max="${bal}" required`))}
          ${fld('Payment method', sel('method', ['cash', 'upi', 'card', 'bank_transfer', 'cheque', 'online']))}</form>`;
        openModal({
          title: `Collect fee — ${b.dataset.name}`, body: bd,
          footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
          el('button', {
            class: 'btn btn-primary', onclick: async () => {
              const f = formValues($('#payForm')); f.amount = Number(f.amount);
              try {
                const res = await API.post(`/api/fees/invoices/${b.dataset.pay}/pay`, f);
                closeModal(); toast(`Payment recorded · Receipt ${res.receipt_no}`); load();
              } catch (e) { toast(e.message, 'error'); }
            }
          }, 'Record Payment')],
        });
      }));
      $$('#invTable [data-receipt]').forEach(b => b.addEventListener('click', async () => {
        const pays = await API.get(`/api/fees/invoices/${b.dataset.receipt}/payments`);
        const bd = el('div');
        bd.innerHTML = dataTable([
          { label: 'Receipt', render: r => `<code>${esc(r.receipt_no)}</code>` },
          { label: 'Amount', num: true, render: r => fmtMoney(r.amount, cur) },
          { label: 'Method', key: 'method' },
          { label: 'Date', render: r => fmtDate(r.paid_at) },
        ], pays, { empty: 'No payments yet' });
        openModal({ title: 'Payment History', body: bd, footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Close')] });
      }));
    }
    $('#invStatus').addEventListener('change', e => { state.status = e.target.value; load(); });
    $('#invClass').addEventListener('change', e => { state.class_id = e.target.value; load(); });
    $('#genInv')?.addEventListener('click', async () => {
      const structs = await API.get('/api/fees/structures');
      const bd = el('div');
      bd.innerHTML = `<form id="genForm">
        ${fld('Fee structure', sel('fee_structure_id', structs.map(s => [s.id, `${s.class_name || 'All'} ${s.section || ''} — ${s.name} (${fmtMoney(s.amount, cur)})`])))}
        <div class="form-row">${fld('Term label', inp('term', 'Term 2'))}${fld('Due date', inp('due_date', '', 'type="date"'))}</div>
        <p style="font-size:12.5px;color:var(--text-muted)">An invoice will be created for every active student in the class.</p></form>`;
      openModal({
        title: 'Generate Invoices', body: bd,
        footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
        el('button', {
          class: 'btn btn-primary', onclick: async () => {
            try { const r = await API.post('/api/fees/invoices/generate', formValues($('#genForm'))); closeModal(); toast(`${r.created} invoices created`); load(); }
            catch (e) { toast(e.message, 'error'); }
          }
        }, 'Generate')],
      });
    });
    load();
  }

  async function renderStructures() {
    const [rows, classes] = await Promise.all([API.get('/api/fees/structures'), API.get('/api/classes')]);
    $('#feeBody').innerHTML = `
      ${canEdit ? `<div class="toolbar"><div class="spacer"></div><button class="btn btn-primary" id="fsNew">${icon('plus', 15)} Add Fee Structure</button></div>` : ''}
      <div class="card">${dataTable([
        { label: 'Fee head', render: r => `<b>${esc(r.name)}</b>` },
        { label: 'Class', render: r => r.class_name ? `${esc(r.class_name)} ${esc(r.section)}` : 'All classes' },
        { label: 'Frequency', render: r => badge(r.frequency) },
        { label: 'Amount', num: true, render: r => `<b>${fmtMoney(r.amount, cur)}</b>` },
        { label: '', render: r => canEdit ? `<button class="icon-btn" data-del="${r.id}">${icon('trash', 15)}</button>` : '' },
      ], rows)}</div>`;
    $('#fsNew')?.addEventListener('click', () => {
      const bd = el('div');
      bd.innerHTML = `<form id="fsForm">
        <div class="form-row">${fld('Fee head', inp('name', '', 'required placeholder="e.g. Tuition Fee"'))}${fld('Amount', inp('amount', '', 'type="number" min="0" required'))}</div>
        <div class="form-row">${fld('Class', sel('class_id', classes.map(c => [c.id, `${c.name} ${c.section}`])))}${fld('Frequency', sel('frequency', ['term', 'monthly', 'annual', 'one_time']))}</div></form>`;
      openModal({
        title: 'Add Fee Structure', body: bd,
        footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
        el('button', {
          class: 'btn btn-primary', onclick: async () => {
            const f = formValues($('#fsForm')); f.amount = Number(f.amount);
            try { await API.post('/api/fees/structures', f); closeModal(); toast('Added'); renderStructures(); } catch (e) { toast(e.message, 'error'); }
          }
        }, 'Add')],
      });
    });
    $$('#feeBody [data-del]').forEach(b => b.addEventListener('click', () => confirmDialog('Delete this fee structure?', async () => {
      await API.del(`/api/fees/structures/${b.dataset.del}`); renderStructures();
    })));
  }

  async function renderSummary() {
    const s = await API.get('/api/fees/summary');
    $('#feeBody').innerHTML = `
      <div class="grid stats" style="margin-bottom:18px">
        ${statCard('fees', 'linear-gradient(135deg,#16a34a,#4ade80)', fmtMoney(s.collected, cur), 'Total collected')}
        ${statCard('fees', 'linear-gradient(135deg,#dc2626,#f87171)', fmtMoney(s.outstanding, cur), 'Outstanding')}
        ${statCard('students', 'linear-gradient(135deg,#0284c7,#38bdf8)', s.byStatus.reduce((a, b) => a + b.c, 0), 'Total invoices')}
      </div>
      <div class="grid two">
        <div class="card"><div class="card-title"><h3>Invoice status</h3></div><div class="card-pad">${donut(s.byStatus.map(b => ({ label: b.status, value: b.c, color: { paid: '#16a34a', pending: '#d97706', partial: '#0284c7', overdue: '#dc2626' }[b.status] })))}</div></div>
        <div class="card"><div class="card-title"><h3>Recent payments</h3></div><div class="card-pad" style="padding-top:8px">${dataTable([
          { label: 'Student', key: 'student_name' },
          { label: 'Amount', num: true, render: r => `<b>${fmtMoney(r.amount, cur)}</b>` },
          { label: 'Method', key: 'method' },
          { label: 'Date', render: r => fmtDate(r.paid_at) },
        ], s.recent, { empty: 'No payments yet' })}</div></div>
      </div>`;
  }

  function render() { tab === 'invoices' ? renderInvoices() : tab === 'structures' ? renderStructures() : renderSummary(); }
  render();
};

/* ============ ACTIVITIES ============ */
Views.activities = async (root) => {
  const canEdit = App.canWrite('activities');
  const state = { type: '' };
  async function load() {
    const p = new URLSearchParams();
    if (state.type) p.set('type', state.type);
    const rows = await API.get('/api/activities?' + p);
    $('#actGrid').innerHTML = rows.length ? `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">` + rows.map(a => `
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
    $$('#actGrid [data-part]').forEach(b => b.addEventListener('click', () => manageParticipants(b.dataset.part, rows.find(r => r.id == b.dataset.part))));
    $$('#actGrid [data-edit]').forEach(b => b.addEventListener('click', () => activityModal(rows.find(r => r.id == b.dataset.edit))));
    $$('#actGrid [data-del]').forEach(b => b.addEventListener('click', () => confirmDialog('Delete this activity?', async () => {
      await API.del(`/api/activities/${b.dataset.del}`); toast('Deleted'); load();
    })));
  }

  function activityModal(a) {
    const bd = el('div');
    bd.innerHTML = `<form id="actForm">
      ${fld('Title', inp('title', a?.title, 'required'))}
      <div class="form-row">${fld('Type', sel('type', ['event', 'sport', 'club', 'cultural', 'academic', 'trip'], a?.type))}${fld('Status', sel('status', ['upcoming', 'ongoing', 'completed', 'cancelled'], a?.status || 'upcoming'))}</div>
      <div class="form-row">${fld('Date', inp('date', a?.date, 'type="date"'))}${fld('Venue', inp('venue', a?.venue))}</div>
      ${fld('Description', `<textarea class="input" name="description">${esc(a?.description || '')}</textarea>`)}</form>`;
    openModal({
      title: a ? 'Edit Activity' : 'New Activity', body: bd,
      footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
      el('button', {
        class: 'btn btn-primary', onclick: async () => {
          const f = formValues($('#actForm'));
          try {
            if (a) await API.put(`/api/activities/${a.id}`, f); else await API.post('/api/activities', f);
            closeModal(); toast('Saved'); load();
          } catch (e) { toast(e.message, 'error'); }
        }
      }, 'Save')],
    });
  }

  async function manageParticipants(actId, act) {
    const parts = await API.get(`/api/activities/${actId}/participants`);
    const students = await API.get('/api/students');
    const bd = el('div');
    bd.innerHTML = `
      ${canEdit ? `<div style="display:flex;gap:8px;margin-bottom:14px">
        ${sel('sid', students.map(s => [s.id, `${s.name} (${s.class_name} ${s.section})`]), '', 'id="partStu" style="flex:1"')}
        <button class="btn btn-primary btn-sm" id="partAdd">${icon('plus', 13)} Add</button></div>` : ''}
      ${dataTable([
        { label: 'Student', render: r => personCell(r.name, `${r.admission_no} · ${r.class_name || ''}`) },
        { label: 'Role', key: 'role' },
        { label: 'Result', render: r => r.result ? `<span class="badge teal">${esc(r.result)}</span>` : '—' },
        { label: '', render: r => canEdit ? `<button class="icon-btn" data-rm="${r.id}">${icon('trash', 14)}</button>` : '' },
      ], parts, { empty: 'No participants yet' })}`;
    openModal({ title: `Participants — ${act.title}`, body: bd, wide: true, footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Close')] });
    $('#partAdd')?.addEventListener('click', async () => {
      try {
        await API.post(`/api/activities/${actId}/participants`, { student_id: Number($('#partStu').value) });
        closeModal(); manageParticipants(actId, act); load();
      } catch (e) { toast(e.message, 'error'); }
    });
    $$('[data-rm]', bd).forEach(b => b.addEventListener('click', async () => {
      await API.del(`/api/activities/${actId}/participants/${b.dataset.rm}`); closeModal(); manageParticipants(actId, act); load();
    }));
  }

  root.innerHTML = `
    <div class="toolbar">
      ${sel('t', [['', 'All types'], ['event', 'Events'], ['sport', 'Sports'], ['club', 'Clubs'], ['cultural', 'Cultural'], ['academic', 'Academic'], ['trip', 'Trips']], '', 'id="actType" style="width:auto"')}
      <div class="spacer"></div>
      ${canEdit ? `<button class="btn btn-primary" id="actNew">${icon('plus', 15)} New Activity</button>` : ''}
    </div>
    <div id="actGrid"></div>`;
  $('#actType').addEventListener('change', e => { state.type = e.target.value; load(); });
  $('#actNew')?.addEventListener('click', () => activityModal(null));
  load();
};

/* ============ TRANSPORT ============ */
Views.transport = async (root) => {
  const canEdit = App.canWrite('transport');
  async function load() {
    const routes = await API.get('/api/routes');
    $('#routeList').innerHTML = routes.length ? routes.map(r => `
      <div class="card" style="margin-bottom:16px">
        <div class="card-title"><h3>🚌 ${esc(r.name)}</h3>
          <div>${badge(r.status)} ${canEdit ? `<button class="icon-btn" data-edit="${r.id}">${icon('edit', 15)}</button><button class="icon-btn" data-del="${r.id}">${icon('trash', 15)}</button>` : ''}</div></div>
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
                { label: 'Pickup', render: s => s.pickup_time || '—' },
                { label: 'Drop', render: s => s.drop_time || '—' },
                { label: 'Fare', num: true, render: s => s.fare ? fmtMoney(s.fare, App.settings.currency) : '—' },
                { label: '', render: s => canEdit ? `<button class="icon-btn" data-stop="${s.id}">${icon('trash', 13)}</button>` : '' },
              ], r.stops, { empty: 'No stops defined' })}
              ${canEdit ? `<button class="btn btn-sm btn-outline" data-addstop="${r.id}" style="margin-top:8px">${icon('plus', 13)} Add stop</button>` : ''}
            </div>
            <div><h4 style="font-size:13px;margin-bottom:8px">Students on this route</h4><div id="routeStudents-${r.id}" style="font-size:13px;color:var(--text-muted)">Loading…</div></div>
          </div>
        </div>
      </div>`).join('') : `<div class="card">${emptyState('No transport routes', 'Add your first bus route')}</div>`;

    for (const r of routes) {
      const students = await API.get(`/api/routes/${r.id}/students`);
      const target = $(`#routeStudents-${r.id}`);
      if (target) target.innerHTML = students.length
        ? students.map(s => `<div style="padding:4px 0;border-bottom:1px dashed var(--border)">${esc(s.name)} <span style="font-size:11.5px">(${esc(s.class_name || '')} ${esc(s.section || '')})</span></div>`).join('')
        : 'No students assigned';
    }
    $$('#routeList [data-del]').forEach(b => b.addEventListener('click', () => confirmDialog('Delete this route? Students will be unassigned.', async () => {
      await API.del(`/api/routes/${b.dataset.del}`); toast('Deleted'); load();
    })));
    $$('#routeList [data-edit]').forEach(b => b.addEventListener('click', () => routeModal(routes.find(r => r.id == b.dataset.edit))));
    $$('#routeList [data-addstop]').forEach(b => b.addEventListener('click', () => {
      const bd = el('div');
      bd.innerHTML = `<form id="stopForm">${fld('Stop name', inp('name', '', 'required'))}
        <div class="form-row-3">${fld('Pickup time', inp('pickup_time', '', 'type="time"'))}${fld('Drop time', inp('drop_time', '', 'type="time"'))}${fld('Monthly fare', inp('fare', '0', 'type="number" min="0"'))}</div></form>`;
      openModal({
        title: 'Add Stop', body: bd,
        footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
        el('button', {
          class: 'btn btn-primary', onclick: async () => {
            const f = formValues($('#stopForm')); f.fare = Number(f.fare || 0);
            try { await API.post(`/api/routes/${b.dataset.addstop}/stops`, f); closeModal(); toast('Stop added'); load(); } catch (e) { toast(e.message, 'error'); }
          }
        }, 'Add')],
      });
    }));
    $$('#routeList [data-stop]').forEach(b => b.addEventListener('click', () => confirmDialog('Remove this stop?', async () => {
      await API.del(`/api/stops/${b.dataset.stop}`); load();
    })));
  }

  function routeModal(r) {
    const bd = el('div');
    bd.innerHTML = `<form id="routeForm">
      <div class="form-row">${fld('Route name', inp('name', r?.name, 'required'))}${fld('Vehicle no.', inp('vehicle_no', r?.vehicle_no))}</div>
      <div class="form-row">${fld('Driver name', inp('driver_name', r?.driver_name))}${fld('Driver phone', inp('driver_phone', r?.driver_phone))}</div>
      <div class="form-row">${fld('Attendant name', inp('attendant_name', r?.attendant_name))}${fld('Attendant phone', inp('attendant_phone', r?.attendant_phone))}</div>
      <div class="form-row">${fld('Capacity', inp('capacity', r?.capacity || 40, 'type="number" min="1"'))}${r ? fld('Status', sel('status', ['active', 'inactive'], r.status)) : ''}</div></form>`;
    openModal({
      title: r ? 'Edit Route' : 'New Route', body: bd,
      footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
      el('button', {
        class: 'btn btn-primary', onclick: async () => {
          const f = formValues($('#routeForm')); f.capacity = Number(f.capacity || 40);
          try {
            if (r) await API.put(`/api/routes/${r.id}`, f); else await API.post('/api/routes', f);
            closeModal(); toast('Saved'); load();
          } catch (e) { toast(e.message, 'error'); }
        }
      }, 'Save')],
    });
  }

  root.innerHTML = `
    <div class="toolbar"><div class="spacer"></div>
    ${canEdit ? `<button class="btn btn-primary" id="routeNew">${icon('plus', 15)} New Route</button>` : ''}</div>
    <div id="routeList"></div>`;
  $('#routeNew')?.addEventListener('click', () => routeModal(null));
  load();
};

/* ============ MESSAGES (WhatsApp) ============ */
Views.messages = async (root) => {
  const [templates, history, classes] = await Promise.all([
    API.get('/api/whatsapp/templates'), API.get('/api/messages'), API.get('/api/classes'),
  ]);
  let recipients = [];

  root.innerHTML = `
    <div class="grid two" style="align-items:start">
      <div class="card card-pad">
        <h3 style="margin-top:0">💬 Compose WhatsApp Message</h3>
        ${fld('Recipient group', sel('group', [
          ['class_parents', 'Parents of a class'], ['all_parents', 'All parents'],
          ['fee_defaulters', 'Fee defaulters'], ['staff', 'All staff']], 'class_parents', 'id="msgGroup"'))}
        <div id="clsWrap">${fld('Class', sel('class_id', classes.map(c => [c.id, `${c.name} ${c.section}`]), classes[0]?.id, 'id="msgClass"'))}</div>
        ${fld('Template', sel('tpl', [['', '— Custom message —'], ...templates.map(t => [t.id, t.title])], '', 'id="msgTpl"'))}
        ${fld('Message', `<textarea class="input" id="msgBody" rows="5" placeholder="Type your message… Use {name} and {parent} for personalisation"></textarea>`)}
        <div id="recipCount" style="font-size:12.5px;color:var(--text-muted);margin-bottom:12px"></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn btn-wa" id="waSend">${icon('whatsapp', 15)} Open in WhatsApp</button>
          <button class="btn btn-outline" id="waList">Preview recipients</button>
        </div>
        <p style="font-size:12px;color:var(--text-muted);margin-top:14px">Messages open in WhatsApp (wa.me) one by one — each is logged to the history on the right. Connect a WhatsApp Business API provider later for fully automated sending.</p>
      </div>
      <div class="card"><div class="card-title"><h3>Message history</h3></div>
        <div class="card-pad" id="msgHistory" style="padding-top:8px;max-height:600px;overflow-y:auto"></div>
      </div>
    </div>`;

  function renderHistory(list) {
    $('#msgHistory').innerHTML = list.length ? list.map(m => `
      <div style="border-bottom:1px solid var(--border);padding:10px 0">
        <div style="display:flex;justify-content:space-between;font-size:12.5px">
          <b>${esc(m.to_name || m.to_phone)}</b><span style="color:var(--text-muted)">${fmtDate(m.created_at)} · ${esc(m.category)}</span></div>
        <div style="font-size:13px;color:var(--text-muted);margin-top:3px">${esc(m.body.slice(0, 140))}${m.body.length > 140 ? '…' : ''}</div>
      </div>`).join('') : emptyState('No messages sent yet');
  }
  renderHistory(history);

  async function loadRecipients() {
    const group = $('#msgGroup').value;
    $('#clsWrap').style.display = group === 'class_parents' ? '' : 'none';
    const p = new URLSearchParams({ group });
    if (group === 'class_parents') p.set('class_id', $('#msgClass').value);
    recipients = await API.get('/api/whatsapp/recipients?' + p);
    $('#recipCount').textContent = `${recipients.length} recipient${recipients.length === 1 ? '' : 's'} with valid phone numbers`;
  }
  $('#msgGroup').addEventListener('change', loadRecipients);
  $('#msgClass').addEventListener('change', loadRecipients);
  $('#msgTpl').addEventListener('change', e => {
    const t = templates.find(x => x.id === e.target.value);
    if (t) $('#msgBody').value = t.body;
  });
  $('#waList').addEventListener('click', () => {
    const bd = el('div');
    bd.innerHTML = dataTable([
      { label: 'Student / Staff', key: 'name' },
      { label: 'Parent', key: 'parent' },
      { label: 'Phone', key: 'phone' },
    ], recipients, { empty: 'No recipients' });
    openModal({ title: `Recipients (${recipients.length})`, body: bd, wide: true, footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Close')] });
  });
  $('#waSend').addEventListener('click', async () => {
    const body = $('#msgBody').value.trim();
    if (!body) return toast('Please write a message first', 'error');
    if (!recipients.length) return toast('No recipients with valid phone numbers', 'error');
    try {
      const res = await API.post('/api/whatsapp/bulk', { recipients: recipients.map(r => ({ name: r.name, parent: r.parent, phone: r.phone })), body, category: $('#msgTpl').value || 'general' });
      toast(`${res.messages.length} messages queued — opening WhatsApp…`);
      // Open the first chat immediately (popup blockers allow one); list the rest
      window.open(res.messages[0].link, '_blank');
      if (res.messages.length > 1) {
        const bd = el('div');
        bd.innerHTML = `<p style="margin-top:0;color:var(--text-muted)">Click each recipient to open their WhatsApp chat:</p>` +
          res.messages.map(m => `<a class="btn btn-sm btn-wa" style="margin:3px 4px 3px 0" href="${m.link}" target="_blank" rel="noopener">${icon('whatsapp', 13)} ${esc(m.name)}</a>`).join('');
        openModal({ title: 'Send to remaining recipients', body: bd, wide: true, footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Done')] });
      }
      const hist = await API.get('/api/messages');
      renderHistory(hist);
    } catch (e) { toast(e.message, 'error'); }
  });
  loadRecipients();
};

/* ============ ANNOUNCEMENTS modal (shared) ============ */
Views._announcementModal = (onDone) => {
  const bd = el('div');
  bd.innerHTML = `<form id="annForm">
    ${fld('Title', inp('title', '', 'required'))}
    ${fld('Message', `<textarea class="input" name="body" rows="3"></textarea>`)}
    ${fld('Audience', sel('audience', ['all', 'parents', 'teachers', 'staff']))}</form>`;
  openModal({
    title: 'New Announcement', body: bd,
    footer: [el('button', { class: 'btn btn-outline', onclick: closeModal }, 'Cancel'),
    el('button', {
      class: 'btn btn-primary', onclick: async () => {
        try { await API.post('/api/announcements', formValues($('#annForm'))); closeModal(); toast('Published'); onDone?.(); }
        catch (e) { toast(e.message, 'error'); }
      }
    }, 'Publish')],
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
          ${fld('School name', inp('school_name', s.school_name, 'required'))}
          ${fld('Tagline', inp('tagline', s.tagline))}
          ${fld('Address', `<textarea class="input" name="address" rows="2">${esc(s.address || '')}</textarea>`)}
          <div class="form-row">${fld('Phone', inp('phone', s.phone))}${fld('Email', inp('email', s.email, 'type="email"'))}</div>
          <div class="form-row">${fld('Website', inp('website', s.website))}${fld('Academic year', inp('academic_year', s.academic_year))}</div>
          ${fld('Currency symbol', inp('currency', s.currency || '₹', 'maxlength="3" style="width:90px"'))}
          <div class="field"><label>School logo</label>
            <div style="display:flex;gap:14px;align-items:center">
              <div id="logoPreview" style="width:64px;height:64px;border:1px solid var(--border);border-radius:12px;display:grid;place-items:center;overflow:hidden;background:#fff">
                ${s.logo ? `<img src="${esc(s.logo)}" style="width:100%;height:100%;object-fit:contain">` : '<span style="font-size:11px;color:var(--text-muted)">No logo</span>'}
              </div>
              <label class="btn btn-outline btn-sm" style="cursor:pointer">${icon('upload', 14)} Upload logo<input type="file" id="logoFile" accept="image/*" hidden></label>
            </div>
            <div style="font-size:12px;color:var(--text-muted);margin-top:4px">PNG/SVG up to 2 MB. Shown in the sidebar, login page and website.</div>
          </div>
          <button class="btn btn-primary" type="submit">Save identity</button>
        </form>
      </div>

      <div class="card card-pad">
        <h3 style="margin-top:0">Theme & Personalisation</h3>
        <div class="field"><label>Quick presets</label>
          <div class="swatches">${PRESETS.map((p, i) => `<div class="swatch" data-preset="${i}" title="${p.name}" style="background:linear-gradient(135deg,${p.primary} 50%,${p.accent} 50%)"></div>`).join('')}</div>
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
          <input type="checkbox" id="c_dark" ${s.dark_mode === '1' ? 'checked' : ''} style="width:16px;height:16px"> Dark mode by default</label>
        <button class="btn btn-primary" id="saveTheme">Apply & save theme</button>
        <button class="btn btn-outline" id="previewTheme">Preview only</button>
      </div>

      <div class="card card-pad">
        <h3 style="margin-top:0">Access & Security</h3>
        <p style="font-size:13.5px;color:var(--text-muted)">Role-based access is enforced on every request:</p>
        ${dataTable([
          { label: 'Module', key: 'm' },
          { label: 'Who can edit', render: r => r.w.map(w => badge(w)).join(' ') },
        ], [
          { m: 'Settings & branding', w: ['admin'] },
          { m: 'Admissions & students', w: ['admin', 'staff'] },
          { m: 'Staff management', w: ['admin'] },
          { m: 'Student attendance', w: ['admin', 'teacher', 'staff'] },
          { m: 'Staff attendance', w: ['admin'] },
          { m: 'Curriculum, exams & marks', w: ['admin', 'teacher'] },
          { m: 'Fees & payments', w: ['admin', 'staff'] },
          { m: 'Transport', w: ['admin', 'staff'] },
          { m: 'Parent portal', w: ['parent'] },
        ])}
      </div>
    </div>`;

  $('#setForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await API.put('/api/settings', formValues($('#setForm'))); toast('Identity saved'); App.loadBranding(); } catch (err) { toast(err.message, 'error'); }
  });
  $('#logoFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const fd = new FormData(); fd.append('logo', file);
    try {
      const r = await API.upload('/api/settings/logo', fd);
      toast('Logo uploaded');
      $('#logoPreview').innerHTML = `<img src="${r.logo}" style="width:100%;height:100%;object-fit:contain">`;
      App.loadBranding();
    } catch (err) { toast(err.message, 'error'); }
  });

  function themeFromInputs() {
    return {
      primary_color: $('#c_primary').value, secondary_color: $('#c_secondary').value,
      accent_color: $('#c_accent').value, sidebar_color: $('#c_sidebar').value,
      font_family: $('#c_font').value, dark_mode: $('#c_dark').checked ? '1' : '0',
    };
  }
  $$('.swatch').forEach(sw => sw.addEventListener('click', () => {
    const p = PRESETS[Number(sw.dataset.preset)];
    $('#c_primary').value = p.primary; $('#c_secondary').value = p.secondary;
    $('#c_accent').value = p.accent; $('#c_sidebar').value = p.sidebar;
    App.applyTheme(themeFromInputs());
    $$('.swatch').forEach(x => x.classList.remove('sel')); sw.classList.add('sel');
  }));
  ['c_primary', 'c_secondary', 'c_accent', 'c_sidebar'].forEach(id => $('#' + id).addEventListener('input', () => App.applyTheme(themeFromInputs())));
  $('#previewTheme').addEventListener('click', () => { App.applyTheme(themeFromInputs()); toast('Preview applied (not saved yet)', 'info'); });
  $('#saveTheme').addEventListener('click', async () => {
    const t = themeFromInputs();
    App.applyTheme(t);
    try { await API.put('/api/settings', t); toast('Theme saved'); App.loadBranding(); } catch (e) { toast(e.message, 'error'); }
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
      ${data.children.map(c => `
        <div class="card card-pad">
          <div style="display:flex;gap:14px;align-items:center;margin-bottom:14px">
            <span class="avatar" style="width:52px;height:52px;font-size:18px">${esc(initials(c.name))}</span>
            <div><h3 style="margin:0">${esc(c.name)}</h3>
            <div style="font-size:13px;color:var(--text-muted)">${esc(c.class_name || '')} ${esc(c.section || '')} · Class teacher: ${esc(c.class_teacher || '—')}</div></div>
          </div>
          <div class="grid" style="grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:14px">
            <div style="text-align:center;background:var(--surface-2);border-radius:10px;padding:10px">
              <div style="font-size:19px;font-weight:800;color:${c.attendance_pct >= 90 ? '#16a34a' : c.attendance_pct >= 75 ? '#d97706' : '#dc2626'}">${c.attendance_pct != null ? c.attendance_pct + '%' : '—'}</div>
              <div style="font-size:11px;color:var(--text-muted)">Attendance</div></div>
            <div style="text-align:center;background:var(--surface-2);border-radius:10px;padding:10px">
              <div style="font-size:19px;font-weight:800;color:var(--primary)">${c.academics_pct != null ? c.academics_pct + '%' : '—'}</div>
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
      <div class="card-pad"><div class="tl">${data.announcements.length ? data.announcements.map(a => `
        <div class="tl-item"><div style="font-weight:600">${esc(a.title)}</div>
        <div style="font-size:13px;color:var(--text-muted)">${esc(a.body || '')}</div>
        <div class="when">${fmtDate(a.created_at)}</div></div>`).join('') : emptyState('No announcements')}</div></div></div>`;
  $$('[data-child]', root).forEach(b => b.addEventListener('click', () => { location.hash = `#/child/${b.dataset.child}`; }));
};

Views.parentChild = async (root, childId) => {
  const [detail, results] = await Promise.all([
    API.get(`/api/parent/child/${childId}`),
    API.get(`/api/results/student/${childId}`),
  ]);
  const cur = App.settings.currency || '₹';
  const st = detail.student;
  const attMap = {};
  detail.attendance.forEach(a => attMap[a.date] = a.status);
  // Build a simple 6-week calendar
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const startDow = (monthStart.getDay() + 6) % 7; // Monday start
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  let calHtml = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < startDow; i++) calHtml += `<div class="day blank"></div>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    calHtml += `<div class="day ${attMap[ds] || ''}">${d}</div>`;
  }

  root.innerHTML = `
    <div style="margin-bottom:16px"><a href="#/" style="font-size:13px">← Back to overview</a></div>
    <div class="card card-pad" style="margin-bottom:18px;display:flex;gap:16px;align-items:center">
      <span class="avatar" style="width:56px;height:56px;font-size:19px">${esc(initials(st.name))}</span>
      <div><h2 style="margin:0">${esc(st.name)}</h2>
      <div style="color:var(--text-muted)">${esc(st.class_name || '')} ${esc(st.section || '')} · ${esc(st.admission_no)}</div></div>
      <div class="spacer" style="flex:1"></div>
      <button class="btn btn-outline" onclick="window.print()">${icon('printer', 15)} Print report</button>
    </div>
    <div class="grid two" style="align-items:start">
      <div class="card"><div class="card-title"><h3>Attendance — ${now.toLocaleString('en-IN', { month: 'long', year: 'numeric' })}</h3></div>
        <div class="card-pad"><div class="cal">${calHtml}</div>
        <div style="display:flex;gap:12px;margin-top:12px;font-size:11.5px;color:var(--text-muted);flex-wrap:wrap">
          <span><span class="badge green" style="padding:1px 8px">Present</span></span>
          <span><span class="badge red" style="padding:1px 8px">Absent</span></span>
          <span><span class="badge amber" style="padding:1px 8px">Late</span></span>
        </div></div></div>
      <div class="card"><div class="card-title"><h3>Fees</h3></div>
        <div class="card-pad" style="padding-top:8px">${dataTable([
          { label: 'Invoice', render: r => `<b>${esc(r.title)}</b><br><span style="font-size:11.5px;color:var(--text-muted)">Due ${fmtDate(r.due_date)}</span>` },
          { label: 'Amount', num: true, render: r => fmtMoney(r.amount, cur) },
          { label: 'Balance', num: true, render: r => `<b>${fmtMoney(r.amount - r.paid_amount, cur)}</b>` },
          { label: 'Status', render: r => badge(r.status) },
        ], detail.fees, { empty: 'No fee records' })}</div></div>
      <div class="card" style="grid-column:1/-1"><div class="card-title"><h3>Report cards</h3></div>
        <div class="card-pad">${results.terms.length ? results.terms.map(t => `
          <div class="report-card" style="margin-bottom:16px">
            <div class="report-head" style="display:flex;justify-content:space-between;align-items:center">
              <div><b style="font-size:15px">${esc(t.term)}</b></div>
              ${t.grade ? `<div style="text-align:right"><div style="font-size:20px;font-weight:800">${t.percentage}%</div><div style="font-size:11.5px;opacity:.85">Grade ${t.grade} · ${t.total}/${t.max_total}</div></div>` : ''}
            </div>
            ${dataTable([
              { label: 'Subject', key: 'subject' },
              { label: 'Marks', num: true, render: r => r.marks != null ? `<b>${r.marks}</b> / ${r.max}` : '—' },
              { label: 'Grade', render: r => r.grade ? `<span class="badge ${'A+B+'.includes(r.grade) ? 'green' : r.grade === 'F' ? 'red' : 'amber'}">${r.grade}</span>` : '—' },
            ], t.subjects)}
          </div>`).join('') : emptyState('No results published yet')}</div></div>
      ${detail.activities.length ? `<div class="card" style="grid-column:1/-1"><div class="card-title"><h3>Activities & achievements</h3></div>
        <div class="card-pad" style="padding-top:8px">${dataTable([
          { label: 'Activity', key: 'title' }, { label: 'Type', render: r => badge(r.type) },
          { label: 'Date', render: r => fmtDate(r.date) },
          { label: 'Role', key: 'role' },
          { label: 'Result', render: r => r.result ? `<span class="badge teal">${esc(r.result)}</span>` : '—' },
        ], detail.activities)}</div></div>` : ''}
    </div>`;
};
