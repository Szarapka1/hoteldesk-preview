import { logoMark, googleG, icon } from './icons.js';
import { bellArt } from './art.js';

document.getElementById('logo').insertAdjacentHTML('afterbegin', logoMark);
document.getElementById('art').innerHTML = bellArt;

const FEATURES = {
  tickets: ['tickets', 'Every message becomes a job', 'Staff write the way they talk. HotelDesk picks out the room, the problem and how urgent it is.'],
  languages: ['globe', 'Six languages', 'English, Spanish, French, Portuguese, German and Italian, read back in plain English for the desk.'],
  chase: ['clock', 'Nothing slips through', 'Reminders go to whoever has the job; the manager hears about anything that stalls.'],
  frontdesk: ['bell', 'The front desk always knows', 'A short note for every fault, ready for the guest who calls.'],
  rooms: ['rooms', 'Rooms ready sooner', 'The room board updates the moment a room is clean, and your PMS after a safety check.'],
  faults: ['repeat', 'Spot the room that keeps breaking', 'Same fault, same room, again: it shows up on its own list.'],
  handover: ['handover', 'The handover writes itself', 'Open, done and escalated jobs, ready at shift change.'],
  outbox: ['shield', 'You approve what goes out', 'Every message waits for your OK first.'],
  start: ['key', 'Set up your hotel', 'Sign in, add your rooms and your team, and start with practice mode on.'],
};
const f = FEATURES[new URLSearchParams(location.search).get('f')] || FEATURES.start;
document.getElementById('feature').innerHTML = `<div class="label">${icon(f[0])} ${f[1]}</div><p style="margin:0">${f[2]}</p>`;

function decodeJwt(token) {
  const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(decodeURIComponent(escape(atob(part))));
}

// Called by Google Identity Services with an ID token. The token still has to be
// verified on a server before it is trusted; that server is not built yet, so the
// session only carries the name and email for display.
function onCredential(resp) {
  const p = decodeJwt(resp.credential);
  sessionStorage.setItem('hoteldesk-user', JSON.stringify({ name: p.name, email: p.email }));
  location.href = 'app.html#home';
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
