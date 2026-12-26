import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createCairnGlobe } from '../cairn-globe.mjs';
import { archiveSections, projectPregameArchive, declutterLabels, computeLabelLayout } from '../cairn-intro.mjs';

const data = JSON.parse(await readFile(fileURLToPath(new URL('../cairn-data.json', import.meta.url)), 'utf8'));
const sizeFor = label => ({ w: 16 + label.text.length * 3.4, h: 10 });
const CX = 160, CY = 100; // reticle center at native 320x200

const language = await readFile(new URL('../../../signal-frontier/user/mods/signal-frontier/Language/en-US.yml', import.meta.url), 'utf8');
const rules = await readFile(new URL('../../../signal-frontier/user/mods/signal-frontier/Ruleset/40-archive.rul', import.meta.url), 'utf8');
const safeIDs = ['STR_SF_ARCHIVE_CAIRN', 'STR_SF_ARCHIVE_SERVICE', 'STR_SF_ARCHIVE_INSTRUMENT'];
const unknown = { id: 'STR_SF_CAIRN_TEST_EVENT', title: 'earned result', paragraphs: ['private study'] };

test('baked archive contains exactly the three verified ungated native guide entries', () => {
  assert.deepEqual(data.archive.map(a => a.id), safeIDs);
  assert.deepEqual(data.archive, projectPregameArchive(language, rules));
  const { intro, entries } = archiveSections(data);
  assert.equal(intro.id, safeIDs[0]);
  assert.ok(intro.paragraphs[0].startsWith('Cairn, Kepler-442 system'));
  assert.deepEqual(entries.map(a => a.id), safeIDs.slice(1));
  assert.ok(entries.every(e => e.title.length > 0 && e.paragraphs.length > 0));
});

test('producer ignores newly added ungated archive IDs and research/event titles', () => {
  const extra = '\n  STR_SF_CAIRN_TEST_EVENT: "event"\n  STR_SF_CAIRN_TEST_EVENT_TEXT: "earned result"\n' +
    '  STR_SF_ARCHIVE_EXPERIMENT: "not yet reviewed"\n  STR_SF_ARCHIVE_EXPERIMENT_TEXT: "not safe by default"\n';
  const extraRule = '\n  - id: STR_SF_ARCHIVE_EXPERIMENT\n    type_id: 7\n    section: STR_SF_ARCHIVE_GUIDE\n    image_id: SFARC16.SCR\n    text_width: 151\n    listOrder: 240\n    text: STR_SF_ARCHIVE_EXPERIMENT_TEXT\n';
  assert.deepEqual(projectPregameArchive(language + extra, rules + extraRule), data.archive);
});

test('producer fails closed for native research prerequisite, unexpected field, absent rule, missing or duplicate string', () => {
  const marker = '    text: STR_SF_ARCHIVE_CAIRN_TEXT';
  for (const field of ['requires: [STR_SF_RELAY_RESEARCH]', '"requires": [STR_SF_RELAY_RESEARCH]', 'unexpected: value']) {
    assert.throws(() => projectPregameArchive(language, rules.replace(marker, marker + '\n    ' + field)), /unrecognized or gated/);
  }
  assert.throws(() => projectPregameArchive(language, rules.replace('  - id: STR_SF_ARCHIVE_CAIRN', '  - id: STR_SF_ARCHIVE_UNKNOWN')), /missing native public guide/);
  assert.throws(() => projectPregameArchive(language.replace(/^\s+STR_SF_ARCHIVE_CAIRN_TEXT:.*$/m, ''), rules), /missing public guide string/);
  assert.throws(() => projectPregameArchive(language + '\n  STR_SF_ARCHIVE_CAIRN: "duplicate"', rules), /duplicate public guide string/);
});

test('runtime refuses extra/unknown, duplicate or unrecognized intro in stale input', () => {
  assert.deepEqual(archiveSections({ archive: [...data.archive, unknown] }).entries.map(e => e.id), safeIDs.slice(1));
  assert.deepEqual(archiveSections({ archive: [unknown] }), { intro: null, entries: [] });
  assert.equal(archiveSections({ archive: [...data.archive, { ...data.archive[0], title: 'duplicate' }] }).intro, null);
  assert.deepEqual(archiveSections({ archive: [data.archive[0], data.archive[1], data.archive[1]] }).entries, []);
});

