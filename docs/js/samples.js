// Invented examples of what a hotel already writes today. All names and rooms are made up.
const pad = (n) => String(n).padStart(2, '0');
function stamp(d) {
  const h = d.getHours() % 12 || 12;
  return `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}, ${h}:${pad(d.getMinutes())} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
}
export function sampleChat(now = new Date()) {
  const L = [
    [190, 'Maria Lopez', 'habitación 105 el aire acondicionado no funciona'],
    [185, 'Priya Shah', 'guest in 204 wants extra towels please'],
    [180, 'Sam Fortin', '<Media omitted>'],
    [172, 'Ana Silva', 'quarto 118 sujo, hóspede saiu'],
    [160, 'Luis Ortega', 'ok'],
    [150, 'Tom Becker', 'Zimmer 207 kein warmes Wasser!! Gast ist sauer'],
    [141, 'Luis Ortega', 'AC 105 fixed'],
    [130, 'Joon Park', 'room 118 clean done'],
    [96, 'Priya Shah', 'toilet blocked room 302, urgent'],
    [90, 'Maria Lopez', 'lol thanks'],
    [64, 'Priya Shah', 'AC in 105 is warm again'],
    [40, 'Ana Silva', 'chambre 215 la télé ne marche pas'],
    [31, 'Sam Fortin', '207 hot water fixed'],
    [12, 'Helen Ward', 'can someone look at the thing in the lobby'],
  ];
  return '12/1/26, 8:00 AM - Messages and calls are end-to-end encrypted. No one outside of this chat can read them.\n' +
    L.map(([m, who, t]) => `${stamp(new Date(now.getTime() - m * 60000))} - ${who}: ${t}`).join('\n');
}
export const SAMPLE_LIST = `Thursday housekeeping + maintenance
14 stayover
[x] 9 c/o
✓ 15 AC leaking
22 toilet blocked
~7 towels~
3 c/o
304 lightbulb out, bathroom
no idea what this one says
208 stayover`;
export const SAMPLE_EMAIL = `From: Dana Guest <dana@example.com>
To: stay@harbourinn.example
Subject: no hot water in my room

Hello, since this morning the shower in room 208 only runs cold. We are here two more nights. Thanks, Dana`;
export const SAMPLE_CALL = `Priya (front desk) 3:12 pm, guest in 216 phoned: safe won't open
Guest in 301 asking for a crib tonight`;
