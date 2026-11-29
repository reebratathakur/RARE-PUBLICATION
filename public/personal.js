import { sb, h, state, q, rpc, attempt, fmt, field, deptTag, roleTag, presenceText, loadDirectory, callAuth, isPerm } from './core.js';
import { votesPanel } from './heads.js';

export function notesView() {
  const title = h('input', { id: 'n-title', maxlength: 120, placeholder: 'Title' });
  const body = h('textarea', { id: 'n-body', rows: 6, placeholder: 'Write something only you can see' });
  const list = h('div', { class: 'col' });
  const saveBtn = h('button', { class: 'btn pri' }, 'Save note');
  let editing = null;
  async function load() {
    const rows = await q(sb.from('notes').select('*').order('updated_at', { ascending: false }));
    list.replaceChildren();
    if (!rows.length) list.append(h('p', { class: 'muted' }, 'No notes yet.'));
    rows.forEach((n) => list.append(h('div', { class: 'msg' },
      h('strong', null, n.title), h('span', { class: 'small muted' }, fmt(n.updated_at)), h('pre', null, n.body),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', onclick: () => { editing = n.id; title.value = n.title; body.value = n.body; saveBtn.textContent = 'Update note'; title.focus(); } }, 'Edit'),
        h('button', { class: 'btn sm danger', onclick: () => attempt(async () => { await q(sb.from('notes').delete().eq('id', n.id)); load(); }) }, 'Delete')))));
  }
  saveBtn.addEventListener('click', () => attempt(async () => {
    const t = title.value.trim() || 'Untitled';
    if (!body.value.trim() && !title.value.trim()) return;
    if (editing) await q(sb.from('notes').update({ title: t, body: body.value, updated_at: new Date().toISOString() }).eq('id', editing));
    else await q(sb.from('notes').insert({ member_id: state.uid, title: t, body: body.value }));
    editing = null; title.value = ''; body.value = ''; saveBtn.textContent = 'Save note';
    load();
  }));
  load().catch((e) => attempt(() => { throw e; }));
  return h('div', { class: 'col' }, h('h2', null, 'Notes'), h('p', { class: 'muted' }, 'Private to you. Not even the Heads can read them.'),
    h('div', { class: 'card col' }, field('Title', title), field('Note', body), h('div', null, saveBtn)), list);
}

export function notifsView() {
  const list = h('div', { class: 'col' });
  async function load() {
    const rows = await q(sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(100));
    list.replaceChildren();
    if (!rows.length) list.append(h('p', { class: 'muted' }, 'Nothing yet.'));
    rows.forEach((n) => list.append(h('div', { class: 'msg' }, h('p', null, n.body),
      h('div', { class: 'small muted' }, fmt(n.created_at) + (n.read_at ? '' : ' · new')))));
    if (rows.some((n) => !n.read_at)) {
      // the badge in the navigation refreshes through realtime
      await sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('member_id', state.uid).is('read_at', null);
    }
  }
  load().catch((e) => attempt(() => { throw e; }));
  return h('div', { class: 'col' }, h('h2', null, 'Notifications'), list);
}

export function membersView(ctx) {
  const grid = h('div', { class: 'grid' });
  async function render() {
    await loadDirectory();
    grid.replaceChildren();
    [...state.dir.values()].filter((m) => m.status === 'approved' || m.status === 'suspended')
      .sort((a, b) => a.name.localeCompare(b.name)).forEach((m) => {
        grid.append(h('div', { class: 'card col' },
          h('strong', null, m.name), h('div', { class: 'small muted' }, '@' + m.username),
          h('div', { class: 'row' }, deptTag(m.dept), roleTag(m), m.status === 'suspended' ? h('span', { class: 'tag t-bad' }, 'Suspended') : null),
          m.bio ? h('p', { class: 'small' }, m.bio) : null,
          h('div', { class: 'small muted' }, presenceText(m)),
          m.id !== state.uid && m.status === 'approved'
            ? h('div', null, h('button', { class: 'btn sm', onclick: () => attempt(async () => {
                const cid = await rpc('start_dm', { p_other: m.id });
                ctx.go('chat', { conv: cid });
              }) }, 'Message')) : null));
      });
  }
  const votes = h('div');
  const loadVotes = () => votesPanel(loadVotes).then((p) => votes.replaceChildren(...(p ? [p] : []))).catch(() => {});
  loadVotes();
  render().catch((e) => attempt(() => { throw e; }));
  return h('div', { class: 'col' }, h('h2', null, 'Members'), votes, grid);
}

export function profileView() {
  const me = state.me;
  const name = h('input', { id: 'p-name', maxlength: 60, value: me.name });
  const bio = h('textarea', { id: 'p-bio', rows: 3, maxlength: 300 }, me.bio || '');
  const hide = h('input', { id: 'p-hide', type: 'checkbox' });
  hide.checked = !!me.hide_last_seen;
  const save = h('button', { class: 'btn pri', onclick: () => attempt(async () => {
    if (name.value.trim().length < 2) throw new Error('Enter your name.');
    await rpc('update_profile', { p_name: name.value, p_bio: bio.value, p_hide_last_seen: hide.checked });
    state.me = await q(sb.from('members').select('*').eq('id', state.uid).single());
  }, 'Profile saved.') }, 'Save profile');

  const pw = h('input', { id: 'p-pw', type: 'password', autocomplete: 'new-password' });
  const pwBtn = h('button', { class: 'btn', onclick: () => attempt(async () => {
    await callAuth('set_password', { password: pw.value });
    pw.value = '';
    state.me = await q(sb.from('members').select('*').eq('id', state.uid).single());
  }, 'Password set. You will need it the next time you log in.') }, me.has_password ? 'Change password' : 'Set password');

  return h('div', { class: 'col' }, h('h2', null, 'Profile'),
    h('div', { class: 'card col' },
      h('div', { class: 'row' }, deptTag(me.dept), h('span', { class: 'small muted' }, '@' + me.username + ' (usernames cannot be changed)')),
      field('Name', name), field('About you', bio),
      h('label', { class: 'inline' }, hide, 'Hide my last-seen time'), h('div', null, save)),
    h('div', { class: 'card col' }, h('h3', { style: 'font-size:22px' }, 'Password'),
      h('p', { class: 'muted small' }, isPerm()
        ? 'Heads always log in with a password.'
        : 'A password is optional. Once you set one, you must use it to log in. You need one before a Head can appoint you as a temporary Head.'),
      field('New password (at least 10 characters)', pw), h('div', null, pwBtn)));
}
