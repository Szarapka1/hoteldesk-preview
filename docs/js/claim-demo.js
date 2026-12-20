// claim-demo.js: the claim page's answers for the DEMO hotel, in this browser only (pack 23). The same ops and the
// same answers as the claim Edge Function, worked out with the engine's own rules (core/conversation.js claimTicket,
// handOff, swapJobs) on the demo record (js/store.js). Notices are drafts in the demo record; nothing reaches anyone.
import * as store from './store.js?v=24';
import { ticketById, staffById, claimTicket, handOff, swapJobs, mayClaim, claimedBy, chatLangs, draftNotice, approveMessage } from '../core/conversation.js?v=24';
import { locationLabel } from '../core/locations.js?v=24';
import { inQuietHours } from '../core/policy.js?v=24';
import { noticeBody } from '../core/claimtext.js?v=24';
import { wall } from '../core/tz.js?v=24';

const KEY_SECRETS = 'turndown-demo-claim-secrets'; // { ticketId: { staff, secret } } (the demo's stand-in for claim_secrets)
const KEY_SWAPS = 'turndown-demo-claim-swaps'; // { id: { ticket, from, to, take, exp, answer } }
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const short = (name) => { const p = String(name || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0]}.` : p[0] || ''; };
const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 43);
const ok = (body) => ({ status: 200, body });
const no = (status, error, extra = {}) => ({ status, body: { error, ...extra } });

export function demoApi(ticketId) {
  const S = store.load();
  const job = (t) => ({ id: t.id, no: t.no, where: locationLabel(t.location, S.areas), task: t.task || t.title.replace(/, [^,]+$/, ''), priority: t.priority });
  // A notice for the staff group: a draft, or approved under the demo's standing approval (outside quiet hours).
  const notice = (t, body) => {
    const d = draftNotice(S, t, body, { at: new Date() });
    const a = S.policy.assignment?.autoNotices;
    if (d && a?.on && a.by && !inQuietHours(S.policy, wall(new Date(), S.tz || null))) approveMessage(S, d.id, { by: a.by, at: new Date() });
  };
  const liveSecret = (t) => { const x = read(KEY_SECRETS)[t.id]; return x && claimedBy(t) === x.staff ? x : null; };
  function view(secret) {
    const t = ticketById(S, ticketId);
    if (!t || t.archivedAt) return no(404, 'gone');
    const live = liveSecret(t);
    const holder = t.assignee ? staffById(S, t.assignee) : null;
    const mine = !!live && !!secret && live.secret === secret;
    const others = mine ? S.tickets.filter((o) => o.id !== t.id && !o.archivedAt && ['assigned', 'accepted', 'in_progress'].includes(o.state) && o.assignee && o.assignee !== holder.id && mayClaim(S, holder, o)) : [];
    return ok({
      hotelId: 'demo', ticketId: t.id, hotel: S.name,
      ticket: { ...job(t), state: t.state, department: t.department, test: !!t.test, waiting: !!t.waiting },
      holder: holder ? { id: holder.id, name: short(holder.name) } : null, claimed: !!live, mine, since: live ? t.claim?.at : null,
      staff: S.staff.filter((x) => mayClaim(S, x, t)).sort((a, b) => (b.department === t.department) - (a.department === t.department) || a.name.localeCompare(b.name)).map((x) => ({ id: x.id, name: short(x.name) })),
      jobs: others.map((o) => ({ ticket: o.id, no: o.no, where: job(o).where, task: job(o).task, staff: o.assignee })),
      langs: chatLangs(S), swap: null,
    });
  }
  return async function api(op, body) {
    const at = new Date();
    if (op === 'view') return view(body.secret);
    if (op === 'claim') {
      const t = ticketById(S, ticketId);
      if (!t) return no(404, 'gone');
      const live = liveSecret(t);
      if (live) return no(409, 'taken', { holder: { id: live.staff, name: short(staffById(S, live.staff)?.name) } });
      try { claimTicket(S, ticketId, body.staff, { at, via: 'link' }); } catch (e) {
        const h = t.assignee ? staffById(S, t.assignee) : null;
        return no(409, h && h.id !== body.staff ? 'for_other' : 'not_team', { holder: h ? { id: h.id, name: short(h.name) } : null, message: e.message });
      }
      const secret = rand();
      write(KEY_SECRETS, { ...read(KEY_SECRETS), [ticketId]: { staff: body.staff, secret } });
      const t2 = ticketById(S, ticketId);
      notice(t2, noticeBody({ langs: chatLangs(S), kind: 'claimed', name: short(staffById(S, body.staff)?.name), ...job(t2) }));
      store.save();
      return ok({ ok: true, secret, holder: { id: body.staff, name: short(staffById(S, body.staff)?.name) }, at: at.toISOString() });
    }
    const t = ticketById(S, ticketId);
    const live = t && liveSecret(t);
    if (!live || live.secret !== body.secret) return no(403, 'not_doer');
    if (op === 'handoff') {
      try { handOff(S, ticketId, { from: live.staff, to: body.to || null, reason: body.reason || null, at }); } catch (e) { return no(409, 'gone', { message: e.message }); }
      const secrets = read(KEY_SECRETS); delete secrets[ticketId]; write(KEY_SECRETS, secrets);
      const t2 = ticketById(S, ticketId);
      if (body.to) notice(t2, noticeBody({ langs: chatLangs(S), kind: 'handed_to', from: short(staffById(S, live.staff)?.name), to: short(staffById(S, body.to)?.name), ...job(t2), link: true }));
      store.save();
      return ok({ ok: true, to: body.to ? { id: body.to, name: short(staffById(S, body.to)?.name) } : null });
    }
    if (op === 'swap') {
      const w = staffById(S, body.with);
      if (!w || !mayClaim(S, w, t)) return no(409, 'not_team');
      const id = 'sw' + Date.now().toString(36);
      write(KEY_SWAPS, { ...read(KEY_SWAPS), [id]: { ticket: ticketId, from: live.staff, to: body.with, take: body.take || null, exp: Date.now() + 2 * 3600e3, answer: null } });
      return ok({ ok: true, with: { id: w.id, name: short(w.name) }, url: new URL(`claim.html#demo=${encodeURIComponent(ticketId)}&swap=${id}`, location.href).href });
    }
    return no(400, 'op');
  };
}

