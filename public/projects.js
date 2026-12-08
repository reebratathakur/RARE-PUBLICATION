import { sb, h, state, q, rpc, attempt, fmt, fmtDate, field, deptTag, nameOf, ROOMS, isHead } from './core.js';

const KINDS = {
  "Writers' Room": [['novel', 'Novel'], ['story', 'Story'], ['script', 'Script'], ['collaborative', 'Collaborative writing'], ['other', 'Other']],
  'Film Studio': [['film', 'Film'], ['animation', 'Animation'], ['script', 'Script'], ['other', 'Other']],
};
const DOC_KINDS_BY_ROOM = {
  "Writers' Room": [['story', 'Story or chapter'], ['script', 'Script'], ['notes', 'Notes']],
  'Film Studio': [['script', 'Script'], ['storyboard', 'Storyboard'], ['shotlist', 'Shot list'], ['breakdown', 'Scene breakdown'], ['callsheet', 'Call sheet'], ['casting', 'Casting notes'], ['locations', 'Location notes'], ['notes', 'Notes']],
};
const DOC_LABELS = { story: 'Story or chapter', script: 'Script', storyboard: 'Storyboard', notes: 'Notes', shotlist: 'Shot list', breakdown: 'Scene breakdown', callsheet: 'Call sheet', casting: 'Casting notes', locations: 'Location notes' };
const STAGES = [['development', 'Development'], ['pre_production', 'Pre-production'], ['production', 'Production'], ['post_production', 'Post-production'], ['released', 'Released']];
const STAGE_LABEL = Object.fromEntries(STAGES);
const TEAMS = [['writing', 'Writing'], ['direction', 'Direction'], ['camera', 'Camera'], ['sound', 'Sound'], ['editing', 'Editing'], ['vfx', 'VFX'], ['art', 'Art and design'], ['production', 'Production']];
const TEAM_LABEL = Object.fromEntries(TEAMS);
let curProject = null;

function allowedRooms() {
  if (isHead() || state.me.dept === 'Both') return ROOMS;
  return state.me.dept === 'Writer' ? [ROOMS[0]] : [ROOMS[1]];
}

