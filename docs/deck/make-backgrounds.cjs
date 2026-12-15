// Renders the night-theme backgrounds used by build-deck.cjs into docs/deck/assets/.
// Colours follow the app's [data-theme="dark"] tokens in src/app/globals.css:
// canvas #05090d, line #18222d, glow #5aa2ff (blue) to #43e3d2 (cyan).
//   node docs/deck/make-backgrounds.cjs
const path = require('path');
const sharp = require('sharp');

const OUT = path.join(__dirname, 'assets');
const W = 1920, H = 1080;

function grid(step, opacity) {
  let lines = '';
  for (let x = step; x < W; x += step) lines += `<line x1="${x}" y1="0" x2="${x}" y2="${H}"/>`;
  for (let y = step; y < H; y += step) lines += `<line x1="0" y1="${y}" x2="${W}" y2="${y}"/>`;
  return `<g stroke="#1b2632" stroke-width="1" opacity="${opacity}">${lines}</g>`;
}

function svg({ glowX, glowY, glowR, glowOpacity, gridOpacity }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <radialGradient id="g" cx="${glowX}" cy="${glowY}" r="${glowR}" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#5aa2ff" stop-opacity="${glowOpacity}"/>
      <stop offset="0.45" stop-color="#43e3d2" stop-opacity="${glowOpacity * 0.35}"/>
      <stop offset="1" stop-color="#05090d" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="fade" cx="${W / 2}" cy="${H / 2}" r="${W * 0.75}" gradientUnits="userSpaceOnUse">
      <stop offset="0.55" stop-color="#05090d" stop-opacity="0"/>
      <stop offset="1" stop-color="#05090d" stop-opacity="0.9"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="#05090d"/>
  ${grid(48, gridOpacity)}
  <rect width="${W}" height="${H}" fill="url(#g)"/>
  <rect width="${W}" height="${H}" fill="url(#fade)"/>
</svg>`;
}

function dot() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
  <defs><linearGradient id="d" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#5aa2ff"/><stop offset="1" stop-color="#43e3d2"/>
  </linearGradient></defs>
  <circle cx="128" cy="128" r="124" fill="url(#d)"/>
</svg>`;
}

(async () => {
  await sharp(Buffer.from(svg({ glowX: 1500, glowY: 180, glowR: 900, glowOpacity: 0.32, gridOpacity: 0.9 }))).png().toFile(path.join(OUT, 'bg-cover.png'));
  await sharp(Buffer.from(svg({ glowX: 1880, glowY: -60, glowR: 700, glowOpacity: 0.16, gridOpacity: 0.55 }))).png().toFile(path.join(OUT, 'bg-content.png'));
  await sharp(Buffer.from(dot())).png().toFile(path.join(OUT, 'dot.png'));
  console.log('Wrote backgrounds to', OUT);
})().catch((e) => { console.error(e); process.exit(1); });
