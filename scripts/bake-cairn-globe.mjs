// SPDX-License-Identifier: Apache-2.0
// Bake the Cairn intro-globe data asset (rdte/runtime-host/cairn-data.json).
//
// Sources (all Signal Frontier content, CC BY 4.0):
//   - Planet polygons: the project's own layout generator
//     (signal-frontier/tools/planet-layout/generate.mjs, layout
//     "rifted-continents") run against a PALETTES.DAT input; its emitted
//     12-planet.rul is parsed for [terrainId, lon, lat, ...] polygons.
//   - Backdrop plate: the shipped Geoscape background screen BACK00.SCR
//     decoded with GEODATA/PALETTES.DAT bank 0 — background/grid/strip
//     colors and geometry, the reticle rings + cross, the star dots and
//     the amber contact blip are measured from the actual pixels.
//   - Lore: STR_SF_ARCHIVE_* / STR_SF_CAIRN_* title+text pairs from
//     signal-frontier/user/mods/signal-frontier/Language/en-US.yml.
//
// The repo tree does not currently carry the GEODATA/GEOGRAPH sources, so
// --palette / --back00 default to the locations they would occupy under
// signal-frontier/SF_ORIGINAL/ and must be pointed at real files (for the
// committed bake, the shipped bundle copies were used). Usage:
//   node scripts/bake-cairn-globe.mjs --palette <PALETTES.DAT> --back00 <BACK00.SCR>
// Optional: --language <en-US.yml> --generator <generate.mjs> --out <cairn-data.json>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
function arg(name, fallback) {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? path.resolve(args[i + 1]) : fallback;
}
const palettePath = arg('palette', path.join(root, 'signal-frontier/SF_ORIGINAL/GEODATA/PALETTES.DAT'));
const back00Path = arg('back00', path.join(root, 'signal-frontier/SF_ORIGINAL/GEOGRAPH/BACK00.SCR'));
const languagePath = arg('language', path.join(root, 'signal-frontier/user/mods/signal-frontier/Language/en-US.yml'));
const generatorPath = arg('generator', path.join(root, 'signal-frontier/tools/planet-layout/generate.mjs'));
const outPath = arg('out', path.join(root, 'rdte/runtime-host/cairn-data.json'));
for (const [label, p] of [['palette', palettePath], ['back00', back00Path], ['language', languagePath], ['generator', generatorPath]]) {
  if (!fs.existsSync(p)) throw new Error(`missing ${label} input: ${p}`);
}

// --- Terrain table: parsed from the generator so the bake cannot drift ---
const genSource = fs.readFileSync(generatorPath, 'utf8');
function literalArray(name) {
  const m = genSource.match(new RegExp(name + '=(\\[[^\\]]*\\])'));
  if (!m) throw new Error(`generator no longer declares ${name}`);
  return JSON.parse(m[1]);
}
const terrains = literalArray('names').map((name, i) => ({ name, color: literalArray('colors')[i] }));
if (terrains.length !== 6) throw new Error(`expected six terrains, got ${terrains.length}`);

// --- Run the generator and parse its polygons ---
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cairn-bake-'));
const genOut = path.join(tmp, 'out');
execFileSync(process.execPath, [generatorPath, 'rifted-continents', palettePath, genOut], { stdio: 'pipe' });
const rul = fs.readFileSync(path.join(genOut, '12-planet.rul'), 'utf8');
const q = v => Math.round(v * 10) / 10;
const normLon = lon => ((lon + 180) % 360 + 360) % 360 - 180;
const polygons = [];
for (const line of rul.split('\n')) {
  const m = line.match(/^\s*- \[([0-9., -]+)\]\s*$/);
  if (!m) continue;
  const nums = m[1].split(',').map(s => Number(s.trim()));
  const poly = [nums[0]];
  for (let i = 1; i + 1 < nums.length; i += 2) poly.push(q(normLon(nums[i])), q(nums[i + 1]));
  if (poly.length >= 7) polygons.push(poly);
}
if (polygons.length < 1000) throw new Error(`suspiciously few polygons: ${polygons.length}`);

// --- Label anchors: centroid of the largest polygon of each terrain ---
function unwrapped(poly) {
  const pts = [];
  let prev = poly[1];
  for (let i = 1; i + 1 < poly.length; i += 2) {
    let lon = poly[i];
    while (lon - prev > 180) lon -= 360;
    while (lon - prev < -180) lon += 360;
    pts.push([lon, poly[i + 1]]);
    prev = lon;
  }
  return pts;
}
function areaCentroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  a *= 0.5;
  if (Math.abs(a) < 1e-9) return { area: 0, lon: pts[0][0], lat: pts[0][1] };
  return { area: Math.abs(a), lon: cx / (6 * a), lat: cy / (6 * a) };
}
const labels = terrains.map((t, id) => {
  let best = null;
  for (const poly of polygons) {
    if (poly[0] !== id) continue;
    const c = areaCentroid(unwrapped(poly));
    if (!best || c.area > best.area) best = c;
  }
  if (!best) throw new Error(`no polygon for terrain ${t.name}`);
  return { text: t.name, lon: q(normLon(best.lon)), lat: q(best.lat) };
});

