import { sb, h, state, q, rpc, attempt, fmt, field, deptTag, nameOf, ROOMS, CATS, isHead } from './core.js';

export function statusTag(w) {
  const s = w.review_status;
  return h('span', { class: 'tag ' + (s === 'approved' ? 't-ok' : s === 'pending' ? 't-warn' : 't-bad') }, s);
}
const isLive = (w) => w.approved_version != null && !w.hidden && w.visibility !== 'private';

export function libraryView() {
  let mode = 'browse';
  const tabs = h('div', { class: 'tabs' });
  const cat = h('select', { id: 'lb-cat', 'aria-label': 'Category' }, h('option', { value: '' }, 'All categories'), CATS.map((c) => h('option', { value: c }, c)));
  const room = h('select', { id: 'lb-room', 'aria-label': 'Department' }, h('option', { value: '' }, 'Both departments'), ROOMS.map((r) => h('option', { value: r }, r)));
  const filters = h('div', { class: 'row' }, cat, room);
  const out = h('div', { class: 'col' });
  cat.addEventListener('change', render); room.addEventListener('change', render);

  function setTabs() {
    tabs.replaceChildren(...[['browse', 'Browse'], ['mine', 'My submissions'], ['submit', 'Submit work']].map(([k, l]) =>
      h('button', { class: 'btn', 'aria-pressed': mode === k, onclick: () => { mode = k; render(); } }, l)));
    filters.hidden = mode !== 'browse';
  }

  async function render() {
    setTabs();
    if (mode === 'submit') { out.replaceChildren(submitForm(() => { mode = 'mine'; render(); })); return; }
    const works = await q(sb.from('works').select('*').order('updated_at', { ascending: false }));
    const ratings = works.length ? await q(sb.from('work_ratings').select('*').in('work_id', works.map((w) => w.id))) : [];
    let rows = works;
    if (mode === 'mine') rows = works.filter((w) => w.author_id === state.uid);
    else rows = works.filter((w) => isLive(w) && (!cat.value || w.category === cat.value) && (!room.value || w.dept === room.value));
    out.replaceChildren();
    if (!rows.length) out.append(h('p', { class: 'muted' }, mode === 'mine' ? 'You have not submitted anything yet.' : 'Nothing published here yet.'));
    rows.forEach((w) => out.append(workCard(w, ratings.filter((r) => r.work_id === w.id), render)));
  }
  render().catch((e) => attempt(() => { throw e; }));
  return h('div', { class: 'col' }, h('h2', null, 'RARE Library'), tabs, filters, out);
}

function submitForm(done) {
  const title = h('input', { id: 's-title', maxlength: 120 });
  const cat = h('select', { id: 's-cat' }, CATS.map((c) => h('option', { value: c }, c)));
  const room = h('select', { id: 's-room' }, ROOMS.map((r) => h('option', { value: r }, r)));
  const body = h('textarea', { id: 's-body', rows: 12, placeholder: 'Paste the text of your work' });
  return h('form', { class: 'card col', onsubmit: (e) => {
    e.preventDefault();
    if (!title.value.trim() || !body.value.trim()) return attempt(() => { throw new Error('Add a title and the text of your work.'); });
    attempt(async () => { await rpc('submit_work', { p_title: title.value, p_category: cat.value, p_dept: room.value, p_body: body.value }); done(); }, 'Submitted for review.');
  } }, field('Title', title), h('div', { class: 'row' }, field('Category', cat), field('Department', room)), field('Text', body),
    h('div', null, h('button', { class: 'btn pri', type: 'submit' }, 'Submit for review')));
}

export function workCard(w, ratings, refresh) {
  const mine = w.author_id === state.uid;
  const open = h('div', { class: 'col', hidden: true });
  const avg = ratings.length ? ratings.reduce((s, r) => s + r.stars, 0) / ratings.length : 0;

  async function fill() {
    const versions = await q(sb.from('work_versions').select('*').eq('work_id', w.id).order('n'));
    open.replaceChildren();
    const shown = mine || isHead() ? versions[versions.length - 1] : versions[0];
    if (shown) open.append(h('div', { class: 'work' }, h('p', { class: 'small muted' }, 'Version ' + shown.n), h('pre', null, shown.body)));
    if (versions.length > 1) {
      open.append(h('div', { class: 'col' }, h('p', { class: 'small muted' }, 'Earlier versions'),
        versions.slice(0, -1).map((v) => h('details', null, h('summary', null, `Version ${v.n} (${fmt(v.created_at)})`), h('div', { class: 'work' }, h('pre', null, v.body))))));
    }
    if (mine) {
      const nb = h('textarea', { id: 'nv-' + w.id, rows: 6, placeholder: 'Paste the new version' });
      open.append(h('div', { class: 'col' }, field('Upload a new version', nb), h('div', null, h('button', { class: 'btn sm', onclick: () => {
        if (!nb.value.trim()) return;
        attempt(async () => { await rpc('add_work_version', { p_work: w.id, p_body: nb.value }); refresh(); }, 'New version sent for review.');
      } }, 'Add version'))));
    } else if (isLive(w)) {
      const mineR = ratings.find((r) => r.member_id === state.uid);
      const stars = h('select', { id: 'r-' + w.id, 'aria-label': 'Rating' }, [5, 4, 3, 2, 1].map((n) => h('option', { value: n, selected: mineR && mineR.stars === n }, n + (n === 1 ? ' star' : ' stars'))));
      const tx = h('textarea', { id: 'rt-' + w.id, rows: 2, placeholder: 'Write a short review' }, mineR ? mineR.review : '');
      open.append(h('div', { class: 'col' }, stars, tx, h('div', null, h('button', { class: 'btn sm', onclick: () => attempt(async () => {
        await q(sb.from('work_ratings').upsert({ work_id: w.id, member_id: state.uid, stars: parseInt(stars.value, 10), review: tx.value.trim() }));
        refresh();
      }, 'Review saved.') }, 'Save review'))));
    }
    ratings.filter((r) => r.review).forEach((r) => open.append(h('div', { class: 'msg' },
      h('div', { class: 'small' }, h('strong', null, nameOf(r.member_id)), ` · ${r.stars}/5`), h('p', null, r.review))));
  }

  const tog = h('button', { class: 'btn sm', 'aria-expanded': false, onclick: () => {
    open.hidden = !open.hidden; tog.setAttribute('aria-expanded', String(!open.hidden)); tog.textContent = open.hidden ? 'Read' : 'Close';
    if (!open.hidden) fill().catch((e) => attempt(() => { throw e; }));
  } }, 'Read');

  return h('div', { class: 'card col' },
    h('div', { class: 'row' }, h('h3', { style: 'font-size:24px' }, w.title), mine ? statusTag(w) : null, w.hidden ? h('span', { class: 'tag t-bad' }, 'hidden') : null),
    h('div', { class: 'row small muted' }, nameOf(w.author_id), deptTag(w.dept), w.category, 'v' + w.latest_version, w.visibility,
      ratings.length ? `${avg.toFixed(1)}/5 (${ratings.length})` : null),
    h('div', null, tog), open);
}
