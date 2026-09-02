// public/js/views/curriculum-index.js — List curriculums for a course
import { api } from '../api.js';
import { h, modal, toast, mondayOf, todayISO } from '../util.js';

export default async function mount(root, { setTopbar, params }) {
  const courseId = params.course_id;
  root.innerHTML = '';

  // No course in the URL (or a stale one): show a course picker instead of a dead end.
  const allCourses = await api.get('/courses');
  if (!courseId || !allCourses.find(c => c.id == courseId)) {
    setTopbar('Curriculum', 'Pick a course to plan', null);
    if (!allCourses.length) {
      root.appendChild(h('div.card', {}, [h('div.empty', {}, 'No courses yet.'),
        h('button.btn.primary', { onclick: () => location.hash = '#/courses' }, 'Add a course')]));
      return;
    }
    root.appendChild(h('div', { style: 'display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))' },
      allCourses.map(c => h('div.card', { style: `cursor:pointer;border-left:4px solid ${c.color}`,
        onclick: () => location.hash = `#/curriculum?course_id=${c.id}` }, [
        h('h3', { style: 'margin:0 0 4px' }, c.name),
        h('div.muted', { style: 'font-size:13px' }, `${c.units?.length || 0} unit(s) · ${c.lessonCount || 0} lesson(s)`),
      ]))));
    return;
  }

  setTopbar('Curriculum Manager', 'Create and manage course curriculums',
    h('button.btn.sm', { onclick: () => location.hash = '#/curriculum' }, 'Switch course'));

  let course = null;
  let curriculums = [];

  async function load() {
    try {
      const courses = await api.get('/courses');
      course = courses.find(c => c.id == courseId);
      if (!course) return toast('Course not found', 'error');

      curriculums = await api.get(`/curriculum/course/${courseId}`);
      render();
    } catch (err) {
      toast('Error loading curriculums: ' + err.message, 'error');
    }
  }

  function render() {
    root.innerHTML = '';

    const header = h('div', { style: 'display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px;' }, [
      h('div', {}, [
        h('h2', { style: 'margin: 0; font-size: 20px;' }, course?.name || 'Course'),
        h('p', { style: 'margin: 8px 0 0; font-size: 14px; color: var(--text-secondary);' }, `${curriculums.length} curriculum plan(s)`),
      ]),
      h('button.btn.primary', { onclick: showNewModal }, '+ New Curriculum'),
    ]);

    const list = h('div', { style: 'display: grid; gap: 16px;' }, [
      ...curriculums.map(curr => h('div.card', { style: 'cursor: pointer;' }, [
        h('div', { style: 'display: flex; justify-content: space-between; align-items: start;' }, [
          h('div', { style: 'flex: 1; cursor: pointer;' , onclick: () => window.location.hash = `#/curriculum-builder?curriculum_id=${curr.id}` }, [
            h('h3', { style: 'margin: 0 0 8px; font-size: 16px;' }, curr.title),
            h('p', { style: 'margin: 0 0 12px; font-size: 13px; color: var(--text-secondary);' }, curr.description),
            h('div', { style: 'display: flex; gap: 16px; font-size: 13px;' }, [
              h('span', {}, `${curr.activity_count} activities`),
              h('span', {}, `${curr.progress}% complete`),
              h('span', {}, `${curr.weeks_total} weeks`),
              curr.start_date ? h('span', {}, `starts ${curr.start_date}`) : null,
            ]),
          ]),
          h('div', { style: 'display: flex; gap: 8px;' }, [
            h('button.btn.sm', { onclick: () => showWeeklyView(curr.id) }, 'This Week'),
            h('button.btn.sm', { onclick: () => showProgressView(curr.id) }, 'Progress'),
            h('button.btn.sm', { onclick: () => duplicateModal(curr) }, 'Duplicate'),
            h('button.btn.sm', { onclick: () => editModal(curr) }, 'Edit'),
            h('button.btn.sm', { style: 'color: var(--fill-danger);' , onclick: () => deleteCurriculum(curr.id, curr.title) }, 'Delete'),
          ]),
        ]),
        // Progress bar
        h('div', { style: 'margin-top: 12px; height: 4px; background: var(--fill-ghost); border-radius: 2px; overflow: hidden;' }, [
          h('div', { style: `width: ${curr.progress}%; height: 100%; background: var(--fill-brand);` }),
        ]),
      ])),
    ]);

    root.appendChild(header);
    root.appendChild(list);
  }

  function showNewModal() {
    const body = h('div', { style: 'display: flex; flex-direction: column; gap: 16px;' }, [
      h('div', {}, [
        h('label', { style: 'font-weight: 500;' }, 'Curriculum Title'),
        h('input.input', { id: 'new-title', placeholder: 'e.g., 2024-2025 Full Year' }),
      ]),
      h('div', {}, [
        h('label', { style: 'font-weight: 500;' }, 'Description (optional)'),
        h('textarea', { id: 'new-desc', placeholder: 'e.g., Complete curriculum for fall semester', style: 'min-height: 80px;' }),
      ]),
      h('div', { style: 'display: grid; grid-template-columns: 1fr 1fr; gap: 12px;' }, [
        h('div', {}, [
          h('label', { style: 'font-weight: 500;' }, 'Total Weeks'),
          h('input.input', { id: 'new-weeks', type: 'number', value: '9', min: '1' }),
        ]),
        h('div', {}, [
          h('label', { style: 'font-weight: 500;' }, 'Week 1 starts'),
          h('input.input', { id: 'new-start', type: 'date', value: mondayOf(todayISO()) }),
        ]),
      ]),
      h('p.muted', { style: 'margin:0;font-size:12.5px' }, 'Weeks count from this Monday. "This Week" and the Week Planner use it to line topics up with real dates.'),
    ]);

    const foot = h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const title = document.getElementById('new-title').value.trim();
        const desc = document.getElementById('new-desc').value.trim();
        const weeks = parseInt(document.getElementById('new-weeks').value) || 9;

        if (!title) return toast('Title required', 'error');

        try {
          const curr = await api.post('/curriculum', {
            course_id: courseId,
            title,
            description: desc,
            weeks_total: weeks,
            start_date: document.getElementById('new-start').value || null,
          });
          ov.remove();
          toast('Curriculum created!');
          window.location.hash = `#/curriculum-builder?curriculum_id=${curr.id}`;
        } catch (err) {
          toast('Error: ' + err.message, 'error');
        }
      } }, 'Create'),
    ]);

    const ov = modal('New Curriculum', body, foot);
  }

  function editModal(curr) {
    const body = h('div', { style: 'display: flex; flex-direction: column; gap: 16px;' }, [
      h('div', {}, [
        h('label', { style: 'font-weight: 500;' }, 'Title'),
        h('input.input', { id: 'edit-title', value: curr.title }),
      ]),
      h('div', {}, [
        h('label', { style: 'font-weight: 500;' }, 'Description'),
        h('textarea', { id: 'edit-desc', style: 'min-height: 80px;' }, curr.description),
      ]),
      h('div', { style: 'display: grid; grid-template-columns: 1fr 1fr; gap: 12px;' }, [
        h('div', {}, [
          h('label', { style: 'font-weight: 500;' }, 'Total Weeks'),
          h('input.input', { id: 'edit-weeks', type: 'number', value: curr.weeks_total, min: '1' }),
        ]),
        h('div', {}, [
          h('label', { style: 'font-weight: 500;' }, 'Week 1 starts'),
          h('input.input', { id: 'edit-start', type: 'date', value: curr.start_date || '' }),
        ]),
      ]),
    ]);

    const foot = h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const title = document.getElementById('edit-title').value.trim();
        const desc = document.getElementById('edit-desc').value.trim();
        const weeks = parseInt(document.getElementById('edit-weeks').value) || 9;

        if (!title) return toast('Title required', 'error');

        try {
          await api.put(`/curriculum/${curr.id}`, { title, description: desc, weeks_total: weeks, start_date: document.getElementById('edit-start').value || null });
          ov.remove();
          toast('Curriculum updated!');
          load();
        } catch (err) {
          toast('Error: ' + err.message, 'error');
        }
      } }, 'Save'),
    ]);

    const ov = modal('Edit Curriculum', body, foot);
  }

  function duplicateModal(curr) {
    const courses = [];
    api.get('/courses').then(cs => {
      courses.splice(0, courses.length, ...cs);
      renderDup();
    });

    function renderDup() {
      const body = h('div', { style: 'display: flex; flex-direction: column; gap: 16px;' }, [
        h('div', {}, [
          h('label', { style: 'font-weight: 500;' }, 'Duplicate to Course:'),
          h('select', { id: 'dup-course', style: 'width: 100%; padding: 8px; border: 0.5px solid var(--border); border-radius: var(--radius);' }, [
            h('option', { value: '' }, '-- Select course --'),
            ...courses.map(c => h('option', { value: c.id }, c.name)),
          ]),
        ]),
      ]);

      const foot = h('div.modal-foot', {}, [
        h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
        h('button.btn.primary', { onclick: async () => {
          const target = parseInt(document.getElementById('dup-course').value);
          if (!target) return toast('Select a course', 'error');

          try {
            const newCurr = await api.post(`/curriculum/${curr.id}/duplicate`, { course_id: target });
            ov.remove();
            toast('Curriculum duplicated!');
            load();
          } catch (err) {
            toast('Error: ' + err.message, 'error');
          }
        } }, 'Duplicate'),
      ]);

      ov = modal('Duplicate Curriculum', body, foot);
    }
    let ov = null;
  }

  async function deleteCurriculum(id, title) {
    if (!confirm(`Delete "${title}"? This cannot be undone.`)) return;

    try {
      await api.del(`/curriculum/${id}`);
      toast('Deleted!');
      load();
    } catch (err) {
      toast('Error: ' + err.message, 'error');
    }
  }

  function showWeeklyView(id) {
    window.location.hash = `#/curriculum-weekly?curriculum_id=${id}`;
  }

  function showProgressView(id) {
    window.location.hash = `#/curriculum-progress?curriculum_id=${id}`;
  }

  load();
}