// --- Decode BACK00.SCR with PALETTES.DAT bank 0 ---
const pal = fs.readFileSync(palettePath);
const scr = fs.readFileSync(back00Path);
if (pal.length !== 3870 || scr.length !== 64000) throw new Error('unexpected PALETTES.DAT / BACK00.SCR sizes');
const W = 320, H = 200;
const colorOf = idx => [pal[idx * 3] * 4, pal[idx * 3 + 1] * 4, pal[idx * 3 + 2] * 4];
const counts = new Map();
for (const b of scr) counts.set(b, (counts.get(b) || 0) + 1);
const byCount = [...counts.entries()].sort((a, b) => b[1] - a[1]);
const backgroundIdx = byCount[0][0];
// Strip index: dominant index in the bottom bar (y >= 184); grid index:
// dominant index down the x = 32 column above the strip.
function dominant(idxs) { return idxs.sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0))[0]; }
const stripIdx = dominant([...new Set(scr.subarray(184 * W))]);
const colIdxs = [];
for (let y = 0; y < 184; y++) colIdxs.push(scr[y * W + 32]);
const gridIdx = dominant([...new Set(colIdxs)]);
const gridXs = [], gridYs = [];
for (let x = 0; x < W; x++) {
  let n = 0; for (let y = 0; y < 184; y++) if (scr[y * W + x] === gridIdx) n++;
  if (n > 100) gridXs.push(x);
}
for (let y = 0; y < 184; y++) {
  let n = 0; for (let x = 0; x < W; x++) if (scr[y * W + x] === gridIdx) n++;
  if (n > 100) gridYs.push(y);
}
// Reticle: non-plate indices whose off-cross pixels sit on circles about
// the plate centre; the cross colour comes from the centre row itself.
const CX = 160, CY = 100;
const ringByIdx = new Map();
for (const [idx] of counts) {
  if ([backgroundIdx, stripIdx, gridIdx].includes(idx)) continue;
  const dists = [];
  for (let i = 0; i < scr.length; i++) {
    if (scr[i] !== idx) continue;
    const x = i % W, y = Math.floor(i / W);
    if (Math.abs(x - CX) <= 2 || Math.abs(y - CY) <= 2) continue;
    dists.push(Math.hypot(x - CX, y - CY));
  }
  if (dists.length < 40) continue;
  const r = Math.round(dists.sort((a, b) => a - b)[Math.floor(dists.length / 2)]);
  if (dists.filter(d => Math.abs(d - r) <= 1.5).length > dists.length * 0.6) ringByIdx.set(idx, r);
}
const ringIdxs = [...ringByIdx.keys()];
// Cross colour: the dominant non-plate index on the cross lines themselves
// (the bright index lives only on the cross, so it never forms a ring).
const crossSamples = [];
for (let y = CY - 66; y <= CY + 66; y++) crossSamples.push(scr[y * W + CX]);
for (let x = CX - 66; x <= CX + 66; x++) crossSamples.push(scr[CY * W + x]);
const crossIdx = dominant([...new Set(crossSamples)].filter(i => ![backgroundIdx, stripIdx, gridIdx].includes(i)));
const reticle = {
  cx: CX, cy: CY,
  rings: ringIdxs.map(idx => ({ r: ringByIdx.get(idx), color: colorOf(idx) })).sort((a, b) => b.r - a.r),
  cross: colorOf(crossIdx),
};
// Stars: the pale dot index (bright, near-white, sparse). One brightness
// exists on the plate, so every star is baked at full level 3; the
// twinkle cycle below synthesizes a brightness ramp from that one color.
const starIdx = byCount.find(([idx, n]) => {
  const [r, g, b] = colorOf(idx);
  return n >= 20 && n <= 500 && Math.min(r, g, b) > 180;
})[0];
const stars = [];
for (let i = 0; i < scr.length; i++) if (scr[i] === starIdx) stars.push([i % W, Math.floor(i / W), 3]);
// Amber contact blip: warm index cluster; marker at its centroid, colour
// of its brightest index, size of its bounding box.
const amberIdxs = [...counts.keys()].filter(idx => {
  const [r, g, b] = colorOf(idx);
  return r > 180 && g > 100 && g < 190 && b < 90;
});
let mx = 0, my = 0, mn = 0, minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
for (let i = 0; i < scr.length; i++) {
  if (!amberIdxs.includes(scr[i])) continue;
  const x = i % W, y = Math.floor(i / W);
  mx += x; my += y; mn++;
  minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
}
if (!mn) throw new Error('amber blip not found on BACK00');
const brightestAmber = amberIdxs.sort((a, b) => {
  const ca = colorOf(a), cb = colorOf(b);
  return (cb[0] + cb[1] + cb[2]) - (ca[0] + ca[1] + ca[2]);
})[0];
const marker = { x: Math.round(mx / mn), y: Math.round(my / mn), size: Math.max(maxX - minX, maxY - minY) + 1, color: colorOf(brightestAmber) };
const plate = {
  background: colorOf(backgroundIdx),
  grid: { color: colorOf(gridIdx), xs: gridXs, ys: gridYs },
  strip: { y: 184, color: colorOf(stripIdx) },
  star: colorOf(starIdx),
};

