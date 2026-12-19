// outbox.js: every outgoing message (to staff or guests) starts as a DRAFT.
// Nothing is sent without an approval. The only transport here is a STUB:
// it records what would have been sent and never touches the network.

export const MESSAGE_STATES = ['draft', 'approved', 'rejected', 'sent', 'failed'];
const iso = (d) => new Date(d).toISOString();

let n = 0;
export function createDraft({ to, toName = null, audience = 'staff', channel = 'whatsapp', body, kind = 'notice', ticketId = null, propertyId = null, by = 'agent', at = new Date(), id } = {}) {
  if (!body || !String(body).trim()) throw new Error('a message needs a body');
  if (!['staff', 'guest', 'front_desk', 'manager'].includes(audience)) throw new Error('unknown audience ' + audience);
  return {
    id: id || 'm_' + new Date(at).getTime().toString(36) + '_' + (++n).toString(36),
    propertyId,
    ticketId,
    audience,
    channel,
    to: to ?? null,
    toName,
    kind,
    body: String(body).trim(),
    state: 'draft',
    createdBy: by,
    createdAt: iso(at),
    approvedBy: null,
    approvedAt: null,
    sentAt: null,
    log: [{ at: iso(at), type: 'drafted', by }],
  };
}

// Guests are only ever messaged with a manager's approval; staff notes may be approved by front desk too.
export function canApprove(message, role) {
  if (role === 'manager') return true;
  if (role === 'front_desk') return message.audience !== 'guest';
  return false;
}

export function editDraft(message, body, { by = null, at = new Date() } = {}) {
  if (message.state !== 'draft') throw new Error('only drafts can be edited');
  return { ...message, body: String(body).trim(), log: [...message.log, { at: iso(at), type: 'edited', by }] };
}

export function approve(message, { by, role, at = new Date() } = {}) {
  if (message.state !== 'draft') throw new Error('only drafts can be approved');
  if (!by) throw new Error('approval needs a person');
  if (role !== undefined && !canApprove(message, role)) throw new Error(`${role} cannot approve a ${message.audience} message`);
  return { ...message, state: 'approved', approvedBy: by, approvedAt: iso(at), log: [...message.log, { at: iso(at), type: 'approved', by }] };
}

export function reject(message, { by, at = new Date(), note } = {}) {
  if (message.state !== 'draft') throw new Error('only drafts can be rejected');
  return { ...message, state: 'rejected', log: [...message.log, { at: iso(at), type: 'rejected', by, note }] };
}

// send() refuses anything that is not approved. Returns the updated message.
export async function send(message, transport, { at = new Date() } = {}) {
  if (message.state !== 'approved' || !message.approvedBy) {
    throw new Error('not approved: nothing is sent without approval');
  }
  if (!transport || typeof transport.deliver !== 'function') throw new Error('no transport');
  try {
    const r = await transport.deliver(message);
    return {
      ...message,
      state: 'sent',
      sentAt: iso(at),
      transport: transport.name,
      stub: !!r.stub,
      providerId: r.id || null,
      log: [...message.log, { at: iso(at), type: r.stub ? 'sent_stub' : 'sent', by: transport.name }],
    };
  } catch (e) {
    return { ...message, state: 'failed', log: [...message.log, { at: iso(at), type: 'failed', error: e.message }] };
  }
}

// STUB ONLY. Records what would go to WhatsApp via Twilio; never calls the network.
// The live adapter (Twilio Messages API, approved WhatsApp templates) is not built.
export class WhatsAppTwilioStub {
  constructor() {
    this.name = 'whatsapp-twilio-stub';
    this.delivered = [];
  }
  async deliver(message) {
    if (!message.to) throw new Error('no recipient number');
    const record = { to: 'whatsapp:' + message.to, body: message.body, at: new Date().toISOString() };
    this.delivered.push(record);
    return { stub: true, id: 'stub_' + this.delivered.length };
  }
}

export function pending(messages) {
  return messages.filter((m) => m.state === 'draft');
}
