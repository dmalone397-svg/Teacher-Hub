// views/dashboard.js
import { api } from '../api.js';
import { h, todayISO, addDays, fmtDate, fmtTime, labelType } from '../util.js';

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export default async function mount(root, { setTopbar, params }) {
  let date = params.date || todayISO();
  let dayOverride = params.day || null; // for custom (A/B/rotation) columns

  async function load() {
    const isToday = date === todayISO();
    let url = '/dashboard?date=' + date;
    // Send the client's clock so "current class" is right even when the
    // server runs in another timezone (e.g. UTC on Render).
    if (isToday) url += '&now=' + new Date().toTimeString().slice(0, 5);
    if (dayOverride) url += '&day=' + encodeURIComponent(dayOverride);
    const d = await api.get(url);
    render(d);
  }

  function render(d) {
    const isToday = date === todayISO();
    const nav = h('div', { style: 'display:flex;gap:8px;align-items:center' }, [
      h('button.iconbtn', { onclick: () => { date = addDays(date, -1); load(); }, 'aria-label': 'Previous day', html: '&#8592;' }),
      h('button.btn.sm', { onclick: () => { date = todayISO(); load(); } }, 'Today'),
      h('button.iconbtn', { onclick: () => { date = addDays(date, 1); load(); }, 'aria-label': 'Next day', html: '&#8594;' }),
      h('button.btn.sm', { onclick: () => location.hash = `#/print?date=${date}` + (dayOverride ? `&day=${dayOverride}` : '') }, 'Print day'),
      h('button.btn.sm', { onclick: () => location.hash = `#/review?date=${date}` }, 'Review'),
    ]);
    setTopbar(isToday ? 'Good day to teach' : fmtDate(date, { weekday: 'long' }),
      fmtDate(date), nav);

    root.innerHTML = '';

    // If the schedule uses custom columns (A/B days, rotations), the weekday
    // can't be inferred from the calendar — offer a picker.
    const colKeys = (d.columns || []).map(c => c.key);
    const usesCustomDays = colKeys.some(k => !WEEKDAY_KEYS.includes(k));
    if (usesCustomDays) {
      const sel = h('select.input', { style: 'width:auto', onchange: (e) => { dayOverride = e.target.value; load(); } },
        d.columns.map(c => h('option', { value: c.key, selected: c.key === d.dayKey }, c.label)));
      root.appendChild(h('div.toolbar', {}, [
        h('span.muted', { style: 'font-size:13px' }, 'Schedule day:'), sel,
      ]));
    }

    // Now / next
    const now = d.current
      ? h('div', {}, [
          h('div.ncl', {}, d.current.name),
          h('div.meta', {}, [`${fmtTime(d.current.start_time)}–${fmtTime(d.current.end_time)}`, d.current.room ? ` · ${d.current.room}` : ''].join('')),
        ])
      : h('div.none', {}, isToday ? 'No class in session right now.' : 'Not today.');
    const nowCard = h('div.card.now-card', {}, [
      h('p.eyebrow', {}, isToday ? 'In session' : 'Schedule'),
      now,
      d.next ? h('div.next', {}, `Next: ${d.next.name} at ${fmtTime(d.next.start_time)}`) : null,
    ]);

    // Today's schedule timeline
    const schedule = h('div.card', {}, [
      h('p.eyebrow', {}, "Today's schedule"),
      d.classes.length
        ? h('ul.tl', {}, d.classes.map(c =>
            h('li', {}, [
              h('div.swatch', { style: `background:${c.course_color || '#0E7C7B'}` }),
              h('div.time', {}, c.start_time ? `${fmtTime(c.start_time)}` : (c.period_label || '—')),
              h('div', {}, [
                h('div.what', {}, c.name),
                h('div.where', {}, [c.room, c.end_time ? `ends ${fmtTime(c.end_time)}` : ''].filter(Boolean).join(' · ')),
              ]),
            ])))
        : h('div.empty', {}, 'No classes scheduled. Add blocks under Schedule.'),
    ]);

    // Today's lessons
    const lessons = h('div.card', {}, [
      h('p.eyebrow', {}, "Today's lessons"),
      d.lessons.length
        ? h('ul.list', {}, d.lessons.map(l =>
            h('li', { style: 'cursor:pointer', onclick: () => location.hash = `#/lessons?id=${l.id}` }, [
              h('div.grow', {}, [
                h('div', { style: 'font-weight:600' }, l.title),
                h('div.where', {}, l.course_name || ''),
              ]),
              l.status === 'completed' ? h('span.tag-done', {}, 'Done') : h('span.pill.lesson', {}, 'Planned'),
            ])))
        : h('div.empty', {}, 'No lessons planned for this day.'),
      h('div', { style: 'margin-top:12px' }, [
        h('button.btn.sm', { onclick: () => location.hash = `#/lessons?new=1&date=${date}` }, '+ Plan a lesson'),
      ]),
    ]);

    // Tasks — due dates shown; overdue in red.
    const today = todayISO();
    const taskInput = h('input.input', { placeholder: 'Add a task…', style: 'margin-bottom:10px',
      onkeydown: async (e) => { if (e.key === 'Enter' && e.target.value.trim()) { await api.post('/tasks', { title: e.target.value.trim() }); e.target.value=''; load(); } } });
    const tasks = h('div.card', {}, [
      h('p.eyebrow', {}, 'Tasks'),
      taskInput,
      d.tasks.length
        ? h('ul.list', {}, d.tasks.map(t => {
            const overdue = t.due_date && t.due_date < today;
            return h('li', {}, [
              h('div.chk', { onclick: async () => { await api.put('/tasks/' + t.id, { done: 1 }); load(); } }),
              h('div.grow', {}, [
                h('div', {}, t.title),
                t.due_date ? h('div', { class: 'where' + (overdue ? ' overdue' : '') },
                  (overdue ? 'Overdue · ' : 'Due ') + fmtDate(t.due_date, { month: 'short', day: 'numeric' })) : null,
              ]),
              h('button.iconbtn', { onclick: async () => { await api.del('/tasks/' + t.id); load(); }, html: '&times;' }),
            ]);
          }))
        : h('div.empty', {}, 'Nothing on the list. Nice.'),
    ]);

    // Upcoming events
    const upcoming = h('div.card', {}, [
      h('p.eyebrow', {}, 'Upcoming'),
      d.upcoming.length
        ? h('ul.list', {}, d.upcoming.map(e =>
            h('li', {}, [
              h('span', { class: 'pill ' + e.type }, labelType(e.type)),
              h('div.grow', {}, [
                h('div', { style: 'font-weight:600' }, e.title),
                h('div.where', {}, [fmtDate(e.date, { month: 'short', day: 'numeric' }), e.course_name].filter(Boolean).join(' · ')),
              ]),
            ])))
        : h('div.empty', {}, 'No upcoming events.'),
    ]);

    // Teaching progress
    const progress = h('div.card', {}, [
      h('p.eyebrow', {}, 'Teaching progress'),
      d.courses.length
        ? h('div', {}, d.courses.map(c =>
            h('div.prog', {}, [
              h('div.pt', {}, [h('b', {}, c.name), h('span.muted', {}, c.progress + '%')]),
              h('div.bar', {}, [h('span', { style: `width:${c.progress}%;background:${c.color || '#0E7C7B'}` })]),
            ])))
        : h('div.empty', {}, 'Add courses to track pacing.'),
    ]);

    root.appendChild(h('div.grid.dash-grid', {}, [
      h('div.grid', { style: 'gap:18px' }, [nowCard, schedule, lessons]),
      h('div.grid', { style: 'gap:18px' }, [tasks, upcoming, progress]),
    ]));
  }

  await load();
}
