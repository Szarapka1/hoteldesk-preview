// plan.js: Settings > Plan and billing, for the hotel's owner and managers only (supervisors and view-only people
// never see it, and the database would not give it to them: billing and billing_log are readable by owners and
// managers only). Everything shown comes from the server:
//   - the hotel's billing row (status, renewal date) and its receipts (Stripe-hosted invoice links in billing_log);
//   - whether Subscribe may be offered at all: the checkout-start function says so (a price is set and Stripe is
//     switched on); without its yes, Subscribe is not shown.
// Subscribe and Manage billing open Stripe's own pages (Checkout, Customer Portal). No card detail touches Turndown.
// Past due is a calm note for owners and managers; the board, rooms and the report link keep working for everyone.
// The demo hotel has no plan: a labelled demo card, and no request is made.
import { icon } from './icons.js?v=21';
import { ctx, esc, managesHotel, toast } from './shell.js?v=21';
import { select, request } from './hotel.js?v=21';
import { dateWords } from './time.js?v=21';

const real = () => !!ctx.S && !ctx.S.demo;
export const PLAN_LABEL = { preview: 'Free during the preview', trialing: 'Trial', active: 'Active', past_due: 'Past due', unpaid: 'Past due', canceled: 'Cancelled', incomplete_expired: 'Cancelled', incomplete: 'Payment not finished', paused: 'Paused' };
const TONE = { active: 'sage', trialing: 'sage', preview: 'sage', past_due: 'peach', unpaid: 'peach', incomplete: 'peach' };
const SUBSCRIBED = ['trialing', 'active', 'past_due', 'unpaid', 'paused'];
export const needsNotice = (status) => ['past_due', 'unpaid', 'incomplete'].includes(status);
const FRESH = 5 * 60000;

// The hotel's plan, read once when the hotel opens and again when the drawer opens (at most every 5 minutes).
export async function loadPlan({ force = false } = {}) {
  if (!real() || !managesHotel()) { ctx.plan = null; return; }
  const pid = ctx.S.hotelId;
  const p = ctx.plan?.pid === pid ? ctx.plan : null;
  if (p && (p.loading || (!force && Date.now() - p.at < FRESH))) return;
  ctx.plan = { ...(p || {}), pid, loading: true, at: Date.now() };
  const deps = await ctx.hotelDeps();
  const settle = (pr) => pr.then((v) => ({ v }), (e) => ({ e }));
  const [row, rec, srv] = await Promise.all([
    settle(select(`billing?select=status,current_period_end,cancel_at_period_end,trial_end,stripe_customer_id&property_id=eq.${pid}`, deps)),
    settle(select(`billing_log?select=at,kind,amount,currency,hosted_invoice_url&property_id=eq.${pid}&kind=in.(invoice_paid,refunded)&order=at.desc&limit=24`, deps)),
    settle(request('/functions/v1/checkout-start', { method: 'POST', body: { hotel: pid, check: true } }, deps)),
  ]);
  if (ctx.S?.hotelId !== pid) return;
  ctx.plan = { pid, at: Date.now(), loading: false, row: row.v?.[0] || null, rowError: row.e ? row.e.message : null, receipts: Array.isArray(rec.v) ? rec.v : [], server: srv.v && typeof srv.v === 'object' ? srv.v : null };
  ctx.render();
}
// Back from Stripe Checkout (#settings/billing?checkout=done|cancelled): Stripe tells the server by webhook, which
// can take a few seconds, so read the plan again a few times.
export function planReturn(how) {
  ctx.planReturn = how === 'done' ? 'done' : 'cancelled';
  if (how === 'done') for (const ms of [2500, 7000, 15000, 30000]) setTimeout(() => loadPlan({ force: true }), ms);
}

function money(amount, currency) {
  const cur = String(currency || 'usd').toUpperCase();
  try {
    const f = new Intl.NumberFormat(undefined, { style: 'currency', currency: cur });
    return f.format(Number(amount || 0) / 10 ** f.resolvedOptions().maximumFractionDigits);
  } catch { return `${(Number(amount || 0) / 100).toFixed(2)} ${cur}`; }
}
const when = (iso) => (iso ? dateWords(new Date(iso)) : null);

