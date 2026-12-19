// share.js: turn what the phone's Share sheet hands over into text HotelDesk can read.
// Used by the service worker and by share.html. Pure.
export function shareToText({ title = '', text = '', url = '', files = [] } = {}) {
  const parts = [];
  const bodies = files.filter((f) => typeof f.text === 'string' && f.text.trim()).map((f) => f.text);
  if (bodies.length) parts.push(...bodies);
  if (text && text.trim()) parts.push(text.trim());
  const attachments = files.filter((f) => typeof f.text !== 'string').map((f) => ({ name: f.name || 'attachment', type: f.type || '' }));
  // A shared web link is not a job; keep it only when there is nothing else.
  const joined = parts.join('\n').trim();
  return { text: joined || (title && !url ? title : ''), attachments, kind: attachments.some((a) => a.type.startsWith('audio/')) ? 'voice' : attachments.some((a) => a.type.startsWith('image/')) ? 'photo' : 'text' };
}
