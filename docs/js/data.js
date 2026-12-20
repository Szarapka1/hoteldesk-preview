// data.js: where the app's record lives. The same surface as js/store.js (load, get, save, subscribe, reset), plus
// act(), the one way the app changes the record.
//   Demo (signed out, or "look at the demo"): js/store.js, this browser's localStorage, clearly labelled demo.
//   A real hotel (signed in): the hotel's own rows in Supabase. load() = rpc load_hotel; every act() is applied at once
//   on screen and saved with rpc apply_changes(pid, base_rev, changes), the diff against what was last loaded or saved
//   (core/sync.js). If someone saved first ('stale', 40001) the record is reloaded and the step is done again on it
//   (the same function, so it re-checks everything); if it no longer applies, the manager is told to redo it.
//   A light poll (every 20 s while the page is visible) reloads when hotel_state.rev moves, and, for an owner or
//   manager, reads the WhatsApp / report-link inbox into the record with the same code as the process-inbox Edge
//   Function (core/inbox.js).
import * as demo from './store.js?v=24';
import { rpc, select, signedPhotoUrl, READ_TIMEOUT } from './hotel.js?v=24';
import { fromServer, snapshot, diff, isStale } from '../core/sync.js?v=24';
import { processHotel } from '../core/inbox.js?v=24';

const subs = new Set();
const emit = (s) => { for (const fn of subs) fn(s); };
let H = null; // the real hotel's store, when one is open
demo.subscribe((s) => { if (!H) emit(s); });

export const isDemo = () => !H;
export function load() { return H ? H.S : demo.load(); }
export function get() { return H ? H.S : demo.get(); }
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
// quiet (demo): a save by the scheduled checks, not by the manager.
export function save(opts) { return H ? H.flush() : demo.save(opts); }
export function reset() { if (H) return H.reload(); return demo.reset(); }

// Change the record: fn(state) runs now (the screen follows at once) and is saved. label names the step for the
// manager if it has to be redone. fn must work on the state it is given (it may run again on a reloaded record).
export function act(label, fn) {
  if (!H) { const r = fn(demo.get()); demo.save(); return r; }
  return H.act(label, fn);
}

export function useDemo() { if (H) H.stop(); H = null; }
// notify(kind, text): 'redo' | 'refused' | 'offline' | 'back' | 'signin' | 'info'
export async function useHotel({ pid, deps, notify = () => {}, interval = 20000 }) {
  if (H) H.stop();
  const h = new HotelStore({ pid, deps, notify });
  await h.reload();
  H = h;
  h.start(interval);
  return h.S;
}
export const hotel = () => H;
export const status = () => (H ? H.status() : { demo: true });

// A signed URL for a photo in the hotel's private bucket (cached until shortly before it expires).
const urls = new Map();
export async function photoUrl(path) {
  if (!H) return null;
  const c = urls.get(path);
  if (c && c.until > Date.now()) return c.url;
  const url = await signedPhotoUrl(path, H.deps, 3600);
  urls.set(path, { url, until: Date.now() + 50 * 60000 });
  return url;
}
export const cachedPhotoUrl = (path) => { const c = urls.get(path); return c && c.until > Date.now() ? c.url : null; };

class HotelStore {
  constructor({ pid, deps, notify }) {
    Object.assign(this, { pid, deps, notify, S: null, base: null, pending: [], queue: Promise.resolve(), saving: false, offline: false, timer: null });
    // The inbox: 'read' (owner/manager: read it and run the scheduled checks), 'checks' (apply_inbox is not in the
    // database yet: scheduled checks only), 'off' (other roles: the owner's or manager's app, or the server, reads it).
    this.inbox = { state: 'off', lastRun: null, lastError: null, read: 0 };
    this.lastChecks = 0;
    this.onVisible = () => { if (document.visibilityState === 'visible') this.tick(); };
  }
  status() { return { demo: false, rev: this.S?.rev, pending: this.pending.length, offline: this.offline, saving: this.saving, inbox: { ...this.inbox } }; }
  // A fresh record from the database. Steps not saved yet are done again on it (the same functions, which check
  // everything again); a step that no longer applies is dropped and the manager is told.
  adopt(s) {
    this.base = snapshot(s);
    this.S = s;
    if (this.pending.length) {
      const steps = this.pending;
      this.pending = [];
      for (const p of steps) {
        try { p.fn(s); this.pending.push(p); } catch (e) {
          this.notify('redo', `Someone else changed the board at the same moment. "${p.label}" no longer applies (${e.message}): check the board and do it again if it is still needed.`);
        }
      }
    }
    const manages = ['owner', 'manager'].includes(s.me?.role);
    if (!manages) this.inbox.state = 'off';
    else if (this.inbox.state === 'off') this.inbox.state = 'read';
    emit(s);
  }
  // Reads never wait for ever (pack 24): load_hotel and the polls give up after READ_TIMEOUT (a 'network' error), so the
  // save queue is never held behind a hung read. Writes (apply_changes) have no timeout.
  async reload() { this.adopt(fromServer(await rpc('load_hotel', { pid: this.pid }, this.deps, { timeout: READ_TIMEOUT }))); return this.S; }
  run(job) { const p = this.queue.then(job, job); this.queue = p.catch(() => {}); return p; }