test('projectLabel is the algebraic inverse of the render sampler', () => {
  // The renderer maps a screen pixel back to (phi, dLam) via
  // phi = asin(ny*cosT + nz*sinT), dLam = atan2(nx, -ny*sinT + nz*cosT).
  // Feeding projectLabel's output through that inverse must recover the
  // label's own coordinates for every front-face anchor.
  const globe = createCairnGlobe({ data });
  const norm = d => ((d + 180) % 360 + 360) % 360 - 180;
  for (const view of [{ lon: 100, tilt: 14, zoom: 1 }, { lon: -40, tilt: -30, zoom: 1.3 }, { lon: 179, tilt: 45, zoom: 0.85 }]) {
    for (const label of data.labels) {
      const p = globe.projectLabel(label, view);
      if (!p.visible) continue;
      const R = 74 * view.zoom;
      const nx = (p.x - CX) / R, ny = (p.y - CY) / R;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const tau = view.tilt * Math.PI / 180;
      const phi = Math.asin(Math.max(-1, Math.min(1, ny * Math.cos(tau) + nz * Math.sin(tau)))) * 180 / Math.PI;
      const dLam = Math.atan2(nx, -ny * Math.sin(tau) + nz * Math.cos(tau)) * 180 / Math.PI;
      assert.ok(Math.abs(phi - label.lat) < 0.6, `phi ${phi} vs lat ${label.lat} @ ${JSON.stringify(view)}`);
      assert.ok(Math.abs(norm(dLam - norm(label.lon - view.lon))) < 0.6, `dLam ${dLam} vs ${norm(label.lon - view.lon)} @ ${JSON.stringify(view)}`);
    }
  }
});

test('projectLabel: centered anchor, back face, and the limb rule', () => {
  const globe = createCairnGlobe({ data });
  const centered = globe.projectLabel({ lon: 100, lat: -42.5 }, { lon: 100, tilt: 0, zoom: 1 });
  assert.equal(centered.visible, true);
  assert.ok(Math.abs(centered.x - CX) < 0.01, `x ${centered.x}`);
  assert.ok(Math.abs(centered.y - (CY + Math.sin(-42.5 * Math.PI / 180) * 74)) < 0.01, `y ${centered.y}`);
  const back = globe.projectLabel({ lon: 100, lat: -42.5 }, { lon: 280, tilt: 0, zoom: 1 });
  assert.equal(back.visible, false);
  // The limb rule is zp > 0: just inside dLam = 90 the label shows, just
  // past it, it does not. (At exactly 90, cos reads ~6e-17 rather than 0,
  // so the boundary itself is floating-point soft — labels cross it
  // within a frame of rotation either way.)
  assert.equal(globe.projectLabel({ lon: 189.5, lat: -20 }, { lon: 100, tilt: 0, zoom: 1 }).visible, true);
  assert.equal(globe.projectLabel({ lon: 190.5, lat: -20 }, { lon: 100, tilt: 0, zoom: 1 }).visible, false);
});

test('projectLabel: the +/-180 seam is continuous', () => {
  const globe = createCairnGlobe({ data });
  // dLam = +359deg must land exactly where dLam = -1deg lands.
  const a = globe.projectLabel({ lon: 179.5, lat: -20 }, { lon: -179.5, tilt: 0, zoom: 1 });
  const b = globe.projectLabel({ lon: 178.5, lat: -20 }, { lon: 179.5, tilt: 0, zoom: 1 });
  assert.equal(a.visible, true);
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9, `${a.x},${a.y} vs ${b.x},${b.y}`);
  // And a label just across the seam from the view center sits just off-center.
  const c = globe.projectLabel({ lon: -179.5, lat: -20 }, { lon: 179.5, tilt: 0, zoom: 1 });
  assert.equal(c.visible, true);
  assert.ok(Math.abs(c.x - CX) < 3, `x ${c.x}`);
});

test('labels track their anchors as the view rotates', () => {
  const globe = createCairnGlobe({ data });
  const label = { lon: 120, lat: -30 };
  let previous = Infinity;
  for (let lon = 55; lon <= 105; lon += 10) {
    const p = globe.projectLabel(label, { lon, tilt: 10, zoom: 1 });
    assert.equal(p.visible, true, `lon ${lon}`);
    assert.ok(p.x < previous, `x must decrease as the view lon grows: ${p.x} !< ${previous}`);
    previous = p.x;
  }
  // Past the limb the same anchor reports not visible.
  assert.equal(globe.projectLabel(label, { lon: 230, tilt: 10, zoom: 1 }).visible, false);
});