export function projectsView() {
  const root = h('div', { class: 'col' });
  let openId = null;

  async function showList() {
    openId = null;
    const projects = await q(sb.from('projects').select('*').order('created_at', { ascending: false }));
    const prog = await q(sb.from('project_progress').select('*'));
    const pm = await q(sb.from('project_members').select('project_id, member_id'));
    const pmap = new Map(prog.map((p) => [p.project_id, p]));
    const mine = new Set(pm.filter((r) => r.member_id === state.uid).map((r) => r.project_id));

    const rooms = allowedRooms();
    const dept = h('select', { id: 'pr-dept' }, rooms.map((r) => h('option', { value: r }, r)));
    const kind = h('select', { id: 'pr-kind' });
    const fillKinds = () => kind.replaceChildren(...KINDS[dept.value].map(([v, l]) => h('option', { value: v }, l)));
    dept.addEventListener('change', fillKinds); fillKinds();
    const title = h('input', { id: 'pr-title', maxlength: 120 });
    const desc = h('textarea', { id: 'pr-desc', rows: 3, maxlength: 2000 });
    const due = h('input', { id: 'pr-due', type: 'date' });
    const form = h('form', { class: 'card col', onsubmit: (e) => {
      e.preventDefault();
      attempt(async () => {
        const id = await rpc('create_project', { p_dept: dept.value, p_kind: kind.value, p_title: title.value, p_description: desc.value, p_deadline: due.value || null });
        showDetail(id);
      }, 'Project created.');
    } }, h('h3', { style: 'font-size:22px' }, 'New project'),
      h('div', { class: 'row' }, field('Department', dept), field('Type', kind)), field('Title', title), field('Description', desc), field('Deadline (optional)', due),
      h('div', null, h('button', { class: 'btn pri', type: 'submit' }, 'Create project')));

    root.replaceChildren(h('h2', null, 'Projects'),
      ...rooms.map((room) => {
        const rows = projects.filter((p) => p.dept === room);
        return h('section', { class: 'col' }, h('h3', { style: 'font-size:26px' }, room),
          rows.length ? h('div', { class: 'grid' }, rows.map((p) => {
            const g = pmap.get(p.id) || { total: 0, done: 0 };
            const pct = g.total ? Math.round((g.done / g.total) * 100) : 0;
            return h('div', { class: 'card col' },
              h('div', { class: 'row' }, deptTag(p.dept), h('span', { class: 'tag ' + (p.status === 'active' ? 't-ok' : 't-warn') }, p.status), p.dept === 'Film Studio' ? h('span', { class: 'tag' }, STAGE_LABEL[p.stage || 'development']) : null, mine.has(p.id) ? h('span', { class: 'small muted' }, 'You are on this') : null),
              h('h3', { style: 'font-size:22px' }, p.title),
              p.deadline ? h('p', { class: 'small muted' }, 'Due ' + fmtDate(p.deadline)) : null,
              h('div', { class: 'bar', role: 'img', 'aria-label': pct + ' percent of tasks done' }, h('span', { style: `width:${pct}%` })),
              h('p', { class: 'small muted' }, `${g.done} of ${g.total} tasks done`),
              h('div', null, h('button', { class: 'btn sm', onclick: () => showDetail(p.id) }, 'Open')));
          })) : h('p', { class: 'muted' }, 'No projects yet.'));
      }), form);
  }

  async function showDetail(id, tab) {
    openId = id;
    tab = tab || 'tasks';
    const p = await q(sb.from('projects').select('*').eq('id', id).single());
    curProject = p;
    const members = await q(sb.from('project_members').select('*').eq('project_id', id));
    const meRow = members.find((m) => m.member_id === state.uid);
    const isMember = !!meRow || isHead();
    const isLead = (meRow && meRow.role === 'lead') || isHead();
    const prog = (await q(sb.from('project_progress').select('*').eq('project_id', id)))[0] || { total: 0, done: 0 };
    const pct = prog.total ? Math.round((prog.done / prog.total) * 100) : 0;

    const status = h('select', { id: 'pd-status', 'aria-label': 'Project status', disabled: !isLead },
      ['active', 'paused', 'done'].map((s) => h('option', { value: s, selected: p.status === s }, s)));
    status.addEventListener('change', () => attempt(async () => { await q(sb.from('projects').update({ status: status.value }).eq('id', id)); }, 'Status updated.'));

    const stage = p.dept === 'Film Studio' ? h('select', { id: 'pd-stage', 'aria-label': 'Production stage', disabled: !isLead },
      STAGES.map(([v, l]) => h('option', { value: v, selected: (p.stage || 'development') === v }, l))) : null;
    if (stage) stage.addEventListener('change', () => attempt(async () => { await q(sb.from('projects').update({ stage: stage.value }).eq('id', id)); }, 'Stage updated.'));

    const body = h('div', { class: 'col' });
    const tabs = h('div', { class: 'tabs' });
    const T = [['tasks', 'Tasks'], ['docs', 'Documents'], ['team', 'Team'], ['activity', 'Activity']];
    T.forEach(([k, l]) => tabs.append(h('button', { class: 'btn', 'aria-pressed': tab === k, onclick: () => showDetail(id, k) }, l)));

    root.replaceChildren(
      h('div', null, h('button', { class: 'btn sm', onclick: () => showList() }, 'All projects')),
      h('div', { class: 'row' }, deptTag(p.dept), h('h2', { style: 'margin:0' }, p.title)),
      p.description ? h('p', { class: 'muted' }, p.description) : null,
      isLead ? h('div', null, h('button', { class: 'btn sm danger', onclick: () => {
        if (!confirm('Delete "' + p.title + '"? All its tasks, documents and activity are erased for good. This cannot be undone.')) return;
        attempt(async () => { await q(sb.from('projects').delete().eq('id', id)); showList(); }, 'Project deleted.');
      } }, 'Delete project')) : null,
      h('div', { class: 'row' }, p.deadline ? h('span', { class: 'small muted' }, 'Due ' + fmtDate(p.deadline)) : null, stage, status),
      h('div', { class: 'bar', role: 'img', 'aria-label': pct + ' percent done' }, h('span', { style: `width:${pct}%` })),
      h('p', { class: 'small muted' }, `${prog.done} of ${prog.total} tasks done`),
      ...(isMember ? [tabs, body] : [h('p', { class: 'muted' }, 'You are not on this project. Ask a project lead to add you.')]));
    if (!isMember) return;
    if (tab === 'tasks') await tasksTab(body, id, members, isLead);
    if (tab === 'docs') await docsTab(body, id, isLead);
    if (tab === 'team') teamTab(body, id, p, members, isLead);
    if (tab === 'activity') await activityTab(body, id);
  }

  async function tasksTab(box, id, members, isLead) {
    const tasks = await q(sb.from('tasks').select('*').eq('project_id', id).order('created_at'));
    const t = h('input', { id: 'tk-title', maxlength: 200, placeholder: 'New task' });
    const who = h('select', { id: 'tk-who', 'aria-label': 'Assignee' }, h('option', { value: '' }, 'Unassigned'),
      members.map((m) => h('option', { value: m.member_id }, nameOf(m.member_id))));
    const due = h('input', { id: 'tk-due', type: 'date', 'aria-label': 'Due date' });
    const isFilm = curProject && curProject.dept === 'Film Studio';
    const team = isFilm ? h('select', { id: 'tk-team', 'aria-label': 'Team' }, h('option', { value: '' }, 'No team'), TEAMS.map(([v, l]) => h('option', { value: v }, l))) : null;
    const add = h('form', { class: 'row', onsubmit: (e) => {
      e.preventDefault();
      if (!t.value.trim()) return;
      attempt(async () => {
        await q(sb.from('tasks').insert({ project_id: id, title: t.value.trim(), assignee_id: who.value || null, due_date: due.value || null, team: team && team.value ? team.value : null, created_by: state.uid }));
        showDetail(id, 'tasks');
      });
    } }, h('div', { style: 'flex:2 1 220px' }, t), h('div', { style: 'flex:1 1 160px' }, who), h('div', { style: 'flex:1 1 150px' }, due), team ? h('div', { style: 'flex:1 1 150px' }, team) : null, h('button', { class: 'btn pri', type: 'submit' }, 'Add task'));
    box.replaceChildren(add);
    if (!tasks.length) box.append(h('p', { class: 'muted' }, 'No tasks yet.'));
    ['todo', 'doing', 'done'].forEach((st) => {
      const rows = tasks.filter((x) => x.status === st);
      if (!rows.length) return;
      box.append(h('h3', { style: 'font-size:20px' }, { todo: 'To do', doing: 'In progress', done: 'Done' }[st]));
      rows.forEach((x) => {
        const sel = h('select', { 'aria-label': 'Status of ' + x.title }, ['todo', 'doing', 'done'].map((s) => h('option', { value: s, selected: x.status === s }, s)));
        sel.addEventListener('change', () => attempt(async () => { await q(sb.from('tasks').update({ status: sel.value }).eq('id', x.id)); showDetail(id, 'tasks'); }));
        const overdue = x.due_date && x.status !== 'done' && new Date(x.due_date) < new Date(new Date().toDateString());
        box.append(h('div', { class: 'card row between' },
          h('div', { class: 'col', style: 'gap:4px' }, h('strong', null, x.title),
            h('span', { class: 'small muted' }, (x.team ? TEAM_LABEL[x.team] + ' · ' : '') + (x.assignee_id ? nameOf(x.assignee_id) : 'Unassigned') + (x.due_date ? ' · due ' + fmtDate(x.due_date) : ''), overdue ? h('span', { class: 't-bad' }, ' (overdue)') : null)),
          h('div', { class: 'row' }, sel, isLead ? h('button', { class: 'btn sm danger', onclick: () => attempt(async () => { await q(sb.from('tasks').delete().eq('id', x.id)); showDetail(id, 'tasks'); }) }, 'Delete') : null)));
      });
    });
  }

  async function docsTab(box, id, isLead) {
    const docs = await q(sb.from('project_docs').select('id, kind, title, review_status, version, updated_at, updated_by').eq('project_id', id).order('updated_at', { ascending: false }));
    const kind = h('select', { id: 'dc-kind' }, (DOC_KINDS_BY_ROOM[curProject ? curProject.dept : "Writers' Room"]).map(([v, l]) => h('option', { value: v }, l)));
    const title = h('input', { id: 'dc-title', maxlength: 120, placeholder: 'Title' });
    const add = h('form', { class: 'row', onsubmit: (e) => {
      e.preventDefault();
      if (!title.value.trim()) return;
      attempt(async () => {
        const r = await q(sb.from('project_docs').insert({ project_id: id, kind: kind.value, title: title.value.trim() }).select().single());
        openDoc(box, id, r.id, isLead);
      });
    } }, h('div', { style: 'flex:1 1 160px' }, kind), h('div', { style: 'flex:2 1 220px' }, title), h('button', { class: 'btn pri', type: 'submit' }, 'New document'));
    box.replaceChildren(add);
    if (!docs.length) box.append(h('p', { class: 'muted' }, 'No documents yet. Add a story, script or storyboard.'));
    docs.forEach((d) => box.append(h('div', { class: 'card row between' },
      h('div', { class: 'col', style: 'gap:4px' }, h('strong', null, d.title),
        h('span', { class: 'small muted' }, `${DOC_LABELS[d.kind] || d.kind} · v${d.version} · ${fmt(d.updated_at)} · ${d.updated_by ? nameOf(d.updated_by) : ''}`)),
      h('div', { class: 'row' }, h('span', { class: 'tag ' + ({ approved: 't-ok', submitted: 't-warn', changes_requested: 't-bad', draft: '' }[d.review_status]) }, d.review_status.replace('_', ' ')),
        h('button', { class: 'btn sm', onclick: () => openDoc(box, id, d.id, isLead) }, 'Open')))));
  }

  async function openDoc(box, pid, did, isLead) {
    const d = await q(sb.from('project_docs').select('*').eq('id', did).single());
    const reviews = await q(sb.from('doc_reviews').select('*').eq('doc_id', did).order('created_at', { ascending: false }));
    let version = d.version;
    const title = h('input', { id: 'ed-title', maxlength: 120, value: d.title });
    const text = h('textarea', { id: 'ed-body', rows: 18 }, d.body);
    const saveEdit = (extra) => attempt(async () => {
      const rows = await q(sb.from('project_docs').update({ title: title.value.trim() || d.title, body: text.value, ...(extra || {}) }).eq('id', did).eq('version', version).select());
      if (!rows.length) throw new Error('Someone else changed this document. Reopen it to see their changes.');
      version = rows[0].version;
      if (extra) openDoc(box, pid, did, isLead);
    }, extra ? 'Submitted for review.' : 'Saved.');
    const comment = h('textarea', { id: 'rv-comment', rows: 3, placeholder: 'Comment for the writer' });
    const review = (verdict) => attempt(async () => { await rpc('review_doc', { p_doc: did, p_verdict: verdict, p_comment: comment.value }); openDoc(box, pid, did, isLead); }, 'Review saved.');
    box.replaceChildren(
      h('div', null, h('button', { class: 'btn sm', onclick: () => docsTab(box, pid, isLead) }, 'All documents')),
      h('div', { class: 'row' }, h('span', { class: 'tag' }, d.kind), h('span', { class: 'tag ' + ({ approved: 't-ok', submitted: 't-warn', changes_requested: 't-bad', draft: '' }[d.review_status]) }, d.review_status.replace('_', ' ')), h('span', { class: 'small muted' }, 'Version ' + d.version)),
      field('Title', title), field('Text', text),
      h('div', { class: 'row' }, h('button', { class: 'btn pri', onclick: () => saveEdit() }, 'Save'),
        ['draft', 'changes_requested'].includes(d.review_status) ? h('button', { class: 'btn', onclick: () => saveEdit({ review_status: 'submitted' }) }, 'Submit for review') : null,
        isLead ? h('button', { class: 'btn sm danger', onclick: () => attempt(async () => { await q(sb.from('project_docs').delete().eq('id', did)); docsTab(box, pid, isLead); }) }, 'Delete') : null),
      isLead && d.review_status === 'submitted' ? h('div', { class: 'card col' }, h('h3', { style: 'font-size:20px' }, 'Review'), field('Comment', comment),
        h('div', { class: 'row' }, h('button', { class: 'btn pri sm', onclick: () => review('approved') }, 'Approve'), h('button', { class: 'btn sm', onclick: () => review('changes_requested') }, 'Request changes'))) : null,
      reviews.length ? h('div', { class: 'col' }, h('h3', { style: 'font-size:20px' }, 'Reviews'),
        reviews.map((r) => h('div', { class: 'msg' }, h('div', { class: 'small' }, h('strong', null, nameOf(r.reviewer_id)), ' · ' + r.verdict.replace('_', ' ') + ' · ' + fmt(r.created_at)), r.comment ? h('p', null, r.comment) : null))) : null);
  }

  function teamTab(box, id, p, members, isLead) {
    box.replaceChildren(...members.map((m) => h('div', { class: 'card row between' },
      h('div', null, h('strong', null, nameOf(m.member_id)), ' ', h('span', { class: 'tag' }, m.role)),
      isLead && m.member_id !== p.created_by ? h('button', { class: 'btn sm danger', onclick: () => attempt(async () => { await rpc('remove_project_member', { p_project: id, p_member: m.member_id }); showDetail(id, 'team'); }) }, 'Remove') : null)));
    if (isLead) {
      const inTeam = new Set(members.map((m) => m.member_id));
      const eligible = [...state.dir.values()].filter((d) => d.status === 'approved' && !inTeam.has(d.id)
        && (d.is_perm_head || (p.dept === ROOMS[0] ? ['Writer', 'Both'] : ['Filmmaker', 'Both']).includes(d.dept)));
      const sel = h('select', { id: 'tm-who', 'aria-label': 'Member to add' }, eligible.map((d) => h('option', { value: d.id }, d.name)));
      const role = h('select', { id: 'tm-role', 'aria-label': 'Role' }, h('option', { value: 'member' }, 'Member'), h('option', { value: 'lead' }, 'Lead'));
      box.append(h('div', { class: 'card row' }, h('div', { style: 'flex:2 1 200px' }, sel), h('div', { style: 'flex:1 1 120px' }, role),
        h('button', { class: 'btn pri', onclick: () => { if (!sel.value) return; attempt(async () => { await rpc('add_project_member', { p_project: id, p_member: sel.value, p_role: role.value }); showDetail(id, 'team'); }, 'Added.'); } }, 'Add to project')));
    }
  }

  async function activityTab(box, id) {
    const rows = await q(sb.from('project_activity').select('*').eq('project_id', id).order('created_at', { ascending: false }).limit(60));
    box.replaceChildren(...(rows.length ? rows.map((r) => h('div', { class: 'msg' }, h('p', null, r.body), h('span', { class: 'small muted' }, fmt(r.created_at)))) : [h('p', { class: 'muted' }, 'No activity yet.')]));
  }

  showList().catch((e) => attempt(() => { throw e; }));
  return root;
}
