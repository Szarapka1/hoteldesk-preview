import { logoMark, googleG, icon } from './icons.js?v=15';
import { bellArt } from './art.js?v=15';
import { authStorage, SESSION_KEY, USER_KEY } from './session.js?v=15';

document.getElementById('logo').insertAdjacentHTML('afterbegin', logoMark);
document.getElementById('art').innerHTML = bellArt;

const FEATURES = {
  tickets: ['tickets', 'Every problem becomes a ticket', 'From the group chat, with the original message, photo and sender kept behind it.'],
  languages: ['globe', 'Six languages', 'English, Spanish, French, Portuguese, German and Italian, read back in plain English for you.'],
  assign: ['user', 'Always someone responsible', 'The right person on shift, and volunteers taking over inside the same team.'],
  chase: ['clock', 'Nothing slips', 'Late and unassigned jobs are flagged; follow-ups are drafted for you to approve.'],
  photos: ['camera', 'Photo updates', 'Photos land on the right job when it is clear. A photo is evidence, never proof a repair is safe.'],
  faults: ['repeat', 'One ticket, and the room that keeps breaking', 'Repeat reports fold into one ticket; recurring faults are flagged.'],
  handover: ['handover', 'The handover writes itself', 'Completed, outstanding and needs-you, ready before each shift change.'],
  outbox: ['shield', 'Only you decide what goes out', 'No message leaves Turndown without your approval, and you send it yourself.'],
  start: ['key', 'Set up your hotel', 'Sign in, add your rooms, your team and your group chat. Nothing is sent until you approve it.'],
};
const f = FEATURES[new URLSearchParams(location.search).get('f')] || FEATURES.start;
document.getElementById('feature').innerHTML = `<div class="label">${icon(f[0])} ${f[1]}</div><p style="margin:0">${f[2]}</p>`;

function decodeJwt(token) {
  const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(decodeURIComponent(escape(atob(part))));
}

// Called by Google Identity Services with an ID token. Supabase verifies the token
// (signature, audience, expiry) and returns a real session; if it refuses, we do not sign in.
const SB = 'https://ogenesavpelhekalfoqi.supabase.co';
const KEY = 'sb_publishable_DLYwF9zHvIcQt-LljZVG0Q_s9gamqgM';
async function onCredential(resp) {
  const msg = document.getElementById('pending');
  try {
    const r = await fetch(`${SB}/auth/v1/token?grant_type=id_token`, {
      method: 'POST',
      headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'google', id_token: resp.credential }),
    });
    const j = await r.json();
    if (!r.ok || !j.access_token) throw new Error(j.msg || j.error_description || 'refused');
    const m = (j.user && j.user.user_metadata) || {};
    const p = decodeJwt(resp.credential);
    // Kept in localStorage (js/session.js), so the app stays signed in in a new tab or after the browser drops the page.
    const auth = authStorage();
    auth.setItem(USER_KEY, JSON.stringify({ name: m.name || p.name, email: (j.user && j.user.email) || p.email, verified: true }));
    auth.setItem(SESSION_KEY, JSON.stringify({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at, user_id: j.user && j.user.id }));
    location.href = 'app.html#board';
  } catch (e) {
    if (msg) { msg.hidden = false; msg.textContent = 'Sign-in could not be verified (' + e.message + '). Please try again.'; }
  }
}

function fallbackButton() {
  const gsi = document.getElementById('gsi');
  gsi.innerHTML = `<button class="btn google block" type="button" id="g">${googleG} Continue with Google</button>`;
  document.getElementById('g').addEventListener('click', () => { document.getElementById('pending').hidden = false; });
}

(async () => {
  let cfg = {};
  try { cfg = await (await fetch('config.json', { cache: 'no-store' })).json(); } catch { /* no config */ }
  if (!cfg.googleClientId) return fallbackButton();
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.async = true;
  s.onload = () => {
    google.accounts.id.initialize({ client_id: cfg.googleClientId, callback: onCredential, ux_mode: 'popup' });
    google.accounts.id.renderButton(document.getElementById('gsi'), { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 320 });
  };
  s.onerror = fallbackButton;
  document.head.appendChild(s);
})();
