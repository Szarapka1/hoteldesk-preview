import { logoMark, googleG, icon } from './icons.js?v=22';
import { bellArt } from './art.js?v=22';
import { authStorage, SESSION_KEY, USER_KEY } from './session.js?v=22';
import { loadConfig } from './hotel.js?v=22';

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
const params = new URLSearchParams(location.search);
// signin.html?f=invite&hotel=<name>: the link an owner or manager copies for someone they gave access to. The hotel's
// name is only shown (as text); the access itself comes from the invitation for the person's Google email.
const invitedTo = params.get('f') === 'invite' ? (params.get('hotel') || '').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
const f = params.get('f') === 'invite'
  ? ['key', invitedTo ? `You have been invited to ${invitedTo}` : 'You have been invited', 'Continue with Google using the email address the invitation is for. The hotel then opens with the access you were given. If it does not, ask whoever invited you to check the address.']
  : FEATURES[params.get('f')] || FEATURES.start;
const fe = document.getElementById('feature');
fe.innerHTML = `<div class="label">${icon(f[0])} <span></span></div><p style="margin:0"></p>`;
fe.querySelector('.label span').textContent = f[1];
fe.querySelector('p').textContent = f[2];

function decodeJwt(token) {
  const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(decodeURIComponent(escape(atob(part))));
}

// Called by Google Identity Services with an ID token. Supabase verifies the token
// (signature, audience, expiry) and returns a real session; if it refuses, we do not sign in.
// The project's address and public key come from config.json (js/hotel.js loadConfig).
async function onCredential(resp) {
  const msg = document.getElementById('pending');
  try {
    const { url, key } = await loadConfig();
    const r = await fetch(`${url}/auth/v1/token?grant_type=id_token`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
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
  // Google's sign-in script did not load (offline, blocked by a browser extension or network). Say so, and let the
  // button try again by reloading the page.
  gsi.innerHTML = `<button class="btn google block" type="button" id="g">${googleG} Continue with Google</button>`;
  const msg = document.getElementById('pending');
  msg.hidden = false;
  msg.textContent = 'Google sign-in could not load here (no connection, or something on this browser blocks accounts.google.com). Press the button to try again.';
  document.getElementById('g').addEventListener('click', () => location.reload());
}

(async () => {
  let cfg = {};
  try { cfg = await loadConfig(); } catch { /* no config: the button explains and retries */ }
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
