import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

export const DEPTS = ['Writer', 'Filmmaker', 'Both'];
export const ROOMS = ["Writers' Room", 'Film Studio'];
export const CATS = ['Novel', 'Short story', 'Poem', 'Script', 'Screenplay', 'Storyboard', 'Animation', 'Essay', 'Other'];
export const EMOJI = ['\u{1F44D}', '❤️', '\u{1F602}', '\u{1F525}'];

// Shared app state, filled in by main.js
export const state = { uid: null, me: null, dir: new Map(), cleanups: [] };

export const isPerm = () => state.me && state.me.role === 'head';
export const isTemp = () => state.me && state.me.role === 'temp_head' && new Date(state.me.temp_until) > new Date();
export const isHead = () => isPerm() || isTemp();

/** Tiny DOM builder. Text is always inserted as text, never as HTML. */
export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v === false || v == null) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'value') e.value = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
  }
  add(e, kids);
  return e;
}
function add(e, c) {
  if (c == null || c === false) return;
  if (Array.isArray(c)) { c.forEach((x) => add(e, x)); return; }
  e.append(c.nodeType ? c : document.createTextNode(String(c)));
}

export const fmt = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const fmtDate = (t) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

export function toast(msg) {
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 4500);
}
export function errText(e) {
  const m = (e && (e.message || e.error_description || e.error)) || 'Something went wrong. Try again.';
  return String(m).replace(/^.*?: (?=[A-Z])/, '');
}
/** Run an async action, show errors as a toast. Returns undefined on failure. */
export async function attempt(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r === undefined ? true : r; }
  catch (e) { toast(errText(e)); return undefined; }
}
export async function q(promise) {
  const { data, error } = await promise;
  if (error) throw error;
  return data;
}
export const rpc = (name, args) => q(sb.rpc(name, args || {}));

export async function callAuth(action, payload) {
  const { data: { session } } = await sb.auth.getSession();
  // Only send an Authorization header when signed in. New-style publishable keys are not JWTs,
  // so signed-out calls rely on the apikey header alone.
  const headers = { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY };
  if (session) headers.Authorization = `Bearer ${session.access_token}`;
  const res = await fetch(`${SUPABASE_URL}/functions/v1/auth`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, ...payload }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(body.error || 'Request failed.');
  return body;
}

export function field(label, input) { return h('label', null, label, input); }
export function deptTag(d) { return h('span', { class: 't-' + d.replace(/\W/g, '') + ' tag' }, d); }

export async function loadDirectory() {
  const rows = await q(sb.from('member_directory').select('*'));
  state.dir = new Map(rows.map((r) => [r.id, r]));
  return state.dir;
}
export function nameOf(id) { const m = state.dir.get(id); return m ? m.name : 'Member'; }
export function roleTag(m) {
  if (!m) return null;
  if (m.is_perm_head) return h('span', { class: 'tag t-head' }, 'Head');
  if (m.is_temp_head) return h('span', { class: 'tag t-head' }, 'Temporary Head');
  return null;
}
export function presenceText(m) {
  if (m.online) return h('span', null, h('span', { class: 'dot' }), 'Online');
  if (!m.last_seen) return 'Last seen hidden';
  return 'Last seen ' + fmt(m.last_seen);
}
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
/** Register something to clean up when the user leaves the current view. */
export function onLeave(fn) { state.cleanups.push(fn); }
export function runCleanups() { state.cleanups.splice(0).forEach((f) => { try { f(); } catch (_) {} }); }