// --- Palette cycles (Ferrari-style, for the renderer's runtime palette) ---
// Two descriptors, shaped as { name, target, mode, rate, ramp, ... } with
// rate in palette steps per second:
//   star-twinkle: the 59 plate stars are dealt round-robin onto three
//     rings of lengths 11 / 13 / 17 — coprime lengths with staggered
//     offsets, so the field never settles into a visible lockstep. Each
//     ring's pattern is one smooth swell (dim -> bright -> dim) through
//     a 5-entry brightness ramp synthesized from the plate's single star
//     color: dim steps below the baked level 3, the level itself, and
//     one step above. Each star tuple gains [ring, offset]; its baked
//     level stays 3, so the static render is unchanged.
//   relay-lamp: the amber blip breathes through authored amber shades
//     on a slow ping-pong; the renderer interpolates between adjacent
//     ramp entries (BlendShift-style) so the pulse is a calm swell,
//     not a blink — the relay keeps the lamps in step.
const scaleColor = (color, f) => color.map(ch => Math.min(255, Math.round(ch * f)));
const starRamp = [0.35, 0.6, 0.8, 1.0, 1.18].map(f => scaleColor(plate.star, f));
const swellPattern = length => Array.from({ length }, (_, i) =>
  Math.round((starRamp.length - 1) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / length))));
const STAR_RING_LENGTHS = [11, 13, 17];
const starRings = STAR_RING_LENGTHS.map(length => ({ length, pattern: swellPattern(length) }));
const ringCounters = STAR_RING_LENGTHS.map(() => 0);
stars.forEach((star, i) => {
  const ring = i % STAR_RING_LENGTHS.length;
  const k = ringCounters[ring]++;
  // Stride 7 is coprime with all three ring lengths, so consecutive
  // stars on a ring land on well-spread phases of the swell.
  star.push(ring, (k * 7) % STAR_RING_LENGTHS[ring]);
});
const lampRamp = [0.45, 0.6, 0.75, 0.88, 1.0, 1.12].map(f => scaleColor(marker.color, f));
const cycles = [
  { name: 'star-twinkle', target: 'stars', mode: 'forward', rate: 5, ramp: starRamp, rings: starRings },
  { name: 'relay-lamp', target: 'marker', mode: 'pingpong', rate: 1.5, ramp: lampRamp },
];

// --- Lore from the language file ---
const yml = fs.readFileSync(languagePath, 'utf8');
const strings = new Map();
for (const line of yml.split('\n')) {
  const m = line.match(/^\s+(STR_SF_(?:ARCHIVE|CAIRN)[A-Z0-9_]*):\s*"(.*)"\s*$/);
  if (m) strings.set(m[1], m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
}
const archive = [];
for (const [key, title] of strings) {
  if (key.endsWith('_TEXT') || !strings.has(key + '_TEXT')) continue;
  const paragraphs = strings.get(key + '_TEXT')
    .split('{NEWLINE}{NEWLINE}')
    .map(p => p.replaceAll('{NEWLINE}', '\n').trim())
    .filter(Boolean);
  archive.push({ id: key, title, paragraphs });
}
if (!archive.some(e => e.paragraphs[0]?.startsWith('Cairn, Kepler-442 system'))) {
  throw new Error('Cairn archive entry missing or altered');
}

const data = { terrains, polygons, stars, marker, reticle, plate, labels, archive, cycles };
fs.writeFileSync(outPath, JSON.stringify(data) + '\n');
console.log(`baked ${outPath}: ${polygons.length} polygons, ${stars.length} stars, ` +
  `${archive.length} archive entries, ${labels.length} labels, ${cycles.length} palette cycles, ` +
  `${fs.statSync(outPath).size} bytes`);
