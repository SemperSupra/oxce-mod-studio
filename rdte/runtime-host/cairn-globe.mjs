// SPDX-License-Identifier: Apache-2.0
// Cairn intro globe: a dependency-free software renderer for the Signal
// Frontier home world, drawn the way the 1994 original would have — a
// palette-true orthographic globe at native 320x200 over the game's own
// Geoscape backdrop plate (BACK00: grid, star dots, reticle, amber blip).
//
// Data comes from cairn-data.json (see cairn-globe.md and
// scripts/bake-cairn-globe.mjs). Coordinates: longitude in degrees
// [-180, 180), latitude in degrees with south positive (the planet
// generator's own convention; the texture's top row is the north pole).
//
// API:
//   const globe = createCairnGlobe({ width, height, data });
//   globe.render(imageData, view?, mask?)  // imageData: {data, width, height}
//   globe.paintTo(canvas)                  // via 2D context putImageData
//   globe.setView({ lon, tilt, zoom }); globe.getView();
//   globe.projectLabel({ lon, lat }, view?) -> { x, y, visible }
//   globe.setCycleTime(ms | null)          // palette-cycle clock; null = static
//   globe.hasCycles                        // baked cycle descriptors present
//   cairnCycleFrame(data, timeMs)          // pure: { starColors, lampColor }
//   const controls = attachInteractions(canvas, globe, { motionOK });

const TEX_W = 720, TEX_H = 360;
const OCEAN = [0x18, 0x4e, 0x78];
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
// Fixed light direction in screen space (x right, y down, z toward the
// viewer): from the upper-left/front, as in the reference render.
const LIGHT = (() => {
  const v = [-0.55, 0.62, 0.56], n = Math.hypot(...v);
  return v.map(x => x / n);
})();
const DEFAULT_VIEW = { lon: 100, tilt: 14, zoom: 1 };
const TILT_LIMIT = 60, ZOOM_MIN = 0.8, ZOOM_MAX = 1.6;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const normLon = lon => ((lon + 180) % 360 + 360) % 360 - 180;
function hexRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

// --- Palette cycling (Mark Ferrari-style, in this renderer only) -------
// The baked data carries cycle descriptors (see scripts/bake-cairn-globe
// .mjs): named ranges with a rate in steps/second and a mode. Stars step
// crisply through their ring patterns; the relay lamp ping-pongs through
// its ramp with fractional interpolation between adjacent entries
// (BlendShift-style), so it breathes instead of blinking. This function
// is pure — same data, same time, same frame — and returns null when the
// data carries no cycles.
const lerpChannel = (a, b, f) => Math.round(a + (b - a) * f);
const lerpColor = (c0, c1, f) => [lerpChannel(c0[0], c1[0], f), lerpChannel(c0[1], c1[1], f), lerpChannel(c0[2], c1[2], f)];
function pingpongPhase(phase, span) {
  if (!(span > 0)) return 0;
  const period = 2 * span;
  let p = phase % period;
  if (p < 0) p += period;
  return p <= span ? p : period - p;
}
export function cairnCycleFrame(data, timeMs) {
  const cycles = data?.cycles;
  if (!Array.isArray(cycles) || !cycles.length || !Array.isArray(data?.stars)) return null;
  const t = Math.max(0, Number(timeMs) || 0) / 1000;
  const frame = { starColors: null, lampColor: null };
  for (const c of cycles) {
    if (!c || !Array.isArray(c.ramp) || !c.ramp.length || !(c.rate > 0)) continue;
    if (c.target === 'stars' && Array.isArray(c.rings)) {
      const step = Math.floor(t * c.rate);
      frame.starColors = data.stars.map(star => {
        if (!Array.isArray(star) || star.length < 5) return null;
        const ring = c.rings[star[3]];
        if (!ring || !Array.isArray(ring.pattern) || !ring.pattern.length) return null;
        const len = ring.pattern.length;
        const idx = ring.pattern[(((star[4] + step) % len) + len) % len];
        return c.ramp[idx] ?? null;
      });
    } else if (c.target === 'marker') {
      const ramp = c.ramp, span = ramp.length - 1;
      if (c.mode === 'pingpong' && span > 0) {
        const pos = pingpongPhase(t * c.rate, span);
        const i0 = Math.min(span, Math.floor(pos));
        const i1 = Math.min(span, i0 + 1);
        frame.lampColor = lerpColor(ramp[i0], ramp[i1], pos - Math.floor(pos));
      } else {
        frame.lampColor = ramp[Math.floor(t * c.rate) % ramp.length];
      }
    }
  }
  return frame;
}

