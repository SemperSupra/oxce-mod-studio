import { request } from 'node:http';

// Local Appium sessions may take several minutes while WebDriverAgent builds.
// Node's fetch has a separate response-header timeout.
export function localDriverRequest(port, method, path, body, timeoutMs = 900000) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !path.startsWith('/'))
    return Promise.reject(new Error('Invalid local driver endpoint'));
  const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, method, path,
      headers: { 'Content-Type': 'application/json', ...(payload ? { 'Content-Length': payload.length } : {}) } }, res => {
      const chunks = []; let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > 16 * 1024 * 1024) { res.destroy(new Error('Driver response exceeds limit')); return; }
        chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => {
        try {
          const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (res.statusCode < 200 || res.statusCode >= 300 || data.value?.error)
            throw new Error(data.value?.message?.slice(0, 800) ?? 'WebDriver HTTP ' + res.statusCode);
          resolve(data.value);
        } catch (error) { reject(error); }
      });
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Local driver request timed out')));
    req.on('error', reject);
    req.end(payload);
  });
}
