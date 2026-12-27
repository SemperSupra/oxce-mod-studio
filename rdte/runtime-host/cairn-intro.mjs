// SPDX-License-Identifier: Apache-2.0
// Cairn intro wiring: mounts the interactive Cairn globe (cairn-globe.mjs)
// inside the workshop monitor screen's empty stage, in layers of
// progressive disclosure — globe, terrain labels + legend, the Archive's
// own Cairn entry as the intro text, and the Frontier Archive drawer
// (closed by default). All copy comes from the baked cairn-data.json;
// nothing is invented here. If anything fails (data fetch, globe
// construction, canvas paint), the mount quietly gives up and the static
// hero art that ships in index.html stays as the screen's visual.

import { createCairnGlobe, attachInteractions } from './cairn-globe.mjs';

const INTRO_ID = 'STR_SF_ARCHIVE_CAIRN';
// This is the pre-campaign public guide, NOT the native research Archive.
// Never infer eligibility from a lexical prefix or a collapsed drawer.
export const PREGAME_GUIDE_IDS = Object.freeze([
  INTRO_ID, 'STR_SF_ARCHIVE_SERVICE', 'STR_SF_ARCHIVE_INSTRUMENT',
]);
// The module's documented default view (see cairn-globe.md).
const DEFAULT_VIEW = { lon: 100, tilt: 14, zoom: 1 };
// Native stage size the globe renders at; layout math lives in it.
const STAGE_W = 320, STAGE_H = 200;
// Globe center + base radius at native size, mirroring cairn-globe.mjs
// (reticle center from the baked data, baseR = 74 * scale).
const BASE_R = 74;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Project only explicitly approved, research-free native guide articles.
// The current rules are a narrow, line-oriented YAML subset. Any unfamiliar
// syntax or field in an allowlisted guide stops the bake rather than guessing
// at its knowledge gate. Do not silently include future ungated articles.
export function projectPregameArchive(language, rules) {
  const keys = new Map();
  const wanted = new Set(PREGAME_GUIDE_IDS.flatMap(id => [id, id + '_TEXT']));
  for (const line of language.split(/\r?\n/)) {
    const m = line.match(/^\s+(STR_SF_[A-Z0-9_]+):\s*"(.*)"\s*$/);
    if (!m || !wanted.has(m[1])) continue;
    if (keys.has(m[1])) throw new Error('duplicate public guide string: ' + m[1]);
    keys.set(m[1], m[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
  }
  const lines = rules.split(/\r?\n/);
  const articles = new Map();
  if (lines[0] !== 'ufopaedia:') throw new Error('unrecognized public guide source');
  let active;
  for (const line of lines.slice(1)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const id = line.match(/^  - id: ([A-Z0-9_]+)$/)?.[1];
    if (id) {
      if (articles.has(id)) throw new Error('duplicate native archive id: ' + id);
      active = [];
      articles.set(id, active);
    } else {
      if (!active || !line.startsWith('    ')) throw new Error('unrecognized native archive shape');
      active.push(line);
    }
  }
  return PREGAME_GUIDE_IDS.map(id => {
    const fields = articles.get(id);
    const allowed = /^(?:type_id|section|image_id|text_width|listOrder|text)$/;
    const fieldMap = new Map();
    if (!fields) throw new Error('missing native public guide: ' + id);
    for (const line of fields) {
      const field = line.match(/^    ([A-Za-z_]+): ([A-Za-z0-9_.-]+)$/);
      if (!field || !allowed.test(field[1]) || fieldMap.has(field[1])) {
        throw new Error('unrecognized or gated native public guide: ' + id);
      }
      fieldMap.set(field[1], field[2]);
    }
    if (fieldMap.size !== 6 || fieldMap.get('type_id') !== '7' ||
        fieldMap.get('section') !== 'STR_SF_ARCHIVE_GUIDE' ||
        fieldMap.get('text') !== id + '_TEXT') {
      throw new Error('unexpected native public guide contract: ' + id);
    }
    const title = keys.get(id);
    const body = keys.get(id + '_TEXT');
    if (!title || !body) throw new Error('missing public guide string: ' + id);
    const paragraphs = body.split('{NEWLINE}{NEWLINE}')
      .map(p => p.replaceAll('{NEWLINE}', '\n').trim()).filter(Boolean);
    if (!paragraphs.length) throw new Error('empty public guide text: ' + id);
    return { id, title, paragraphs };
  });
}

// Independent runtime defense: stale data, extra IDs and duplicates cannot
// expose an article outside the public guide. No arbitrary intro fallback.
export function archiveSections(data) {
  const archive = Array.isArray(data?.archive) ? data.archive : [];
  const byId = id => {
    const hits = archive.filter(e => e?.id === id);
    return hits.length === 1 ? hits[0] : null;
  };
  return {
    intro: byId(INTRO_ID),
    entries: PREGAME_GUIDE_IDS.slice(1).map(byId).filter(Boolean),
  };
}

// Deterministic label declutter in native stage coordinates. Items are
// { key, text, x, y, visible, w, h } (w/h = chip size in native px).
// Visible labels are placed in a stable (y, x, key) order; a label whose
// box would overlap an already-placed box is shifted below the lowest
// conflicting box, or above the highest when the stage bottom leaves no
// room. Boxes are clamped inside the stage. A result carries `leader`
// when the chip ended up displaced from its anchor. Pure: same input,
// same output, input order preserved in the result.
export function declutterLabels(items, { width = STAGE_W, height = STAGE_H, gap = 2 } = {}) {
  const results = new Map();
  const placed = [];
  const queue = items.filter(i => i.visible)
    .slice()
    .sort((a, b) => (a.y - b.y) || (a.x - b.x) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  // The epsilon matters: a push lands exactly on the threshold sum, and
  // in floating point that can read as a hair under it, which would make
  // the resolver push against the same box forever.
  const EPS = 1e-9;
  const conflicts = (x, y, w, h) =>
    placed.find(p => Math.abs(p.x - x) < (p.w + w) / 2 + gap - EPS && Math.abs(p.y - y) < (p.h + h) / 2 + gap - EPS);
  for (const item of queue) {
    const { w, h } = item;
    const x = clamp(item.x, w / 2 + 1, width - w / 2 - 1);
    let y = clamp(item.y, h / 2 + 1, height - h / 2 - 1);
    const anchorY = y;
    let hit = conflicts(x, y, w, h);
    if (hit) {
      for (let n = 0; n <= placed.length && hit; n++) {
        y = hit.y + (hit.h + h) / 2 + gap;
        hit = conflicts(x, y, w, h);
      }
      if (hit || y + h / 2 > height - 1) {
        y = anchorY;
        hit = conflicts(x, y, w, h);
        for (let n = 0; n <= placed.length && hit; n++) {
          y = hit.y - (hit.h + h) / 2 - gap;
          hit = conflicts(x, y, w, h);
        }
        if (y < h / 2 + 1) y = h / 2 + 1; // pathological density: best effort
      }
    }
    placed.push({ x, y, w, h });
    results.set(item.key, {
      x, y, anchorX: item.x, anchorY: item.y,
      leader: Math.hypot(x - item.x, y - item.y) > 1.5,
    });
  }
  return items.map(item => {
    const r = item.visible ? results.get(item.key) : null;
    return r
      ? { key: item.key, text: item.text, visible: true, ...r }
      : { key: item.key, text: item.text, visible: false, x: item.x, y: item.y, anchorX: item.x, anchorY: item.y, leader: false };
  });
}

// Project every baked terrain label through the globe's own
// projectLabel(), declutter the front-face ones, and fade labels near
// the limb. sizeFor(label) returns the chip size { w, h } in native px.
// Back-face labels come back visible:false — projectLabel's zp > 0 rule
// is the renderer's own front/back test, so labels vanish exactly where
// the surface they name turns away.
export function computeLabelLayout(globe, data, sizeFor) {
  const view = globe.getView();
  const s = Math.min(globe.width / 320, globe.height / 200);
  const cx = (globe.width - 320 * s) / 2 + data.reticle.cx * s;
  const cy = (globe.height - 200 * s) / 2 + data.reticle.cy * s;
  const R = BASE_R * s * view.zoom;
  const colors = new Map(data.terrains.map(t => [t.name, t.color]));
  const items = data.labels.map(label => {
    const p = globe.projectLabel(label);
    const size = sizeFor(label);
    return { key: label.text, text: label.text, x: p.x, y: p.y, visible: p.visible, w: size.w, h: size.h };
  });
  return declutterLabels(items).map(item => {
    const edge = item.visible ? Math.hypot(item.anchorX - cx, item.anchorY - cy) / R : 1;
    return {
      ...item,
      color: colors.get(item.text) ?? '#ffffff',
      opacity: item.visible ? (edge <= 0.72 ? 1 : clamp((1 - edge) / 0.28, 0.15, 1)) : 0,
    };
  });
}

// Mount the intro inside the empty stage element. Returns a handle with
// detach(), or null when the static fallback stays. Never throws.
export async function mountCairnIntro(stage, options = {}) {
  let wrap = null, title = null, titleHome = null, controls = null;
  try {
    if (!stage || typeof stage.appendChild !== 'function') return null;
    const doc = stage.ownerDocument ?? globalThis.document;
    if (!doc || typeof doc.createElement !== 'function') return null;

    let data = options.data;
    if (!data) {
      const fetchFn = options.fetchFn ?? globalThis.fetch;
      if (typeof fetchFn !== 'function') return null;
      const url = options.dataUrl ?? new URL('./cairn-data.json', import.meta.url).href;
      const response = await fetchFn(url);
      if (!response || !response.ok) return null;
      data = await response.json();
    }
    const globe = createCairnGlobe({ data });
    const { intro, entries } = archiveSections(data);
    const motionOK = options.motionOK ??
      !(typeof globalThis.matchMedia === 'function' &&
        globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches);

    const el = (tag, className, text) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };

    wrap = el('div', 'cairn-intro');
    wrap.style.visibility = 'hidden';

    // Layer 0: the globe stage (canvas + leader lines + label chips).
    const stageBox = el('div', 'cairn-stage');
    const canvas = el('canvas', 'cairn-canvas');
    canvas.width = STAGE_W; canvas.height = STAGE_H;
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label',
      'Interactive globe of Cairn, the Signal Frontier home world. Drag to spin and tilt, ' +
      'or focus and use the arrow keys; plus and minus zoom.');
    stageBox.appendChild(canvas);
    const svgNS = 'http://www.w3.org/2000/svg';
    const leaders = doc.createElementNS(svgNS, 'svg');
    leaders.setAttribute('viewBox', `0 0 ${STAGE_W} ${STAGE_H}`);
    leaders.setAttribute('class', 'cairn-leaders');
    leaders.setAttribute('aria-hidden', 'true');
    stageBox.appendChild(leaders);
    const labelLayer = el('div', 'cairn-labels');
    labelLayer.setAttribute('aria-hidden', 'true');
    labelLayer.hidden = true;
    stageBox.appendChild(labelLayer);
    const chips = new Map(), lines = new Map(), dots = new Map();
    for (const label of data.labels) {
      const chip = el('span', 'cairn-label');
      const swatch = el('i', 'cairn-swatch');
      const color = data.terrains.find(t => t.name === label.text)?.color;
      if (color) swatch.style.background = color;
      chip.appendChild(swatch);
      chip.appendChild(doc.createTextNode(label.text));
      chip.style.display = 'none';
      labelLayer.appendChild(chip);
      chips.set(label.text, chip);
      const line = doc.createElementNS(svgNS, 'line');
      line.setAttribute('class', 'cairn-leader-line');
      line.style.display = 'none';
      leaders.appendChild(line);
      lines.set(label.text, line);
      const dot = doc.createElementNS(svgNS, 'circle');
      dot.setAttribute('r', '1.6');
      dot.setAttribute('class', 'cairn-leader-dot');
      dot.style.display = 'none';
      leaders.appendChild(dot);
      dots.set(label.text, dot);
    }
    wrap.appendChild(stageBox);

    // Controls: zoom + view reset + the labels/legend toggle. Real
    // buttons with visible text; the page's button styles give every
    // one a >= 44px target.
    const controlsRow = el('div', 'cairn-controls');
    const repaint = () => globe.paintTo(canvas);
    const zoomBy = factor => { globe.setView({ zoom: globe.getView().zoom * factor }); repaint(); };
    const zoomIn = el('button', 'secondary', 'Zoom in');
    zoomIn.type = 'button';
    zoomIn.addEventListener('click', () => zoomBy(1.25));
    const zoomOut = el('button', 'secondary', 'Zoom out');
    zoomOut.type = 'button';
    zoomOut.addEventListener('click', () => zoomBy(1 / 1.25));
    const reset = el('button', 'secondary', 'Reset view');
    reset.type = 'button';
    reset.addEventListener('click', () => { globe.setView({ ...DEFAULT_VIEW }); repaint(); });
    const labelsBtn = el('button', 'secondary', 'Labels & legend');
    labelsBtn.type = 'button';
    labelsBtn.setAttribute('aria-pressed', 'false');
    controlsRow.append(zoomIn, zoomOut, reset, labelsBtn);
    wrap.appendChild(controlsRow);

    // Layer 1 (with the labels): the legend naming the six color regions.
    const legend = el('div', 'cairn-legend');
    legend.hidden = true;
    const legendList = el('ul');
    for (const terrain of data.terrains) {
      const item = el('li');
      const swatch = el('span', 'cairn-swatch');
      swatch.style.background = terrain.color;
      item.appendChild(swatch);
      item.appendChild(doc.createTextNode(terrain.name));
      legendList.appendChild(item);
    }
    legend.appendChild(legendList);
    wrap.appendChild(legend);

    // Layer 2: the Archive's Cairn entry as the intro text.
    if (intro) {
      const introSection = el('section', 'cairn-intro-text');
      introSection.setAttribute('aria-label', 'Introduction to Cairn');
      introSection.appendChild(el('p', 'cairn-eyebrow', 'INTRO'));
      introSection.appendChild(el('h3', 'cairn-intro-title', intro.title));
      for (const paragraph of intro.paragraphs) introSection.appendChild(el('p', 'cairn-intro-body', paragraph));
      wrap.appendChild(introSection);
    }

    // Layer 3: the Frontier Archive drawer, closed by default.
    if (entries.length) {
      const drawer = el('details', 'cairn-archive');
      drawer.appendChild(el('summary', '', 'Frontier Archive'));
      for (const entry of entries) {
        const item = el('details', 'cairn-entry');
        item.appendChild(el('summary', '', entry.title));
        for (const paragraph of entry.paragraphs) item.appendChild(el('p', 'cairn-entry-body', paragraph));
        drawer.appendChild(item);
      }
      wrap.appendChild(drawer);
    }

    // The hero title block overlays the globe exactly as it overlaid
    // the static art; it moves inside the stage box only on success.
    title = stage.querySelector('.hero-title');
    if (title) { titleHome = title.parentNode; stageBox.appendChild(title); }

    stage.appendChild(wrap);
    controls = attachInteractions(canvas, globe, { motionOK });
    if (!globe.paintTo(canvas)) throw new Error('globe paint failed');

    // Measure the real chips (the wrap is laid out but visibility-hidden)
    // so the declutter works in true native sizes at this stage width.
    const sizes = new Map();
    const measureSizes = () => {
      const scale = stageBox.clientWidth > 0 ? stageBox.clientWidth / STAGE_W : 1;
      labelLayer.hidden = false;
      for (const [key, chip] of chips) {
        const w = chip.offsetWidth / scale, h = chip.offsetHeight / scale;
        if (w > 0 && h > 0) sizes.set(key, { w, h });
      }
      labelLayer.hidden = !labelsOn;
    };
    const sizeFor = label => sizes.get(label.text) ?? { w: 16 + label.text.length * 3.4, h: 10 };

    let labelsOn = false, raf = 0, sizesDirty = true;
    const syncLabels = () => {
      raf = 0;
      if (!labelsOn) return;
      if (!stage.hidden) {
        if (sizesDirty) { measureSizes(); sizesDirty = false; }
        for (const item of computeLabelLayout(globe, data, sizeFor)) {
          const chip = chips.get(item.key), line = lines.get(item.key), dot = dots.get(item.key);
          if (!item.visible) {
            chip.style.display = 'none'; line.style.display = 'none'; dot.style.display = 'none';
            continue;
          }
          chip.style.display = '';
          chip.style.left = `${item.x / STAGE_W * 100}%`;
          chip.style.top = `${item.y / STAGE_H * 100}%`;
          chip.style.opacity = String(item.opacity);
          line.style.display = item.leader ? '' : 'none';
          dot.style.display = item.leader ? '' : 'none';
          if (item.leader) {
            line.setAttribute('x1', item.anchorX); line.setAttribute('y1', item.anchorY);
            line.setAttribute('x2', item.x); line.setAttribute('y2', item.y);
            dot.setAttribute('cx', item.anchorX); dot.setAttribute('cy', item.anchorY);
          }
        }
      }
      raf = requestAnimationFrame(syncLabels);
    };
    labelsBtn.addEventListener('click', () => {
      labelsOn = !labelsOn;
      labelsBtn.setAttribute('aria-pressed', String(labelsOn));
      labelLayer.hidden = !labelsOn;
      legend.hidden = !labelsOn;
      if (labelsOn) { sizesDirty = true; if (!raf) raf = requestAnimationFrame(syncLabels); }
      else if (raf) { cancelAnimationFrame(raf); raf = 0; }
    });
    const onResize = () => { sizesDirty = true; };
    globalThis.addEventListener?.('resize', onResize);

    // Success: swap the static art for the live stage.
    const art = stage.querySelector('.hero-art');
    if (art) art.hidden = true;
    wrap.style.visibility = '';

    return {
      globe,
      detach() {
        if (raf) cancelAnimationFrame(raf);
        globalThis.removeEventListener?.('resize', onResize);
        controls?.detach();
        if (title && titleHome) titleHome.appendChild(title);
        if (art) art.hidden = false;
        wrap.remove();
      },
    };
  } catch {
    try {
      if (title && titleHome && wrap) titleHome.appendChild(title);
      wrap?.remove();
      controls?.detach();
    } catch { /* fallback stays as shipped */ }
    return null;
  }
}
