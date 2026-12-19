// Custom inline illustrations in the house palette.

// Hero: a small hotel at dusk with lit windows, and a staff text turning into a job card.
export const heroArt = `
<svg viewBox="0 0 420 360" role="img" aria-label="A small hotel with a staff message turning into a job card">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4e8d2"/><stop offset="1" stop-color="#f6f1e8"/></linearGradient>
  </defs>
  <rect x="0" y="0" width="420" height="360" rx="28" fill="url(#sky)"/>
  <circle cx="330" cy="70" r="30" fill="#e9c98f" opacity=".7"/>
  <path d="M0 300 Q 110 270 210 292 T 420 286 V360 H0Z" fill="#e2ece8"/>
  <!-- building -->
  <rect x="70" y="110" width="200" height="200" fill="#1f4e4a"/>
  <path d="M58 112 170 60 282 112Z" fill="#163a37"/>
  <rect x="148" y="78" width="44" height="18" rx="3" fill="#b9863b"/>
  <text x="170" y="91" text-anchor="middle" font-family="Georgia, serif" font-size="10" fill="#fffdf8">HOTEL</text>
  ${[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => {
    const lit = (r * 4 + c) % 3 === 0;
    return `<rect x="${88 + c * 44}" y="${128 + r * 44}" width="28" height="30" rx="4" fill="${lit ? '#f1d6a8' : '#2c6a64'}"/><path d="M${102 + c * 44} ${128 + r * 44}v30" stroke="#163a37" stroke-width="2"/>`;
  }).join('')).join('')}
  <rect x="150" y="262" width="40" height="48" rx="20" fill="#f1d6a8"/>
  <path d="M138 262h64l-8-12h-48Z" fill="#b4532f"/>
  <rect x="62" y="306" width="216" height="6" rx="3" fill="#163a37"/>
  <!-- staff message bubble -->
  <g transform="translate(230 150)">
    <rect width="170" height="54" rx="16" fill="#fffdf8" stroke="#e6dfd2"/>
    <path d="M18 54 10 66 30 54Z" fill="#fffdf8"/>
    <text x="16" y="24" font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#1d2a2c">habitación 305</text>
    <text x="16" y="42" font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#1d2a2c">sin agua caliente</text>
  </g>
  <!-- job card -->
  <g transform="translate(250 226)">
    <rect width="150" height="78" rx="14" fill="#fffdf8" stroke="#b9863b" stroke-width="2"/>
    <rect x="12" y="12" width="44" height="20" rx="6" fill="#e2ece8"/>
    <text x="34" y="26" text-anchor="middle" font-family="Georgia, serif" font-size="12" font-weight="600" fill="#1f4e4a">305</text>
    <rect x="64" y="14" width="58" height="16" rx="8" fill="#f7e3da"/>
    <text x="93" y="26" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="9.5" font-weight="700" fill="#b4532f">HIGH</text>
    <text x="12" y="50" font-family="Helvetica, Arial, sans-serif" font-size="11.5" font-weight="700" fill="#1d2a2c">Hot water fault</text>
    <text x="12" y="66" font-family="Helvetica, Arial, sans-serif" font-size="10.5" fill="#7b8687">Assigned: maintenance</text>
  </g>
  <path d="M300 208c6 6 8 12 6 18" stroke="#b9863b" stroke-width="2" fill="none" stroke-dasharray="3 4"/>
</svg>`;

// Sign-in: a front-desk bell on a counter.
export const bellArt = `
<svg viewBox="0 0 160 120" role="img" aria-label="Front desk bell">
  <ellipse cx="80" cy="104" rx="62" ry="8" fill="#e6dfd2"/>
  <rect x="26" y="88" width="108" height="10" rx="5" fill="#1f4e4a"/>
  <path d="M38 88a42 42 0 0 1 84 0Z" fill="#b9863b"/>
  <path d="M52 70a30 30 0 0 1 22-20" stroke="#f1d6a8" stroke-width="5" stroke-linecap="round" fill="none"/>
  <rect x="74" y="36" width="12" height="10" rx="3" fill="#1f4e4a"/>
  <circle cx="80" cy="32" r="7" fill="#b9863b"/>
  <path d="M118 30l10-8M124 44l12-2M112 20l4-12" stroke="#b4532f" stroke-width="3" stroke-linecap="round"/>
</svg>`;

// Empty states: a key tag hanging on a hook.
export const keyTagArt = `
<svg viewBox="0 0 140 110" aria-hidden="true">
  <path d="M30 14h80" stroke="#e6dfd2" stroke-width="6" stroke-linecap="round"/>
  <path d="M70 14v14" stroke="#7b8687" stroke-width="3"/>
  <circle cx="70" cy="34" r="7" fill="none" stroke="#7b8687" stroke-width="3"/>
  <path d="M52 44h36l8 52H44Z" fill="#b9863b"/>
  <circle cx="70" cy="54" r="4" fill="#f6f1e8"/>
  <text x="70" y="84" text-anchor="middle" font-family="Georgia, serif" font-size="18" font-weight="600" fill="#fffdf8">✓</text>
</svg>`;
