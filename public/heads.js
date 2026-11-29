import { sb, h, state, q, rpc, attempt, toast, fmt, fmtDate, field, deptTag, roleTag, nameOf, loadDirectory, isPerm, isHead } from './core.js';
import { workCard, statusTag } from './library.js';

/** Open votes to remove a permanent Head. Shown to every approved member (Members page) and in Heads' Space. */
export async function votesPanel(onChange) {
  const props = await q(sb.from('removal_proposals').select('*').eq('status', 'open'));
  if (!props.length) return null;
  const votes = await q(sb.from('removal_votes').select('*').in('proposal_id', props.map((p) => p.id)));
  const box = h('div', { class: 'card col' }, h('h3', { style: 'font-size:22px' }, 'Open vote'));
  props.forEach((p) => {
    const v = votes.filter((x) => x.proposal_id === p.id);
    const yes = v.filter((x) => x.vote_yes).length, no = v.length - yes;
    const mine = v.find((x) => x.voter_id === state.uid);
    const target = p.target_id === state.uid;
    box.append(h('div', { class: 'col' },
      h('p', null, `Remove ${nameOf(p.target_id)} as permanent Head? Proposed by ${nameOf(p.proposed_by)} on ${fmtDate(p.created_at)}.`),
      h('p', { class: 'small muted' }, `${yes} yes, ${no} no. It passes when the other Head and a majority of approved members vote yes.`),
      target ? h('p', { class: 'small muted' }, 'You cannot vote on your own removal.') : h('div', { class: 'row' },
        h('button', { class: 'btn sm' + (mine && mine.vote_yes ? ' pri' : ''), onclick: () => cast(p.id, true) }, 'Vote yes'),
        h('button', { class: 'btn sm' + (mine && !mine.vote_yes ? ' pri' : ''), onclick: () => cast(p.id, false) }, 'Vote no'),
        p.proposed_by === state.uid ? h('button', { class: 'btn sm danger', onclick: () => attempt(async () => { await rpc('cancel_head_removal', { p_proposal: p.id }); onChange(); }) }, 'Cancel vote') : null)));
  });
  async function cast(id, yes) {
    const r = await attempt(() => rpc('vote_head_removal', { p_proposal: id, p_yes: yes }));
    if (r === 'passed') toast('The vote passed. The Head seat is now open.');
    if (r === 'failed') toast('The vote failed.');
    onChange();
  }
  return box;
}

