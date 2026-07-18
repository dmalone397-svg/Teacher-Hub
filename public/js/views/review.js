// views/review.js — end-of-day review: mark lessons done + jot reflections in one place.
import { api } from '../api.js';
import { h, todayISO, fmtDate, toast, debounce, addDays } from '../util.js';

export default async function mount(root, { setTopbar, params }) {
  let date = params.date || todayISO();

  async function load() {
    const lessons = await api.get('/lessons?date=' + date);
    render(lessons);
  }

  function render(lessons) {
    const nav = h('div', { style: 'display:flex;gap:8px;align-items:center' }, [
      h('button.iconbtn', { onclick: () => { date = addDays(date, -1); load(); }, 'aria-label': 'Previous day', html: '&#8592;' }),
      h('button.btn.sm', { onclick: () => { date = todayISO(); load(); } }, 'Today'),
      h('button.iconbtn', { onclick: () => { date = addDays(date, 1); load(); }, 'aria-label': 'Next day', html: '&#8594;' }),
    ]);
    setTopbar('End-of-day review', fmtDate(date), nav);
    root.innerHTML = '';

    if (!lessons.length) {
      root.appendChild(h('div.card', {}, [h('div.empty', {}, 'No lessons taught on this day. Nothing to review.')]));
      return;
    }

    const doneCount = lessons.filter(l => l.status === 'completed').length;
    root.appendChild(h('div.review-summary', {}, `${doneCount} of ${lessons.length} marked complete`));

    for (const l of lessons) {
      const reflection = h('textarea', { value: l.reflection || '', placeholder: 'How did it go? What would you change?', style: 'min-height:70px' });
      const saveReflection = debounce(async () => {
        await api.put('/lessons/' + l.id, { reflection: reflection.value || null });
        note.textContent = 'Saved ✓';
        setTimeout(() => { note.textContent = ''; }, 1500);
      }, 800);
      reflection.addEventListener('input', () => { note.textContent = 'Saving…'; saveReflection(); });
      const note = h('span.save-status', {}, '');

      const doneToggle = h('button', {
        class: 'btn sm' + (l.status === 'completed' ? ' primary' : ''),
        onclick: async () => {
          const next = l.status === 'completed' ? 'planned' : 'completed';
          await api.put('/lessons/' + l.id, { status: next });
          l.status = next; load();
        },
      }, l.status === 'completed' ? '✓ Completed' : 'Mark complete');

      root.appendChild(h('div.card.review-card', {}, [
        h('div.review-head', {}, [
          h('div', {}, [
            h('h3', { style: 'margin:0' }, l.title),
            l.objectives ? h('div.muted', { style: 'font-size:13px' }, l.objectives.slice(0, 120)) : null,
          ]),
          doneToggle,
        ]),
        h('div.field', { style: 'margin:10px 0 0' }, [
          h('label', {}, ['Reflection ', note]),
          reflection,
        ]),
        h('button.btn.sm.ghost', { onclick: () => location.hash = `#/lessons?id=${l.id}` }, 'Open full plan →'),
      ]));
    }
  }

  await load();
}
