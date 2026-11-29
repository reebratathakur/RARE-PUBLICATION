import { sb, h, state, field, DEPTS, toast, errText, callAuth, q, rpc, loadDirectory, runCleanups, isHead, fmt, onLeave } from './core.js';
import { chatView, storedView, trashView } from './chat.js';
import { notesView, notifsView, profileView, membersView } from './personal.js';
import { projectsView } from './projects.js';
import { libraryView } from './library.js';
import { headsView } from './heads.js';

const app = document.getElementById('app');
let navBtns = {};
let current = 'chat';
let timers = [];
let channels = [];

/* ------------------------------------------------------------------ boot */

async function start() {
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') { teardown(); landing(); } });
  const { data: { session } } = await sb.auth.getSession();
  if (session) await enter(); else landing();
}

function teardown() {
  document.removeEventListener('visibilitychange', onVisible);
  runCleanups();
  timers.forEach(clearInterval); timers = [];
  channels.forEach((c) => sb.removeChannel(c)); channels = [];
  state.uid = null; state.me = null; state.dir = new Map();
}

async function enter() {
  try {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return landing();
    state.uid = user.id;
    const me = await q(sb.from('members').select('*').eq('id', user.id).maybeSingle());
    if (!me) { await sb.auth.signOut(); return landing('That account no longer exists.'); }
    state.me = me;
    if (me.status === 'approved') return shell();
    return statusScreen(me);
  } catch (e) {
    landing(errText(e));
  }
}

/* --------------------------------------------------------------- landing */

