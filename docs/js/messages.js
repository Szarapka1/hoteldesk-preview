// messages.js: every outgoing message, wherever it shows (a ticket's "Messages about it", the board's "messages waiting
// for approval", New ticket): what really happened to it, and the owner's or manager's Approve & queue / Reject (pack 23).
// Nothing is sent from here. Approving makes the message 'approved' (the database sets approved_by to the signed-in
// person); the database then puts it in the Bridge's queue only if a Bridge with sending switched on reads that chat.
// A post that offers a job (the On it link) gets its link signed at the moment of approval, by the claim function.
// Quiet hours (Settings > Nudge rules): a message to staff needs a second tap ("approve anyway") and the override is
// kept in the message's own log. A message the Bridge could not send is never re-sent by itself: Retry makes a NEW draft.
import * as data from './data.js?v=24';
import { icon } from './icons.js?v=24';
import { ctx, esc, dayTime, hhmm, managesHotel, me, toast, bridgeSends, actorName, willQueue } from './shell.js?v=24';
import { request } from './hotel.js?v=24';
import { approveMessage, rejectMessage, retryMessage, draftPost, ticketById, POST_KINDS, staffGroup, claimedBy } from '../core/conversation.js?v=24';
import { inQuietHours } from '../core/policy.js?v=24';
import { CLAIM_SLOT } from '../core/claimtext.js?v=24';
import { handSendLinks } from '../core/channels.js?v=24';
import { wall } from '../core/tz.js?v=24';

const S = () => ctx.S;
const real = () => !!ctx.S && !ctx.S.demo;
export const LINK_WORDS = '[On it link]';
const KIND = { claim_post: 'Post to the staff chat', claim_reminder: 'Reminder post', claim_repost: 'Post again', claim_notice: 'Notice to the staff chat', assignment: 'Message to the person', follow_up: 'Follow-up', escalation: 'To the manager on duty', handover: 'Handover' };
const isGroup = (d) => /@g\.us$/.test(d?.to || '') || POST_KINDS.has(d?.kind) || d?.kind === 'claim_notice';

// Quiet hours now, on the hotel's own clock (the demo: this browser's demo clock).
export function quietNow(s = S(), at = new Date()) { return inQuietHours(s.policy, wall(at, s.tz || null)); }
export const quietWords = (s = S()) => `${s.policy.quietHours?.start || '22:00'} to ${s.policy.quietHours?.end || '07:00'}`;
// A staff message that would go out in quiet hours needs the second tap.
const needsQuietTap = (d) => d.audience === 'staff' && d.channel === 'whatsapp' && quietNow();

// The words, with the On it link slot shown as a chip (in a textarea: as LINK_WORDS).
export const bodyHtml = (body) => esc(body).split(esc(CLAIM_SLOT)).join(`<span class="linkslot">${icon('link')}On it link</span>`).replace(/\n/g, '<br>');
export const forTextarea = (body) => String(body || '').split(CLAIM_SLOT).join(LINK_WORDS);
export const fromTextarea = (text) => String(text || '').split(LINK_WORDS).join(CLAIM_SLOT);

// What really happened to it. delivery: the Bridge's queue row for it (ctx.delivery, read by js/app.js), if any.
export function deliveryOf(d) {
  const q = real() ? ctx.delivery?.get(d.id) : null;
  if (d.state === 'sent') return { word: `Sent via WhatsApp at ${hhmm(d.sentAt)}`, tone: 'sage', sent: true };
  if (d.state === 'draft') return { word: 'Waiting for approval', tone: '' };
  if (d.state === 'rejected') return { word: 'Rejected: not sent', tone: '' };
  if (q?.state === 'failed' || d.state === 'failed') return { word: 'Not sent: the Bridge could not send it', tone: 'bad', failed: true, reason: q?.result || '' };
  if (q?.state === 'queued' || q?.state === 'leased') return { word: q.state === 'leased' ? 'Sending now (the Bridge has it)' : 'Queued for the Bridge', tone: 'sand', queued: true };
  if (q?.state === 'sent') return { word: `Sent via WhatsApp${q.at ? ' at ' + hhmm(q.at) : ''}`, tone: 'sage', sent: true };
  return { word: 'Approved, not sent', tone: 'sand', byHand: true };
}

