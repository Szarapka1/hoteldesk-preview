// sticker.js: the printable staff sticker. sticker.html?h=<token> encodes this hotel's own report link (from
// Settings); without a token it is the demo hotel's sticker, and says so.
import { qrSvg } from './qr.js?v=19';

const q = new URLSearchParams(location.search);
const token = q.get('h');
document.getElementById('print')?.addEventListener('click', () => window.print());
if (q.has('h') && !token) {
  // Opened from a hotel's Settings before its link was read: never fall back to the demo's QR for a real hotel.
  document.querySelector('.sticker').innerHTML = '<h1 style="margin:0 0 6px">No hotel link yet</h1><p style="margin:0">This sticker was opened before your hotel\'s report link was read. Go back to Settings, wait for the link to show, and open the sticker again.</p>';
  const pb = document.getElementById('print'); if (pb) pb.parentElement.style.display = 'none';
} else {
  const link = new URL(token ? `report.html?h=${encodeURIComponent(token)}` : 'report.html', location.href).href;
  document.getElementById('qr').innerHTML = qrSvg(link);
  document.getElementById('link').textContent = link;
}
if (!token && !q.has('h')) {
  const n = document.getElementById('note');
  n.insertAdjacentHTML('afterbegin', '<b>Demo sticker:</b> it opens the demo hotel\'s report page, where reports stay in the phone that sent them. Signed in, Settings gives your hotel\'s own sticker. ');
}