// Rasterize the polygon set into an equirectangular texture (plus a land
// mask) once, with seam-safe longitude unwrapping, mirroring the offline
// reference renderer.
function buildTexture(data) {
  const tex = new Uint8Array(TEX_W * TEX_H * 3);
  const land = new Uint8Array(TEX_W * TEX_H);
  for (let i = 0; i < TEX_W * TEX_H; i++) tex.set(OCEAN, i * 3);
  const colors = data.terrains.map(t => hexRgb(t.color));
  for (const poly of data.polygons) {
    const color = colors[poly[0]];
    if (!color) continue;
    const pts = [];
    let prev = poly[1];
    for (let i = 1; i + 1 < poly.length; i += 2) {
      let lon = poly[i];
      while (lon - prev > 180) lon -= 360;
      while (lon - prev < -180) lon += 360;
      pts.push([(lon + 180) / 360 * TEX_W, (90 + poly[i + 1]) / 180 * TEX_H]);
      prev = lon;
    }
    if (pts.length < 3) continue;
    const minY = Math.max(0, Math.floor(Math.min(...pts.map(p => p[1]))));
    const maxY = Math.min(TEX_H - 1, Math.ceil(Math.max(...pts.map(p => p[1]))));
    for (let y = minY; y <= maxY; y++) {
      const yc = y + 0.5, xs = [];
      for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
        if ((y0 <= yc && y1 > yc) || (y1 <= yc && y0 > yc)) xs.push(x0 + (yc - y0) / (y1 - y0) * (x1 - x0));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (const off of [-TEX_W, 0, TEX_W]) {
          const from = Math.max(0, Math.ceil(xs[k] + off - 0.5));
          const to = Math.min(TEX_W - 1, Math.floor(xs[k + 1] + off - 0.5));
          for (let x = from; x <= to; x++) {
            const j = y * TEX_W + x;
            tex.set(color, j * 3);
            land[j] = 1;
          }
        }
      }
    }
  }
  return { tex, land };
}