function landing(message) {
  teardown();
  const box = h('div', { class: 'wide' });
  const works = h('div', { class: 'grid' });
  function home() {
    box.replaceChildren(
      h('header', { class: 'row between' }, h('div', { class: 'mast' }, 'RARE Publications'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', onclick: loginForm }, 'Log in'),
          h('button', { class: 'btn pri', onclick: applyForm }, 'Apply to join'))),
      message ? h('p', { class: 'err', role: 'alert' }, message) : null,
      h('section', { class: 'col' },
        h('h1', { class: 'hero' }, 'Writers and filmmakers, building original work together.'),
        h('p', { class: 'muted', style: 'max-width:620px;font-size:18px' },
          'RARE Publications is a private creative organisation with two departments, the Writers’ Room and the Film Studio. Members develop original work, collaborate and publish. Applications are reviewed by the Heads.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn pri', onclick: applyForm }, 'Apply to join'),
          h('button', { class: 'btn', onclick: claimForm }, 'I have a founder code'))),
      h('section', { class: 'col' }, h('h2', null, 'Published by RARE'), works),
    );
    loadPublic(works);
  }
  function back() { return h('button', { class: 'btn', type: 'button', onclick: home }, 'Back'); }

  function loginForm() {
    const name = h('input', { id: 'l-name', autocomplete: 'name', maxlength: 60 });
    const dept = h('select', { id: 'l-dept' }, DEPTS.map((d) => h('option', { value: d }, d)));
    const pw = h('input', { id: 'l-pw', type: 'password', autocomplete: 'current-password' });
    const pwBox = h('div', { hidden: true }, field('Password', pw));
    const err = h('p', { class: 'err', role: 'alert' });
    const go = h('button', { class: 'btn pri', type: 'submit' }, 'Log in');
    let needsPw = false;
    const form = h('form', {
      class: 'col',
      onsubmit: async (ev) => {
        ev.preventDefault(); err.textContent = ''; go.disabled = true;
        try {
          const r = await callAuth('login', { name: name.value, dept: dept.value });
          if (r.needsPassword) {
            if (!needsPw) { needsPw = true; pwBox.hidden = false; pw.focus(); err.textContent = 'Enter your password to continue.'; return; }
            const { error } = await sb.auth.signInWithPassword({ email: r.email, password: pw.value });
            if (error) throw new Error('That password is not correct.');
          } else {
            const { error } = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'magiclink' });
            if (error) throw error;
          }
          await enter();
        } catch (e) { err.textContent = errText(e); } finally { go.disabled = false; }
      },
    }, field('Full name', name), field('Job', dept), pwBox, err, h('div', { class: 'row' }, go, back()));
    box.replaceChildren(h('div', { class: 'mast' }, 'RARE Publications'), h('h1', null, 'Log in'),
      h('p', { class: 'muted' }, 'Members log in with their full name and job. Heads, and anyone who has set a password, also enter their password.'), form);
  }

  function applyForm() {
    const name = h('input', { id: 'a-name', maxlength: 60, autocomplete: 'name' });
    const user = h('input', { id: 'a-user', maxlength: 20, placeholder: 'letters, numbers, underscore' });
    const dept = h('select', { id: 'a-dept' }, DEPTS.map((d) => h('option', { value: d }, d)));
    const err = h('p', { class: 'err', role: 'alert' });
    const go = h('button', { class: 'btn pri', type: 'submit' }, 'Send application');
    const form = h('form', {
      class: 'col',
      onsubmit: async (ev) => {
        ev.preventDefault(); err.textContent = ''; go.disabled = true;
        try {
          await callAuth('apply', { name: name.value, username: user.value, dept: dept.value });
          const r = await callAuth('login', { name: name.value, dept: dept.value });
          const { error } = await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'magiclink' });
          if (error) throw error;
          await enter();
        } catch (e) { err.textContent = errText(e); } finally { go.disabled = false; }
      },
    }, field('Full name', name), field('Username', user), field('Department', dept), err, h('div', { class: 'row' }, go, back()));
    box.replaceChildren(h('div', { class: 'mast' }, 'RARE Publications'), h('h1', null, 'Apply to join'),
      h('p', { class: 'muted' }, 'A Head reviews every application. You will be Pending until then.'), form);
  }

  function claimForm() {
    const code = h('input', { id: 'c-code', autocomplete: 'off', placeholder: 'XXXX-XXXX-XXXX' });
    const name = h('input', { id: 'c-name', maxlength: 60 });
    const user = h('input', { id: 'c-user', maxlength: 20 });
    const pw = h('input', { id: 'c-pw', type: 'password', autocomplete: 'new-password' });
    const err = h('p', { class: 'err', role: 'alert' });
    const go = h('button', { class: 'btn pri', type: 'submit' }, 'Redeem founder code');
    const form = h('form', {
      class: 'col',
      onsubmit: async (ev) => {
        ev.preventDefault(); err.textContent = ''; go.disabled = true;
        try {
          const r = await callAuth('claim_head', { code: code.value, name: name.value, username: user.value, password: pw.value });
          const { error } = await sb.auth.signInWithPassword({ email: r.email, password: pw.value });
          if (error) throw error;
          await enter();
        } catch (e) { err.textContent = errText(e); } finally { go.disabled = false; }
      },
    }, field('Founder code', code), field('Full name', name), field('Username', user),
      field('Password (at least 10 characters)', pw), err, h('div', { class: 'row' }, go, back()));
    box.replaceChildren(h('div', { class: 'mast' }, 'RARE Publications'), h('h1', null, 'Founder code'),
      h('p', { class: 'muted' }, 'Enter the one-time code to take a permanent Head seat. The code works once.'), form);
  }

  home();
  app.replaceChildren(box);
}

async function loadPublic(into) {
  const { data, error } = await sb.from('public_works').select('*').order('updated_at', { ascending: false }).limit(12);
  into.replaceChildren();
  if (error || !data || !data.length) { into.append(h('p', { class: 'muted' }, 'Nothing has been made public yet.')); return; }
  data.forEach((w) => into.append(h('article', { class: 'card col' },
    h('div', { class: 'row' }, h('span', { class: 'tag t-' + w.dept.replace(/\W/g, '') }, w.dept), h('span', { class: 'small muted' }, w.category)),
    h('h3', { style: 'font-size:24px' }, w.title), h('p', { class: 'small muted' }, 'By ' + w.author),
    h('p', { class: 'small' }, w.body.length > 220 ? w.body.slice(0, 220) + '…' : w.body))));
}

/* ---------------------------------------------------------- status screens */

