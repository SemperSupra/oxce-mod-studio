// Test-only viewport predicate for the existing touch/native-save harness.
// No native device orientation or game-options qualification is inferred.
export function captureViewport() {
  const c = document.getElementById('canvas');
  if (!c || c.hidden || c.closest('[hidden]')) return null;
  c.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const r = c.getBoundingClientRect();
  const v = window.visualViewport;
  const points = [[.1,.1],[.5,.5],[.9,.9]].map(([x,y]) =>
    document.elementFromPoint(r.left + x*r.width, r.top + y*r.height) === c);
  return {
    viewport: { width: innerWidth, height: innerHeight },
    screenOrientation: { type: screen.orientation?.type ?? null, angle: screen.orientation?.angle ?? null },
    visual: { left: v?.offsetLeft ?? 0, top: v?.offsetTop ?? 0,
      width: v?.width ?? innerWidth, height: v?.height ?? innerHeight },
    backing: { width: c.width, height: c.height },
    canvas: { left: r.left, top: r.top, width: r.width, height: r.height },
    documentWidth: document.documentElement.scrollWidth,
    hit: points,
  };
}

export function viewportFailures(sample, expected, baseline) {
  if (!sample) return ['canvas-missing'];
  const { viewport, visual, backing, canvas, documentWidth, hit } = sample;
  const fields = [viewport?.width, viewport?.height, visual?.left, visual?.top,
    visual?.width, visual?.height, backing?.width, backing?.height,
    canvas?.left, canvas?.top, canvas?.width, canvas?.height, documentWidth];
  if (fields.some(n => !Number.isFinite(n)) ||
      [viewport.width, viewport.height, visual.width, visual.height,
        backing.width, backing.height, canvas.width, canvas.height].some(n => n <= 0))
    return ['invalid-geometry'];
  const errors = [], tol = 1.5;
  if (Math.abs(viewport.width-expected.width)>tol || Math.abs(viewport.height-expected.height)>tol)
    errors.push('viewport-mismatch');
  if (backing.width !== baseline.width || backing.height !== baseline.height)
    errors.push('backing-changed');
  // Pixel tolerance, not a ratio tolerance that grows with scale.
  if (Math.abs(canvas.width - canvas.height * backing.width/backing.height)>tol)
    errors.push('aspect-distorted');
  if (canvas.left < visual.left-tol || canvas.top < visual.top-tol ||
      canvas.left+canvas.width > visual.left+visual.width+tol ||
      canvas.top+canvas.height > visual.top+visual.height+tol)
    errors.push('canvas-clipped');
  if (documentWidth > viewport.width+tol) errors.push('horizontal-overflow');
  if (!Array.isArray(hit) || hit.length !== 3 || !hit.every(x => x === true))
    errors.push('canvas-obscured');
  return errors;
}

export function roundTrips(original, mobile) {
  if (!original || !Number.isInteger(original.width) || !Number.isInteger(original.height) ||
      original.width <= 0 || original.height <= 0) throw Error('Invalid original viewport');
  const portrait = mobile ? { width: Math.min(original.width,original.height), height: Math.max(original.width,original.height) } : { width:390, height:844 };
  if (portrait.width === portrait.height) throw Error('Square viewport cannot prove orientation change');
  const landscape = { width:portrait.height, height:portrait.width };
  return [portrait, landscape, portrait, landscape, portrait, original];
}

// The emulator's window-manager lock is observed independently in the driver.
// Browser viewport geometry alone is not device orientation proof.
export function androidOrientationFailures(sample, kind, backing) {
  if (!sample) return ['canvas-missing'];
  const errors = viewportFailures(sample, sample.viewport, backing);
  if (kind !== 'portrait' && kind !== 'landscape') return [...errors, 'invalid-orientation-kind'];
  const { width, height } = sample.viewport ?? {};
  if (!(kind === 'portrait' ? width < height : width > height)) errors.push('wrong-viewport-direction');
  const { type, angle } = sample.screenOrientation ?? {};
  if (typeof type !== 'string' || !type.startsWith(kind + '-') || !Number.isFinite(angle))
    errors.push('screen-orientation-not-observed');
  return errors;
}
