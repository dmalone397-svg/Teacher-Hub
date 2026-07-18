// views/week.js — a week-at-a-glance lesson grid (periods × days).
// Lessons are placed by their date + period. Click an empty slot to plan one.
import { api } from '../api.js';
import { h, todayISO, fmtDate, mondayOf, addDays } from '../util.js';

const WEEK_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const KEY_TO_DOW = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 0 };

export default async function mount(root, { setTopbar, params }) {
  let weekStart = mondayOf(params.date || todayISO());

  async function load() {
    const from = weekStart;
    const to = addDays(weekStart, 6);
    const [sched, courses, lessons] = await Promise.all([
      api.get('/schedule'),
      api.get('/courses'),
      api.get(`/lessons?from=${from}&to=${to}`),
    ]);
    render(sched, courses, lessons);
  }

  // Map each visible column to a real calendar date this week.
  function dateForColumn(colKey) {
    const dow = KEY_TO_DOW[colKey];
    if (dow === undefined) return null; // custom (A/B) columns can't map to a date
    const idx = WEEK_ORDER.indexOf(colKey); // mon=0…sun=6 offset from Monday
    return addDays(weekStart, idx);
  }

  function render(sched, courses, lessons) {
    const { columns, periods } = sched;
    const courseById = Object.fromEntries(courses.map(c => [c.id, c]));

    const nav = h('div', { style: 'display:flex;gap:8px;align-items:center' }, [
      h('button.iconbtn', { onclick: () => { weekStart = addDays(weekStart, -7); load(); }, 'aria-label': 'Previous week', html: '&#8592;' }),
      h('button.btn.sm', { onclick: () => { weekStart = mondayOf(todayISO()); load(); } }, 'This week' ),
      h('button.iconbtn', { onclick: () => { weekStart = addDays(weekStart, 7); load(); }, 'aria-label': 'Next week', html: '&#8594;' }),
      h('button.btn.sm', { onclick: () => location.hash = `#/schedule?week=${weekStart}` }, 'Edit this week' ),
    ]);
    setTopbar('Week planner', `Week of ${fmtDate(weekStart, { month: 'long', day: 'numeric' })}`, nav);
    root.innerHTML = '';

    // Index lessons by date+period so we can drop them into the grid.
    const byDatePeriod = {};
    const byDateNoPeriod = {};
    for (const l of lessons) {
      if (l.period_id) (byDatePeriod[l.date + ':' + l.period_id] ||= []).push(l);
      else (byDateNoPeriod[l.date] ||= []).push(l);
    }

    const table = h('table.week-grid', {});
    const headRow = h('tr', {}, [h('th.corner', {}, 'Period')]);
    columns.forEach(col => {
      const d = dateForColumn(col.key);
      headRow.appendChild(h('th.dayhead', {}, [
        h('div', {}, col.label),
        d ? h('div.dh-date', {}, fmtDate(d, { month: 'short', day: 'numeric' })) : null,
      ]));
    });
    table.appendChild(h('thead', {}, headRow));

    const tbody = h('tbody', {});
    for (const p of periods) {
      if (p.row_type === 'break') continue; // skip lunch/breaks in the planner
      const tr = h('tr', {}, [h('td.plabel', {}, [
        h('div.pl-name', {}, p.label),
        p.start_time ? h('div.pl-time', {}, p.start_time) : null,
      ])]);
      columns.forEach(col => {
        const d = dateForColumn(col.key);
        const here = d ? (byDatePeriod[d + ':' + p.id] || []) : [];
        const td = h('td.week-cell', {
          onclick: (e) => { if (e.target.closest('.wl')) return; if (d) location.hash = `#/lessons?new=1&date=${d}`; },
        }, here.length
          ? here.map(l => {
              const c = courseById[l.course_id];
              return h('div.wl', {
                style: c ? `border-left:3px solid ${c.color}` : '',
                onclick: () => location.hash = `#/lessons?id=${l.id}`,
              }, [
                h('div.wl-title', {}, l.title),
                c ? h('div.wl-course', {}, c.name) : null,
                l.status === 'completed' ? h('span.tag-done', {}, '✓') : null,
              ]);
            })
          : [h('span.sc-add', {}, '+')]);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    root.appendChild(h('div.sched-wrap', {}, [table]));

    // Lessons dated this week but not pinned to a period.
    const loose = Object.entries(byDateNoPeriod).flatMap(([date, ls]) => ls.map(l => ({ ...l, date })));
    if (loose.length) {
      root.appendChild(h('div.card', { style: 'margin-top:16px' }, [
        h('p.eyebrow', {}, 'Lessons this week without a period'),
        h('ul.list', {}, loose.map(l => h('li', { style: 'cursor:pointer', onclick: () => location.hash = `#/lessons?id=${l.id}` }, [
          h('div.grow', {}, [h('div', { style: 'font-weight:600' }, l.title),
            h('div.where', {}, fmtDate(l.date, { weekday: 'short', month: 'short', day: 'numeric' }))]),
          h('span.muted', { style: 'font-size:12px' }, 'Assign a period to place it'),
        ]))),
      ]));
    }
  }

  await load();
}
