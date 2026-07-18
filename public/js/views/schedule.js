// views/schedule.js — editable period × day schedule grid with per-week overrides.
import { api } from '../api.js';
import { h, modal, toast, fmtTime, undoToast, mondayOf, todayISO, fmtDate } from '../util.js';

const FILLS = [
  ['None', ''], ['Green', '#CDEBD3'], ['Blue', '#CFE0F3'], ['Cyan', '#7DE0E6'],
  ['Amber', '#FCE9C8'], ['Orange', '#F5A623'], ['Rose', '#F6D9DC'],
  ['Purple', '#E4DAF3'], ['Gray', '#D8D8D8'],
];
const WEEK_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export default async function mount(root, { setTopbar, params }) {
  let data, courses = [];
  // week === null → editing the base template; else editing that week's overrides.
  let week = params.week ? mondayOf(params.week) : null;

  async function load() {
    const url = '/schedule' + (week ? '?week=' + week : '');
    [data, courses] = await Promise.all([api.get(url), api.get('/courses')]);
    render();
  }

  function mondayDate(iso) {
    const d = new Date(iso + 'T00:00:00');
    const day = d.getDay();
    d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
    return d;
  }
  function colDate(key) {
    // In week mode, columns show that week's dates; in base mode, only if week_of set.
    const anchor = week || data.week_of;
    if (!anchor) return '';
    const idx = WEEK_ORDER.indexOf(key);
    if (idx < 0) return '';
    const d = mondayDate(anchor); d.setDate(d.getDate() + idx);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  function render() {
    const { columns, periods, cells } = data;
    const modeLabel = week ? `Week of ${fmtDate(week, { month: 'long', day: 'numeric' })}` : 'Base template';
    setTopbar('Schedule',
      week ? 'Editing one week — changes here only affect this week' : 'Your weekly template — click any cell to edit',
      h('button.btn.primary', { onclick: addPeriod }, '+ Add period'));
    root.innerHTML = '';

    // Mode toolbar: base vs a specific week.
    const weekPicker = h('input.input', { type: 'date', value: week || '', style: 'width:auto',
      onchange: () => { week = weekPicker.value ? mondayOf(weekPicker.value) : null; syncHash(); load(); } });
    const toolbar = h('div.toolbar', {}, [
      h('div.mode-switch', {}, [
        h('button', { class: 'btn sm' + (week ? '' : ' primary'), onclick: () => { week = null; syncHash(); load(); } }, 'Base template'),
        h('button', { class: 'btn sm' + (week ? ' primary' : ''), onclick: () => { if (!week) { week = mondayOf(todayISO()); syncHash(); load(); } } }, 'Specific week'),
      ]),
      week ? h('span.muted', { style: 'font-size:13px;margin-left:6px' }, 'Week of:') : null,
      week ? weekPicker : null,
      week ? h('button.btn.sm', { onclick: resetWeek }, 'Reset week to template') : h('button.btn.sm', { onclick: editDays }, 'Edit days'),
      h('span.spacer', {}),
      h('span.tag-mode', {}, modeLabel),
    ]);
    root.appendChild(toolbar);

    if (week && data.override_weeks?.length) {
      const others = data.override_weeks.filter(w => w.week !== week);
      if (others.length) root.appendChild(h('div.muted', { style: 'font-size:12.5px;margin:-4px 0 10px' },
        'Weeks with custom changes: ' + data.override_weeks.map(w => fmtDate(w.week, { month: 'short', day: 'numeric' })).join(', ')));
    }

    const cellMap = {};
    for (const c of cells) cellMap[c.period_id + ':' + c.day] = c;

    const table = h('table.sched', {});
    const thead = h('thead', {});
    const headRow = h('tr', {}, [h('th.corner', {}, 'Period')]);
    columns.forEach(col => headRow.appendChild(h('th.dayhead', {}, [
      h('div', {}, col.label),
      colDate(col.key) ? h('div.dh-date', {}, colDate(col.key)) : null,
    ])));
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = h('tbody', {});
    const colCount = columns.length;
    const occupied = new Set();

    periods.forEach((p, ri) => {
      const tr = h('tr', {});
      tr.appendChild(h('td', { class: 'plabel' + (p.row_type === 'break' ? ' break' : ''),
        style: p.color ? `background:${p.color}` : '', onclick: () => editPeriod(p, ri) }, [
        h('div.pl-name', {}, p.label),
        (p.start_time || p.end_time) ? h('div.pl-time', {}, `${p.start_time ? fmtTime(p.start_time) : ''}${p.end_time ? '–' + fmtTime(p.end_time) : ''}`) : null,
      ]));

      columns.forEach((col, ci) => {
        if (occupied.has(ri + ',' + ci)) return;
        const cell = cellMap[p.id + ':' + col.key];
        let cs = 1, rs = 1;
        if (cell) { cs = Math.max(1, Math.min(cell.col_span || 1, colCount - ci)); rs = Math.max(1, Math.min(cell.row_span || 1, periods.length - ri)); }
        for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) if (dr || dc) occupied.add((ri + dr) + ',' + (ci + dc));

        const bg = cell?.color || (p.color || '');
        const td = h('td', {
          class: 'scell' + (cell && (cell.title || cell.note) ? '' : ' empty') + (cell?.override ? ' overridden' : ''),
          colSpan: cs > 1 ? cs : null, rowSpan: rs > 1 ? rs : null,
          style: bg ? `background:${bg}` : '',
          onclick: () => editCell(p, col, cell, ci, ri),
        }, cell && (cell.title || cell.note)
          ? [cell.title ? h('div.sc-title', {}, cell.title) : null,
             cell.note ? h('div.sc-note', {}, cell.note) : null,
             cell.override ? h('span.sc-badge', { title: 'Changed for this week' }, '★') : null]
          : [h('span.sc-add', {}, '+')]);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    root.appendChild(h('div.sched-wrap', {}, [table]));
  }

  function syncHash() {
    const base = '#/schedule';
    location.hash = week ? `${base}?week=${week}` : base;
  }

  async function resetWeek() {
    if (!week) return;
    if (!confirm(`Discard all custom changes for the week of ${fmtDate(week, { month: 'long', day: 'numeric' })}?`)) return;
    const res = await api.post('/schedule/reset-week', { week });
    toast(res.removed ? `Reset ${res.removed} change(s)` : 'No changes to reset');
    load();
  }

  // ---- Cell editor ---------------------------------------------------------
  function editCell(period, col, cell, ci, ri) {
    const colCount = data.columns.length, rowCount = data.periods.length;
    const title = h('input.input', { value: cell?.title || '', placeholder: 'e.g. 3D Printing' });
    const note = h('textarea', { value: cell?.note || '', placeholder: 'Optional note / activity', style: 'min-height:48px' });
    const swatches = swatchRow(cell?.color || '');
    const courseSel = h('select.input', {}, [h('option', { value: '' }, '— No course —'),
      ...courses.map(c => h('option', { value: c.id, selected: cell?.course_id === c.id }, c.name))]);
    const colSpan = numSelect(1, colCount - ci, cell?.col_span || 1);
    const rowSpan = numSelect(1, rowCount - ri, cell?.row_span || 1);

    const body = h('div', {}, [
      week ? h('div.banner.ok', { style: 'margin-top:0' }, `Editing week of ${fmtDate(week, { month: 'long', day: 'numeric' })} only.`) : null,
      h('div.field', {}, [h('label', {}, `${period.label} · ${col.label}`), title]),
      h('div.field', {}, [h('label', {}, 'Note'), note]),
      h('div.field', {}, [h('label', {}, 'Color'), swatches]),
      h('div.field', {}, [h('label', {}, 'Course (optional)'), courseSel]),
      h('div.row', {}, [
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Merge across (days)'), colSpan]),
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Merge down (periods)'), rowSpan]),
      ]),
    ]);
    const foot = h('div.modal-foot', {}, [
      (cell && week && cell.override) ? h('button.btn.sm', { style: 'margin-right:auto', onclick: async () => {
          await api.put('/cells', { period_id: period.id, day: col.key, week, reset_to_base: true }); ov.remove(); load();
        } }, 'Revert to template') :
      cell ? h('button.btn.danger', { style: 'margin-right:auto', onclick: async () => { await api.put('/cells', { period_id: period.id, day: col.key, week: week || undefined }); ov.remove(); load(); } }, 'Clear') : null,
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        await api.put('/cells', {
          period_id: period.id, day: col.key, week: week || undefined,
          title: title.value.trim(), note: note.value.trim(), color: swatches.dataset.value || null,
          course_id: Number(courseSel.value) || null,
          col_span: Number(colSpan.value) || 1, row_span: Number(rowSpan.value) || 1,
        });
        ov.remove(); load();
      } }, 'Save'),
    ]);
    const ov = modal('Edit cell', body, foot);
  }

  // ---- Period editor -------------------------------------------------------
  function editPeriod(p, ri) {
    const label = h('input.input', { value: p.label });
    const start = h('input.input', { type: 'time', value: p.start_time || '' });
    const end = h('input.input', { type: 'time', value: p.end_time || '' });
    const typeSel = h('select.input', {}, [
      h('option', { value: 'period', selected: p.row_type !== 'break' }, 'Class period'),
      h('option', { value: 'break', selected: p.row_type === 'break' }, 'Break / non-teaching'),
    ]);
    const swatches = swatchRow(p.color || '');
    const body = h('div', {}, [
      week ? h('div.banner.warn', { style: 'margin-top:0' }, 'Periods are shared across all weeks. Edits here change the base template.') : null,
      h('div.field', {}, [h('label', {}, 'Period name'), label]),
      h('div.row', {}, [
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Start'), start]),
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'End'), end]),
      ]),
      h('div.field', {}, [h('label', {}, 'Row type'), typeSel]),
      h('div.field', {}, [h('label', {}, 'Row color'), swatches]),
    ]);
    const foot = h('div.modal-foot', {}, [
      h('button.btn.danger', { style: 'margin-right:auto', onclick: async () => {
        if (!confirm(`Delete "${p.label}" and its cells?`)) return;
        const res = await api.del('/periods/' + p.id); ov.remove(); load();
        undoToast(`Deleted "${p.label}"`, res.undo_id, load);
      } }, 'Delete'),
      h('button.btn.sm', { onclick: () => move(ri, -1, ov) }, '↑ Up'),
      h('button.btn.sm', { onclick: () => move(ri, 1, ov) }, '↓ Down'),
      h('button.btn.primary', { onclick: async () => {
        await api.put('/periods/' + p.id, { label: label.value.trim() || 'Period', start_time: start.value || null, end_time: end.value || null, row_type: typeSel.value, color: swatches.dataset.value || null });
        ov.remove(); load();
      } }, 'Save'),
    ]);
    const ov = modal('Edit period', body, foot);
  }

  async function move(ri, dir, ov) {
    const ids = data.periods.map(p => p.id);
    const j = ri + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[ri], ids[j]] = [ids[j], ids[ri]];
    await api.put('/periods/reorder', { order: ids });
    ov.remove(); load();
  }

  async function addPeriod() {
    await api.post('/periods', { label: 'New period', row_type: 'period' });
    load();
  }

  // ---- Day columns editor --------------------------------------------------
  function editDays() {
    let cols = data.columns.map(c => ({ ...c }));
    const listWrap = h('div', {});
    function renderList() {
      listWrap.innerHTML = '';
      cols.forEach((col, i) => {
        const labelInput = h('input.input', { value: col.label, oninput: (e) => col.label = e.target.value });
        listWrap.appendChild(h('div', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, [
          labelInput,
          h('button.iconbtn', { title: 'Up', onclick: () => { if (i) { [cols[i-1], cols[i]] = [cols[i], cols[i-1]]; renderList(); } }, html: '&#8593;' }),
          h('button.iconbtn', { title: 'Down', onclick: () => { if (i < cols.length - 1) { [cols[i+1], cols[i]] = [cols[i], cols[i+1]]; renderList(); } }, html: '&#8595;' }),
          h('button.iconbtn', { title: 'Remove', onclick: () => { cols.splice(i, 1); renderList(); }, html: '&times;' }),
        ]));
      });
    }
    renderList();
    const body = h('div', {}, [
      h('p.muted', { style: 'font-size:13px;margin-top:0' }, 'Rename, reorder, add, or remove columns. Use weekday names (Monday…) to show dates; use A / B / Day 1 for block or rotating schedules.'),
      listWrap,
      h('button.btn.sm', { onclick: () => { cols.push({ key: 'd' + Date.now(), label: 'New day' }); renderList(); } }, '+ Add day'),
    ]);
    const foot = h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const wk = { monday: 'mon', tuesday: 'tue', wednesday: 'wed', thursday: 'thu', friday: 'fri', saturday: 'sat', sunday: 'sun' };
        cols = cols.map(c => ({ key: wk[(c.label || '').trim().toLowerCase()] || c.key || ('d' + Math.random().toString(36).slice(2, 7)), label: c.label || 'Day' }));
        await api.put('/schedule/columns', { columns: cols, week_of: data.week_of || '' });
        ov.remove(); load();
      } }, 'Save days'),
    ]);
    const ov = modal('Edit day columns', body, foot);
  }

  // ---- shared bits ---------------------------------------------------------
  function swatchRow(current) {
    const wrap = h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' });
    wrap.dataset.value = current || '';
    FILLS.forEach(([name, hex]) => {
      const b = h('button', { type: 'button', title: name,
        style: `width:30px;height:30px;border-radius:7px;cursor:pointer;border:2px solid ${current === hex ? '#18202B' : 'transparent'};background:${hex || '#fff'};${hex ? '' : 'box-shadow:inset 0 0 0 1px #E7E2D8'}` });
      if (!hex) b.textContent = '∅';
      b.onclick = () => { wrap.querySelectorAll('button').forEach(x => x.style.borderColor = 'transparent'); b.style.borderColor = '#18202B'; wrap.dataset.value = hex; };
      wrap.appendChild(b);
    });
    return wrap;
  }
  function numSelect(min, max, val) {
    const opts = [];
    for (let i = min; i <= Math.max(min, max); i++) opts.push(h('option', { value: i, selected: i === val }, String(i)));
    return h('select.input', {}, opts);
  }

  await load();
}
