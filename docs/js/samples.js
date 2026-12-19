// Invented examples for the Import tool. All names, rooms and addresses are made up.
const pad = (n) => String(n).padStart(2, '0');
function stamp(d) {
  const h = d.getHours() % 12 || 12;
  return `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}, ${h}:${pad(d.getMinutes())} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
}
// An exported group chat from a second, older group the hotel still uses (times relative to now).
export function sampleChat(now = new Date()) {
  const L = [
    [190, 'Joon Park', 'room 25 shower drain is blocked'],
    [185, 'Tom Becker', 'Zimmer 25 Dusche verstopft, Gast wartet'],
    [180, 'Ravi Nair', '<Media omitted>'],
    [172, 'Joon Park', 'room 36 checked out'],
    [160, 'Ravi Nair', 'on it, 25'],
    [141, 'Ravi Nair', '25 drain unblocked, fixed'],
    [130, 'Joon Park', 'room 36 clean done'],
    [96, 'Tom Becker', 'Gym: treadmill belt slipping'],
    [90, 'Joon Park', 'lol thanks'],
    [40, 'Joon Park', 'chambre 31 la télé ne marche pas'],
  ];
  return '12/1/26, 8:00 AM - Messages and calls are end-to-end encrypted. No one outside of this chat can read them.\n' +
    L.map(([m, who, t]) => `${stamp(new Date(now.getTime() - m * 60000))} - ${who}: ${t}`).join('\n');
}
export const SAMPLE_LIST = `Thursday maintenance list
[x] room 32 tap dripping
✓ 15 AC leaking
22 toilet blocked
304 lightbulb out
no idea what this one says
Pool: skimmer basket cracked`;
export const SAMPLE_EMAIL = `From: Dana Guest <dana@example.com>
To: stay@harbourinn.example
Subject: no hot water in my room

Hello, since this morning the shower in room 23 only runs cold. We are here two more nights. Thanks, Dana`;
export const SAMPLE_CALL = `Front desk 3:12 pm, guest in 16 phoned: safe won't open
Guest in 31 asking for extra pillows tonight`;
