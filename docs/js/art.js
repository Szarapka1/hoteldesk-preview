// art.js: drawn pictures only. No stock photos, no real people, rooms or guests.
// The landing hero uses heroIllustration until an AI-made photo is dropped in at site/img/hero.jpg (see landing.js).

// The landing hero, drawn: a warm hotel lobby with a maintenance worker holding a phone. Abstract figure, no face.
export const heroIllustration = `
<svg viewBox="0 0 500 440" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Drawing: a hotel lobby and a maintenance worker holding a phone">
  <defs>
    <linearGradient id="hw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3e3c8"/><stop offset="1" stop-color="#e6cfaa"/></linearGradient>
    <radialGradient id="hl" cx=".22" cy=".2" r=".6"><stop offset="0" stop-color="#fff4d9" stop-opacity=".95"/><stop offset="1" stop-color="#fff4d9" stop-opacity="0"/></radialGradient>
    <linearGradient id="hf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b98a5e"/><stop offset="1" stop-color="#9c6f48"/></linearGradient>
  </defs>
  <rect width="500" height="440" fill="url(#hw)"/>
  <rect width="500" height="440" fill="url(#hl)"/>
  <g opacity=".55" stroke="#d8bd93" stroke-width="2"><path d="M0 70h500M0 150h500"/><path d="M60 0v300M200 0v300M340 0v300"/></g>
  <rect x="30" y="60" width="120" height="150" rx="8" fill="#e9d7b8" stroke="#d2b88e" stroke-width="3"/>
  <path d="M40 200c20-40 40-60 100-80" stroke="#c9ad80" stroke-width="3" fill="none"/>
  <circle cx="110" cy="40" r="16" fill="#ffe9b8"/><path d="M110 0v24" stroke="#8a6a44" stroke-width="2"/>
  <path d="M96 52h28l-6 14h-16Z" fill="#c45f3a" opacity=".9"/>
  <rect y="300" width="500" height="140" fill="url(#hf)"/>
  <path d="M0 330h500M0 370h500M0 410h500" stroke="#8e6440" stroke-width="1.5" opacity=".35"/>
  <rect x="10" y="236" width="230" height="84" rx="10" fill="#2c4733"/>
  <rect x="10" y="230" width="230" height="14" rx="6" fill="#3d5c45"/>
  <rect x="160" y="210" width="44" height="22" rx="4" fill="#efe5d4"/>
  <path d="M60 230v-6a10 10 0 0 1 20 0v6" fill="#c45f3a"/>
  <g transform="translate(430 190)"><rect x="-22" y="60" width="44" height="54" rx="8" fill="#c45f3a"/><path d="M0 62c-30-20-40-60-20-80M0 62c25-25 35-55 10-80M0 62c-5-30 5-55 25-70M0 62c-40-5-55-30-50-55" stroke="#4f7a4a" stroke-width="9" fill="none" stroke-linecap="round"/></g>
  <g transform="translate(150 105)">
    <ellipse cx="60" cy="318" rx="70" ry="10" fill="#7c5536" opacity=".35"/>
    <path d="M24 178h72l8 132H70l-10-96-10 96H16Z" fill="#33473a"/>
    <path d="M16 304h30v12H12ZM74 304h30l4 12H74Z" fill="#2a2a26"/>
    <path d="M6 96c0-20 22-34 54-34s54 14 54 34l-6 90H12Z" fill="#c45f3a"/>
    <path d="M38 64l22 30 22-30" fill="#f2e3cc"/>
    <path d="M30 70v104M90 70v104" stroke="#a94e2d" stroke-width="6"/>
    <rect x="20" y="150" width="80" height="12" rx="4" fill="#6b4a2e"/>
    <rect x="42" y="38" width="36" height="30" rx="12" fill="#c08a64"/>
    <circle cx="60" cy="22" r="30" fill="#c08a64"/>
    <path d="M30 18c2-22 18-32 32-32s30 8 30 30c-8-10-22-14-32-14s-22 6-30 16Z" fill="#3a2c22"/>
    <path d="M26 14c0-20 16-30 34-30s34 10 34 30" fill="#d9a43a"/><rect x="22" y="10" width="76" height="8" rx="4" fill="#c4932f"/>
    <path d="M110 100c22 10 26 40 12 64l-26-6c10-14 8-30 0-40Z" fill="#c45f3a"/>
    <rect x="86" y="132" width="34" height="58" rx="7" fill="#1b1d1a" transform="rotate(-12 103 161)"/>
    <rect x="90" y="137" width="26" height="46" rx="4" fill="#dcefd0" transform="rotate(-12 103 161)"/>
    <circle cx="92" cy="170" r="12" fill="#c08a64"/>
  </g>
</svg>`;

// Sign-in: a cloche on a tray, the Turndown mark drawn large.
export const bellArt = `
<svg viewBox="0 0 160 120" role="img" aria-label="A room-service cloche">
  <ellipse cx="80" cy="106" rx="62" ry="8" fill="#e6dccb"/>
  <rect x="22" y="88" width="116" height="10" rx="5" fill="#2c4733"/>
  <path d="M34 88a46 46 0 0 1 92 0Z" fill="#c45f3a"/>
  <path d="M50 70a32 32 0 0 1 22-22" stroke="#f6e0d4" stroke-width="5" stroke-linecap="round" fill="none"/>
  <rect x="74" y="34" width="12" height="10" rx="3" fill="#2c4733"/>
  <circle cx="80" cy="30" r="7" fill="#c45f3a"/>
</svg>`;

// The hand-drawn underline under "completed" on the landing page.
export const scribble = `<svg viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true"><path d="M3 9c30-6 70-8 110-6 30 1 55 3 84 0" stroke="#c45f3a" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M20 12c40-3 90-4 150-2" stroke="#c45f3a" stroke-width="2" fill="none" stroke-linecap="round" opacity=".6"/></svg>`;
