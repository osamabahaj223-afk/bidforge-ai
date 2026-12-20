// Renders the light 'daylight' backgrounds used by build-deck.cjs into docs/deck/assets/.
// White canvas; the cover has a deep green panel on the right with a fine gold eight-point star
// lattice; content slides have a slim green bar on the left edge.
//   node docs/deck/make-backgrounds.cjs
const path = require('path');
const sharp = require('sharp');

const OUT = path.join(__dirname, 'assets');
const W = 1920, H = 1080;
const GREEN = '#0e7c66', DEEP = '#0b4f43', NAVY = '#14243a', GOLD = '#c9a227';

// Eight-point star outline (two overlapping squares), tiled.
function lattice(x0, step, opacity) {
  let g = '';
  for (let x = x0 + step / 2; x < W + step; x += step) {
    for (let y = step / 2; y < H + step; y += step) {
      const r = step * 0.34, d = r * Math.SQRT1_2;
      g += `<rect x="${x - d}" y="${y - d}" width="${2 * d}" height="${2 * d}"/>`;
      g += `<rect x="${x - d}" y="${y - d}" width="${2 * d}" height="${2 * d}" transform="rotate(45 ${x} ${y})"/>`;
    }
  }
  return `<g fill="none" stroke="${GOLD}" stroke-width="1.4" opacity="${opacity}">${g}</g>`;
}

function cover() {
  const px = Math.round((9.0 / 13.333) * W);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <linearGradient id="p" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="${GREEN}"/><stop offset="0.55" stop-color="${DEEP}"/><stop offset="1" stop-color="${NAVY}"/>
    </linearGradient>
    <clipPath id="c"><rect x="${px}" y="0" width="${W - px}" height="${H}"/></clipPath>
  </defs>
  <rect width="${W}" height="${H}" fill="#ffffff"/>
  <rect x="${px}" y="0" width="${W - px}" height="${H}" fill="url(#p)"/>
  <g clip-path="url(#c)">${lattice(px, 132, 0.35)}</g>
  <rect x="${px - 10}" y="0" width="10" height="${H}" fill="${GOLD}"/>
  <rect x="86" y="200" width="96" height="8" fill="${GREEN}"/>
</svg>`;
}

function content() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="${W}" height="${H}" fill="#ffffff"/>
  <rect x="0" y="0" width="16" height="${H}" fill="${GREEN}"/>
  <rect x="0" y="0" width="16" height="140" fill="${GOLD}"/>
  <rect x="86" y="${Math.round((6.88 / 7.5) * H)}" width="${W - 172}" height="2" fill="#dce1e7"/>
</svg>`;
}

function dot() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256">
  <circle cx="128" cy="128" r="124" fill="${GREEN}"/>
  <circle cx="128" cy="128" r="112" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="6"/>
</svg>`;
}

(async () => {
  await sharp(Buffer.from(cover())).png().toFile(path.join(OUT, 'bg-cover.png'));
  await sharp(Buffer.from(content())).png().toFile(path.join(OUT, 'bg-content.png'));
  await sharp(Buffer.from(dot())).png().toFile(path.join(OUT, 'dot.png'));
  console.log('Wrote backgrounds to', OUT);
})().catch((e) => { console.error(e); process.exit(1); });
