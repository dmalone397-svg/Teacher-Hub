// views/lessons.js — the daily lesson planner.
import { api } from '../api.js';
import { h, todayISO, fmtDate, toast } from '../util.js';

const FIELDS = [
  ['objectives', 'Objectives', 'What students will know or be able to do.'],
  ['essential_question', 'Essential question', ''],
  ['standards', 'Standards', 'PA / ISTE / engineering standards addressed.'],
  ['materials', 'Materials', ''],
  ['bell_ringer', 'Bell ringer', ''],
  ['instruction', 'Instruction', ''],
  ['guided_practice', 'Guided practice', ''],
  ['independent_work', 'Independent work', ''],
  ['assessment', 'Assessment', ''],
  ['homework', 'Homework', ''],
  ['reflection', 'Reflection', 'Filled in after teaching.'],
];

export default async function mount(root, { setTopbar, params }) {
  const [courses, periods, lessons] = await Promise.all([
    api.get('/courses'), api.get('/schedule'), api.get('/lessons'),
  ]).then(([c, sched, l]) => [c, sched.periods, l]);
  let selectedId = params.id ? Number(params.id) : null;

  setTopbar('Lesson planner', 'Plan, reflect, and reuse your daily lessons',
    h('button.btn.primary', { onclick: () => newLesson(params.date || todayISO()) }, '+ New lesson'));

  const listCol = h('div', {});
  const editCol = h('div', {});
  root.appendChild(h('div.lesson-layout', {}, [listCol, editCol]));

  async function newLesson(date) {
    const l = await api.post('/lessons', { title: 'Untitled lesson', date });
    lessons.unshift(l);
    selectedId = l.id;
    renderList(); renderEditor();
  }

  function renderList() {
    listCol.innerHTML = '';
    listCol.appendChild(h('p.eyebrow', {}, `All lessons (${lessons.length})`));
    if (!lessons.length) { listCol.appendChild(h('div.empty', {}, 'No lessons yet.')); return; }
    const sorted = [...lessons].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id - a.id);
    for (const l of sorted) {
      const course = courses.find(c => c.id === l.course_id);
      listCol.appendChild(h('div.lesson-list-item', {
        class: l.id === selectedId ? 'lesson-list-item active' : 'lesson-list-item',
        onclick: () => { selectedId = l.id; renderList(); renderEditor(); },
      }, [
        h('div.lt', {}, l.title),
        h('div.lm', {}, [
          l.date ? fmtDate(l.date, { month: 'short', day: 'numeric' }) : 'No date',
          course ? ' · ' + course.name : '',
          l.is_substitute ? h('span.tag-sub', {}, 'SUB') : '',
          l.status === 'completed' ? h('span.tag-done', {}, '✓') : '',
        ]),
      ]));
    }
  }

  function renderEditor() {
    editCol.innerHTML = '';
    if (!selectedId) {
      editCol.appendChild(h('div.card', {}, [h('div.empty', {}, 'Select a lesson on the left, or create a new one to start planning.')]));
      return;
    }
    const l = lessons.find(x => x.id === selectedId);
    if (!l) { selectedId = null; renderEditor(); return; }

    const course = courses.find(c => c.id === l.course_id);
    const units = course ? course.units : [];

    const titleInput = h('input.input', { value: l.title, style: 'font-size:18px;font-weight:600' });

    const courseSel = h('select.input', { onchange: () => rebuildUnits() },
      [h('option', { value: '' }, '— Course —'),
       ...courses.map(c => h('option', { value: c.id, selected: c.id === l.course_id }, c.name))]);
    const unitSel = h('select.input', {});
    function rebuildUnits() {
      const cid = Number(courseSel.value) || null;
      const c = courses.find(x => x.id === cid);
      unitSel.innerHTML = '';
      unitSel.appendChild(h('option', { value: '' }, '— Unit —'));
      (c ? c.units : []).forEach(u => unitSel.appendChild(h('option', { value: u.id, selected: u.id === l.unit_id }, u.name)));
    }
    rebuildUnits();

    const periodSel = h('select.input', {},
      [h('option', { value: '' }, '— Period —'),
       ...periods.map(p => h('option', { value: p.id, selected: p.id === l.period_id },
         p.label + (p.start_time ? ` (${p.start_time}–${p.end_time || ''})` : '')))]);
    const dateInput = h('input.input', { type: 'date', value: l.date || '' });
    const statusSel = h('select.input', {},
      [h('option', { value: 'planned', selected: l.status === 'planned' }, 'Planned'),
       h('option', { value: 'completed', selected: l.status === 'completed' }, 'Completed')]);

    const fieldEls = {};
    const fieldNodes = FIELDS.map(([key, label, hint]) => {
      const ta = h('textarea', { value: l[key] || '' });
      fieldEls[key] = ta;
      return h('div.field', {}, [
        h('label', {}, [label, hint ? h('span.muted', { style: 'font-weight:400;font-size:12px' }, hint) : '']),
        ta,
      ]);
    });

    async function save(quiet) {
      const body = {
        title: titleInput.value || 'Untitled lesson',
        course_id: Number(courseSel.value) || null,
        unit_id: Number(unitSel.value) || null,
        period_id: Number(periodSel.value) || null,
        date: dateInput.value || null,
        status: statusSel.value,
      };
      for (const [k] of FIELDS) body[k] = fieldEls[k].value || null;
      const updated = await api.put('/lessons/' + l.id, body);
      Object.assign(l, updated);
      if (!quiet) { toast('Lesson saved'); renderList(); }
    }

    const saveBar = h('div.save-bar', {}, [
      h('button.btn.primary', { onclick: () => save(false) }, 'Save lesson'),
      h('button.btn.sm', { onclick: async () => {
          const date = prompt('Duplicate to which date? (YYYY-MM-DD)', l.date || todayISO());
          if (date === null) return;
          const copy = await api.post(`/lessons/${l.id}/duplicate`, { date });
          lessons.unshift(copy); selectedId = copy.id; renderList(); renderEditor(); toast('Duplicated');
        } }, 'Duplicate'),
      h('button.btn.sm', { onclick: async () => {
          const date = prompt('Move to which date? (YYYY-MM-DD)', l.date || todayISO());
          if (!date) return;
          await save(true); dateInput.value = date; await save(true); renderList(); toast('Moved to ' + date);
        } }, 'Move date'),
      !l.is_substitute ? h('button.btn.sm', { onclick: async () => {
          await api.post(`/lessons/${l.id}/make-substitute`); l.is_substitute = 1; renderList(); renderEditor(); toast('Marked as substitute lesson');
        } }, 'Make sub plan') : h('span.tag-sub', {}, 'Substitute lesson'),
      h('span.spacer', { style: 'flex:1' }),
      h('button.btn.sm.danger', { onclick: async () => {
          if (!confirm('Delete this lesson?')) return;
          await api.del('/lessons/' + l.id);
          const i = lessons.findIndex(x => x.id === l.id); if (i >= 0) lessons.splice(i, 1);
          selectedId = null; renderList(); renderEditor(); toast('Deleted');
        } }, 'Delete'),
    ]);

    editCol.appendChild(h('div.card.planner', {}, [
      h('div.field', {}, [h('label', {}, 'Lesson title'), titleInput]),
      h('div.row', {}, [
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Course'), courseSel]),
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Unit'), unitSel]),
      ]),
      h('div.row', {}, [
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Period'), periodSel]),
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Date'), dateInput]),
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Status'), statusSel]),
      ]),
      ...fieldNodes,
      saveBar,
    ]));
  }

  renderList();
  if (params.new === '1') { await newLesson(params.date || todayISO()); }
  else renderEditor();
}
