import { sb, h, state, q, rpc, attempt, fmt, nameOf, deptTag, roleTag, EMOJI, isHead, debounce, onLeave } from './core.js';

export const GROUP = '00000000-0000-0000-0000-000000000001';

export function chatView(ctx) {
  let convs = [];
  let active = (ctx.params && ctx.params.conv) || GROUP;
  const side = h('div', { class: 'side' });
  const title = h('h2', null, 'Messages');
  const list = h('div', { class: 'msgs', role: 'log', 'aria-live': 'polite' });
  const ta = h('textarea', { id: 'chat-in', rows: 2, maxlength: 4000, placeholder: 'Write a message' });
  const sendBtn = h('button', { class: 'btn pri' }, 'Send');
  const compose = h('div', { class: 'row' }, h('div', { style: 'flex:1 1 260px' }, ta), sendBtn);
  const root = h('div', { class: 'col' }, title, h('div', { class: 'split' }, side, h('div', { class: 'body col' }, list, compose)));

  async function loadConvs() {
    const rows = await q(sb.from('conversation_members').select('conversation_id, member_id'));
    const map = new Map();
    rows.forEach((r) => { if (!map.has(r.conversation_id)) map.set(r.conversation_id, []); map.get(r.conversation_id).push(r.member_id); });
    convs = [{ id: GROUP, label: 'Everyone', closed: false }];
    map.forEach((ids, cid) => {
      const other = ids.find((i) => i !== state.uid);
      convs.push({ id: cid, label: other ? nameOf(other) : 'Removed member', closed: !other });
    });
    renderSide();
  }
  function renderSide() {
    side.replaceChildren(h('p', { class: 'small muted' }, 'Conversations'));
    convs.forEach((c) => side.append(h('button', {
      class: 'btn sm', 'aria-pressed': c.id === active, style: c.id === active ? 'background:var(--text);color:var(--bg)' : '',
      onclick: () => { active = c.id; renderSide(); loadMessages(); },
    }, c.label)));
    const c = convs.find((x) => x.id === active);
    ta.disabled = sendBtn.disabled = !!(c && c.closed);
    title.textContent = c ? (c.id === GROUP ? 'Everyone' : c.label) : 'Messages';
  }

  async function loadMessages() {
    const cid = active;
    const near = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    const rows = await q(sb.from('messages').select('*').eq('conversation_id', cid).order('created_at', { ascending: false }).limit(150));
    if (cid !== active) return;
    const msgs = rows.filter((m) => !m.deleted_at).reverse();
    const ids = msgs.map((m) => m.id);
    const reacts = ids.length ? await q(sb.from('reactions').select('*').in('message_id', ids)) : [];
    list.replaceChildren();
    if (!msgs.length) list.append(h('p', { class: 'muted' }, 'No messages yet.'));
    msgs.forEach((m) => list.append(msgEl(m, reacts.filter((r) => r.message_id === m.id))));
    if (near) list.scrollTop = list.scrollHeight;
  }

  function msgEl(m, reacts) {
    const mine = m.sender_id === state.uid;
    const d = state.dir.get(m.sender_id);
    const head = h('div', { class: 'row small' }, h('strong', null, nameOf(m.sender_id)),
      d && d.status !== 'removed' ? deptTag(d.dept) : null, roleTag(d), h('span', { class: 'muted' }, fmt(m.created_at)));
    const counts = {};
    reacts.forEach((r) => { counts[r.emoji] = (counts[r.emoji] || 0) + 1; });
    const myReacts = new Set(reacts.filter((r) => r.member_id === state.uid).map((r) => r.emoji));
    const bar = h('div', { class: 'row' },
      EMOJI.map((e) => h('button', {
        class: 'react' + (myReacts.has(e) ? ' on' : ''), 'aria-pressed': myReacts.has(e), 'aria-label': 'React ' + e,
        onclick: () => attempt(async () => {
          if (myReacts.has(e)) await q(sb.from('reactions').delete().match({ message_id: m.id, member_id: state.uid, emoji: e }));
          else await q(sb.from('reactions').insert({ message_id: m.id, member_id: state.uid, emoji: e }));
          loadMessages();
        }),
      }, e + (counts[e] ? ' ' + counts[e] : ''))),
      h('button', { class: 'btn sm', onclick: () => attempt(async () => {
        await q(sb.from('stored_messages').upsert({ message_id: m.id, member_id: state.uid, body: m.body, sender_name: nameOf(m.sender_id), sent_at: m.created_at }));
      }, 'Saved to Stored.') }, 'Save'),
      mine ? h('button', { class: 'btn sm', onclick: () => attempt(async () => {
        await q(sb.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', m.id)); loadMessages();
      }, 'Moved to Trash.') }, 'Delete') : null,
      isHead() && m.conversation_id === GROUP ? h('button', { class: 'btn sm', onclick: () => attempt(async () => {
        await rpc('set_message_hidden', { p_id: m.id, p_hidden: !m.hidden }); loadMessages();
      }) }, m.hidden ? 'Unhide' : 'Hide') : null);
    return h('div', { class: 'msg' + (mine ? ' mine' : ''), style: m.hidden ? 'opacity:.6' : null }, head,
      m.hidden ? h('p', { class: 'small muted' }, 'Hidden from members by a Head.') : null, h('pre', null, m.body), bar);
  }

  async function send() {
    const body = ta.value.trim();
    if (!body) return;
    ta.value = '';
    let failed = false;
    await attempt(async () => { await q(sb.from('messages').insert({ conversation_id: active, sender_id: state.uid, body })); }).then((r) => { failed = r === undefined; });
    if (failed && !ta.value) ta.value = body;
    loadMessages();
  }
  sendBtn.addEventListener('click', send);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });

  const refresh = debounce(() => loadMessages().catch(() => {}), 250);
  const ch = sb.channel('chat-' + Math.random().toString(36).slice(2))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reactions' }, refresh)
    .subscribe();
  onLeave(() => sb.removeChannel(ch));
  // Fallback in case live updates are blocked: check for new messages every few seconds.
  const poll = setInterval(() => { if (!document.hidden) loadConvs().then(loadMessages).catch(() => {}); }, 6000);
  onLeave(() => clearInterval(poll));

  loadConvs().then(loadMessages).catch((e) => attempt(() => { throw e; }));
  return root;
}

