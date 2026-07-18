// views/settings.js — Google Classroom connection + app info.
import { api } from '../api.js';
import { h, toast } from '../util.js';

export default async function mount(root, { setTopbar, params }) {
  setTopbar('Settings', 'Connections and preferences');

  async function render() {
    const status = await api.get('/google/status');
    root.innerHTML = '';

    if (params.google === 'connected') root.appendChild(h('div.banner.ok', {}, 'Connected to Google Classroom. Run a sync below to import your courses.'));
    if (params.google === 'error') root.appendChild(h('div.banner.warn', {}, 'Google connection failed. Check your credentials and authorized redirect URI, then try again.'));

    const grid = h('div.grid.cols-2', {});

    // --- Google Classroom card ---
    let gBody;
    if (!status.configured) {
      gBody = h('div', {}, [
        h('div.banner.warn', {}, 'Not set up yet. Add Google credentials to enable importing courses, students, and assignments.'),
        h('p', { style: 'font-weight:600;margin:6px 0' }, 'One-time setup'),
        h('ol', { style: 'padding-left:18px;line-height:1.7;color:#2C3744' }, [
          h('li', { html: 'Go to <b>console.cloud.google.com</b> → create a project.' }),
          h('li', { html: 'Enable the <b>Google Classroom API</b> (APIs &amp; Services → Library).' }),
          h('li', { html: 'Configure the <b>OAuth consent screen</b> (External; add yourself as a test user).' }),
          h('li', { html: 'Create an <b>OAuth client ID</b> (type: Web application).' }),
          h('li', {}, [ 'Add this authorized redirect URI:', h('code', { style: 'display:block;background:#F1EEE6;padding:6px 8px;border-radius:6px;margin:4px 0' }, status.redirectUri) ]),
          h('li', { html: 'Copy the Client ID + secret into a <b>.env</b> file (see README), then restart the app.' }),
        ]),
      ]);
    } else if (!status.connected) {
      gBody = h('div', {}, [
        h('div.banner.ok', {}, 'Credentials detected. Connect your Google account to start importing.'),
        h('a.btn.primary', { href: '/api/google/auth' }, 'Connect Google Classroom'),
      ]);
    } else {
      gBody = h('div', {}, [
        h('div.banner.ok', {}, 'Connected as ' + (status.email || 'your Google account') + '.'),
        h('p.muted', { style: 'font-size:13.5px' }, 'Sync imports active courses, their rosters, and assignments (with due dates) into your calendar.'),
        h('div', { style: 'display:flex;gap:10px;margin-top:8px' }, [
          h('button.btn.primary', { id: 'syncbtn', onclick: doSync }, 'Sync now'),
          h('button.btn.danger', { onclick: async () => { await api.post('/google/disconnect'); toast('Disconnected'); window.refreshGoogleStatus?.(); render(); } }, 'Disconnect'),
        ]),
      ]);
    }
    grid.appendChild(h('div.card', {}, [h('h3', {}, 'Google Classroom'), gBody]));

    // --- Data & backup card ---
    grid.appendChild(h('div.card', {}, [
      h('h3', {}, 'Data & backup'),
      h('p.muted', { style: 'font-size:13.5px;line-height:1.7' },
        'All data lives in a local SQLite file. Download a backup regularly — restoring is as simple as dropping the .db file back into your data folder.'),
      h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;margin-top:8px' }, [
        h('a.btn.primary', { href: '/api/backup' }, 'Download backup (.db)'),
        h('a.btn', { href: '/api/export.json' }, 'Export all (.json)'),
      ]),
    ]));

    // --- Print / sub-plan details ---
    const settings = await api.get('/settings').catch(() => ({}));
    const teacher = h('input.input', { value: settings.teacher_name || '', placeholder: 'e.g. Mr. Dan' });
    const room = h('input.input', { value: settings.room_number || '', placeholder: 'e.g. 214' });
    const saveDetails = async () => {
      await api.put('/settings', { teacher_name: teacher.value.trim(), room_number: room.value.trim() });
      toast('Saved');
    };
    grid.appendChild(h('div.card', {}, [
      h('h3', {}, 'Print & sub-plan details'),
      h('p.muted', { style: 'font-size:13.5px' }, 'Shown in the header of printed daily plans and substitute plans.'),
      h('div.row', {}, [
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Teacher name'), teacher]),
        h('div.field', { style: 'flex:1' }, [h('label', {}, 'Room'), room]),
      ]),
      h('button.btn.sm', { onclick: saveDetails }, 'Save details'),
    ]));

    root.appendChild(grid);
  }

  async function doSync() {
    const btn = document.getElementById('syncbtn');
    btn.disabled = true; btn.textContent = 'Syncing…';
    try {
      const res = await api.post('/google/sync');
      const s = res.summary;
      toast(`Imported ${s.courses} courses, ${s.students} students, ${s.assignments} assignments`);
    } catch (e) {
      toast(e.message || 'Sync failed', 'error');
    } finally {
      btn.disabled = false; btn.textContent = 'Sync now';
    }
  }

  await render();
}