export function planStatus() {
  const p = ctx.plan;
  return p?.row?.status || 'preview';
}
// One line for the Settings card.
export function planCardRows() {
  if (!real()) return [['Plan', 'Demo hotel, free'], ['Billing', '<span class="pill demo">Demo</span> none']];
  const st = planStatus();
  const r = ctx.plan?.row;
  const end = r && SUBSCRIBED.includes(st) ? when(st === 'trialing' ? r.trial_end || r.current_period_end : r.current_period_end) : null;
  return [['Plan', `<span class="pill ${TONE[st] || ''}">${esc(PLAN_LABEL[st] || st)}</span>`], ['Renewal', end ? esc((r.cancel_at_period_end ? 'Ends ' : '') + end) : 'None']];
}

function statusLine(st, r, ready) {
  const end = when(r?.current_period_end);
  switch (st) {
    case 'trialing': return `Your trial ends on <b>${esc(when(r.trial_end) || end || 'a date Stripe has not sent yet')}</b>.${r.cancel_at_period_end ? ' It is cancelled and will not continue.' : ''}`;
    case 'active': return r.cancel_at_period_end ? `Cancelled: it stays active until <b>${esc(end || 'the end of the period')}</b>, then stops. Nothing more is charged.` : `Renews on <b>${esc(end || 'a date Stripe has not sent yet')}</b>.`;
    case 'past_due': case 'unpaid': return 'The last payment did not go through. The board, rooms and the report link keep working for everyone. Update the card in Manage billing; Stripe tries the payment again by itself.';
    case 'canceled': case 'incomplete_expired': return 'The subscription has ended. Nothing more is charged. Turndown keeps working during the preview.';
    case 'incomplete': return 'The first payment was not finished. Nothing is lost: open Manage billing to finish it, or subscribe again.';
    case 'paused': return 'Payments are paused. Turndown keeps working.';
    default: return ready ? 'Turndown is free while it is in preview. Nothing is charged unless you subscribe.' : 'Turndown is free while it is in preview. Price not set: nothing is charged and no card is asked for.';
  }
}

