import assert from 'node:assert/strict';
import { expect } from 'playwright/test';

export async function checkShortViewport(page) {
  const original = page.viewportSize();
  const stage = page.locator('#game-stage');
  const canvas = page.locator('#canvas');
  async function measureFit(maxHeight) {
    const fit = await canvas.evaluate(el => {
      const { width, height } = el.getBoundingClientRect();
      return { width, height, aspect: el.width / el.height };
    });
    assert.ok(fit.width > 0 && fit.width <= 320 && fit.height > 0 && fit.height <= maxHeight);
    assert.ok(Math.abs(fit.width / fit.height - fit.aspect) < 0.03);
    return fit;
  }
  try {
    await page.setViewportSize({ width: 320, height: 240 });
    await expect.poll(() => stage.evaluate(el => el.style.getPropertyValue('--game-visible-height'))).toBe('240px');
    const short = await measureFit(240);
    // Reduce just the visible height, as when an on-screen keyboard opens.
    // Restore the measured value even when an assertion fails.
    const height = await stage.evaluate(el => el.style.getPropertyValue('--game-visible-height'));
    try {
      await stage.evaluate(el => el.style.setProperty('--game-visible-height', '180px'));
      return { short, keyboard: await measureFit(180) };
    } finally {
      await stage.evaluate((el, value) => el.style.setProperty('--game-visible-height', value), height);
    }
  } finally {
    await page.setViewportSize(original);
  }
}