  act(label, fn) {
    const r = fn(this.S);
    this.pending.push({ label, fn });
    emit(this.S);
    this.flush();
    return r;
  }
  flush() { return this.run(() => this.save()); }

  async push() {
    const { changes, empty } = diff(this.base, this.S);
    if (empty) return;
    const sent = snapshot(this.S);
    this.saving = true;
    try {
      const rev = Number(await rpc('apply_changes', { pid: this.pid, base_rev: this.S.rev, changes }, this.deps));
      this.S.rev = rev; sent.rev = rev; this.base = sent;
    } finally { this.saving = false; }
  }
  async save() {
    if (!this.pending.length && diff(this.base, this.S).empty) return;
    for (let attempt = 1; ; attempt++) {
      const steps = this.pending.length;
      try {
        await this.push();
        this.pending.splice(0, steps);
        if (attempt > 1) this.notify('info', 'Someone else saved at the same moment: your change was added to theirs.');
        if (this.offline) { this.offline = false; this.notify('back', 'Connection back: your changes are saved.'); }
        return;
      } catch (e) {
        if (isStale(e) && attempt === 1) { await this.reload(); continue; } // their record, then the same steps on it
        const what = this.pending.map((p) => p.label).join(', ');
        if (e.kind === 'network') { this.offline = true; this.notify('offline', 'Not saved yet: Turndown cannot be reached. Your change stays on this screen and is saved when the connection is back.'); return; }
        if (e.kind === 'signin') { this.notify('signin', e.message); return; }
        this.pending = [];
        await this.reload().catch(() => {});
        this.notify(isStale(e) ? 'redo' : 'refused', isStale(e) ? `Not saved (${what}): the board kept changing while saving. Please do it again.` : `Not saved (${what}): ${e.message}`);
        return;
      }
    }
  }

  // ---- keeping up with others, and the inbox
  start(interval) {
    this.timer = setInterval(() => this.tick(), interval);
    document.addEventListener('visibilitychange', this.onVisible);
    this.tick();
  }
  stop() { clearInterval(this.timer); document.removeEventListener('visibilitychange', this.onVisible); }
  tick() {
    if (document.visibilityState === 'hidden') return null;
    return this.run(async () => {
      if (this.pending.length) return this.save(); // retry what is waiting (no connection before)
      try {
        if (this.inbox.state !== 'off') await this.readInbox();
        const row = (await select(`hotel_state?select=rev&property_id=eq.${this.pid}`, this.deps, { timeout: READ_TIMEOUT }))?.[0];
        if (row && Number(row.rev) !== this.S.rev) await this.reload();
        if (this.offline) { this.offline = false; this.notify('back', 'Connection back.'); }
      } catch (e) {
        if (e.kind === 'network') this.offline = true;
        else if (e.kind === 'signin') this.notify('signin', e.message);
      }
    });
  }
  // Read what the Bridge and the report link left in the inbox, and run the scheduled checks once a minute.
  async readInbox() {
    const reading = this.inbox.state === 'read';
    const waiting = reading ? await select(`bridge_inbox?select=id&property_id=eq.${this.pid}&processed=is.false&limit=1`, this.deps, { timeout: READ_TIMEOUT }) : [];
    if (!waiting?.length && Date.now() - this.lastChecks < 60000) return;
    try {
      const r = await processHotel({
        load: () => rpc('load_hotel', { pid: this.pid }, this.deps, { timeout: READ_TIMEOUT }),
        pending: () => (reading ? select(`bridge_inbox?select=id,chat,chat_name,sender,body,media,sent_at,received_at&property_id=eq.${this.pid}&processed=is.false&order=id.asc&limit=100`, this.deps, { timeout: READ_TIMEOUT }) : []),
        save: (base_rev, changes, inbox_ids) => (inbox_ids.length ? rpc('apply_inbox', { pid: this.pid, base_rev, changes, inbox_ids }, this.deps) : rpc('apply_changes', { pid: this.pid, base_rev, changes }, this.deps)),
      });
      this.lastChecks = Date.now();
      Object.assign(this.inbox, { lastRun: new Date().toISOString(), lastError: null, read: this.inbox.read + r.rows.length });
      if (r.saved) this.adopt(r.state);
      if (r.rows.length) this.notify('info', `${r.rows.length} new message${r.rows.length === 1 ? '' : 's'} read from the staff chat and the report link.`);
    } catch (e) {
      if (e.kind === 'network' || e.kind === 'signin') throw e;
      this.lastChecks = Date.now();
      this.inbox.lastError = e.message;
      // apply_inbox() is not in the database yet (turndown-data-2.sql): keep the scheduled checks, stop reading.
      if (e.code === 'PGRST202' || e.status === 404) this.inbox.state = 'checks';
    }
  }
}
