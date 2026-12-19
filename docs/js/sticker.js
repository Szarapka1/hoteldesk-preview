// sticker.js: the printable staff sticker. sticker.html?h=<token> encodes this hotel's own report link (from
// Settings); without a token it is the demo hotel's sticker, and says so.
import { qrSvg } from './qr.js?v=17';

const token = new URLSearchParams(location.search).get('h');
const link = new URL(token ? `report.html?h=${encodeURIComponent(token)}` : 'report.html', location.href).href;
document.getElementById('qr').innerHTML = qrSvg(link);
document.getElementById('link').textContent = link;
if (!token) {
  const n = document.getElementById('note');
  n.insertAdjacentHTML('afterbegin', '<b>Demo sticker:</b> it opens the demo hotel\'s report page, where reports stay in the phone that sent them. Signed in, Settings gives your hotel\'s own sticker. ');
}
