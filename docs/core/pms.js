// pms.js: property-management-system adapters and the SAFE write path.
//
// Every write to a PMS goes through SafeSync.change(), which:
//   1. refuses without an idempotency key, and returns the earlier result for a repeated key
//   2. reads the room first; refuses if a guest is in the room or occupancy is unknown
//   3. refuses transitions that are not on the allow-list
//   4. logs BEFORE writing (pms_sync_log), with the before state
//   5. in dry-run (the default) stops there: nothing is written
//   6. re-reads right before the write; if anything moved, it is a conflict and nothing is written
//   7. writes, re-reads, logs the after state
// revert(logId) puts the logged before-state back, through the same checks.
//
// Adapters normalise rooms to: { roomId, name, hk, occupied, raw }
//   hk: 'clean' | 'dirty' | 'inspected' | 'out_of_service'
//   occupied: true | false | null (null = unknown, treated as occupied)

export const HK_STATES = ['clean', 'dirty', 'inspected', 'out_of_service'];

export const DEFAULT_ALLOWED = [
  ['dirty', 'clean'],
  ['clean', 'inspected'],
  ['clean', 'dirty'],
  ['inspected', 'dirty'],
];

// ---- Sync log (in memory; the database table pms_sync_log has the same fields) ----
export class SyncLog {
  constructor(entries = []) {
    this.entries = entries.map((e) => ({ ...e }));
    this.n = this.entries.length;
  }
  add(entry) {
    const e = { id: entry.id || 'log_' + ++this.n, ...entry };
    this.entries.push(e);
    return e;
  }
  update(id, patch) {
    const e = this.get(id);
    if (!e) throw new Error('no log entry ' + id);
    Object.assign(e, patch);
    return e;
  }
  get(id) {
    return this.entries.find((e) => e.id === id) || null;
  }
  findByKey(key, statuses) {
    return this.entries.find((e) => e.idempotencyKey === key && (!statuses || statuses.includes(e.status))) || null;
  }
  all() {
    return [...this.entries];
  }
}

// ---- Mock adapter (demo + tests) ----
export class MockPmsAdapter {
  constructor(rooms = []) {
    this.name = 'mock';
    this.rooms = new Map(rooms.map((r) => [String(r.roomId), { ...r }]));
    this.writes = [];
  }
  async listRooms() {
    return [...this.rooms.values()].map((r) => ({ ...r }));
  }
  async readRoom(roomId) {
    const r = this.rooms.get(String(roomId));
    if (!r) throw new Error('unknown room ' + roomId);
    return { ...r };
  }
  async writeHkStatus(roomId, hk, { idempotencyKey } = {}) {
    const r = this.rooms.get(String(roomId));
    if (!r) throw new Error('unknown room ' + roomId);
    this.writes.push({ roomId: String(roomId), hk, idempotencyKey });
    r.hk = hk;
    return { ok: true };
  }
}

// ---- Cloudbeds (API v1.2, housekeeping endpoints) ----
// Docs: https://developers.cloudbeds.com/reference/get_gethousekeepingstatus-2
//       https://developers.cloudbeds.com/reference/post_posthousekeepingstatus-2
// SKELETON: request shapes follow the public reference; not yet run against a live property.
export class CloudbedsAdapter {
  constructor({ fetch: f = globalThis.fetch, accessToken, propertyId, baseUrl = 'https://api.cloudbeds.com/api/v1.2' } = {}) {
    if (!accessToken || !propertyId) throw new Error('Cloudbeds needs accessToken and propertyId');
    this.name = 'cloudbeds';
    this.fetch = f;
    this.token = accessToken;
    this.propertyId = propertyId;
    this.base = baseUrl;
  }
  headers(extra = {}) {
    return { Authorization: 'Bearer ' + this.token, Accept: 'application/json', ...extra };
  }
  static normalise(row) {
    const cond = String(row.roomCondition || '').toLowerCase();
    return {
      roomId: String(row.roomID),
      name: row.roomName ?? String(row.roomID),
      hk: HK_STATES.includes(cond) ? cond : 'dirty',
      occupied: typeof row.roomOccupied === 'boolean' ? row.roomOccupied : null,
      raw: row,
    };
  }
  async listRooms() {
    const url = `${this.base}/getHousekeepingStatus?propertyID=${encodeURIComponent(this.propertyId)}&pageSize=100`;
    const res = await this.fetch(url, { headers: this.headers() });
    const body = await res.json();
    if (!body.success) throw new Error('Cloudbeds: ' + (body.message || res.status));
    return (body.data || []).map(CloudbedsAdapter.normalise);
  }
  async readRoom(roomId) {
    const url = `${this.base}/getHousekeepingStatus?propertyID=${encodeURIComponent(this.propertyId)}&roomIDs=${encodeURIComponent(roomId)}`;
    const res = await this.fetch(url, { headers: this.headers() });
    const body = await res.json();
    if (!body.success) throw new Error('Cloudbeds: ' + (body.message || res.status));
    const row = (body.data || []).find((r) => String(r.roomID) === String(roomId));
    if (!row) throw new Error('Cloudbeds: room not found ' + roomId);
    return CloudbedsAdapter.normalise(row);
  }
  async writeHkStatus(roomId, hk) {
    if (!['clean', 'dirty', 'inspected'].includes(hk)) throw new Error('Cloudbeds housekeeping status cannot be ' + hk);
    const form = new URLSearchParams({ propertyID: this.propertyId, roomID: String(roomId), roomCondition: hk });
    const res = await this.fetch(`${this.base}/postHousekeepingStatus`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/x-www-form-urlencoded' }),
      body: form.toString(),
    });
    const body = await res.json();
    if (!body.success) throw new Error('Cloudbeds: ' + (body.message || res.status));
    return { ok: true };
  }
}

