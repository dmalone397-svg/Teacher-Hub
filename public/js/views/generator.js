// public/js/views/generator.js — AI Lesson Planner generator
import { api } from '../api.js';
import { h, modal, toast } from '../util.js';

export default async function mount(root, { setTopbar }) {
  setTopbar('Lesson Generator', 'Create complete lesson plans with AI', null);
  root.innerHTML = '';

  let generatedLesson = null;

  const form = h('div', { style: 'max-width: 800px; margin: 0 auto;' }, [
    h('div.card', {}, [
      h('p', { style: 'margin-top: 0; color: var(--text-secondary); font-size: 14px;' }, 
        'Describe your lesson and Claude will generate a complete, differentiated lesson plan.'),
      
      h('div.row', {}, [
        h('div.field', { style: 'flex: 1;' }, [h('label', {}, 'Topic *'), h('input.input', { id: 'gen-topic', placeholder: 'e.g., Fractions, Photosynthesis' })]),
        h('div.field', { style: 'flex: 1;' }, [h('label', {}, 'Grade *'), h('input.input', { id: 'gen-grade', placeholder: 'e.g., 6th grade' })]),
      ]),

      h('div.row', {}, [
        h('div.field', { style: 'flex: 1;' }, [h('label', {}, 'Course *'), h('input.input', { id: 'gen-course', placeholder: 'e.g., Technology 6' })]),
        h('div.field', { style: 'flex: 1;' }, [h('label', {}, 'Time *'), h('input.input', { id: 'gen-time', placeholder: 'e.g., 1 hour' })]),
      ]),

      h('div.field', {}, [h('label', {}, 'Objectives (optional)'), h('textarea', { id: 'gen-objectives', placeholder: 'What should students learn?', style: 'min-height: 60px;' })]),

      h('div.row', { style: 'gap: 12px;' }, [
        h('button.btn.primary', { onclick: generateLesson, style: 'flex: 1;' }, 'Generate Lesson'),
        h('button.btn', { onclick: () => { document.getElementById('gen-topic').value = ''; document.getElementById('gen-grade').value = ''; document.getElementById('gen-course').value = ''; document.getElementById('gen-time').value = ''; document.getElementById('gen-objectives').value = ''; }, style: 'flex: 1;' }, 'Clear'),
      ]),
    ]),
  ]);

  root.appendChild(form);

  async function generateLesson() {
    const topic = document.getElementById('gen-topic').value.trim();
    const grade = document.getElementById('gen-grade').value.trim();
    const course = document.getElementById('gen-course').value.trim();
    const time = document.getElementById('gen-time').value.trim();
    const objectives = document.getElementById('gen-objectives').value.trim();

    if (!topic || !grade || !course || !time) {
      toast('Please fill in all required fields', 'error');
      return;
    }

    toast('Generating lesson... this may take a moment');

    try {
      const result = await api.post('/generate-lesson', {
        topic, grade, course, time, objectives,
      });

      if (result && result.title) {
        generatedLesson = result;
        displayLesson(result);
      } else {
        toast('Failed to generate lesson', 'error');
      }
    } catch (err) {
      toast('Error: ' + (err.message || 'Unknown error'), 'error');
    }
  }

  function displayLesson(lesson) {
    const body = h('div', { style: 'display: grid; grid-template-columns: 1fr 1fr; gap: 16px; max-height: 60vh; overflow-y: auto;' }, [
      ...Object.entries(lesson)
        .filter(([k]) => k !== 'title' && k !== 'differentiation')
        .map(([k, v]) => h('div', {}, [
          h('label', { style: 'font-weight: 500; font-size: 12px; color: var(--text-secondary); display: block; margin-bottom: 4px;' }, k.replace(/_/g, ' ')),
          h('p', { style: 'margin: 0; font-size: 13px; line-height: 1.5; color: var(--text-primary);' }, v),
        ])),
    ]);

    const diffSection = h('div', { style: 'margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border);' }, [
      h('h4', { style: 'margin: 0 0 12px; font-size: 14px;' }, 'Differentiation'),
      h('div', { style: 'display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px;' }, [
        h('div', { style: 'background: var(--bg-success); padding: 12px; border-radius: var(--radius);' }, [
          h('p', { style: 'margin: 0 0 8px; font-size: 12px; font-weight: 500; color: var(--text-success);' }, 'Below Grade Level'),
          h('p', { style: 'margin: 0; font-size: 12px; color: var(--text-success); line-height: 1.5;' }, lesson.differentiation.below_grade_level),
        ]),
        h('div', { style: 'background: var(--bg-accent); padding: 12px; border-radius: var(--radius);' }, [
          h('p', { style: 'margin: 0 0 8px; font-size: 12px; font-weight: 500; color: var(--text-accent);' }, 'On Grade Level'),
          h('p', { style: 'margin: 0; font-size: 12px; color: var(--text-accent); line-height: 1.5;' }, lesson.differentiation.on_grade_level),
        ]),
        h('div', { style: 'background: var(--bg-warning); padding: 12px; border-radius: var(--radius);' }, [
          h('p', { style: 'margin: 0 0 8px; font-size: 12px; font-weight: 500; color: var(--text-warning);' }, 'Above Grade Level'),
          h('p', { style: 'margin: 0; font-size: 12px; color: var(--text-warning); line-height: 1.5;' }, lesson.differentiation.above_grade_level),
        ]),
      ]),
    ]);

    const foot = h('div.modal-foot', {}, [
      h('button.btn', { onclick: () => ov.remove() }, 'Close'),
      h('button.btn.primary', { onclick: saveToPlanner }, 'Save to Planner'),
    ]);

    const ov = modal(lesson.title, h('div', {}, [body, diffSection]), foot);
  }

  async function saveToPlanner() {
    if (!generatedLesson) return;
    const today = new Date().toISOString().split('T')[0];
    try {
      await api.post('/lessons', {
        title: generatedLesson.title,
        date: today,
        objectives: generatedLesson.objectives,
        essential_question: generatedLesson.essential_question,
        standards: generatedLesson.standards,
        materials: generatedLesson.materials,
        bell_ringer: generatedLesson.bell_ringer,
        instruction: generatedLesson.instruction,
        guided_practice: generatedLesson.guided_practice,
        independent_work: generatedLesson.independent_work,
        assessment: generatedLesson.assessment,
        homework: generatedLesson.homework,
        reflection: generatedLesson.reflection,
        status: 'planned',
      });
      toast('Lesson saved to planner!');
      setTimeout(() => window.location.hash = '#/lessons', 1000);
    } catch (err) {
      toast('Error saving lesson: ' + err.message, 'error');
    }
  }
}
