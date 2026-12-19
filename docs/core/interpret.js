// interpret.js: the ONE place a bigger model could be asked about a genuinely ambiguous update.
// OFF by default and NOT connected to any model. Ordinary code (parse, locations, conversation) runs first;
// only what it cannot settle would come here, with a small capped context, a retry limit and a per-hotel
// monthly budget. Designed for a small Cloudflare-Worker-style call (POST JSON, JSON back).

export const DEFAULTS = {
  enabled: false,
  maxContextMessages: 8, // only the messages relevant to the ticket, never the chat history
  maxChars: 2000,
  maxRetries: 2,
  timeoutMs: 8000,
  costPerCallUsd: 0.002, // an estimate per call, set when a real model is chosen
  monthlyBudgetUsd: 2, // per hotel
};

const monthKey = (at) => { const d = new Date(at); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0'); };

// Spend per hotel per month, kept in memory here (the server would keep it in its database).
export class BudgetGuard {
  constructor({ monthlyBudgetUsd = DEFAULTS.monthlyBudgetUsd, costPerCallUsd = DEFAULTS.costPerCallUsd, ledger = {} } = {}) {
    this.budget = monthlyBudgetUsd;
    this.cost = costPerCallUsd;
    this.ledger = { ...ledger }; // { 'hotelId|2026-12': usd }
  }
  spent(hotelId, at = new Date()) { return this.ledger[hotelId + '|' + monthKey(at)] || 0; }
  canSpend(hotelId, at = new Date(), amount = this.cost) {
    if (!hotelId) return false;
    return this.spent(hotelId, at) + amount <= this.budget + 1e-9;
  }
  charge(hotelId, at = new Date(), amount = this.cost) {
    if (!this.canSpend(hotelId, at, amount)) throw new Error('monthly interpretation budget reached for ' + hotelId);
    const k = hotelId + '|' + monthKey(at);
    this.ledger[k] = (this.ledger[k] || 0) + amount;
    return this.ledger[k];
  }
}

// Trim the context to what may be sent: the newest relevant messages, capped in count and characters.
export function capContext(ctx, { maxContextMessages = DEFAULTS.maxContextMessages, maxChars = DEFAULTS.maxChars } = {}) {
  const msgs = (ctx.messages || []).slice(-maxContextMessages);
  const out = [];
  let used = (ctx.question || '').length;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    const t = String(m.text || '').slice(0, 400);
    if (used + t.length > maxChars) break;
    used += t.length;
    out.unshift({ from: m.fromName || m.from || '', text: t });
  }
  return { hotelId: ctx.hotelId, question: ctx.question || '', candidates: (ctx.candidates || []).map((c) => ({ id: c.id, title: c.title })), messages: out };
}

// createInterpreter({ call }) -> interpret(ambiguousContext)
//   call: async (payload) => ({ ticketId?, intent?, confidence }) : the model call. NOT provided anywhere in this build.
// Returns { used: false, reason } whenever it does not ask: off, no call wired, no budget, or it failed.
export function createInterpreter(options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const guard = opt.guard || new BudgetGuard(opt);
  return async function interpret(ambiguousContext, { at = new Date() } = {}) {
    if (!opt.enabled) return { used: false, reason: 'off' };
    if (typeof opt.call !== 'function') return { used: false, reason: 'not connected' };
    const hotelId = ambiguousContext?.hotelId;
    if (!guard.canSpend(hotelId, at)) return { used: false, reason: 'budget' };
    const payload = capContext(ambiguousContext, opt);
    let lastError = null;
    for (let attempt = 0; attempt <= opt.maxRetries; attempt++) {
      if (!guard.canSpend(hotelId, at)) return { used: false, reason: 'budget', error: lastError };
      guard.charge(hotelId, at); // every attempt costs, including failed ones
      try {
        const r = await withTimeout(opt.call(payload), opt.timeoutMs);
        const known = !r?.ticketId || payload.candidates.some((c) => c.id === r.ticketId);
        if (!known) throw new Error('answer named a ticket that was not offered');
        return { used: true, attempts: attempt + 1, answer: r };
      } catch (e) { lastError = e.message; }
    }
    return { used: false, reason: 'failed', attempts: opt.maxRetries + 1, error: lastError };
  };
}

function withTimeout(p, ms) {
  let t;
  return Promise.race([Promise.resolve(p).finally(() => clearTimeout(t)), new Promise((_, rej) => { t = setTimeout(() => rej(new Error('timeout')), ms); })]);
}