function handSend(d) {
  if (isGroup(d)) {
    const t = encodeURIComponent(d.body);
    return `<small class="muted">Turndown has not sent it. Post it in the group yourself:</small><div class="row" style="margin-top:6px"><a class="btn small ghost" href="https://wa.me/?text=${t}" target="_blank" rel="noopener">WhatsApp</a><button class="btn small ghost" type="button" data-act="msg-copy" data-id="${esc(d.id)}">${icon('copy')} Copy</button></div>`;
  }
  return d.to ? `<small class="muted">Turndown has not sent it. Send it yourself:</small><div class="row" style="margin-top:6px">${handSendLinks({ phone: d.to, body: d.body }).map((l) => `<a class="btn small ghost" href="${esc(l.href)}" target="_blank" rel="noopener">${l.label}</a>`).join('')}</div>` : '<small class="muted">Turndown has not sent it, and there is no number for it: tell them yourself.</small>';
}
const whatQueueMeans = (d) => (S().demo ? 'Demo: approving keeps it here. Nothing is ever sent.'
  : willQueue(d.to) ? 'Approving puts it in the hotel\'s Bridge queue; it shows Sent only once the Bridge sent it.'
  : !d.to ? 'No recipient chosen: once approved you send it yourself, with one tap.'
  : bridgeSends() ? 'The Bridge does not read this chat, so it is not queued: once approved you send it yourself, with one tap.'
  : 'Sending is off for now: once approved you send it yourself, with one tap.');

// One outgoing message. opts.ticket: also say which job it is about (the board's list).
export function messageCard(d, { ticket = false } = {}) {
  const s = S();
  const t = d.ticketId ? ticketById(s, d.ticketId) : null;
  const dv = deliveryOf(d);
  const may = managesHotel();
  const quiet = d.state === 'draft' && needsQuietTap(d);
  const asked = ctx.ui.quietAsk === d.id;
  const to = d.toName ? `To ${esc(d.toName)}${isGroup(d) && !/whatsapp/i.test(d.toName) ? ' (WhatsApp group)' : ''}` : '';
  let acts = '';
  if (d.state === 'draft' && may) {
    // The word says what approving does (pack 24): queued for a Bridge (the demo shows that flow), or sent by hand.
    const word = s.demo || willQueue(d.to) ? 'Approve &amp; queue' : isGroup(d) ? 'Approve, post by hand' : 'Approve, send by hand';
    acts = `<div class="row msg-acts" style="margin-top:8px"><button class="btn small" type="button" data-act="msg-approve" data-id="${esc(d.id)}" ${asked ? 'data-quiet="1"' : ''}>${icon('check')} ${asked ? 'Approve anyway' : word}</button><button class="btn small ghost" type="button" data-act="msg-reject" data-id="${esc(d.id)}">Reject</button></div>`
      + (quiet ? `<p class="note warn small quiet-note" style="margin:8px 0 0">${icon('clock')} Quiet hours (${esc(quietWords())}): ${asked ? 'tap Approve anyway to send it now; the override is recorded.' : 'approve anyway? It needs a second tap.'}</p>` : '')
      + `<small class="muted" style="display:block;margin-top:6px">${esc(whatQueueMeans(d))}</small>`;
  } else if (d.state === 'draft') {
    acts = '<small class="muted">The owner or a manager approves it.</small>';
  } else if (dv.failed) {
    acts = `<p class="small" style="margin:6px 0 0">${dv.reason ? `Reason: ${esc(dv.reason)}. ` : ''}It will not be sent again by itself.</p>${may ? `<div class="row" style="margin-top:6px"><button class="btn small" type="button" data-act="msg-retry" data-id="${esc(d.id)}">Retry (a new draft)</button></div>` : ''}`;
  } else if (dv.byHand && !s.demo) acts = handSend(d);
  const override = (d.log || []).some((x) => x.type === 'quiet_hours_override');
  return `<div class="card mini msg" data-msg="${esc(d.id)}" data-state="${esc(d.state)}">
    <div class="spread"><span class="pill ${dv.tone}">${esc(dv.word)}</span><small class="muted">${esc(KIND[d.kind] || 'Message')}</small></div>
    ${ticket && t ? `<button type="button" class="linkbtn small" data-act="open-ticket" data-id="${esc(t.id)}" style="margin-top:6px">${t.no ? 'T-' + t.no + ' · ' : ''}${esc(t.title)}</button>` : ''}
    ${to ? `<small class="muted" style="display:block;margin-top:6px">${to}</small>` : ''}
    <p class="msg-body" style="margin:8px 0">${bodyHtml(d.body)}</p>
    ${d.approvedAt && d.state !== 'draft' ? `<small class="muted" style="display:block">Approved ${esc(dayTime(d.approvedAt))}${d.approvedBy ? ' by ' + esc(actorName(d.approvedBy)) : ''}${override ? ', in quiet hours on purpose' : ''}.</small>` : ''}
    ${acts}${linkFailedBox(d.id)}</div>`;
}

// The drafts waiting for a yes (a removed job's drafts were rejected when it was removed).
export function draftsWaiting(s = S()) {
  return s.outbox.filter((m) => m.state === 'draft' && !(m.ticketId && ticketById(s, m.ticketId)?.archivedAt));
}

