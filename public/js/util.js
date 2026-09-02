// util.js — small DOM + formatting helpers shared across views.

// Create an element: h('div.card', {onclick}, [children|strings])
export function h(spec, attrs = {}, children = []) {
  const [tag, ...classes] = spec.split('.');
  const eln = document.createElement(tag || 'div');
  if (classes.length) eln.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') eln.className = (eln.className + ' ' + v).trim();
    else if (k === 'style') eln.style.cssText = v;
    else if (k.startsWith('on') && typeof v === 'function') eln.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') eln.innerHTML = v;
    else if (k in eln && k !== 'list') { try { eln[k] = v; } catch { eln.setAttribute(k, v); } }
    else eln.setAttribute(k, v);
  }
  // Nested arrays are flattened so callers can pass `items.map(...)` inline.
  for (const c of [].concat(children).flat(Infinity)) {
    if (c == null || c === false) continue;
    eln.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return eln;
}

export const todayISO = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local

export function fmtDate(iso, opts = { weekday: 'long', month: 'long', day: 'numeric' }) {
  if (!iso) return '';
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-US', opts);
}
export function fmtTime(t) {
  if (!t) return '';
  const [hh, mm] = t.split(':').map(Number);
  const ap = hh >= 12 ? 'PM' : 'AM';
  const h12 = ((hh + 11) % 12) + 1;
  return `${h12}:${String(mm).padStart(2, '0')} ${ap}`;
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
}

// Modal: returns the overlay element. Call .remove() to close.
export function modal(titleText, contentNode, footNode) {
  const root = document.getElementById('modal-root');
  const overlay = h('div.overlay', {
    onclick: (e) => { if (e.target === overlay) overlay.remove(); }
  }, [
    h('div.modal', { role: 'dialog', 'aria-modal': 'true' }, [
      h('h2', {}, titleText),
      contentNode,
      footNode || null,
    ])
  ]);
  const onKey = (e) => { if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', onKey); } };
  document.addEventListener('keydown', onKey);
  root.appendChild(overlay);
  const focusable = overlay.querySelector('input,textarea,select,button');
  if (focusable) focusable.focus();
  return overlay;
}

let toastTimer;
export function toast(msg, kind = '') {
  let t = document.getElementById('toast');
  if (!t) {
    t = h('div', { id: 'toast' });
    Object.assign(t.style, {
      position: 'fixed', bottom: '22px', left: '50%', transform: 'translateX(-50%)',
      background: '#18202B', color: '#fff', padding: '10px 16px', borderRadius: '10px',
      boxShadow: '0 8px 30px rgba(0,0,0,.25)', zIndex: 100, fontWeight: '600', fontSize: '14px',
    });
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.style.background = kind === 'error' ? '#B23A48' : '#18202B';
  t.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.opacity = '0'; }, 2200);
}

export const COLORS = ['#0E7C7B', '#B5572C', '#3A4C8A', '#5B3F8A', '#9A2C38', '#2E7D32', '#9A6512'];
export const EVENT_TYPES = ['lesson', 'meeting', 'test', 'assignment', 'parent_contact', 'reminder'];
export const labelType = (t) => ({ parent_contact: 'Parent contact' }[t] || (t[0].toUpperCase() + t.slice(1)));

// Debounce: returns a wrapped fn that fires ms after the last call.
export function debounce(fn, ms = 800) {
  let t;
  const wrapped = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  wrapped.flush = (...args) => { clearTimeout(t); fn(...args); };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

// Toast with an Undo button. Calls POST /api/undo/:id, then onUndone().
export function undoToast(msg, undoId, onUndone) {
  document.getElementById('undo-toast')?.remove();
  const t = h('div', { id: 'undo-toast' }, [
    h('span', {}, msg),
    h('button', { onclick: async () => {
      try {
        const res = await fetch('/api/undo/' + undoId, { method: 'POST' });
        if (!res.ok) throw new Error((await res.json()).error || 'Undo failed');
        t.remove();
        onUndone && onUndone();
      } catch (e) { toast(e.message, 'error'); }
    } }, 'Undo'),
  ]);
  document.body.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 8000);
}

// Small modal asking for a date; resolves with the ISO string or null.
export function dateModal(titleText, initial, actionLabel = 'OK') {
  return new Promise((resolve) => {
    const input = h('input.input', { type: 'date', value: initial || todayISO() });
    const done = (v) => { ov.remove(); resolve(v); };
    const ov = modal(titleText, h('div.field', {}, [h('label', {}, 'Date'), input]),
      h('div.modal-foot', {}, [
        h('button.btn', { onclick: () => done(null) }, 'Cancel'),
        h('button.btn.primary', { onclick: () => done(input.value || null) }, actionLabel),
      ]));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(input.value || null); });
  });
}

// Monday of the week containing an ISO date (local).
export function mondayOf(iso) {
  const d = new Date(iso + 'T00:00:00');
  const day = d.getDay();
  d.setDate(d.getDate() + (day === 0 ? -6 : 1 - day));
  return d.toLocaleDateString('en-CA');
}

// Parse the lessons.links JSON column defensively.
export function parseLinks(raw) {
  try { const v = JSON.parse(raw || '[]'); return Array.isArray(v) ? v : []; }
  catch { return []; }
}
