// session.js: where the signed-in manager's Supabase session ('turndown-session') and name ('turndown-user') are kept.
// localStorage, so a fresh tab, a reopened browser or a phone that dropped the page in the background stays signed in.
// Up to preview 14 they lived in sessionStorage: a value still found there is moved to localStorage on first read.
// Signing out removes both copies. Storage that is blocked or full never throws: the app then behaves as signed out.

export const SESSION_KEY = 'turndown-session';
export const USER_KEY = 'turndown-user';
export const AUTH_KEYS = [SESSION_KEY, USER_KEY];

// Reading window.localStorage itself can throw (blocked cookies, some private modes).
export function browserStores(env = globalThis) {
  let local = null;
  let session = null;
  try { local = env.localStorage || null; } catch { /* blocked */ }
  try { session = env.sessionStorage || null; } catch { /* blocked */ }
  return { local, session };
}

const get = (s, k) => { try { return s ? s.getItem(k) : null; } catch { return null; } };
const set = (s, k, v) => { try { if (!s) return false; s.setItem(k, v); return true; } catch { return false; } };
const del = (s, k) => { try { if (s) s.removeItem(k); } catch { /* blocked */ } };

// A Storage-like object (getItem/setItem/removeItem) over both stores, safe to hand to hotel.js.
export function authStorage({ local, session } = browserStores()) {
  return {
    getItem(k) {
      const v = get(local, k);
      if (v != null) return v;
      const old = get(session, k);
      if (old != null && set(local, k, old)) del(session, k); // move the preview-14 copy over
      return old;
    },
    setItem(k, v) {
      const s = String(v);
      if (set(local, k, s)) del(session, k); // one copy only
      else set(session, k, s); // localStorage refused: keep it for this tab at least
    },
    removeItem(k) { del(local, k); del(session, k); },
  };
}

// Sign out: both keys, both stores.
export function clearAuth(storage = authStorage()) {
  for (const k of AUTH_KEYS) {
    try { storage.removeItem(k); } catch { /* blocked */ }
  }
}

export function readJsonItem(storage, key) {
  try { return JSON.parse(storage.getItem(key) || 'null'); } catch { return null; }
}