// ---- the actions
// The On it link for a job: signed by the claim function (a real hotel), or the demo's own page in this browser.
async function onItLink(s, ticketId) {
  if (s.demo) return new URL(`claim.html#demo=${encodeURIComponent(ticketId)}`, location.href).href;
  await data.save(); // the job must be in the database before its link can be signed
  const r = await request('/functions/v1/claim', { method: 'POST', body: { op: 'mint', hotel: s.hotelId, ticket: ticketId } }, await ctx.hotelDeps());
  if (!r?.url) throw new Error('no link came back');
  return r.url;
}

let busy = false;
// opts.body: edited words (a textarea); opts.withoutLink: approve with no link (staff reply "on it" instead).
export async function approve(id, { quiet = false, body = null, withoutLink = false } = {}) {
  if (busy) return null;
  const s = S();
  const d = s.outbox.find((m) => m.id === id);
  if (!d || d.state !== 'draft') { toast('That message was already answered.'); return null; }
  if (!managesHotel()) { toast('The owner or a manager approves messages.'); return null; }
  if (needsQuietTap(d) && !quiet) { ctx.ui.quietAsk = id; ctx.render(); toast(`Quiet hours (${quietWords()}). Tap again to approve anyway.`); return null; }
  const words = body != null ? fromTextarea(body) : d.body;
  busy = true;
  try {
    let link = null;
    if (words.includes(CLAIM_SLOT) && !withoutLink) {
      try { link = await onItLink(s, d.ticketId); } catch (e) {
        ctx.ui.linkFailed = { id, why: e.message };
        ctx.render();
        toast(`The On it link could not be made (${e.message}). Nothing was approved.`, 7000);
        return null;
      }
    }
    const by = me().id; const at = new Date();
    const m = data.act('approve a message', (st) => approveMessage(st, id, { by, at, body: words, link, quiet }));
    ctx.ui.quietAsk = null; ctx.ui.linkFailed = null;
    toast(s.demo ? 'Approved (demo: nothing is sent).' : willQueue(m.to) ? 'Approved and queued: the hotel\'s Bridge sends it. It shows Sent once it did.' : 'Approved, not queued: send it yourself with the buttons on the message.', 6000);
    if (real()) setTimeout(() => ctx.refreshBridges?.(), 1500);
    return m;
  } finally { busy = false; }
}
export function reject(id) {
  const by = me().id;
  data.act('reject a message', (st) => rejectMessage(st, id, { by, at: new Date() }));
  if (ctx.ui.quietAsk === id) ctx.ui.quietAsk = null;
  toast('Rejected. Nothing was sent.');
}
export function retry(id) {
  const by = me().id;
  const d = data.act('retry a message', (st) => retryMessage(st, id, { by, at: new Date() }));
  toast(d ? 'A new draft is ready for your approval. The failed one is not sent again.' : 'Nothing to retry.');
}
// "Post to the staff chat" on a job nobody is doing yet: a draft post for the chosen staff group (any mode), with
// Approve & queue / Reject. Without a group nothing is drafted: the ticket shows the way to Settings > Chat connection.
export function postJob(ticketId) {
  const s = S();
  const t = ticketById(s, ticketId);
  if (!t || claimedBy(t)) return toast('Someone is already on it.');
  if (!staffGroup(s)) return toast('No staff group is chosen yet: choose it in Settings, Chat connection.');
  const by = me().id;
  const d = data.act('draft a post for the staff chat', (st) => draftPost(st, ticketById(st, ticketId), { at: new Date(), kind: 'claim_post', by, force: true }));
  toast(`Post drafted for ${staffGroup(s).label}: Approve & queue or Reject it below. Nothing is sent before you approve.`);
  return d;
}
export async function copyBody(id) {
  const d = S().outbox.find((m) => m.id === id);
  if (!d) return;
  try { await navigator.clipboard.writeText(d.body); toast('Copied: paste it in the group'); } catch { toast('Copy is not allowed here: select the words instead'); }
}
// A line for a job's panel: where its post stands.
export function postLine(t) {
  const posts = S().outbox.filter((m) => m.ticketId === t.id && POST_KINDS.has(m.kind));
  const last = posts[posts.length - 1];
  if (!last) return '';
  const dv = deliveryOf(last);
  return `<p class="small post-line">${icon('chat')} Staff chat post: <b>${esc(dv.word)}</b>${last.state === 'draft' ? ' (below)' : ''}</p>`;
}
export const linkFailedBox = (id) => (ctx.ui.linkFailed?.id === id ? `<div class="note warn small" role="alert">The On it link could not be made: ${esc(ctx.ui.linkFailed.why)}. ${real() ? 'The claim function may not be set up yet. ' : ''}<button type="button" class="linkbtn" data-act="msg-nolink" data-id="${esc(id)}">Approve without the link</button> (staff reply "on it" in the chat instead).</div>` : '');
