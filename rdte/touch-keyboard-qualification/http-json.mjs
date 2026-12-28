// SPDX-License-Identifier: GPL-3.0-or-later
import { request as httpRequest } from 'node:http';

export function requestJSON(url, { method = 'GET', headers = {}, body, timeoutMs = 900000, idleTimeoutMs = timeoutMs } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let absoluteTimer;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(absoluteTimer);
      callback(value);
    };
    const request = httpRequest(new URL(url), { method, headers }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', error => finish(reject, error));
      response.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          finish(resolve, { status: response.statusCode, ok: response.statusCode >= 200 && response.statusCode < 300,
            data: text ? JSON.parse(text) : null });
        } catch (error) { finish(reject, error); }
      });
    });
    request.setTimeout(idleTimeoutMs, () => request.destroy(new Error(`HTTP response idle for ${idleTimeoutMs}ms`)));
    request.on('error', error => finish(reject, error));
    // Socket inactivity and total wall time are separate bounds. A peer that
    // keeps sending tiny chunks must not extend an Appium call indefinitely.
    absoluteTimer = setTimeout(() => request.destroy(new Error(`HTTP request timed out after ${timeoutMs}ms`)), timeoutMs);
    if (body !== undefined) request.write(body);
    request.end();
  });
}
