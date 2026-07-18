// views/lessons.js — the daily lesson planner.
import { api } from '../api.js';
import { h, todayISO, fmtDate, toast, debounce, undoToast, dateModal, parseLinks } from '../util.js';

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
  let [courses, periods, lessons] = await Promise.all([
    api.get('/courses'), api.get('/schedule'), api.get('/lessons'),
  ]).then(([c, sched, l]) => [c, sched.periods, l]);
  let selectedId = params.id ? Number(params.id) : null;
  let searchResults = null; // null = not searching; [] = searching, no hits
  let dirty = false;

  setTopbar('Lesson planner', 'Plan, reflect, and reuse your daily lessons',
    h('button.btn.primary', { onclick: () => newLesson(params.date || todayISO()) }, '+ New lesson'));

  const listCol = h('div', {});
  const editCol = h('div', {});
  root.appendChild(h('div.lesson-layout', {}, [listCol, editCol]));

  // Warn if leaving the page with unsaved keystrokes (autosave usually beats this).
  const beforeUnload = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', beforeUnload);
  window.addEventListener('hashchange', () => window.removeEventListener('beforeunload', beforeUnload), { once: true });

  async function newLesson(date) {
    const l = await api.post('/lessons', { title: 'Untitled lesson', date });
    lessons.unshift(l);
    selectedId = l.id;
    searchResults = null;
    renderList(); renderEditor();
  }

  const runSearch = debounce(async (q) => {
    if (!q.trim()) { searchResults = null; renderList(); return; }
    try {
      searchResults = await api.get('/lessons/search?q=' + encodeURIComponent(q.trim()));
      renderList();
    } catch { /* ignore transient errors while typing */ }
  }, 350);

  function renderList() {
    const shown = searchResults ?? lessons;
    listCol.innerHTML = '';
    const searchInput = h('input.input', {
      placeholder: 'Search all lessons…', value: '',
      oninput: (e) => runSearch(e.target.value),
      style: 'margin-bottom:10px',
    });
    listCol.appendChild(searchInput);
    listCol.appendChild(h('p.eyebrow', {},
      searchResults ? `Search results (${shown.length})` : `All lessons (${shown.length})`));
    if (!shown.length) {
      listCol.appendChild(h('div.empty', {}, searchResults ? 'No lessons match.' : 'No lessons yet.'));
      return;
    }
    const sorted = [...shown].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id - a.id);
    for (const l of sorted) {
      const course = courses.find(c => c.id === l.course_id);
      listCol.appendChild(h('div.lesson-list-item', {
        class: l.id === selectedId ? 'lesson-list-item active' : 'lesson-list-item',
        onclick: () => { selectLesson(l.id); },
      }, [
        h('div.lt', {}, l.title),
        h('div.lm', {}, [
          l.date ? fmtDate(l.date, { month: 'short', day: 'numeric' }) : 'No date',
          course ? ' · ' + course.name : '',
          l.is_substitute ? h('span.tag-sub', {}, 'SUB') : '',
          l.status === 'completed' ? h('span.tag-done', {}, '✓') : '',
        ]),
        l.snippet ? h('div.snip', { html: l.snippet.replace(/</g, '&lt;').replace(/\[/g, '<mark>').replace(/\]/g, '</mark>') }) : null,
      ]));
    }
  }

  async function selectLesson(id) {
    selectedId = id;
    // A search hit may not be in the loaded list yet.
    if (!lessons.find(x => x.id === id)) {
      try { lessons.unshift(await api.get('/lessons/' + id)); } catch { /* deleted meanwhile */ }
    }
    renderList(); renderEditor();
  }

  function renderEditor() {
    editCol.innerHTML = '';
    if (!selectedId) {
      editCol.appendChild(h('div.card', {}, [h('div.empty', {}, 'Select a lesson on the left, or create a new one to start planning.')]));
      return;
    }
    const l = lessons.find(x => x.id === selectedId);
    if (!l) { selectedId = null; renderEditor(); return; }

    const titleInput = h('input.input', { value: l.title, style: 'font-size:18px;font-weight:600' });

    const courseSel = h('select.input', { onchange: () => { rebuildUnits(); markDirty(); } },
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

    // ---- Resource links (Drive docs, YouTube, Classroom posts…) ------------
    let links = parseLinks(l.links);
    const linksWrap = h('div', {});
    function renderLinks() {
      linksWrap.innerHTML = '';
      links.forEach((lk, i) => {
        linksWrap.appendChild(h('div.linkrow', {}, [
          h('a.linktext', { href: lk.url, target: '_blank', rel: 'noopener' }, lk.label || lk.url),
          h('button.iconbtn', { title: 'Remove', onclick: () => { links.splice(i, 1); renderLinks(); markDirty(); autosave(); }, html: '&times;' }),
        ]));
      });
      const urlIn = h('input.input', { placeholder: 'Paste a URL (Drive doc, YouTube, site…)', style: 'flex:2' });
      const labelIn = h('input.input', { placeholder: 'Label (optional)', style: 'flex:1' });
      const add = () => {
        let u = urlIn.value.trim();
        if (!u) return;
        if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
        links.push({ url: u, label: labelIn.value.trim() });
        urlIn.value = ''; labelIn.value = '';
        renderLinks(); markDirty(); autosave();
      };
      urlIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
      linksWrap.appendChild(h('div', { style: 'display:flex;gap:8px;margin-top:6px' }, [
        urlIn, labelIn, h('button.btn.sm', { onclick: add }, 'Add'),
      ]));
    }
    renderLinks();

    // ---- Autosave -----------------------------------------------------------
    const saveStatus = h('span.save-status', {}, '');
    function currentBody() {
      const body = {
        title: titleInput.value || 'Untitled lesson',
        course_id: Number(courseSel.value) || null,
        unit_id: Number(unitSel.value) || null,
        period_id: Number(periodSel.value) || null,
        date: dateInput.value || null,
        status: statusSel.value,
        links: JSON.stringify(links),
      };
      for (const [k] of FIELDS) body[k] = fieldEls[k].value || null;
      return body;
    }
    async function save(quiet) {
      saveStatus.textContent = 'Saving…';
      try {
        const updated = await api.put('/lessons/' + l.id, currentBody());
        Object.assign(l, updated);
        dirty = false;
        saveStatus.textContent = 'Saved ✓';
        setTimeout(() => { if (saveStatus.textContent === 'Saved ✓') saveStatus.textContent = ''; }, 2000);
        if (!quiet) renderList();
      } catch (e) {
        saveStatus.textContent = '';
        toast('Save failed: ' + e.message, 'error');
      }
    }
    const autosave = debounce(() => save(true), 900);
    function markDirty() { dirty = true; saveStatus.textContent = 'Unsaved…'; autosave(); }
    for (const el of [titleInput, dateInput, ...Object.values(fieldEls)])
      el.addEventListener('input', markDirty);
    for (const el of [unitSel, periodSel, statusSel])
      el.addEventListener('change', markDirty);

    const saveBar = h('div.save-bar', {}, [
      h('button.btn.primary', { onclick: async () => { autosave.cancel(); await save(false); toast('Lesson saved'); } }, 'Save lesson'),
      saveStatus,
      h('button.btn.sm', { onclick: async () => {
          const date = await dateModal('Duplicate lesson to…', l.date || todayISO(), 'Duplicate');
          if (!date) return;
          autosave.cancel(); await save(true);
          const copy = await api.post(`/lessons/${l.id}/duplicate`, { date });
          lessons.unshift(copy); selectedId = copy.id; searchResults = null; renderList(); renderEditor(); toast('Duplicated');
        } }, 'Duplicate'),
      h('button.btn.sm', { onclick: async () => {
          const date = await dateModal('Move lesson to…', l.date || todayISO(), 'Move');
          if (!date) return;
          dateInput.value = date;
          autosave.cancel(); await save(false); toast('Moved to ' + date);
        } }, 'Move date'),
      !l.is_substitute ? h('button.btn.sm', { onclick: async () => {
          await api.post(`/lessons/${l.id}/make-substitute`); l.is_substitute = 1; renderList(); renderEditor(); toast('Marked as substitute lesson');
        } }, 'Make sub plan') : h('span.tag-sub', {}, 'Substitute lesson'),
      h('button.btn.sm', { onclick: () => { location.hash = `#/print?date=${l.date || todayISO()}`; } }, 'Print day'),
      h('span.spacer', { style: 'flex:1' }),
      h('button.btn.sm.danger', { onclick: async () => {
          autosave.cancel();
          const res = await api.del('/lessons/' + l.id);
          const i = lessons.findIndex(x => x.id === l.id); if (i >= 0) lessons.splice(i, 1);
          if (searchResults) searchResults = searchResults.filter(x => x.id !== l.id);
          selectedId = null; dirty = false; renderList(); renderEditor();
          undoToast(`Deleted "${l.title}"`, res.undo_id, async () => {
            lessons = await api.get('/lessons');
            selectedId = l.id; searchResults = null; renderList(); renderEditor();
          });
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
      h('div.field', {}, [h('label', {}, ['Links & resources', h('span.muted', { style: 'font-weight:400;font-size:12px' }, ' Drive docs, videos, Classroom posts')]), linksWrap]),
      saveBar,
    ]));
  }

  renderList();
  if (params.new === '1') { await newLesson(params.date || todayISO()); }
  else renderEditor();
}