export function createCairnGlobe({ width = 320, height = 200, data } = {}) {
  if (!data || !Array.isArray(data.polygons) || !Array.isArray(data.terrains)) {
    throw new Error('createCairnGlobe requires baked cairn data');
  }
  const { tex, land } = buildTexture(data);
  // Plate layout: baked data is native 320x200; scale uniformly to fit.
  const s = Math.min(width / 320, height / 200);
  const ox = (width - 320 * s) / 2, oy = (height - 200 * s) / 2;
  const cx = ox + data.reticle.cx * s, cy = oy + data.reticle.cy * s;
  const baseR = 74 * s;
  let view = { ...DEFAULT_VIEW };
  // Palette-cycle clock. Null (the default) renders exactly the static
  // plate; a millisecond timestamp routes the stars and the relay lamp
  // through the baked cycle descriptors. attachInteractions drives it.
  let cycleTime = null;
  const hasCycles = Array.isArray(data.cycles) && data.cycles.length > 0;
  function setCycleTime(ms) {
    cycleTime = (typeof ms === 'number' && Number.isFinite(ms)) ? ms : null;
  }

  function setView(partial = {}) {
    if (partial.lon !== undefined) view.lon = normLon(partial.lon);
    if (partial.tilt !== undefined) view.tilt = clamp(partial.tilt, -TILT_LIMIT, TILT_LIMIT);
    if (partial.zoom !== undefined) view.zoom = clamp(partial.zoom, ZOOM_MIN, ZOOM_MAX);
    return { ...view };
  }
  const getView = () => ({ ...view });

  function plot(out, x, y, [r, g, b]) {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const j = (y * width + x) * 4;
    out[j] = r; out[j + 1] = g; out[j + 2] = b; out[j + 3] = 255;
  }

  function render(imageData, viewOverride, mask) {
    if (!imageData || imageData.width !== width || imageData.height !== height ||
        !imageData.data || imageData.data.length < width * height * 4) {
      throw new Error(`render target must be a ${width}x${height} RGBA buffer`);
    }
    const v = viewOverride ? { ...view, ...setViewCopy(viewOverride) } : view;
    const frame = cycleTime === null ? null : cairnCycleFrame(data, cycleTime);
    const out = imageData.data;
    const [bgR, bgG, bgB] = data.plate.background;
    for (let j = 0; j < out.length; j += 4) { out[j] = bgR; out[j + 1] = bgG; out[j + 2] = bgB; out[j + 3] = 255; }
    if (mask) mask.fill(0);
    // Backdrop plate: bottom strip, grid, star dots, amber blip, reticle.
    const stripY = Math.round(oy + data.plate.strip.y * s);
    for (let y = stripY; y < height; y++) for (let x = 0; x < width; x++) plot(out, x, y, data.plate.strip.color);
    for (const gx of data.plate.grid.xs) {
      const x = Math.round(ox + gx * s);
      for (let y = 0; y < stripY; y++) plot(out, x, y, data.plate.grid.color);
    }
    for (const gy of data.plate.grid.ys) {
      const y = Math.round(oy + gy * s);
      for (let x = 0; x < width; x++) plot(out, x, y, data.plate.grid.color);
    }
    for (let i = 0; i < data.stars.length; i++) {
      const [sx, sy, level] = data.stars[i];
      const cyc = frame?.starColors?.[i];
      const f = level / 3, c = cyc ?? data.plate.star.map(ch => Math.round(ch * f));
      const x = Math.round(ox + sx * s), y = Math.round(oy + sy * s);
      const n = Math.max(1, Math.round(s));
      for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) plot(out, x + dx, y + dy, c);
    }
    const markerColor = frame?.lampColor ?? data.marker.color;
    const mCx = ox + data.marker.x * s, mCy = oy + data.marker.y * s, mHalf = data.marker.size * s / 2;
    for (let y = Math.round(mCy - mHalf); y < mCy + mHalf; y++) {
      for (let x = Math.round(mCx - mHalf); x < mCx + mHalf; x++) plot(out, x, y, markerColor);
    }
    for (const ring of data.reticle.rings) {
      const r = ring.r * s;
      const steps = Math.max(24, Math.floor(2 * Math.PI * r * 2));
      for (let k = 0; k < steps; k++) {
        const a = k / steps * 2 * Math.PI;
        plot(out, Math.round(cx + r * Math.cos(a)), Math.round(cy + r * Math.sin(a)), ring.color);
      }
    }
    const rOut = data.reticle.rings[0].r * s;
    for (let x = Math.round(cx - rOut); x <= Math.round(cx + rOut); x++) plot(out, x, Math.round(cy), data.reticle.cross);
    for (let y = Math.round(cy - rOut); y <= Math.round(cy + rOut); y++) plot(out, Math.round(cx), y, data.reticle.cross);
    // The globe itself: orthographic projection with a 5-step
    // Bayer-dithered terminator and an atmosphere rim.
    const R = baseR * v.zoom;
    const tau = v.tilt * Math.PI / 180, cosT = Math.cos(tau), sinT = Math.sin(tau);
    const lon0 = v.lon * Math.PI / 180;
    const x0 = Math.max(0, Math.floor(cx - R - 1)), x1 = Math.min(width - 1, Math.ceil(cx + R + 1));
    const y0 = Math.max(0, Math.floor(cy - R - 1)), y1 = Math.min(height - 1, Math.ceil(cy + R + 1));
    for (let y = y0; y <= y1; y++) {
      const ny = (y + 0.5 - cy) / R;
      for (let x = x0; x <= x1; x++) {
        const nx = (x + 0.5 - cx) / R;
        const r2 = nx * nx + ny * ny;
        if (r2 > 1) continue;
        const nz = Math.sqrt(1 - r2);
        const ys = ny * cosT + nz * sinT;
        const zv = -ny * sinT + nz * cosT;
        const phi = Math.asin(clamp(ys, -1, 1));
        const lam = lon0 + Math.atan2(nx, zv);
        const tx = Math.floor((((lam * 180 / Math.PI) + 180) % 360 + 360) % 360 / 360 * TEX_W) % TEX_W;
        const ty = clamp(Math.floor((90 + phi * 180 / Math.PI) / 180 * TEX_H), 0, TEX_H - 1);
        const t = ty * TEX_W + tx;
        const shade = clamp(nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2], 0, 1);
        const dith = shade * 4 + (BAYER[y & 3][x & 3] / 16 - 0.5) * 0.55;
        const step = clamp(Math.floor(dith + 0.5), 0, 4) / 4;
        let f = 0.45 + 0.55 * step;
        if (r2 > 0.965) f = Math.min(1.25, f + 0.35);
        const j = (y * width + x) * 4;
        out[j] = clamp(Math.round(tex[t * 3] * f), 0, 255);
        out[j + 1] = clamp(Math.round(tex[t * 3 + 1] * f), 0, 255);
        out[j + 2] = clamp(Math.round(tex[t * 3 + 2] * f + (r2 > 0.9 ? 8 : 0)), 0, 255);
        out[j + 3] = 255;
        if (mask) mask[y * width + x] = land[t] ? 1 : 2;
      }
    }
    return imageData;
  }
  function setViewCopy(partial) {
    const c = {};
    if (partial.lon !== undefined) c.lon = normLon(partial.lon);
    if (partial.tilt !== undefined) c.tilt = clamp(partial.tilt, -TILT_LIMIT, TILT_LIMIT);
    if (partial.zoom !== undefined) c.zoom = clamp(partial.zoom, ZOOM_MIN, ZOOM_MAX);
    return c;
  }

  let shared = null;
  function paintTo(canvas) {
    if (!canvas || typeof canvas.getContext !== 'function') return false;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof ctx.createImageData !== 'function' || typeof ctx.putImageData !== 'function') return false;
    if (!shared || shared.width !== width || shared.height !== height) {
      shared = ctx.createImageData(width, height);
    }
    render(shared);
    ctx.putImageData(shared, 0, 0);
    return true;
  }

  function projectLabel(label, viewOverride) {
    const v = viewOverride ? { ...view, ...setViewCopy(viewOverride) } : view;
    const phi = label.lat * Math.PI / 180;
    const dLam = (label.lon - v.lon) * Math.PI / 180;
    const tau = v.tilt * Math.PI / 180;
    const xe = Math.cos(phi) * Math.sin(dLam);
    const ys0 = Math.sin(phi), zv0 = Math.cos(phi) * Math.cos(dLam);
    const yp = ys0 * Math.cos(tau) - zv0 * Math.sin(tau);
    const zp = ys0 * Math.sin(tau) + zv0 * Math.cos(tau);
    const R = baseR * v.zoom;
    return { x: cx + xe * R, y: cy + yp * R, visible: zp > 0 };
  }

  return { render, paintTo, setView, getView, projectLabel, setCycleTime, hasCycles, width, height };
}

