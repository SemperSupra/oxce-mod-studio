// SPDX-License-Identifier: GPL-3.0-or-later
import { request as httpRequest } from 'node:http';

export function requestJSON(url, { method = 'GET', headers = {}, body, timeoutMs = 900000 } = {}) {
  return new Promise((resolve, reject) => {
    const request = httpRequest(new URL(url), { method, headers }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: response.statusCode, ok: response.statusCode >= 200 && response.statusCode < 300,
            data: text ? JSON.parse(text) : null });
        } catch (error) { reject(error); }
      });
    });
    request.setTimeout(timeoutMs, () => request.destroy(new Error(`HTTP response idle for ${timeoutMs}ms`)));
    request.on('error', reject);
    if (body !== undefined) request.write(body);
    request.end();
  });
}
