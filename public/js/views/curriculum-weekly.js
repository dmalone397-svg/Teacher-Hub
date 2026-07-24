// public/js/views/curriculum-weekly.js — This Week's Plan
import { api } from '../api.js';
import { h, toast } from '../util.js';

export default async function mount(root, { setTopbar, params }) {
  const currId = params.curriculum_id;
  if (!currId) return setTopbar('This Week', 'No curriculum selected', null);

  setTopbar('This Week\'s Plan', 'Activities scheduled for this week', null);
  root.innerHTML = '';

  let data = null;

  async function load() {
    try {
      data = await api.get(`/curriculum/${currId}/this-week`);
      render();
    } catch (err) {
      toast('Error loading week plan: ' + err.message, 'error');
    }
  }

  function render() {
    root.innerHTML = '';

    const header = h('div', { style: 'margin-bottom: 24px;' }, [
      h('h2', { style: 'margin: 0 0 8px; font-size: 20px;' }, data.curriculum.title),
      h('p', { style: 'margin: 0; font-size: 13px; color: var(--text-secondary);' }, 
        `Week ${data.week_number} of ${data.curriculum.weeks_total} | Starting ${data.week_start_date}`),
    ]);

    const progress = h('div.card', { style: 'margin-bottom: 24px;' }, [
      h('div', { style: 'display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;' }, [
        h('span', { style: 'font-weight: 500;' }, 'Overall Progress'),
        h('span', { style: 'font-size: 13px;' }, `${data.taught_activities} of ${data.total_activities} taught`),
      ]),
      h('div', { style: 'height: 6px; background: var(--fill-ghost); border-radius: 3px; overflow: hidden;' }, [
        h('div', { style: `width: ${data.progress}%; height: 100%; background: var(--fill-brand);` }),
      ]),
      h('p', { style: 'margin: 12px 0 0; font-size: 12px; color: var(--text-secondary);' }, 
        data.progress >= 50 ? '✓ On track!' : '⚠️ Behind pace'),
    ]);

    const activitiesList = h('div', { style: 'display: flex; flex-direction: column; gap: 12px;' }, [
      ...(data.this_week_activities.length > 0 
        ? data.this_week_activities.map(act => renderActivity(act))
        : [h('p', { style: 'color: var(--text-secondary); text-align: center; padding: 24px;' }, 'No activities scheduled for this week')]),
    ]);

    root.appendChild(header);
    root.appendChild(progress);
    root.appendChild(h('h3', { style: 'margin: 24px 0 12px; font-size: 14px; font-weight: 500;' }, 'This Week\'s Activities'));
    root.appendChild(activitiesList);
  }

  function renderActivity(act) {
    const isDone = act.status === 'taught';

    return h('div.card', { style: 'padding: 12px; border-left: 4px solid ' + (isDone ? 'var(--fill-success)' : 'var(--fill-warning)') }, [
      h('div', { style: 'display: flex; align-items: start; gap: 12px;' }, [
        h('div', { style: `font-size: 20px; margin-top: 2px;` }, isDone ? '✓' : '○'),
        h('div', { style: 'flex: 1;' }, [
          h('div', { style: `font-weight: 500; ${isDone ? 'color: var(--fill-success); text-decoration: line-through;' : ''}` }, act.title),
          act.topic_title ? h('p', { style: 'margin: 4px 0 0; font-size: 12px; color: var(--text-secondary);' }, 
            `${act.topic_title}${act.subtopic_title ? ' > ' + act.subtopic_title : ''}`
          ) : null,
          act.memo ? h('p', { style: 'margin: 6px 0 0; font-size: 12px; font-style: italic; color: var(--text-secondary);' }, `"${act.memo}"`) : null,
        ]),
        h('button.btn.sm', { 
          onclick: async () => {
            try {
              await api.put(`/curriculum/activity/${act.id}`, {
                ...act,
                status: isDone ? 'planned' : 'taught',
                date_taught: isDone ? null : new Date().toISOString().split('T')[0],
              });
              load();
            } catch (err) {
              toast('Error: ' + err.message, 'error');
            }
          },
          style: `background: ${isDone ? 'var(--fill-success)' : 'var(--fill-warning)'}; color: white; border: none;`
        }, isDone ? 'Mark Undone' : 'Mark Done'),
      ]),
    ]);
  }

  load();
}
