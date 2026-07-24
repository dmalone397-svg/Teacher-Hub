// public/js/views/curriculum-builder.js — Build and edit curriculum
import { api } from '../api.js';
import { h, modal, toast } from '../util.js';

export default async function mount(root, { setTopbar, params }) {
  const currId = params.curriculum_id;
  if (!currId) return setTopbar('Curriculum Builder', 'No curriculum selected', null);

  setTopbar('Curriculum Builder', 'Create your curriculum structure', null);
  root.innerHTML = '';

  let curr = null;
  let topics = [];
  let subtopics = {};
  let activities = {};

  async function load() {
    try {
      // Single call returns the whole tree: curriculum -> topics -> subtopics/activities
      curr = await api.get(`/curriculum/${currId}`);
      topics = curr.topics || [];

      // Flatten the nested tree into the lookup maps the render code expects.
      subtopics = {};
      activities = {};
      for (const t of topics) {
        subtopics[t.id] = t.subtopics || [];
        const acts = [...(t.activities || [])];
        for (const s of (t.subtopics || [])) {
          for (const a of (s.activities || [])) acts.push(a);
        }
        activities[t.id] = acts;
      }

      render();
    } catch (err) {
      toast('Error loading curriculum: ' + err.message, 'error');
    }
  }

  function render() {
    root.innerHTML = '';

    const header = h('div', { style: 'display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px;' }, [
      h('div', {}, [
        h('h2', { style: 'margin: 0; font-size: 20px;' }, curr?.title),
        h('p', { style: 'margin: 8px 0 0; font-size: 13px; color: var(--text-secondary);' }, curr?.description),
      ]),
      h('button.btn.primary', { onclick: addTopicModal }, '+ Add Topic'),
    ]);

    const topicList = h('div', { style: 'display: flex; flex-direction: column; gap: 20px;' }, [
      ...topics.map((topic, idx) => renderTopic(topic, idx)),
    ]);

    root.appendChild(header);
    root.appendChild(topicList);
  }

  function renderTopic(topic, idx) {
    const subs = subtopics[topic.id] || [];
    const acts = activities[topic.id] || [];

    return h('div.card', { style: 'border-left: 4px solid var(--fill-brand); padding-left: 16px;' }, [
      h('div', { style: 'display: flex; justify-content: space-between; align-items: start; margin-bottom: 16px;' }, [
        h('div', { style: 'flex: 1;' }, [
          h('h3', { style: 'margin: 0 0 4px; font-size: 16px;' }, topic.title),
          topic.description ? h('p', { style: 'margin: 0; font-size: 12px; color: var(--text-secondary);' }, topic.description) : null,
          h('p', { style: 'margin: 8px 0 0; font-size: 12px; color: var(--text-secondary);' }, 
            `Week ${topic.start_week || '-'} to ${topic.end_week || '-'} | ${acts.length} activities`),
        ]),
        h('div', { style: 'display: flex; gap: 8px;' }, [
          h('button.btn.sm', { onclick: () => editTopicModal(topic) }, 'Edit'),
          h('button.btn.sm', { onclick: () => deleteTopic(topic.id, topic.title) }, 'Delete'),
        ]),
      ]),

      // Sub-topics and activities
      h('div', { style: 'display: flex; flex-direction: column; gap: 12px; margin-left: 16px; margin-bottom: 12px;' }, [
        ...subs.map(sub => h('div', {}, [
          h('div', { style: 'font-weight: 500; color: var(--text-secondary); margin-bottom: 8px; display: flex; justify-content: space-between;' }, [
            h('span', {}, sub.title),
            h('button.btn.xs', { onclick: () => deleteSubtopic(sub.id, sub.title) }, '×'),
          ]),
          h('div', { style: 'display: flex; flex-direction: column; gap: 6px; margin-left: 12px;' }, [
            ...acts.filter(a => a.subtopic_id === sub.id).map(act => renderActivityRow(act, topic.id)),
            h('button.btn.xs', { onclick: () => addActivityModal(topic.id, sub.id) }, '+ Activity'),
          ]),
        ])),
        // Direct activities (no subtopic)
        ...acts.filter(a => !a.subtopic_id).map(act => renderActivityRow(act, topic.id)),
      ]),

      h('div', { style: 'display: flex; gap: 8px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--border);' }, [
        h('button.btn.sm', { onclick: () => addSubtopicModal(topic.id) }, '+ Sub-topic'),
        h('button.btn.sm', { onclick: () => addActivityModal(topic.id) }, '+ Activity'),
      ]),
    ]);
  }

  function renderActivityRow(act, topicId) {
    const statusClass = act.status === 'taught' ? 'taught' : 'planned';
    
    return h('div', { style: 'display: flex; justify-content: space-between; align-items: center; padding: 8px; background: var(--fill-ghost); border-radius: var(--radius); font-size: 13px;' }, [
      h('div', { style: 'flex: 1;' }, [
        h('div', { style: `font-weight: 500; color: ${act.status === 'taught' ? 'var(--fill-success)' : 'var(--text-primary)'};` }, act.title),
        act.memo ? h('div', { style: 'font-size: 12px; color: var(--text-secondary); margin-top: 2px;' }, `"${act.memo}"`) : null,
      ]),
      h('div', { style: 'display: flex; gap: 6px;' }, [
        h('button.btn.xs', { 
          onclick: () => toggleStatus(act),
          style: `background: ${act.status === 'taught' ? 'var(--fill-success)' : 'var(--fill-ghost)'}; color: ${act.status === 'taught' ? 'white' : 'var(--text-primary)'}; border: none;`
        }, act.status === 'taught' ? '✓' : '☐'),
        h('button.btn.xs', { onclick: () => editActivityModal(act, topicId) }, '✎'),
        h('button.btn.xs', { onclick: () => deleteActivity(act.id, act.title) }, '×'),
      ]),
    ]);
  }

  function addTopicModal() {
    const body = h('div', { style: 'display: flex; flex-direction: column; gap: 12px;' }, [
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Topic Title'), h('input.input', { id: 't-title', placeholder: 'e.g., Digital Citizenship' })]),
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Description'), h('textarea', { id: 't-desc', placeholder: '', style: 'min-height: 60px;' })]),
      h('div', { style: 'display: grid; grid-template-columns: 1fr 1fr; gap: 12px;' }, [
        h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Start Week'), h('input.input', { id: 't-start', type: 'number', min: '1' })]),
        h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'End Week'), h('input.input', { id: 't-end', type: 'number', min: '1' })]),
      ]),
    ]);

    const foot = h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const title = document.getElementById('t-title').value.trim();
        if (!title) return toast('Title required', 'error');

        try {
          await api.post(`/curriculum/${currId}/topics`, {
            title,
            description: document.getElementById('t-desc').value.trim(),
            start_week: parseInt(document.getElementById('t-start').value) || null,
            end_week: parseInt(document.getElementById('t-end').value) || null,
          });
          ov.remove();
          load();
        } catch (err) {
          toast('Error: ' + err.message, 'error');
        }
      } }, 'Create'),
    ]);

    const ov = modal('Add Topic', body, foot);
  }

  function editTopicModal(topic) {
    const body = h('div', { style: 'display: flex; flex-direction: column; gap: 12px;' }, [
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Title'), h('input.input', { id: 'et-title', value: topic.title })]),
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Description'), h('textarea', { id: 'et-desc', style: 'min-height: 60px;' }, topic.description || '')]),
      h('div', { style: 'display: grid; grid-template-columns: 1fr 1fr; gap: 12px;' }, [
        h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Start Week'), h('input.input', { id: 'et-start', type: 'number', value: topic.start_week || '' })]),
        h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'End Week'), h('input.input', { id: 'et-end', type: 'number', value: topic.end_week || '' })]),
      ]),
    ]);

    const foot = h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const title = document.getElementById('et-title').value.trim();
        if (!title) return toast('Title required', 'error');

        try {
          await api.put(`/curriculum/topic/${topic.id}`, {
            title,
            description: document.getElementById('et-desc').value.trim(),
            start_week: parseInt(document.getElementById('et-start').value) || null,
            end_week: parseInt(document.getElementById('et-end').value) || null,
          });
          ov.remove();
          load();
        } catch (err) {
          toast('Error: ' + err.message, 'error');
        }
      } }, 'Save'),
    ]);

    const ov = modal('Edit Topic', body, foot);
  }

  function addSubtopicModal(topicId) {
    const body = h('div', { style: 'display: flex; flex-direction: column; gap: 12px;' }, [
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Sub-topic Title'), h('input.input', { id: 's-title', placeholder: 'e.g., Online Safety' })]),
    ]);

    const foot = h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const title = document.getElementById('s-title').value.trim();
        if (!title) return toast('Title required', 'error');

        try {
          await api.post(`/curriculum/topic/${topicId}/subtopics`, { title });
          ov.remove();
          load();
        } catch (err) {
          toast('Error: ' + err.message, 'error');
        }
      } }, 'Create'),
    ]);

    const ov = modal('Add Sub-topic', body, foot);
  }

  function addActivityModal(topicId, subtopicId = null) {
    const body = h('div', { style: 'display: flex; flex-direction: column; gap: 12px;' }, [
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Activity Title'), h('input.input', { id: 'a-title', placeholder: 'e.g., Watch intro video' })]),
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Description'), h('textarea', { id: 'a-desc', placeholder: '', style: 'min-height: 60px;' })]),
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Due Week'), h('input.input', { id: 'a-week', type: 'number', placeholder: 'Leave blank for topic\'s week' })]),
    ]);

    const foot = h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const title = document.getElementById('a-title').value.trim();
        if (!title) return toast('Title required', 'error');

        try {
          await api.post('/curriculum/activities', {
            curriculum_id: currId,
            topic_id: topicId,
            subtopic_id: subtopicId,
            title,
            description: document.getElementById('a-desc').value.trim(),
            due_week: parseInt(document.getElementById('a-week').value) || null,
          });
          ov.remove();
          load();
        } catch (err) {
          toast('Error: ' + err.message, 'error');
        }
      } }, 'Create'),
    ]);

    const ov = modal('Add Activity', body, foot);
  }

  function editActivityModal(act, topicId) {
    const body = h('div', { style: 'display: flex; flex-direction: column; gap: 12px;' }, [
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Title'), h('input.input', { id: 'ea-title', value: act.title })]),
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Description'), h('textarea', { id: 'ea-desc', style: 'min-height: 60px;' }, act.description || '')]),
      h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Memo'), h('textarea', { id: 'ea-memo', placeholder: 'Notes on how it went...', style: 'min-height: 60px;' }, act.memo || '')]),
      h('div', { style: 'display: grid; grid-template-columns: 1fr 1fr; gap: 12px;' }, [
        h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Status'), h('select', { id: 'ea-status', style: 'width: 100%; padding: 8px; border: 0.5px solid var(--border); border-radius: var(--radius);' }, [
          h('option', { value: 'planned' }, 'Planned'),
          h('option', { value: 'taught', selected: act.status === 'taught' }, 'Taught'),
        ])]),
        h('div', {}, [h('label', { style: 'font-weight: 500;' }, 'Date Taught'), h('input.input', { id: 'ea-date', type: 'date', value: act.date_taught || '' })]),
      ]),
    ]);

    const foot = h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Cancel'),
      h('button.btn.primary', { onclick: async () => {
        const title = document.getElementById('ea-title').value.trim();
        if (!title) return toast('Title required', 'error');

        try {
          await api.put(`/curriculum/activity/${act.id}`, {
            title,
            description: document.getElementById('ea-desc').value.trim(),
            memo: document.getElementById('ea-memo').value.trim(),
            status: document.getElementById('ea-status').value,
            date_taught: document.getElementById('ea-date').value || null,
          });
          ov.remove();
          load();
        } catch (err) {
          toast('Error: ' + err.message, 'error');
        }
      } }, 'Save'),
    ]);

    const ov = modal('Edit Activity', body, foot);
  }

  async function toggleStatus(act) {
    const newStatus = act.status === 'taught' ? 'planned' : 'taught';
    const dateStr = newStatus === 'taught' ? new Date().toISOString().split('T')[0] : null;

    try {
      await api.put(`/curriculum/activity/${act.id}`, {
        ...act,
        status: newStatus,
        date_taught: dateStr,
      });
      load();
    } catch (err) {
      toast('Error: ' + err.message, 'error');
    }
  }

  async function deleteTopic(id, title) {
    if (!confirm(`Delete "${title}"?`)) return;
    try {
      await api.delete(`/curriculum/topic/${id}`);
      load();
    } catch (err) {
      toast('Error: ' + err.message, 'error');
    }
  }

  async function deleteSubtopic(id, title) {
    if (!confirm(`Delete "${title}"?`)) return;
    try {
      await api.delete(`/curriculum/subtopic/${id}`);
      load();
    } catch (err) {
      toast('Error: ' + err.message, 'error');
    }
  }

  async function deleteActivity(id, title) {
    if (!confirm(`Delete "${title}"?`)) return;
    try {
      await api.delete(`/curriculum/activity/${id}`);
      load();
    } catch (err) {
      toast('Error: ' + err.message, 'error');
    }
  }

  load();
}