// The other person's side of a demo swap (claim.html#demo=<job>&swap=<id>).
export function demoSwapApi(swapId) {
  const S = store.load();
  const job = (t) => (t ? { id: t.id, no: t.no, where: locationLabel(t.location, S.areas), task: t.task || t.title.replace(/, [^,]+$/, '') } : null);
  return async function api(op, body) {
    const all = read(KEY_SWAPS);
    const sw = all[swapId];
    if (!sw) return no(404, 'gone');
    const open = !sw.answer && sw.exp > Date.now();
    if (op === 'swap_view') return ok({ open, answer: sw.answer, hotel: S.name, from: short(staffById(S, sw.from)?.name), to: short(staffById(S, sw.to)?.name), ticket: job(ticketById(S, sw.ticket)), take: job(ticketById(S, sw.take)), langs: chatLangs(S) });
    if (op !== 'swap_answer' || !open) return no(409, 'gone');
    if (!body.accept) { all[swapId] = { ...sw, answer: 'declined' }; write(KEY_SWAPS, all); return ok({ ok: true, accepted: false }); }
    try { swapJobs(S, sw.ticket, { from: sw.from, to: sw.to, take: sw.take, at: new Date() }); } catch { all[swapId] = { ...sw, answer: 'moved' }; write(KEY_SWAPS, all); return no(409, 'moved'); }
    const secret = rand();
    const secrets = read(KEY_SECRETS); secrets[sw.ticket] = { staff: sw.to, secret }; delete secrets[sw.take]; write(KEY_SECRETS, secrets);
    all[swapId] = { ...sw, answer: 'accepted' }; write(KEY_SWAPS, all);
    const t = ticketById(S, sw.ticket);
    draftNotice(S, t, noticeBody({ langs: chatLangs(S), kind: 'swapped', a: short(staffById(S, sw.from)?.name), b: short(staffById(S, sw.to)?.name), ...job(t), other: job(ticketById(S, sw.take)) }), { at: new Date() });
    store.save();
    return ok({ ok: true, accepted: true, secret, ticket: sw.ticket, hotel: 'demo', url: new URL(`claim.html#demo=${encodeURIComponent(sw.ticket)}`, location.href).href });
  };
}
