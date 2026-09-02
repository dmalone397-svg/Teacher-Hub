// app.js — hash router + shell.
import { api } from './api.js';
import { h } from './util.js';

const viewEl = document.getElementById('view');
const topbarEl = document.getElementById('topbar');
const navEl = document.getElementById('nav');

const routes = {
  '':         () => import('./views/dashboard.js'),
  'lessons':  () => import('./views/lessons.js'),
  'curriculum':          () => import('./views/curriculum-index.js'),
  'curriculum-builder':  () => import('./views/curriculum-builder.js'),
  'curriculum-weekly':   () => import('./views/curriculum-weekly.js'),
  'curriculum-progress': () => import('./views/curriculum-progress.js'),
  'generator': () => import('./views/generator.js'),
  'week':     () => import('./views/week.js'),
  'courses':  () => import('./views/courses.js'),
  'calendar': () => import('./views/calendar.js'),
  'schedule': () => import('./views/schedule.js'),
  'review':   () => import('./views/review.js'),
  'print':    () => import('./views/print.js'),
  'settings': () => import('./views/settings.js'),
};

function setTopbar(title, sub, actions) {
  topbarEl.innerHTML = '';
  topbarEl.appendChild(
    h('div', {}, [
      h('h1', {}, title),
      sub ? h('div.sub', {}, sub) : null,
    ])
  );
  if (actions) topbarEl.appendChild(actions);
}

function parseHash() {
  const raw = (location.hash || '#/').replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  return { path, params };
}

async function router() {
  const { path, params } = parseHash();
  const loader = routes[path] || routes[''];

  // active nav state
  // Sub-views (curriculum-builder, curriculum-weekly…) highlight their parent nav item.
  const navKey = routes[path] ? path.split('-')[0] : '';
  navEl.querySelectorAll('a').forEach(a =>
    a.classList.toggle('active', (a.dataset.route || '') === navKey));

  viewEl.innerHTML = '';
  try {
    const mod = await loader();
    await mod.default(viewEl, { setTopbar, params });
  } catch (e) {
    console.error(e);
    setTopbar('Something went wrong', null);
    viewEl.appendChild(h('div.banner.warn', {}, e.message || 'Failed to load this view.'));
  }
}

async function refreshGoogleStatus() {
  const el = document.getElementById('gstat');
  const txt = document.getElementById('gstat-text');
  try {
    const s = await api.get('/google/status');
    if (s.connected) {
      el.classList.add('on');
      txt.textContent = 'Google: ' + (s.email || 'connected');
    } else if (s.configured) {
      el.classList.remove('on');
      txt.textContent = 'Google: ready to connect';
    } else {
      el.classList.remove('on');
      txt.textContent = 'Google: not set up';
    }
  } catch {
    txt.textContent = 'Google: unavailable';
  }
}

async function setupAuth() {
  try {
    const me = await api.get('/me');
    if (me && me.authEnabled) {
      document.querySelector('.side-foot').appendChild(
        h('button.btn.sm.logout', { onclick: async () => { await api.post('/logout'); window.location = '/login'; } }, 'Sign out')
      );
    }
  } catch { /* ignore */ }
}

window.addEventListener('hashchange', router);
window.refreshGoogleStatus = refreshGoogleStatus;
router();
refreshGoogleStatus();
setupAuth();
