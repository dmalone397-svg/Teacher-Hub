// views/calendar.js — month calendar of lessons + events.
import { api } from '../api.js';
import { h, todayISO, fmtDate, fmtTime, modal, toast, undoToast, EVENT_TYPES, labelType } from '../util.js';

export default async function mount(root, { setTopbar }) {
  const now = new Date();
  let year = now.getFullYear(), month = now.getMonth(); // 0-based
  let courses = await api.get('/courses');

  function iso(y, m, d) { return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }

  async function load() {
    const first = iso(year, month, 1);
    const last = iso(year, month, new Date(year, month + 1, 0).getDate());
    const [events, lessons] = await Promise.all([
      api.get(`/events?from=${first}&to=${last}`),
      api.get(`/lessons?from=${first}&to=${last}`),
    ]);
    const byDay = {};
    const push = (d, item) => { (byDay[d] ||= []).push(item); };
    for (const e of events) if (e.date) push(e.date, { kind: 'event', type: e.type, title: e.title, ref: e });
    for (const l of lessons) if (l.date)
      push(l.date, { kind: 'lesson', type: 'lesson', title: l.title, ref: l });
    render(byDay);
  }

  function render(byDay) {
    const nav = h('div', { style: 'display:flex;gap:8px;align-items:center' }, [
      h('button.iconbtn', { onclick: () => step(-1), 'aria-label': 'Previous month', html: '&#8592;' }),
      h('button.btn.sm', { onclick: () => { year = now.getFullYear(); month = now.getMonth(); load(); } }, 'This month'),
      h('button.iconbtn', { onclick: () => step(1), 'aria-label': 'Next month', html: '&#8594;' }),
    ]);
    const monthName = new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    setTopbar(monthName, 'Lessons and events', nav);
    root.innerHTML = '';

    root.appendChild(h('div.toolbar', {}, [
      h('button.btn.primary.sm', { onclick: () => eventForm(null, todayISO()) }, '+ New event'),
      h('span.spacer', {}),
      h('span.muted', { style: 'font-size:12.5px' }, 'Click any day to add or view'),
    ]));

    const grid = h('div.cal-grid', {});
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach(d => grid.appendChild(h('div.cal-dow', {}, d)));

    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevDays = new Date(year, month, 0).getDate();
    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push({ out: true, d: prevDays - firstDow + 1 + i });
    for (let d = 1; d <= daysInMonth; d++) cells.push({ d });
    while (cells.length % 7 !== 0 || cells.length < 42) cells.push({ out: true, after: true });

    let nextD = 1;
    cells.forEach(cell => {
      if (cell.out) { grid.appendChild(h('div.cal-cell.out', {}, [h('span.dn', {}, cell.after ? nextD++ : cell.d)])); return; }
      const dayIso = iso(year, month, cell.d);
      const isToday = dayIso === todayISO();
      const items = byDay[dayIso] || [];
      grid.appendChild(h('div', {
        class: 'cal-cell' + (isToday ? ' today' : ''),
        onclick: () => dayDetail(dayIso, items),
      }, [
        h('span.dn', {}, cell.d),
        ...items.slice(0, 4).map(it => h('div', {
          class: 'cal-ev ' + it.type,
          onclick: (e) => { e.stopPropagation(); it.kind === 'lesson' ? location.hash = `#/lessons?id=${it.ref.id}` : eventForm(it.ref, dayIso); },
        }, it.title)),
        items.length > 4 ? h('div.muted', { style: 'font-size:11px;margin-top:2px' }, `+${items.length - 4} more`) : null,
      ]));
    });
    root.appendChild(grid);
  }

  function step(n) { month += n; if (month < 0) { month = 11; year--; } if (month > 11) { month = 0; year++; } load(); }

  function dayDetail(dayIso, items) {
    const body = h('div', {}, [
      items.length
        ? h('ul.list', {}, items.map(it => h('li', {}, [
            h('span', { class: 'pill ' + it.type }, labelType(it.type)),
            h('div.grow', { style: 'cursor:pointer', onclick: () => { ov.remove(); it.kind === 'lesson' ? location.hash = `#/lessons?id=${it.ref.id}` : eventForm(it.ref, dayIso); } }, [
              h('div', { style: 'font-weight:600' }, it.title),
              it.kind === 'event' && it.ref.start_time ? h('div.where', {}, fmtTime(it.ref.start_time)) : null,
            ]),
          ])))
        : h('div.empty', {}, 'Nothing scheduled.'),
      h('div.modal-foot', { style: 'margin-top:16px' }, [
        h('button.btn', { onclick: () => { ov.remove(); location.hash = `#/lessons?new=1&date=${dayIso}`; } }, 'Plan lesson'),
        h('button.btn.primary', { onclick: () => { ov.remove(); eventForm(null, dayIso); } }, 'Add event'),
      ]),
    ]);
    const ov = modal(fmtDate(dayIso), body);
  }

  function eventForm(ev, dayIso) {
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

  await load();
}