export function headsView(ctx) {
  let tab = 'apps';
  const tabs = h('div', { class: 'tabs' });
  const out = h('div', { class: 'col' });
  const T = [['apps', 'Applications'], ['members', 'Members'], ['library', 'Library review'], ['lead', 'Leadership'], ['activity', 'Activity']];

  async function render() {
    tabs.replaceChildren(...T.map(([k, l]) => h('button', { class: 'btn', 'aria-pressed': tab === k, onclick: () => { tab = k; render(); } }, l)));
    out.replaceChildren(h('p', { class: 'muted' }, 'Loading'));
    await loadDirectory().catch(() => {});
    const body = await ({ apps, members, library, lead, activity }[tab])();
    out.replaceChildren(body);
  }

  async function apps() {
    const rows = await q(sb.from('members').select('*').eq('status', 'pending').order('created_at'));
    const box = h('div', { class: 'col' });
    if (!rows.length) box.append(h('p', { class: 'muted' }, 'No applications waiting.'));
    rows.forEach((m) => box.append(h('div', { class: 'card col' },
      h('div', { class: 'row' }, h('strong', null, m.name), deptTag(m.dept)),
      h('div', { class: 'small muted' }, '@' + m.username + ' · applied ' + fmt(m.created_at)),
      h('div', { class: 'row' },
        h('button', { class: 'btn pri sm', onclick: () => attempt(async () => { await rpc('review_member', { p_target: m.id, p_action: 'approve' }); render(); }, 'Approved.') }, 'Approve'),
        h('button', { class: 'btn danger sm', onclick: () => attempt(async () => { await rpc('review_member', { p_target: m.id, p_action: 'reject' }); render(); }, 'Rejected.') }, 'Reject')))));
    return box;
  }

  async function members() {
    const rows = await q(sb.from('members').select('*').in('status', ['approved', 'suspended']).order('name'));
    const box = h('div', { class: 'col' });
    rows.forEach((m) => {
      const d = state.dir.get(m.id);
      const protectedRow = m.id === state.uid || (d && d.is_perm_head);
      const act = (action, label, cls, confirmText) => h('button', { class: 'btn sm ' + (cls || ''), onclick: () => {
        if (confirmText && !confirm(confirmText)) return;
        attempt(async () => { await rpc('review_member', { p_target: m.id, p_action: action }); render(); });
      } }, label);
      box.append(h('div', { class: 'card row between' },
        h('div', { class: 'col', style: 'gap:4px' }, h('strong', null, m.name), h('span', { class: 'small muted' }, '@' + m.username)),
        h('div', { class: 'row' }, deptTag(m.dept), roleTag(d), m.status === 'suspended' ? h('span', { class: 'tag t-bad' }, 'Suspended') : null,
          protectedRow ? null : [
            m.status === 'suspended' ? act('reinstate', 'Reinstate') : act('suspend', 'Suspend'),
            act('remove', 'Remove', 'danger', `Remove ${m.name}? They lose access to every conversation and project. Their old messages stay and show as "Removed member".`)])));
    });
    return box;
  }

  async function library() {
    const works = await q(sb.from('works').select('*').order('updated_at', { ascending: false }));
    const box = h('div', { class: 'col' });
    if (!works.length) box.append(h('p', { class: 'muted' }, 'No submissions yet.'));
    const ratings = works.length ? await q(sb.from('work_ratings').select('*').in('work_id', works.map((w) => w.id))) : [];
    works.forEach((w) => {
      const vis = h('select', { 'aria-label': 'Visibility of ' + w.title }, [['private', 'Private'], ['members', 'Members only'], ['public', 'Public website']].map(([v, l]) => h('option', { value: v, selected: w.visibility === v }, l)));
      const decide = (d, msg) => attempt(async () => { await rpc('review_work', { p_work: w.id, p_decision: d, p_visibility: vis.value }); render(); }, msg);
      const pending = w.review_status === 'pending';
      box.append(h('div', { class: 'card col' }, workCard(w, ratings.filter((r) => r.work_id === w.id), render),
        h('div', { class: 'row' }, statusTag(w), h('span', { class: 'small muted' }, `latest v${w.latest_version}${w.approved_version ? ', live v' + w.approved_version : ''}`), vis,
          pending ? h('button', { class: 'btn pri sm', onclick: () => decide('approve', 'Approved.') }, 'Approve latest version') : null,
          pending ? h('button', { class: 'btn danger sm', onclick: () => decide('reject', 'Rejected.') }, 'Reject') : null,
          w.approved_version ? h('button', { class: 'btn sm', onclick: () => decide('visibility', 'Visibility updated.') }, 'Set visibility') : null,
          w.approved_version ? h('button', { class: 'btn sm', onclick: () => decide(w.hidden ? 'unhide' : 'hide') }, w.hidden ? 'Unhide' : 'Hide') : null)));
    });
    return box;
  }

  async function lead() {
    const box = h('div', { class: 'col' });
    const seats = await q(sb.from('head_seats').select('*').order('seat'));
    box.append(h('div', { class: 'card col' }, h('h3', { style: 'font-size:22px' }, 'Permanent Head seats'),
      seats.map((s) => h('div', { class: 'row' }, h('span', { class: 'tag' }, 'Seat ' + s.seat),
        s.member_id ? h('strong', null, nameOf(s.member_id)) : h('span', { class: 'muted' }, 'Open' + (s.reserved_name ? ` (reserved for ${s.reserved_name})` : ''))))));

    const open = seats.some((s) => !s.member_id);
    if (isPerm()) {
      // Founder code
      const active = await rpc('founder_code_active');
      const codeBox = h('div', { class: 'card col' }, h('h3', { style: 'font-size:22px' }, 'Founder code'));
      if (!open) codeBox.append(h('p', { class: 'muted' }, 'Both seats are filled. The code is switched off and cannot be used.'));
      else {
        codeBox.append(h('p', { class: 'muted' }, active
          ? 'A code is active. Codes are shown once, when created, so create a new one if you lost it.'
          : 'No code is active. Create one to invite someone into an open Head seat. It works once.'));
        const shown = h('div', { class: 'code', 'aria-live': 'polite' });
        codeBox.append(shown, h('div', { class: 'row' },
          h('button', { class: 'btn pri sm', onclick: () => attempt(async () => {
            const c = await rpc('create_founder_code'); shown.textContent = c;
            toast('Copy the code now. It will not be shown again.');
          }) }, active ? 'Replace with a new code' : 'Create founder code'),
          active ? h('button', { class: 'btn danger sm', onclick: () => attempt(async () => { await rpc('disable_founder_code'); render(); }, 'Founder code turned off.') }, 'Turn off code') : null));
      }
      box.append(codeBox);

      // Temporary Head
      const mine = await q(sb.from('members').select('*').eq('temp_for', state.uid).eq('role', 'temp_head'));
      const tc = h('div', { class: 'card col' }, h('h3', { style: 'font-size:22px' }, 'My temporary Head'));
      mine.forEach((m) => {
        const live = new Date(m.temp_until) > new Date();
        tc.append(h('p', null, `${m.name} ${live ? 'acts as Head until ' + fmt(m.temp_until) + '.' : 'has expired.'}`),
          h('div', { class: 'row' },
            h('button', { class: 'btn sm', onclick: () => attempt(async () => {
              const base = Math.max(Date.now(), new Date(m.temp_until).getTime());
              await rpc('extend_temp_head', { p_target: m.id, p_until: new Date(base + 7 * 864e5).toISOString() }); render();
            }, 'Extended by 7 days.') }, 'Extend 7 days'),
            h('button', { class: 'btn pri sm', onclick: () => attempt(async () => { await rpc('end_temp_head', { p_target: m.id }); render(); }, 'Temporary powers ended.') }, 'I am back: end it')));
      });
      if (!mine.length) {
        const cands = await q(sb.from('members').select('id, name, role, has_password, status').eq('status', 'approved').eq('role', 'member').eq('has_password', true));
        const eligible = cands.filter((c) => !(state.dir.get(c.id) || {}).is_perm_head);
        const sel = h('select', { id: 't-who', 'aria-label': 'Member' }, eligible.map((c) => h('option', { value: c.id }, c.name)));
        const until = h('input', { id: 't-until', type: 'date', value: new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10) });
        tc.append(h('p', { class: 'muted small' }, 'Pick a member to cover while you are away. They get almost all Head powers, but cannot take a permanent seat, appoint anyone, or manage founder codes. The member must have set a password in their profile. Authority ends on the date below or when you return.'),
          eligible.length ? h('div', { class: 'row' }, sel, field('Until', until)) : h('p', { class: 'small muted' }, 'No eligible members yet. A member must set a password in their profile first.'),
          eligible.length ? h('div', null, h('button', { class: 'btn pri sm', onclick: () => attempt(async () => {
            const end = new Date(until.value + 'T23:59:00').toISOString();
            await rpc('appoint_temp_head', { p_target: sel.value, p_until: end }); render();
          }, 'Temporary Head appointed.') }, 'Appoint temporary Head')) : null);
      }
      box.append(tc);

      // Propose removal of the other permanent Head
      const others = seats.filter((s) => s.member_id && s.member_id !== state.uid);
      if (others.length) {
        box.append(h('div', { class: 'card col' }, h('h3', { style: 'font-size:22px' }, 'Leadership vote'),
          h('p', { class: 'muted small' }, 'Starting a vote to remove the other permanent Head. It passes only if you and a majority of approved members vote yes.'),
          others.map((s) => h('div', null, h('button', { class: 'btn danger sm', onclick: () => {
            if (!confirm(`Start a vote to remove ${nameOf(s.member_id)} as permanent Head?`)) return;
            attempt(async () => { await rpc('propose_head_removal', { p_target: s.member_id }); render(); }, 'Vote started.');
          } }, 'Propose removing ' + nameOf(s.member_id))))));
      }
    } else {
      box.append(h('p', { class: 'muted small' }, 'Founder codes, temporary appointments and leadership votes are handled by the permanent Heads.'));
    }
    const vp = await votesPanel(render);
    if (vp) box.append(vp);
    return box;
  }

  async function activity() {
    const rows = await q(sb.from('org_activity').select('*').order('created_at', { ascending: false }).limit(100));
    return h('div', { class: 'col' }, rows.length ? rows.map((r) => h('div', { class: 'msg' }, h('p', null, r.body), h('span', { class: 'small muted' }, fmt(r.created_at)))) : h('p', { class: 'muted' }, 'No activity yet.'));
  }

  render().catch((e) => attempt(() => { throw e; }));
  return h('div', { class: 'col' }, h('h2', null, 'Heads’ Space'), tabs, out);
}
