// views/week.js — Week planner.
//
// The schedule template (with this week's overrides) is the paper; topics and
// lessons are the notes pinned on top of it. Each cell = one period on one day.
//   • Calendar events for the week sit in a strip above the grid.
//   • "+" in a cell adds a topic (free text) or a lesson.
//   • A topic can link to an existing lesson, create a new lesson from itself,
//     and/or link to a Curriculum Planner activity.
//   • Drag a topic to another cell to move it (a linked lesson moves with it).
import { api } from '../api.js';
import { h, todayISO, fmtDate, fmtTime, mondayOf, addDays, modal, toast, undoToast, debounce, EVENT_TYPES, labelType } from '../util.js';

const WEEK_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const FILLS = [
  ['None', ''], ['Teal', '#0E7C7B'], ['Clay', '#B5572C'], ['Indigo', '#3A4C8A'],
  ['Plum', '#5B3F8A'], ['Rose', '#9A2C38'], ['Green', '#2E7D32'], ['Amber', '#9A6512'],
];
const NO_SCHOOL_RE = /\b(no school|holiday|school closed|closed|in-?service|snow day|break)\b/i;

export default async function mount(root, { setTopbar, params }) {
  let weekStart = mondayOf(params.date || todayISO());
  let data = null;         // response from /api/week
  let openMenu = null;     // the "+" popover currently showing

  // ---- data ------------------------------------------------------------------
  async function load() {
    data = await api.get('/week?week=' + weekStart);
    history.replaceState(null, '', '#/week?date=' + weekStart);
    render();
  }
  function goto(iso) { weekStart = mondayOf(iso); load(); }

  // Map a column key to a real date this week (custom A/B columns can't).
  function dateForColumn(colKey) {
    const idx = WEEK_ORDER.indexOf(colKey);
    return idx < 0 ? null : addDays(weekStart, idx);
  }
  const courseById = () => Object.fromEntries((data?.courses || []).map(c => [c.id, c]));

  // ---- render ----------------------------------------------------------------
  function render() {
    const { columns, periods, cells, lessons, events, topics } = data;
    const courses = courseById();
    const today = todayISO();

    const weekPicker = h('input.input', { type: 'date', value: weekStart, style: 'width:auto;padding:5px 8px;font-size:13px',
      onchange: () => goto(weekPicker.value || todayISO()) });
    const nav = h('div', { style: 'display:flex;gap:8px;align-items:center' }, [
      h('button.iconbtn', { onclick: () => goto(addDays(weekStart, -7)), 'aria-label': 'Previous week', html: '&#8592;' }),
      h('button.btn.sm', { onclick: () => goto(todayISO()) }, 'This week'),
      h('button.iconbtn', { onclick: () => goto(addDays(weekStart, 7)), 'aria-label': 'Next week', html: '&#8594;' }),
      weekPicker,
      h('button.btn.sm', { onclick: () => location.hash = `#/schedule?week=${weekStart}` }, 'Edit schedule for this week'),
      h('button.btn.sm', { onclick: () => location.hash = `#/print?date=${today >= weekStart && today <= addDays(weekStart, 6) ? today : weekStart}` }, 'Print'),
    ]);
    setTopbar('Week planner', `Week of ${fmtDate(weekStart, { month: 'long', day: 'numeric' })} – ${fmtDate(addDays(weekStart, 4), { month: 'long', day: 'numeric' })}`, nav);
    root.innerHTML = '';
    closeMenu();

    // ---- Calendar strip ----------------------------------------------------
    const eventsByDate = {};
    for (const e of events) if (e.date) (eventsByDate[e.date] ||= []).push(e);
    const noSchool = new Set(events.filter(e => NO_SCHOOL_RE.test(e.title || '')).map(e => e.date));

    // One card per weekday column; Sat/Sun only if the schedule has them.
    const stripDays = WEEK_ORDER.filter(k => k === 'sat' || k === 'sun' ? columns.some(c => c.key === k) : true);
    const strip = h('div.week-events', { style: `grid-template-columns: repeat(${stripDays.length}, minmax(0,1fr))` });
    for (const key of stripDays) {
      const d = dateForColumn(key);
      const evs = eventsByDate[d] || [];
      strip.appendChild(h('div', { class: 'we-day' + (d === today ? ' today' : '') }, [
        h('div.we-head', {}, [
          h('span', {}, [h('b', {}, fmtDate(d, { weekday: 'short' })), ' ' + fmtDate(d, { month: 'short', day: 'numeric' })]),
          h('button.we-add', { title: 'Add event', onclick: () => eventForm(null, d) }, '+'),
        ]),
        evs.length
          ? evs.map(e => h('div', { class: 'we-ev ' + (e.type || 'reminder'), title: (e.notes || '') + (e.course_name ? ' — ' + e.course_name : ''),
              onclick: () => eventForm(e, d) }, [
              e.start_time ? h('span.we-time', {}, fmtTime(e.start_time)) : null,
              h('span.we-title', {}, e.title),
            ]))
          : h('div.we-empty', {}, 'No events'),
      ]));
    }
    root.appendChild(strip);

    // ---- Index everything by cell -----------------------------------------
    const linkedLessonIds = new Set(topics.map(t => t.lesson_id).filter(Boolean));
    const topicsByCell = {};
    for (const t of topics) (topicsByCell[t.day + ':' + t.period_id] ||= []).push(t);
    const lessonsByCell = {};
    const looseLessons = [];
    for (const l of lessons) {
      if (linkedLessonIds.has(l.id)) continue;             // shown via its topic
      const day = WEEK_ORDER[(new Date(l.date + 'T00:00:00').getDay() + 6) % 7];
      if (l.period_id) (lessonsByCell[day + ':' + l.period_id] ||= []).push(l);
      else looseLessons.push(l);
    }
    const cellMap = {};
    for (const c of cells) cellMap[c.period_id + ':' + c.day] = c;

    // ---- Grid --------------------------------------------------------------
    const table = h('table.week-grid', {});
    const headRow = h('tr', {}, [h('th.corner', {}, 'Period')]);
    columns.forEach(col => {
      const d = dateForColumn(col.key);
      headRow.appendChild(h('th', { class: 'dayhead' + (d === today ? ' today' : '') }, [
        h('div', {}, col.label),
        d ? h('div.dh-date', {}, fmtDate(d, { month: 'short', day: 'numeric' })) : null,
      ]));
    });
    table.appendChild(h('thead', {}, headRow));

    const tbody = h('tbody', {});
    const occupied = new Set();
    periods.forEach((p, ri) => {
      const isBreak = p.row_type === 'break';
      const tr = h('tr', {}, [h('td', { class: 'plabel' + (isBreak ? ' break' : '') }, [
        h('div.pl-name', {}, p.label),
        (p.start_time || p.end_time) ? h('div.pl-time', {}, `${p.start_time ? fmtTime(p.start_time) : ''}${p.end_time ? '–' + fmtTime(p.end_time) : ''}`) : null,
      ])]);

      columns.forEach((col, ci) => {
        if (occupied.has(ri + ',' + ci)) return;
        const d = dateForColumn(col.key);
        const block = cellMap[p.id + ':' + col.key];
        let cs = 1, rs = 1;
        if (block) {
          cs = Math.max(1, Math.min(block.col_span || 1, columns.length - ci));
          rs = Math.max(1, Math.min(block.row_span || 1, periods.length - ri));
        }
        // Everything pinned to any (period, day) this merged block covers.
        const covered = [];
        for (let dr = 0; dr < rs; dr++) for (let dc = 0; dc < cs; dc++) {
          if (dr || dc) occupied.add((ri + dr) + ',' + (ci + dc));
          covered.push(columns[ci + dc].key + ':' + periods[ri + dr].id);
        }
        const cellTopics = covered.flatMap(k => topicsByCell[k] || []);
        const cellLessons = covered.flatMap(k => lessonsByCell[k] || []);
        const blockCourse = block?.course_id ? courses[block.course_id] : null;
        const bg = block?.color || p.color || '';

        const td = h('td', {
          class: 'week-cell' + (d === today ? ' today' : '') + (d && noSchool.has(d) ? ' noschool' : ''),
          colSpan: cs > 1 ? cs : null, rowSpan: rs > 1 ? rs : null,
          style: bg ? `background:${bg}` : '',
          ondragover: (e) => { if (dragging) { e.preventDefault(); td.classList.add('dragover'); } },
          ondragleave: () => td.classList.remove('dragover'),
          ondrop: (e) => { e.preventDefault(); td.classList.remove('dragover'); dropTopic(p, col, d); },
        }, [
          block && (block.title || block.note)
            ? h('div', { class: 'wc-block' + (block.override ? ' override' : ''), title: block.override ? 'Changed for this week' : '' }, [
                block.title ? h('div.wcb-title', {}, block.title) : null,
                block.note ? h('div.wcb-note', {}, block.note) : null,
                blockCourse && !block.title ? h('div.wcb-note', {}, blockCourse.name) : null,
              ])
            : null,
          h('div.wc-body', {}, [
            ...cellTopics.map(t => topicCard(t, d)),
            ...cellLessons.map(l => lessonCard(l)),
            h('button.wc-add', { title: 'Add a topic or lesson', 'aria-label': `Add to ${p.label} ${col.label}`,
              onclick: (e) => { e.stopPropagation(); cellMenu(e.currentTarget, p, col, d, blockCourse); } }, '+ add'),
          ]),
        ]);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    root.appendChild(h('div.sched-wrap', {}, [table]));
    root.appendChild(h('div.week-legend', {}, [
      h('span.lg-block', {}, 'Schedule block'), h('span.lg-topic', {}, 'Topic (drag to move)'),
      h('span.lg-lesson', {}, 'Lesson plan'), h('span', { style: 'margin-left:auto' }, '★ = changed for this week only'),
    ]));

    // Lessons dated this week but not pinned to a period.
    if (looseLessons.length) {
      root.appendChild(h('div.card', { style: 'margin-top:16px' }, [
        h('p.eyebrow', {}, 'Lessons this week without a period'),
        h('ul.list', {}, looseLessons.map(l => h('li', { style: 'cursor:pointer', onclick: () => location.hash = `#/lessons?id=${l.id}` }, [
          h('div.grow', {}, [h('div', { style: 'font-weight:600' }, l.title),
            h('div.where', {}, fmtDate(l.date, { weekday: 'short', month: 'short', day: 'numeric' }))]),
          h('span.muted', { style: 'font-size:12px' }, 'Open and set a period to place it'),
        ]))),
      ]));
    }
  }

  // ---- Cards -----------------------------------------------------------------
  function topicCard(t, date) {
    const courses = courseById();
    const c = t.course_id ? courses[t.course_id] : null;
    const color = t.color || c?.color || 'var(--teal)';
    const done = t.status === 'done';
    const check = h('input.wt-check', { type: 'checkbox', checked: done, title: done ? 'Mark not done' : 'Mark done',
      onclick: (e) => e.stopPropagation(),
      onchange: async () => { await api.put('/week-topics/' + t.id, { status: check.checked ? 'done' : 'planned' }); load(); } });
    const card = h('div', { class: 'wt' + (done ? ' done' : ''), draggable: true, style: `border-left-color:${color}`,
      ondragstart: (e) => { dragging = t; card.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(t.id)); },
      ondragend: () => { dragging = null; card.classList.remove('dragging'); },
    }, [
      check,
      h('div.wt-main', { onclick: () => topicForm(t, date) }, [
        h('div.wt-title', {}, t.title),
        h('div.wt-sub', {}, [
          c ? h('span', {}, c.name) : null,
          t.lesson_id && t.lesson_title
            ? h('span.lnk', { title: 'Open lesson plan', onclick: (e) => { e.stopPropagation(); location.hash = `#/lessons?id=${t.lesson_id}`; } },
                ['▸ ', t.lesson_title, t.lesson_status === 'completed' ? ' ✓' : ''])
            : h('span.lnk', { title: 'Attach a lesson plan', onclick: (e) => { e.stopPropagation(); linkLesson(t, date); } }, '+ lesson'),
          t.curriculum_activity_id && t.activity_title ? h('span.cur', { title: 'Curriculum: ' + (t.activity_topic_title || '') }, '◆ ' + t.activity_title) : null,
        ]),
      ]),
    ]);
    return card;
  }
  function lessonCard(l) {
    const c = courseById()[l.course_id];
    return h('div.wl', { style: c ? `border-left:3px solid ${c.color}` : '', onclick: () => location.hash = `#/lessons?id=${l.id}` }, [
      h('div.wl-kind', {}, 'LESSON'),
      h('div.wl-title', {}, [l.title, l.status === 'completed' ? h('span.tag-done', { style: 'margin-left:6px' }, '✓') : null]),
      c ? h('div.wl-course', {}, c.name) : null,
    ]);
  }

  // ---- Drag & drop -----------------------------------------------------------
  let dragging = null;
  async function dropTopic(period, col, date) {
    if (!dragging) return;
    const t = dragging; dragging = null;
    if (t.day === col.key && t.period_id === period.id) return;
    try {
      await api.post(`/week-topics/${t.id}/move`, { day: col.key, period_id: period.id, lesson_date: date || undefined });
      load();
    } catch (e) { toast(e.message, 'error'); }
  }

  // ---- "+" popover -----------------------------------------------------------
  function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; } }
  function cellMenu(anchor, period, col, date, blockCourse) {
    closeMenu();
    const menu = h('div.wc-menu', { onclick: (e) => e.stopPropagation() }, [
      h('div.wcm-hint', {}, `${period.label} · ${col.label}${date ? ' ' + fmtDate(date, { month: 'short', day: 'numeric' }) : ''}`),
      h('button', { onclick: () => { closeMenu(); topicForm(null, date, { period, col, blockCourse }); } }, 'Add topic'),
      date ? h('button', { onclick: async () => {
        closeMenu();
        const l = await api.post('/lessons', { title: 'Untitled lesson', date, period_id: period.id, course_id: blockCourse?.id || null });
        location.hash = `#/lessons?id=${l.id}`;
      } }, 'New lesson plan here') : null,
      date ? h('button', { onclick: () => { closeMenu(); placeExistingLesson(period, date); } }, 'Place an existing lesson') : null,
    ]);
    // Anchor inside the cell so it scrolls with the grid.
    const td = anchor.closest('td');
    menu.style.left = '6px';
    menu.style.top = (anchor.offsetTop + anchor.offsetHeight + 2) + 'px';
    td.appendChild(menu);
    openMenu = menu;
    setTimeout(() => document.addEventListener('click', closeMenu, { once: true }), 0);
  }

  // ---- Topic editor ----------------------------------------------------------
  function topicForm(t, date, ctx = {}) {
    const courses = data.courses;
    const period = ctx.period || data.periods.find(p => p.id === t?.period_id);
    const isNew = !t;
    const title = h('input.input', { value: t?.title || '', placeholder: 'e.g. Intro to loops', maxlength: 200 });
    const notes = h('textarea', { value: t?.notes || '', placeholder: 'Materials, reminders, what to cover…', style: 'min-height:60px' });
    const defaultCourse = t?.course_id ?? ctx.blockCourse?.id ?? '';
    const courseSel = h('select.input', { onchange: loadActivities }, [h('option', { value: '' }, '— No course —'),
      ...courses.map(c => h('option', { value: c.id, selected: String(c.id) === String(defaultCourse) }, c.name))]);
    const swatches = swatchRow(t?.color || '');

    // Curriculum activity link
    let activityId = t?.curriculum_activity_id || null;
    const actSel = h('select.input', {}, [h('option', { value: '' }, 'Loading…')]);
    async function loadActivities() {
      const cid = Number(courseSel.value) || null;
      let acts = [];
      try { acts = await api.get('/curriculum-activities' + (cid ? '?course_id=' + cid : '')); } catch { acts = []; }
      actSel.innerHTML = '';
      actSel.appendChild(h('option', { value: '' }, acts.length ? '— Not linked to curriculum —' : '— No curriculum activities' + (cid ? ' for this course' : '') + ' —'));
      let lastGroup = null, group = null;
      for (const a of acts) {
        const g = a.curriculum_title + (a.topic_title ? ' › ' + a.topic_title : '');
        if (g !== lastGroup) { group = h('optgroup', { label: g }); actSel.appendChild(group); lastGroup = g; }
        group.appendChild(h('option', { value: a.id, selected: a.id === activityId },
          (a.subtopic_title ? a.subtopic_title + ' › ' : '') + a.title + (a.status === 'taught' ? ' ✓' : '') + (a.due_week ? ` (wk ${a.due_week})` : '')));
      }
      actSel.disabled = !acts.length;
    }
    loadActivities();
    // Picking an activity with an empty title fills the title in.
    actSel.addEventListener('change', () => {
      const opt = actSel.selectedOptions[0];
      if (opt && opt.value && !title.value.trim()) title.value = opt.textContent.replace(/ ✓| \(wk \d+\)/g, '').split(' › ').pop();
    });

    const body = h('div', {}, [
      h('div.field', {}, [h('label', {}, `Topic · ${period?.label || ''}${date ? ' · ' + fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' }) : ''}`), title]),
      h('div.row', {}, [
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Course'), courseSel]),
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Color'), swatches]),
      ]),
      h('div.field', {}, [h('label', {}, 'Notes'), notes]),
      h('div.field', {}, [h('label', {}, ['Curriculum activity ', h('span.muted', { style: 'font-weight:400;font-size:12px' }, 'optional — ties this topic to your curriculum plan')]), actSel]),
      !isNew ? h('div.field', {}, [
        h('label', {}, 'Lesson plan'),
        t.lesson_id && t.lesson_title
          ? h('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, [
              h('span', { style: 'font-weight:600' }, t.lesson_title),
              h('button.btn.sm', { onclick: () => { ov.remove(); location.hash = `#/lessons?id=${t.lesson_id}`; } }, 'Open'),
              h('button.btn.sm', { onclick: async () => { await api.put('/week-topics/' + t.id, { lesson_id: null }); ov.remove(); load(); toast('Lesson unlinked (not deleted)'); } }, 'Unlink'),
            ])
          : h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
              h('button.btn.sm', { onclick: () => { ov.remove(); linkLesson(t, date); } }, 'Link existing lesson'),
              h('button.btn.sm.primary', { onclick: () => { ov.remove(); createLessonFromTopic(t, date); } }, 'Create lesson from this topic'),
            ]),
      ]) : h('p.muted', { style: 'font-size:12.5px;margin:4px 0 0' }, 'Save first, then you can attach or create a lesson plan from the topic card.'),
    ]);

    const foot = h('div.modal-foot', {}, [
      !isNew ? h('button.btn.danger', { style: 'margin-right:auto', onclick: async () => {
        const res = await api.del('/week-topics/' + t.id); ov.remove(); load();
        undoToast(`Deleted "${t.title}"`, res.undo_id, load);
      } }, 'Delete') : null,
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const payload = {
          title: title.value.trim(), notes: notes.value.trim() || null, color: swatches.dataset.value || null,
          course_id: Number(courseSel.value) || null, curriculum_activity_id: Number(actSel.value) || null,
        };
        if (!payload.title) return toast('Enter a topic', 'error');
        try {
          if (isNew) await api.post('/week-topics', { ...payload, week: weekStart, day: ctx.col.key, period_id: ctx.period.id });
          else await api.put('/week-topics/' + t.id, payload);
          ov.remove(); load();
        } catch (e) { toast(e.message, 'error'); }
      } }, isNew ? 'Add topic' : 'Save'),
    ]);
    const ov = modal(isNew ? 'Add topic' : 'Edit topic', body, foot);
    title.addEventListener('keydown', (e) => { if (e.key === 'Enter') foot.lastChild.click(); });
  }

  // ---- Lesson linking --------------------------------------------------------
  async function createLessonFromTopic(t, date) {
    try {
      const res = await api.post(`/week-topics/${t.id}/create-lesson`, { date });
      toast('Lesson created from topic');
      location.hash = `#/lessons?id=${res.lesson.id}`;
    } catch (e) { toast(e.message, 'error'); }
  }

  // Modal: choose a lesson for a topic. Suggests same-day lessons first, then
  // the rest of this week, then anything via search.
  function linkLesson(t, date) {
    const courses = courseById();
    let selected = null;
    const list = h('div.picklist', {});
    const search = h('input.input', { placeholder: 'Search all lessons…', style: 'margin-bottom:8px' });
    function row(l, subExtra) {
      const c = courses[l.course_id];
      const el = h('div.pk', { onclick: () => { selected = l; list.querySelectorAll('.pk').forEach(x => x.classList.toggle('sel', x === el)); } }, [
        h('div', { style: 'font-weight:600' }, l.title),
        h('div.pk-sub', {}, [l.date ? fmtDate(l.date, { weekday: 'short', month: 'short', day: 'numeric' }) : 'No date', c ? ' · ' + c.name : '', subExtra ? ' · ' + subExtra : '']),
      ]);
      return el;
    }
    function showDefault() {
      list.innerHTML = '';
      const sameDay = data.lessons.filter(l => l.date === date);
      const rest = data.lessons.filter(l => l.date !== date);
      if (sameDay.length) { list.appendChild(h('div.pk-group', {}, 'Same day')); sameDay.forEach(l => list.appendChild(row(l))); }
      if (rest.length) { list.appendChild(h('div.pk-group', {}, 'This week')); rest.forEach(l => list.appendChild(row(l))); }
      if (!sameDay.length && !rest.length) list.appendChild(h('div.pk', { style: 'cursor:default;color:var(--muted)' }, 'No lessons this week yet — search above, or create one from the topic.'));
    }
    const runSearch = debounce(async (q) => {
      if (!q.trim()) return showDefault();
      const hits = await api.get('/lessons/search?q=' + encodeURIComponent(q.trim()));
      list.innerHTML = '';
      if (!hits.length) list.appendChild(h('div.pk', { style: 'cursor:default;color:var(--muted)' }, 'No lessons match.'));
      hits.forEach(l => list.appendChild(row(l)));
    }, 300);
    search.addEventListener('input', (e) => runSearch(e.target.value));
    showDefault();

    const moveNote = h('label', { style: 'display:flex;gap:8px;align-items:center;font-size:13px;margin-top:10px' }, [
      h('input', { type: 'checkbox', checked: true, id: 'll-move' }),
      'Move the lesson to this day and period',
    ]);
    const body = h('div', {}, [search, list, date ? moveNote : null]);
    const foot = h('div.modal-foot', {}, [
      h('button.btn', { style: 'margin-right:auto', onclick: () => { ov.remove(); createLessonFromTopic(t, date); } }, 'Create new instead'),
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        if (!selected) return toast('Pick a lesson', 'error');
        try {
          await api.put('/week-topics/' + t.id, { lesson_id: selected.id });
          if (date && moveNote.querySelector('input').checked) await api.put('/lessons/' + selected.id, { date, period_id: t.period_id });
          ov.remove(); load(); toast('Lesson linked');
        } catch (e) { toast(e.message, 'error'); }
      } }, 'Link lesson'),
    ]);
    const ov = modal(`Link a lesson to "${t.title}"`, body, foot);
  }

  // "Place an existing lesson" — no topic involved; just sets date + period.
  function placeExistingLesson(period, date) {
    const courses = courseById();
    let selected = null;
    const list = h('div.picklist', {});
    const search = h('input.input', { placeholder: 'Search lessons by title, objective, content…', style: 'margin-bottom:8px' });
    const row = (l) => {
      const c = courses[l.course_id];
      const el = h('div.pk', { onclick: () => { selected = l; list.querySelectorAll('.pk').forEach(x => x.classList.toggle('sel', x === el)); } }, [
        h('div', { style: 'font-weight:600' }, l.title),
        h('div.pk-sub', {}, [l.date ? fmtDate(l.date, { month: 'short', day: 'numeric', year: 'numeric' }) : 'No date', c ? ' · ' + c.name : '', l.is_substitute ? ' · SUB' : '']),
      ]);
      return el;
    };
    const runSearch = debounce(async (q) => {
      list.innerHTML = '';
      const hits = q.trim() ? await api.get('/lessons/search?q=' + encodeURIComponent(q.trim())) : (await api.get('/lessons')).slice(-40).reverse();
      if (!hits.length) list.appendChild(h('div.pk', { style: 'cursor:default;color:var(--muted)' }, 'No lessons match.'));
      hits.forEach(l => list.appendChild(row(l)));
    }, 300);
    search.addEventListener('input', (e) => runSearch(e.target.value));
    runSearch.flush('');
    const copy = h('input', { type: 'checkbox' });
    const body = h('div', {}, [search, list,
      h('label', { style: 'display:flex;gap:8px;align-items:center;font-size:13px;margin-top:10px' }, [copy, 'Duplicate it here instead of moving the original'])]);
    const foot = h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        if (!selected) return toast('Pick a lesson', 'error');
        try {
          if (copy.checked) {
            const dup = await api.post(`/lessons/${selected.id}/duplicate`, { date });
            await api.put('/lessons/' + dup.id, { period_id: period.id });
          } else await api.put('/lessons/' + selected.id, { date, period_id: period.id });
          ov.remove(); load(); toast(copy.checked ? 'Lesson copied here' : 'Lesson placed');
        } catch (e) { toast(e.message, 'error'); }
      } }, 'Place lesson'),
    ]);
    const ov = modal(`Place a lesson · ${period.label} · ${fmtDate(date, { weekday: 'short', month: 'short', day: 'numeric' })}`, body, foot);
  }

  // ---- Event editor (same fields as the Calendar view) -----------------------
  function eventForm(ev, dayIso) {
    const courses = data.courses;
    const title = h('input.input', { value: ev?.title || '', placeholder: 'Event title' });
    const type = h('select.input', {}, EVENT_TYPES.map(t => h('option', { value: t, selected: ev?.type === t }, labelType(t))));
    const cal = h('select.input', {}, ['personal', 'school', 'teaching'].map(c => h('option', { value: c, selected: ev?.calendar === c }, c[0].toUpperCase() + c.slice(1))));
    const date = h('input.input', { type: 'date', value: ev?.date || dayIso });
    const start = h('input.input', { type: 'time', value: ev?.start_time || '' });
    const end = h('input.input', { type: 'time', value: ev?.end_time || '' });
    const courseSel = h('select.input', {}, [h('option', { value: '' }, '— No course —'), ...courses.map(c => h('option', { value: c.id, selected: ev?.course_id === c.id }, c.name))]);
    const notes = h('textarea', { value: ev?.notes || '' });
    const body = h('div', {}, [
      h('div.field', {}, [h('label', {}, 'Title'), title]),
      h('div.row', {}, [
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Type'), type]),
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Calendar'), cal]),
      ]),
      h('div.row', {}, [
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Date'), date]),
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Start'), start]),
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'End'), end]),
      ]),
      h('div.field', {}, [h('label', {}, 'Course'), courseSel]),
      h('div.field', {}, [h('label', {}, 'Notes'), notes]),
      ev?.google_id ? h('div.banner.warn', {}, 'Imported from Google Classroom — edits here won’t sync back.') : null,
    ]);
    const foot = h('div.modal-foot', {}, [
      ev ? h('button.btn.danger', { style: 'margin-right:auto', onclick: async () => { const res = await api.del('/events/' + ev.id); ov.remove(); load(); undoToast(`Deleted "${ev.title}"`, res.undo_id, load); } }, 'Delete') : null,
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const payload = { title: title.value.trim(), type: type.value, calendar: cal.value, date: date.value, start_time: start.value || null, end_time: end.value || null, course_id: Number(courseSel.value) || null, notes: notes.value || null };
        if (!payload.title) return toast('Enter a title', 'error');
        if (ev) await api.put('/events/' + ev.id, payload); else await api.post('/events', payload);
        ov.remove(); load(); toast('Saved');
      } }, 'Save'),
    ]);
    const ov = modal(ev ? 'Edit event' : 'New event', body, foot);
  }

  // ---- shared -------------------------------------------------------------
  function swatchRow(current) {
    const wrap = h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;padding-top:4px' });
    wrap.dataset.value = current || '';
    FILLS.forEach(([name, hex]) => {
      const b = h('button', { type: 'button', title: name || 'Use course color',
        style: `width:24px;height:24px;border-radius:6px;cursor:pointer;border:2px solid ${current === hex ? '#18202B' : 'transparent'};background:${hex || '#fff'};${hex ? '' : 'box-shadow:inset 0 0 0 1px #E7E2D8'}` });
      if (!hex) b.textContent = '∅';
      b.onclick = () => { wrap.querySelectorAll('button').forEach(x => x.style.borderColor = 'transparent'); b.style.borderColor = '#18202B'; wrap.dataset.value = hex; };
      wrap.appendChild(b);
    });
    return wrap;
  }

  await load();
}
