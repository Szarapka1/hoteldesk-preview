// store.js: demo state kept in this browser only (localStorage).
import { makeDemoWorld } from './demo-data.js';

const KEY = 'hoteldesk-demo-v1';
let world = null;
const subs = new Set();

export async function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) world = JSON.parse(raw);
  } catch { world = null; }
  if (!world || world.version !== 1) {
    world = await makeDemoWorld(new Date());
    save();
  }
  return world;
}
export function get() { return world; }
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(world)); } catch { /* storage full or blocked: keep in memory */ }
  for (const fn of subs) fn(world);
}
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
export async function reset() {
  world = await makeDemoWorld(new Date());
  save();
  return world;
}