// The Plan and billing section of the Settings drawer.
export function planSection() {
  if (!real()) {
    return `<div class="card" data-plan="demo"><div class="spread"><h3 style="margin:0">Plan</h3><span class="pill demo">Demo</span></div><p style="margin:8px 0 0">The demo hotel has no plan and no bills. Price not set.</p><p class="muted small" style="margin:6px 0 0">Signed in, a hotel's owner and managers see its plan, receipts and payment details here.</p></div>`;
  }
  if (!managesHotel()) return '';
  loadPlan();
  const p = ctx.plan;
  if (!p || (p.loading && !p.row && !p.rowError)) return `<div class="card" data-plan="loading" aria-busy="true"><h3 style="margin:0">Plan</h3><p class="muted small" style="margin:8px 0 0">Reading your plan…</p></div>`;
  const st = planStatus();
  const r = p.row || {};
  const ready = !!p.server?.ready;
  const busy = ctx.planBusy;
  const canSubscribe = ready && !SUBSCRIBED.includes(st);
  const canManage = !!r.stripe_customer_id && !!p.server?.mode && p.server.mode !== 'off'; // the server says Stripe is on
  const back = ctx.planReturn === 'done' && !SUBSCRIBED.includes(st)
    ? `<p class="note info small" role="status" data-plan-back>Thank you. Stripe is confirming the payment; this page updates by itself in a few seconds.</p>`
    : ctx.planReturn === 'cancelled' ? `<p class="note small" role="status" data-plan-back>Nothing was charged: the Stripe page was closed before paying.</p>` : '';
  const btns = [
    canSubscribe ? `<button class="btn small" type="button" data-sact="plan-subscribe" ${busy ? 'disabled' : ''}>${busy === 'checkout-start' ? 'Opening Stripe…' : 'Subscribe'}</button>` : '',
    canManage ? `<button class="btn small${canSubscribe ? ' ghost' : ''}" type="button" data-sact="plan-manage" ${busy ? 'disabled' : ''}>${busy === 'portal-open' ? 'Opening Stripe…' : 'Manage billing'}</button>` : '',
  ].join('');
  const receipts = p.receipts.length
    ? `<ul class="plain receipts">${p.receipts.map((x) => `<li><span class="muted small">${esc(when(x.at))}</span> <b>${x.kind === 'refunded' ? 'Refunded ' : ''}${esc(money(x.amount, x.currency))}</b>${x.hosted_invoice_url && /^https:\/\//.test(x.hosted_invoice_url) ? ` <a href="${esc(x.hosted_invoice_url)}" target="_blank" rel="noopener">Receipt</a>` : ''}</li>`).join('')}</ul>`
    : `<p class="muted small" style="margin:0">No receipts yet. ${SUBSCRIBED.includes(st) || st === 'canceled' ? 'Each paid invoice appears here with a link to Stripe\'s receipt.' : 'Nothing has been charged.'}</p>`;
  return `${back}<div class="card plan-card" data-plan="${esc(st)}"><div class="spread"><h3 style="margin:0">Plan</h3><span class="pill ${TONE[st] || ''}" data-plan-status>${esc(PLAN_LABEL[st] || st)}</span></div>
    <p class="small" style="margin:8px 0 0">${statusLine(st, r, ready)}</p>
    ${canSubscribe ? '<p class="muted small" style="margin:6px 0 0">Subscribe opens Stripe\'s secure payment page, which shows the price before anything is paid.</p>' : ''}
    ${p.rowError ? `<p class="muted small" style="margin:6px 0 0">The plan details could not be read just now (${esc(p.rowError)}).</p>` : ''}
    ${(canSubscribe || canManage) && p.server?.test ? '<p class="small" style="margin:6px 0 0"><span class="pill demo">Test mode</span> Stripe test cards only: no real money moves.</p>' : ''}
    ${btns ? `<div class="row" style="margin-top:10px">${btns}</div>` : ''}
    ${canManage ? '<p class="muted small" style="margin:8px 0 0">Manage billing opens Stripe: change the card, see every invoice, or cancel.</p>' : ''}</div>
    <h3 style="margin:16px 0 6px">Receipts</h3><div class="card flat" data-receipts>${receipts}</div>`;
}

// A calm note on the board for owners and managers when a payment did not go through. It never blocks anything.
export function planBanner() {
  if (!real() || !managesHotel() || !needsNotice(ctx.plan?.row?.status)) return '';
  return `<div class="note plan-note" role="status" data-plan-banner>${icon('card')} <b>The last payment for Turndown did not go through.</b><br><small>Everything keeps working for everyone. Update the card when you have a moment.</small> <button type="button" class="linkbtn" data-act="set-open" data-k="billing">Plan and billing</button></div>`;
}

// Subscribe / Manage billing: ask the server for Stripe's page, then go there. Nothing else is sent.
export async function planClick(action) {
  const fn = action === 'plan-subscribe' ? 'checkout-start' : action === 'plan-manage' ? 'portal-open' : null;
  if (!fn || !real() || !managesHotel() || ctx.planBusy) return;
  ctx.planBusy = fn;
  ctx.render();
  try {
    const r = await request(`/functions/v1/${fn}`, { method: 'POST', body: { hotel: ctx.S.hotelId } }, await ctx.hotelDeps());
    const host = fn === 'checkout-start' ? 'https://checkout.stripe.com/' : 'https://billing.stripe.com/';
    if (typeof r?.url !== 'string' || !r.url.startsWith(host)) throw new Error('Stripe\'s page did not come back. Nothing was charged. Try again in a minute.');
    location.assign(r.url);
  } catch (e) {
    ctx.planBusy = null;
    toast(e.message || 'Stripe could not be opened. Nothing was charged.', 9000);
    loadPlan({ force: true });
    ctx.render();
  }
}
// Back from Stripe with the browser's Back button (page restored from the cache): the buttons work again.
addEventListener('pageshow', (e) => { if (e.persisted && ctx.planBusy) { ctx.planBusy = null; ctx.render(); } });
