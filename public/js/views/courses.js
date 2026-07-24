// views/courses.js — manage courses and units.
import { api } from '../api.js';
import { h, COLORS, toast, modal, undoToast } from '../util.js';

// Tiny single-field text prompt as a modal (replaces window.prompt).
function textModal(titleText, label, initial = '', actionLabel = 'Save') {
  return new Promise((resolve) => {
    const input = h('input.input', { value: initial, placeholder: label });
    const done = (v) => { ov.remove(); resolve(v); };
    const ov = modal(titleText, h('div.field', {}, [h('label', {}, label), input]),
      h('div.modal-foot', {}, [
        h('button.btn', { onclick: () => done(null) }, 'Cancel'),
        h('button.btn.primary', { onclick: () => done(input.value.trim() || null) }, actionLabel),
      ]));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(input.value.trim() || null); });
  });
}

export default async function mount(root, { setTopbar }) {
  let courses = await api.get('/courses');

  setTopbar('Courses', 'Organize your courses into units and lessons',
    h('button.btn.primary', { onclick: addCourse }, '+ New course'));

  function render() {
    root.innerHTML = '';
    if (!courses.length) { root.appendChild(h('div.empty', {}, 'No courses yet. Add your first course.')); return; }
    const grid = h('div.grid.cols-2', {});
    for (const c of courses) {
      grid.appendChild(h('div.card', {}, [
        h('div.course-head', {}, [
          h('span.dotc', { style: `background:${c.color}` }),
          h('h3', { style: 'margin:0;flex:1' }, c.name),
          h('button.iconbtn', { title: 'Edit', onclick: () => editCourse(c), html: '&#9998;' }),
          h('button.iconbtn', { title: 'Delete', onclick: () => delCourse(c), html: '&times;' }),
        ]),
        h('div.muted', { style: 'font-size:13px;margin-bottom:12px' },
          `${c.lessonCount} lesson${c.lessonCount === 1 ? '' : 's'} · ${c.progress}% taught`),
        h('div.bar', { style: 'margin-bottom:14px' }, [h('span', { style: `width:${c.progress}%;background:${c.color}` })]),
        ...(c.units.length ? c.units.map(u =>
          h('div.unit', {}, [
            h('span.un', {}, u.name),
            h('span', {}, [
              h('button.btn.sm.ghost', { onclick: () => location.hash = `#/lessons` }, 'Lessons'),
              h('button.iconbtn', { title: 'Rename', onclick: () => renameUnit(u), html: '&#9998;' }),
              h('button.iconbtn', { title: 'Delete', onclick: () => delUnit(c, u), html: '&times;' }),
            ]),
          ])) : [h('div.empty', { style: 'padding:4px 0' }, 'No units yet.')]),
        h('button.btn.sm', { style: 'margin-top:10px', onclick: () => addUnit(c) }, '+ Add unit'),
      ]));
    }
    root.appendChild(grid);
  }

  function courseForm(course) {
    const name = h('input.input', { value: course?.name || '', placeholder: 'e.g. Technology 6' });
    const swatches = h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
      COLORS.map(col => {
        const b = h('button', { type: 'button', 'data-c': col,
          style: `width:28px;height:28px;border-radius:50%;border:2px solid ${ (course?.color||COLORS[0]) === col ? '#18202B' : 'transparent'};background:${col};cursor:pointer` });
        b.onclick = () => { swatches.querySelectorAll('button').forEach(x => x.style.borderColor = 'transparent'); b.style.borderColor = '#18202B'; swatches.dataset.value = col; };
        return b;
      }));
    swatches.dataset.value = course?.color || COLORS[0];
    return { node: h('div', {}, [
      h('div.field', {}, [h('label', {}, 'Course name'), name]),
      h('div.field', {}, [h('label', {}, 'Color'), swatches]),
    ]), get: () => ({ name: name.value.trim(), color: swatches.dataset.value }) };
  }

  function addCourse() {
    const f = courseForm(null);
    const ov = modal('New course', f.node, h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const v = f.get(); if (!v.name) return toast('Enter a name', 'error');
        await api.post('/courses', v); ov.remove(); courses = await api.get('/courses'); render(); toast('Course added');
      } }, 'Create'),
    ]));
  }
  function editCourse(c) {
    const f = courseForm(c);
    const ov = modal('Edit course', f.node, h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        await api.put('/courses/' + c.id, f.get()); ov.remove(); courses = await api.get('/courses'); render(); toast('Saved');
      } }, 'Save'),
    ]));
  }
  async function delCourse(c) {
    if (!confirm(`Delete "${c.name}" and its units? Lessons are kept but unlinked.`)) return;
    const res = await api.del('/courses/' + c.id); courses = await api.get('/courses'); render();
    undoToast(`Deleted "${c.name}"`, res.undo_id, async () => { courses = await api.get('/courses'); render(); });
  }
  async function addUnit(c) {
    const name = await textModal('New unit', 'Unit name', '', 'Add'); if (!name) return;
    await api.post('/units', { course_id: c.id, name }); courses = await api.get('/courses'); render();
  }
  async function renameUnit(u) {
    const name = await textModal('Rename unit', 'Unit name', u.name); if (!name) return;
    await api.put('/units/' + u.id, { name }); courses = await api.get('/courses'); render();
  }
  async function delUnit(c, u) {
    if (!confirm(`Delete unit "${u.name}"?`)) return;
    const res = await api.del('/units/' + u.id); courses = await api.get('/courses'); render();
    if (res.undo_id) undoToast(`Deleted unit "${u.name}"`, res.undo_id, async () => { courses = await api.get('/courses'); render(); });
  }

  render();
}
