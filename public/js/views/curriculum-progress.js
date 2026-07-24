// public/js/views/curriculum-progress.js — Progress Dashboard
import { api } from '../api.js';
import { h, toast } from '../util.js';

export default async function mount(root, { setTopbar, params }) {
  const currId = params.curriculum_id;
  if (!currId) return setTopbar('Progress', 'No curriculum selected', null);

  setTopbar('Curriculum Progress', 'Track your teaching progress', null);
  root.innerHTML = '';

  let data = null;

  async function load() {
    try {
      data = await api.get(`/curriculum/${currId}/progress`);
      render();
    } catch (err) {
      toast('Error loading progress: ' + err.message, 'error');
    }
  }

  function render() {
    root.innerHTML = '';

    const header = h('div', { style: 'margin-bottom: 24px;' }, [
      h('h2', { style: 'margin: 0 0 8px; font-size: 20px;' }, data.curriculum.title),
      h('p', { style: 'margin: 0; font-size: 13px; color: var(--text-secondary);' }, data.curriculum.description),
    ]);

    // Overall stats
    const overallCard = h('div.card', { style: 'margin-bottom: 24px; background: var(--surface-1);' }, [
      h('h3', { style: 'margin: 0 0 16px; font-size: 14px; font-weight: 500;' }, 'Overall Progress'),
      h('div', { style: 'display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 16px; margin-bottom: 16px;' }, [
        h('div', {}, [
          h('div', { style: 'font-size: 28px; font-weight: 500; color: var(--fill-brand);' }, `${data.progress}%`),
          h('div', { style: 'font-size: 12px; color: var(--text-secondary);' }, 'Complete'),
        ]),
        h('div', {}, [
          h('div', { style: 'font-size: 28px; font-weight: 500;' }, data.taught),
          h('div', { style: 'font-size: 12px; color: var(--text-secondary);' }, `of ${data.total} activities`),
        ]),
        h('div', {}, [
          h('div', { style: 'font-size: 28px; font-weight: 500;' }, data.curriculum.weeks_total),
          h('div', { style: 'font-size: 12px; color: var(--text-secondary);' }, 'total weeks'),
        ]),
      ]),
      // Progress bar
      h('div', { style: 'height: 8px; background: var(--fill-ghost); border-radius: 4px; overflow: hidden;' }, [
        h('div', { style: `width: ${data.progress}%; height: 100%; background: linear-gradient(90deg, var(--fill-brand), var(--fill-warning));` }),
      ]),
      // Pace indicator
      h('p', { style: 'margin: 12px 0 0; font-size: 12px; color: var(--text-secondary);' }, [
        `Expected at this point: ${Math.round((data.taught / data.total) * data.curriculum.weeks_total)} weeks in • `,
        data.progress >= 90 ? '✓ Ahead of pace' : data.progress >= 50 ? '✓ On track' : '⚠️ Behind pace',
      ]),
    ]);

    // By topic breakdown
    const byTopicCard = h('div.card', { style: 'margin-bottom: 24px;' }, [
      h('h3', { style: 'margin: 0 0 16px; font-size: 14px; font-weight: 500;' }, 'Progress by Topic'),
      h('div', { style: 'display: flex; flex-direction: column; gap: 16px;' }, [
        ...data.by_topic.map(({ topic, taught, total }) => h('div', {}, [
          h('div', { style: 'display: flex; justify-content: space-between; margin-bottom: 6px;' }, [
            h('span', { style: 'font-weight: 500; font-size: 13px;' }, topic.title),
            h('span', { style: 'font-size: 12px; color: var(--text-secondary);' }, `${taught}/${total}`),
          ]),
          h('div', { style: 'height: 6px; background: var(--fill-ghost); border-radius: 3px; overflow: hidden;' }, [
            h('div', { 
              style: `width: ${total ? Math.round((taught / total) * 100) : 0}%; height: 100%; background: var(--fill-brand);` 
            }),
          ]),
          topic.start_week ? h('p', { style: 'margin: 4px 0 0; font-size: 11px; color: var(--text-secondary);' }, 
            `Week ${topic.start_week}–${topic.end_week || '?'}`
          ) : null,
        ])),
      ]),
    ]);

    // Recent activities
    const recentCard = h('div.card', {}, [
      h('h3', { style: 'margin: 0 0 16px; font-size: 14px; font-weight: 500;' }, 'Recent Activity'),
      h('div', { style: 'display: flex; flex-direction: column; gap: 8px; max-height: 300px; overflow-y: auto;' }, [
        ...data.activities
          .filter(a => a.status === 'taught')
          .sort((a, b) => new Date(b.date_taught) - new Date(a.date_taught))
          .slice(0, 10)
          .map(a => h('div', { style: 'padding: 8px; background: var(--fill-ghost); border-radius: var(--radius); font-size: 12px;' }, [
            h('div', { style: 'font-weight: 500;' }, a.title),
            h('div', { style: 'margin-top: 2px; color: var(--text-secondary);' }, [
              `Taught: ${a.date_taught || 'No date'}`,
              a.memo ? ` • "${a.memo}"` : '',
            ]),
          ])),
        data.activities.filter(a => a.status === 'taught').length === 0 
          ? h('p', { style: 'color: var(--text-secondary); text-align: center; padding: 24px;' }, 'No activities marked as taught yet')
          : null,
      ]),
    ]);

    root.appendChild(header);
    root.appendChild(overallCard);
    root.appendChild(byTopicCard);
    root.appendChild(recentCard);
  }

  load();
}