// Pointer / wheel / keyboard control with idle auto-rotate and the
// palette-cycle clock. Framework-free; every DOM API beyond
// addEventListener is guarded so tests can drive it with a stub canvas.
// Auto-rotate and cycling only run when motionOK is true (the wiring
// layer passes prefers-reduced-motion through it); with motionOK false
// no frame is ever requested and the globe stays on its static plate.
// The cycle clock accumulates frame deltas, so time spent with the
// document hidden does not advance the twinkle or the lamp.
export function attachInteractions(canvas, globe, { motionOK = true, autoRotateDegPerSec = 2.5, idleMs = 3000 } = {}) {
  if (!canvas || typeof canvas.addEventListener !== 'function') throw new Error('attachInteractions requires an event-target canvas');
  let dragging = false, lastX = 0, lastY = 0, lastTouch = -Infinity, raf = 0, lastStamp = 0, destroyed = false;
  const paint = () => globe.paintTo(canvas);
  const scaleX = () => {
    if (typeof canvas.getBoundingClientRect !== 'function') return 1;
    const r = canvas.getBoundingClientRect();
    return r && r.width > 0 ? canvas.width / r.width : 1;
  };
  const degPerPx = () => 57.29578 / Math.max(1, (74 / 320) * canvas.width * globe.getView().zoom);
  function onDown(e) {
    if (e && e.button !== undefined && e.button !== 0) return;
    dragging = true; lastX = e.clientX; lastY = e.clientY; lastTouch = performance.now();
    if (typeof canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
      try { canvas.setPointerCapture(e.pointerId); } catch { /* stub canvases */ }
    }
  }
  function onMove(e) {
    if (!dragging) return;
    const k = degPerPx() * scaleX();
    const dx = (e.clientX - lastX) * k, dy = (e.clientY - lastY) * k;
    lastX = e.clientX; lastY = e.clientY; lastTouch = performance.now();
    const v = globe.getView();
    globe.setView({ lon: v.lon - dx, tilt: v.tilt - dy });
    paint();
  }
  function onUp() { dragging = false; lastTouch = performance.now(); }
  function onWheel(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    lastTouch = performance.now();
    const v = globe.getView();
    globe.setView({ zoom: v.zoom * Math.exp(-(e.deltaY || 0) * 0.0015) });
    paint();
  }
  function onKey(e) {
    const v = globe.getView();
    let used = true;
    if (e.key === 'ArrowLeft') globe.setView({ lon: v.lon - 6 });
    else if (e.key === 'ArrowRight') globe.setView({ lon: v.lon + 6 });
    else if (e.key === 'ArrowUp') globe.setView({ tilt: v.tilt - 4 });
    else if (e.key === 'ArrowDown') globe.setView({ tilt: v.tilt + 4 });
    else if (e.key === '+' || e.key === '=') globe.setView({ zoom: v.zoom * 1.1 });
    else if (e.key === '-' || e.key === '_') globe.setView({ zoom: v.zoom / 1.1 });
    else used = false;
    if (used) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      lastTouch = performance.now();
      paint();
    }
  }
  const rafFn = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null;
  const cafFn = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null;
  const cycleActive = globe.hasCycles === true && typeof globe.setCycleTime === 'function';
  let cycleElapsed = 0;
  function loop(stamp) {
    if (destroyed) return;
    const dt = lastStamp ? Math.min(0.1, (stamp - lastStamp) / 1000) : 0;
    lastStamp = stamp;
    // The intro remains mounted for return visits. Avoid software rasterization
    // while the game or result screen covers the monitor.
    const hidden = (typeof document !== 'undefined' && document.hidden === true) ||
      Boolean(canvas.closest?.('[hidden]'));
    let painted = false;
    if (!hidden && cycleActive && dt > 0) {
      cycleElapsed += dt * 1000;
      globe.setCycleTime(cycleElapsed);
      paint();
      painted = true;
    }
    if (!hidden && !dragging && stamp - lastTouch > idleMs && dt > 0) {
      globe.setView({ lon: globe.getView().lon + autoRotateDegPerSec * dt });
      if (!painted) paint();
    }
    raf = rafFn(loop);
  }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('keydown', onKey);
  paint();
  if (motionOK && rafFn) raf = rafFn(loop);
  return {
    detach() {
      destroyed = true;
      if (raf && cafFn) cafFn(raf);
      if (cycleActive) globe.setCycleTime(null);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('keydown', onKey);
    },
  };
}
