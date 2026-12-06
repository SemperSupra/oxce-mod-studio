import { writeFile } from 'node:fs/promises';

const button = [28, 128, 100];
const background = [32, 52, 80];
const rail = [60, 164, 144];
const pause = [61, 82, 103, 129, 158].map(y => [55, y, button, 2]);
const options = [16, 36, 55, 75, 95, 115, 135].map(y => [15, y, button, 2]);
options.push([25, 184, button, 2]);
const audio = [...options, ...[166, 177, 183].map(x => [x, 59, rail, 1])];
const zero = [...audio, [108, 53, button, 1], [115, 53, background, 1]];
const stages = { pause, options, audio, zero };

// Probe the game's 320×200 logical UI in a compositor screenshot. A fractional
// CSS scale may blend a one-pixel rail into adjacent colors, so check a small
// neighborhood in the original screenshot rather than resizing the screenshot.
export function matchNativeFrame({ width, height, rgba }, stage) {
  const probes = stages[stage];
  if (!probes) throw new Error(`Unknown native canvas stage: ${stage}`);
  const misses = probes.filter(([x, y, color, radius]) => {
    const minX = Math.floor((x + 0.5 - radius) * width / 320);
    const maxX = Math.ceil((x + 0.5 + radius) * width / 320);
    const minY = Math.floor((y + 0.5 - radius) * height / 200);
    const maxY = Math.ceil((y + 0.5 + radius) * height / 200);
    for (let py = minY; py < maxY; py++) {
      for (let px = minX; px < maxX; px++) {
        const offset = (py * width + px) * 4;
        if (color.every((channel, index) => Math.abs(rgba[offset + index] - channel) <= 6)) {
          return false;
        }
      }
    }
    return true;
  });
  return { matches: misses.length === 0, misses: misses.map(([x, y]) => [x, y]) };
}

export async function waitForNativeFrame(page, stage, evidencePath, timeout = 20_000) {
  const canvas = page.locator('#canvas');
  const deadline = Date.now() + timeout;
  let consecutive = 0;
  let last;
  let png;
  while (Date.now() < deadline) {
    png = await canvas.screenshot({ scale: 'css', timeout: Math.max(1, deadline - Date.now()) });
    // Decode the screenshot with the browser's image decoder. The engine
    // canvas and renderer are never read or modified from page script.
    const probes = stages[stage];
    const frame = await page.evaluate(async ({ base64, probes }) => {
      const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
      const screenshot = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const decode = document.createElement('canvas');
      const width = decode.width = screenshot.width;
      const height = decode.height = screenshot.height;
      const context = decode.getContext('2d', { willReadFrequently: true });
      context.drawImage(screenshot, 0, 0);
      screenshot.close();
      // Transfer only the sampled region since the matcher does not use any
      // data beyond the individual probes.
      const rgba = {};
      for (const [x, y, , radius] of probes) {
        const left = Math.floor((x + 0.5 - radius) * width / 320);
        const right = Math.ceil((x + 0.5 + radius) * width / 320);
        const top = Math.floor((y + 0.5 - radius) * height / 200);
        const bottom = Math.ceil((y + 0.5 + radius) * height / 200);
        const data = context.getImageData(left, top, right - left, bottom - top).data;
        for (let py = top; py < bottom; py++) {
          for (let px = left; px < right; px++) {
            const offset = (py * width + px) * 4;
            const sample = ((py - top) * (right - left) + px - left) * 4;
            for (let channel = 0; channel < 3; channel++) rgba[offset + channel] = data[sample + channel];
          }
        }
      }
      return { width, height, rgba };
    }, { base64: png.toString('base64'), probes });
    last = matchNativeFrame(frame, stage);
    consecutive = last.matches ? consecutive + 1 : 0;
    if (consecutive >= 2) {
      await writeFile(evidencePath, png);
      return;
    }
  }
  if (png) await writeFile(evidencePath, png);
  throw new Error(`Native canvas did not render stable ${stage}; unmatched probes: ${JSON.stringify(last?.misses)}`);
}