function statusScreen(me) {
  teardown();
  state.uid = me.id; state.me = me;
  const text = {
    pending: 'A Head will review your application. This page updates when you are approved.',
    rejected: 'Your application was not approved.',
    suspended: 'Your access is suspended. Contact a Head.',
    removed: 'Your access to the organisation has ended.',
  }[me.status] || 'You do not have access.';
  const out = h('button', { class: 'btn', onclick: () => sb.auth.signOut() }, 'Log out');
  app.replaceChildren(h('div', { class: 'gate' }, h('div', { class: 'mast' }, 'RARE Publications'),
    h('h1', null, me.status === 'pending' ? 'Application received' : 'No access'),
    h('p', { class: 'muted' }, text), h('p', { class: 'small muted' }, `${me.name} · ${me.dept}`), h('div', null, out)));
  if (me.status === 'pending' || me.status === 'suspended') {
    const t = setInterval(async () => {
      const { data } = await sb.from('members').select('status').eq('id', me.id).maybeSingle();
      if (data && data.status !== me.status) { clearInterval(t); enter(); }
    }, 15000);
    timers.push(t);
  }
}

/* ------------------------------------------------------------------ shell */

const NAV = [
  ['chat', 'Messages'], ['members', 'Members'], ['projects', 'Projects'], ['library', 'RARE Library'],
  ['notes', 'Notes'], ['stored', 'Stored'], ['trash', 'Trash'], ['notifs', 'Notifications'], ['profile', 'Profile'],
];
const VIEWS = {
  chat: chatView, members: membersView, projects: projectsView, library: libraryView, notes: notesView,
  stored: storedView, trash: trashView, notifs: notifsView, profile: profileView, heads: headsView,
};

async function shell() {
  teardown();
  const { data: { user } } = await sb.auth.getUser();
  state.uid = user.id;
  state.me = await q(sb.from('members').select('*').eq('id', user.id).single());
  await loadDirectory().catch(() => {});

  const items = NAV.slice();
  if (isHead()) items.push(['heads', 'Heads’ Space']);
  navBtns = {};
  const rail = h('nav', { class: 'rail', 'aria-label': 'Main' }, h('div', { class: 'mast' }, 'RARE Publications'));
  items.forEach(([key, label]) => {
    const b = h('button', { class: 'nav', onclick: () => go(key) }, h('span', null, label), h('span', { class: 'badge', hidden: true }));
    navBtns[key] = b; rail.append(b);
  });
  rail.append(h('div', { class: 'spacer' }), h('button', { class: 'nav', onclick: () => sb.auth.signOut() }, 'Log out'));
  app.replaceChildren(h('div', { class: 'shell' }, rail, h('main', { class: 'main', id: 'main' })));

  go(current in VIEWS && (current !== 'heads' || isHead()) ? current : 'chat');
  presence();
  timers.push(setInterval(presence, 240000));
  timers.push(setInterval(() => loadDirectory().catch(() => {}), 60000));
  document.addEventListener('visibilitychange', onVisible);
  watchNotifications();
  watchSelf();
}
function onVisible() { if (!document.hidden && state.uid) presence(); }
async function presence() { try { await rpc('touch_presence'); } catch (_) {} }

export function go(key, params) {
  if (!VIEWS[key]) key = 'chat';
  current = key;
  runCleanups();
  const main = document.getElementById('main');
  if (!main) return;
  main.replaceChildren(VIEWS[key]({ go, params: params || {} }));
  for (const k of Object.keys(navBtns)) navBtns[k].setAttribute('aria-current', k === key ? 'page' : 'false');
  window.scrollTo(0, 0);
}

async function refreshBadges() {
  const { count } = await sb.from('notifications').select('id', { count: 'exact', head: true }).eq('member_id', state.uid).is('read_at', null);
  setBadge('notifs', count || 0);
  if (isHead()) {
    const r = await sb.from('members').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    setBadge('heads', r.count || 0);
  }
}
function setBadge(key, n) {
  const b = navBtns[key] && navBtns[key].querySelector('.badge');
  if (b) { b.hidden = !n; b.textContent = n; }
}
function watchNotifications() {
  refreshBadges();
  const ch = sb.channel('notifs-' + state.uid)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `member_id=eq.${state.uid}` }, refreshBadges)
    .subscribe();
  channels.push(ch);
}
/** If this member's own row changes (approved, suspended, became or stopped being a Head), reload. */
function watchSelf() {
  const ch = sb.channel('self-' + state.uid)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'members', filter: `id=eq.${state.uid}` }, async (p) => {
      const n = p.new || {};
      const before = state.me;
      if (n.status !== before.status || n.role !== before.role) { await enter(); }
    })
    .subscribe();
  channels.push(ch);
}

start();