test('declutter: the violet/teal anchor pair separates with a leader', () => {
  // Regression for the known bake-time crowding: violet xenoflora
  // (152.5) and teal wetland (157.5) anchor ~5 degrees apart at the
  // same latitude and project within a few px of each other.
  const globe = createCairnGlobe({ data });
  const layout = computeLabelLayout(globe, data, sizeFor);
  const violet = layout.find(l => l.text === 'violet xenoflora');
  const teal = layout.find(l => l.text === 'teal wetland');
  assert.equal(violet.visible, true);
  assert.equal(teal.visible, true);
  assert.ok(Math.hypot(violet.anchorX - teal.anchorX, violet.anchorY - teal.anchorY) < 8,
    'anchors really are crowded at the default view');
  const overlapX = Math.abs(violet.x - teal.x) < (sizeFor(violet).w + sizeFor(teal).w) / 2 + 2;
  const overlapY = Math.abs(violet.y - teal.y) < sizeFor(violet).h + 2;
  assert.ok(!(overlapX && overlapY), `chips overlap: violet ${violet.x},${violet.y} teal ${teal.x},${teal.y}`);
  assert.ok(violet.leader || teal.leader, 'at least one chip is displaced onto a leader line');
  assert.deepEqual(computeLabelLayout(globe, data, sizeFor), layout, 'layout is deterministic');
});

test('declutter: no visible chips overlap and all stay on stage, across views', () => {
  const globe = createCairnGlobe({ data });
  for (let lon = 0; lon < 360; lon += 25) {
    for (const tilt of [-45, 0, 30]) {
      globe.setView({ lon, tilt, zoom: 1.2 });
      const layout = computeLabelLayout(globe, data, sizeFor).filter(l => l.visible);
      for (const item of layout) {
        const { w, h } = sizeFor(item);
        assert.ok(item.x - w / 2 >= 0 && item.x + w / 2 <= 320, `x bounds ${item.text} @ lon ${lon} tilt ${tilt}`);
        assert.ok(item.y - h / 2 >= 0 && item.y + h / 2 <= 200, `y bounds ${item.text} @ lon ${lon} tilt ${tilt}`);
      }
      for (let i = 0; i < layout.length; i++) {
        for (let j = i + 1; j < layout.length; j++) {
          const a = layout[i], b = layout[j];
          const sa = sizeFor(a), sb = sizeFor(b);
          const overlap = Math.abs(a.x - b.x) < (sa.w + sb.w) / 2 + 2 - 1e-9 &&
                          Math.abs(a.y - b.y) < (sa.h + sb.h) / 2 + 2 - 1e-9;
          assert.ok(!overlap, `${a.text} overlaps ${b.text} @ lon ${lon} tilt ${tilt}`);
        }
      }
    }
  }
});

test('declutter: uncrowded labels keep their anchors; back-face labels do not displace others', () => {
  const items = [
    { key: 'a', text: 'a', x: 40, y: 40, visible: true, w: 30, h: 10 },
    { key: 'b', text: 'b', x: 280, y: 160, visible: true, w: 30, h: 10 },
  ];
  const out = declutterLabels(items);
  assert.deepEqual(out.map(o => [o.x, o.y, o.leader]), [[40, 40, false], [280, 160, false]]);

  const globe = createCairnGlobe({ data });
  globe.setView({ lon: 100, tilt: 14, zoom: 1 });
  const full = computeLabelLayout(globe, data, sizeFor);
  const withoutBackface = computeLabelLayout(globe,
    { ...data, labels: data.labels.filter(l => globe.projectLabel(l).visible) }, sizeFor);
  for (const item of withoutBackface) {
    const twin = full.find(l => l.text === item.text);
    assert.equal(twin.x, item.x, `${item.text} x moved by a back-face label`);
    assert.equal(twin.y, item.y, `${item.text} y moved by a back-face label`);
  }
  assert.ok(full.some(l => !l.visible), 'the default view has back-face labels to exclude');
});

test('limb fade: labels fade toward the edge and vanish past it', () => {
  const globe = createCairnGlobe({ data });
  globe.setView({ lon: 100, tilt: 0, zoom: 1 });
  const layout = computeLabelLayout(globe, data, sizeFor);
  const centered = layout.find(l => l.text === 'mineral highland'); // anchor lon 92.5, near center
  assert.equal(centered.visible, true);
  assert.equal(centered.opacity, 1);
  const nearLimb = computeLabelLayout(globe, { ...data, labels: [{ text: 'temperate lowland', lon: 175, lat: -10 }] }, sizeFor)[0];
  assert.equal(nearLimb.visible, true);
  assert.ok(nearLimb.opacity < 1 && nearLimb.opacity >= 0.15, `opacity ${nearLimb.opacity}`);
});