// ---- Mews (Connector API) ----
// Docs: https://docs.mews.com/connector-api/operations/resources (resources/getAll, resources/update)
//       https://docs.mews.com/connector-api/use-cases/housekeeping
// SKELETON: occupancy comes from in-house reservations (state Started) assigned to the resource;
// the reservations endpoint version must be confirmed in the Mews demo environment before use.
const MEWS_TO_HK = { Dirty: 'dirty', Clean: 'clean', Inspected: 'inspected', OutOfService: 'out_of_service', OutOfOrder: 'out_of_service' };
const HK_TO_MEWS = { dirty: 'Dirty', clean: 'Clean', inspected: 'Inspected' };
export class MewsAdapter {
  constructor({ fetch: f = globalThis.fetch, clientToken, accessToken, client = 'HotelDesk 1.0', baseUrl = 'https://api.mews.com' } = {}) {
    if (!clientToken || !accessToken) throw new Error('Mews needs clientToken and accessToken');
    this.name = 'mews';
    this.fetch = f;
    this.auth = { ClientToken: clientToken, AccessToken: accessToken, Client: client };
    this.base = baseUrl;
  }
  async call(op, payload) {
    const res = await this.fetch(`${this.base}/api/connector/v1/${op}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...this.auth, ...payload }),
    });
    if (!res.ok) {
      let msg = res.status;
      try { msg = (await res.json()).Message || msg; } catch { /* keep status */ }
      throw new Error('Mews ' + op + ': ' + msg);
    }
    return res.json();
  }
  async occupied(resourceId) {
    const r = await this.call('reservations/getAll/2023-06-06', {
      AssignedResourceIds: [resourceId],
      States: ['Started'],
      Limitation: { Count: 1 },
    });
    return Array.isArray(r.Reservations) ? r.Reservations.length > 0 : null;
  }
  async readRoom(resourceId) {
    const r = await this.call('resources/getAll', {
      ResourceIds: [resourceId],
      Extent: { Resources: true },
      Limitation: { Count: 1 },
    });
    const res = (r.Resources || [])[0];
    if (!res) throw new Error('Mews: resource not found ' + resourceId);
    let occ = null;
    try { occ = await this.occupied(resourceId); } catch { occ = null; }
    return { roomId: res.Id, name: res.Name, hk: MEWS_TO_HK[res.State] || 'dirty', occupied: occ, raw: res };
  }
  async writeHkStatus(resourceId, hk) {
    if (!HK_TO_MEWS[hk]) throw new Error('Mews state not allowed from HotelDesk: ' + hk);
    await this.call('resources/update', {
      ResourceUpdates: [{ ResourceId: resourceId, State: { Value: HK_TO_MEWS[hk] } }],
    });
    return { ok: true };
  }
}

// ---- The safe write path ----
export class SafeSync {
  constructor({ adapter, log = new SyncLog(), dryRun = true, allow = DEFAULT_ALLOWED, now = () => new Date() } = {}) {
    if (!adapter) throw new Error('SafeSync needs an adapter');
    this.adapter = adapter;
    this.log = log;
    this.dryRun = dryRun;
    this.allow = allow.map(([a, b]) => a + '>' + b);
    this.now = now;
  }
  allowed(from, to) {
    return this.allow.includes(from + '>' + to);
  }

  // change({ roomId, to, idempotencyKey, actor, reason, expectFrom, dryRun })
  async change({ roomId, to, idempotencyKey, actor = null, reason = '', expectFrom, dryRun, _revertOf } = {}) {
    const dry = dryRun ?? this.dryRun;
    if (!idempotencyKey) return { ok: false, status: 'refused', reason: 'an idempotency key is required' };
    if (!HK_STATES.includes(to)) return { ok: false, status: 'refused', reason: 'unknown status ' + to };
    const prior = this.log.findByKey(idempotencyKey, ['written']);
    if (prior) return { ok: true, status: 'duplicate', logId: prior.id, before: prior.before, after: prior.after, reason: 'already done' };

    let before;
    try {
      before = await this.adapter.readRoom(roomId);
    } catch (e) {
      return { ok: false, status: 'error', reason: 'could not read room: ' + e.message };
    }
    const snap = (r) => ({ hk: r.hk, occupied: r.occupied });
    if (before.occupied !== false) {
      return {
        ok: false, status: 'refused', before: snap(before),
        reason: before.occupied === true ? 'guest in room: occupied rooms are never changed' : 'occupancy unknown: treated as occupied',
      };
    }
    if (expectFrom && before.hk !== expectFrom) {
      return { ok: false, status: 'conflict', before: snap(before), reason: `expected ${expectFrom}, PMS says ${before.hk}` };
    }
    if (before.hk === to) return { ok: true, status: 'unchanged', before: snap(before), after: snap(before), reason: 'already ' + to };
    if (!_revertOf && !this.allowed(before.hk, to)) {
      return { ok: false, status: 'refused', before: snap(before), reason: `${before.hk} to ${to} is not on the allow-list` };
    }

    const entry = this.log.add({
      at: this.now().toISOString(),
      adapter: this.adapter.name,
      roomId: String(roomId),
      actor,
      reason,
      idempotencyKey,
      from: before.hk,
      to,
      before: snap(before),
      after: null,
      dryRun: dry,
      status: 'pending',
      revertOf: _revertOf || null,
      revertedBy: null,
    });
    if (dry) {
      this.log.update(entry.id, { status: 'dry_run' });
      return { ok: true, status: 'dry_run', logId: entry.id, before: snap(before), after: { ...snap(before), hk: to }, reason: 'dry run: nothing written' };
    }

    // Conflict check: re-read immediately before writing.
    let fresh;
    try {
      fresh = await this.adapter.readRoom(roomId);
    } catch (e) {
      this.log.update(entry.id, { status: 'error', error: e.message });
      return { ok: false, status: 'error', logId: entry.id, reason: e.message };
    }
    if (fresh.hk !== before.hk || fresh.occupied !== before.occupied) {
      this.log.update(entry.id, { status: 'conflict', error: 'room changed between read and write' });
      return { ok: false, status: 'conflict', logId: entry.id, before: snap(before), reason: 'room changed between read and write' };
    }
    try {
      await this.adapter.writeHkStatus(roomId, to, { idempotencyKey });
    } catch (e) {
      this.log.update(entry.id, { status: 'error', error: e.message });
      return { ok: false, status: 'error', logId: entry.id, reason: e.message };
    }
    let after;
    try { after = snap(await this.adapter.readRoom(roomId)); } catch { after = { hk: to, occupied: before.occupied, unconfirmed: true }; }
    this.log.update(entry.id, { status: after.hk === to ? 'written' : 'mismatch', after });
    return { ok: after.hk === to, status: after.hk === to ? 'written' : 'mismatch', logId: entry.id, before: snap(before), after };
  }

  // Put the logged before-state back. Same safety checks; conflict if the room moved since.
  async revert(logId, { actor = null, dryRun } = {}) {
    const e = this.log.get(logId);
    if (!e) return { ok: false, status: 'refused', reason: 'no such log entry' };
    if (e.status !== 'written') return { ok: false, status: 'refused', reason: 'only written changes can be reverted (this one is ' + e.status + ')' };
    if (e.revertedBy) return { ok: false, status: 'refused', reason: 'already reverted' };
    const r = await this.change({
      roomId: e.roomId,
      to: e.before.hk,
      expectFrom: e.after.hk,
      idempotencyKey: 'revert:' + logId,
      actor,
      reason: 'revert of ' + logId,
      dryRun,
      _revertOf: logId,
    });
    if (r.status === 'written') this.log.update(logId, { revertedBy: r.logId });
    return r;
  }
}