export function storedView() {
  const list = h('div', { class: 'col' });
  async function load() {
    const rows = await q(sb.from('stored_messages').select('*').order('saved_at', { ascending: false }));
    list.replaceChildren();
    if (!rows.length) list.append(h('p', { class: 'muted' }, 'Nothing saved yet. Use Save under any message.'));
    rows.forEach((r) => list.append(h('div', { class: 'msg' },
      h('div', { class: 'row small' }, h('strong', null, r.sender_name), h('span', { class: 'muted' }, fmt(r.sent_at))),
      h('pre', null, r.body),
      h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => attempt(async () => {
        await q(sb.from('stored_messages').delete().match({ member_id: state.uid, message_id: r.message_id })); load();
      }) }, 'Remove')))));
  }
  load().catch((e) => attempt(() => { throw e; }));
  return h('div', { class: 'col' }, h('h2', null, 'Stored'), h('p', { class: 'muted' }, 'Messages you saved. Only you can see this list.'), list);
}

export function trashView() {
  const list = h('div', { class: 'col' });
  async function load() {
    const rows = await q(sb.from('messages').select('*').eq('sender_id', state.uid).not('deleted_at', 'is', null).order('deleted_at', { ascending: false }));
    list.replaceChildren();
    if (!rows.length) list.append(h('p', { class: 'muted' }, 'Trash is empty.'));
    rows.forEach((m) => list.append(h('div', { class: 'msg' },
      h('div', { class: 'small muted' }, 'Sent ' + fmt(m.created_at) + ' · deleted ' + fmt(m.deleted_at)),
      h('pre', null, m.body),
      h('div', { class: 'row' },
        h('button', { class: 'btn sm', onclick: () => attempt(async () => { await q(sb.from('messages').update({ deleted_at: null }).eq('id', m.id)); load(); }, 'Restored.') }, 'Restore'),
        h('button', { class: 'btn sm danger', onclick: () => attempt(async () => { await q(sb.from('messages').delete().eq('id', m.id)); load(); }) }, 'Delete forever')))));
  }
  load().catch((e) => attempt(() => { throw e; }));
  return h('div', { class: 'col' }, h('h2', null, 'Trash'), h('p', { class: 'muted' }, 'Messages you deleted. Restore them or delete them for good.'), list);
}
