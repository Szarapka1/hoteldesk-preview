// store.js: the DEMO record, kept in this browser only (localStorage). A real hotel's record lives in its own
// database rows, scoped to that hotel; that path is not wired into this preview.
import { makeDemoHotel } from '../core/demo.js';

const KEY = 'turndown-demo-v2';
const MAX_AGE_H = 12; // the demo conversation is "today", so it is rebuilt when it gets old
let S = null;
const subs = new Set();

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) S = JSON.parse(raw);
  } catch { S = null; }
  if (!S || S.version !== 2 || Date.now() - new Date(S.builtAt).getTime() > MAX_AGE_H * 3600e3) S = fresh();
  return S;
}
function fresh() {
  const s = makeDemoHotel(new Date());
  s.version = 2;
  s.builtAt = new Date().toISOString();
  s.handovers = [];
  return persist(s);
}
function persist(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked: keep in memory */ }
  return s;
}
export const get = () => S;
export function save() {
  persist(S);
  for (const fn of subs) fn(S);
}
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
export function reset() {
  S = fresh();
  for (const fn of subs) fn(S);
  return S;
}
