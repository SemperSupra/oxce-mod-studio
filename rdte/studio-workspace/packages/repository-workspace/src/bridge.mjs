// Capability-scoped transport for repository bytes. No Git credential or command-execution API.
const METHODS = new Set(['snapshot', 'listFiles', 'readFile', 'writeFile', 'deleteFile', 'renameFile', 'changes', 'readSave', 'writeSave', 'listSaves']);
const KIND = 'oxce-repository-bridge-v1';

export function serveRepositoryPort(port, adapter) {
  let closed = false, inFlight = 0;
  const receive = async event => {
    const request = event.data;
    if (closed || !request || !Number.isSafeInteger(request.id) || request.id < 1) return;
    try {
      if (!METHODS.has(request.method) || typeof adapter[request.method] !== 'function') throw new Error('Unsupported repository operation');
      if (!Array.isArray(request.args) || request.args.length > 4 || inFlight >= 32) throw new Error('Invalid or excessive repository request');
      inFlight++;
      try {
        const result = await adapter[request.method](...request.args);
        if (!closed) port.postMessage({ id: request.id, ok: true, result });
      } finally { inFlight--; }
    } catch (error) {
      if (!closed) port.postMessage({ id: request.id, ok: false,
        error: { code: error.code ?? 'REPOSITORY_ERROR', message: String(error.message ?? error) } });
    }
  };
  port.addEventListener('message', receive); port.start();
  return { close() { closed = true; port.removeEventListener('message', receive); port.close(); } };
}

export function repositoryPortClient(port) {
  let sequence = 0, closed = false;
  const pending = new Map();
  const receive = event => {
    const entry = pending.get(event.data?.id);
    if (!entry) return;
    pending.delete(event.data.id); clearTimeout(entry.timeout);
    if (event.data.ok === true) entry.resolve(event.data.result);
    else {
      const error = new Error(event.data.error?.message ?? 'Repository request failed');
      error.code = event.data.error?.code ?? 'REPOSITORY_ERROR'; entry.reject(error);
    }
  };
  port.addEventListener('message', receive); port.start();
  const request = (method, args) => new Promise((resolve, reject) => {
    if (closed || pending.size >= 32) return reject(new Error('Repository channel closed or busy'));
    const id = ++sequence;
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error('Repository request timed out')); }, 30000);
    pending.set(id, { resolve, reject, timeout });
    try { port.postMessage({ id, method, args }); }
    catch (error) { clearTimeout(timeout); pending.delete(id); reject(error); }
  });
  return {
    ...Object.fromEntries([...METHODS].map(method => [method, (...args) => request(method, args)])),
    close() {
      closed = true; port.removeEventListener('message', receive); port.close();
      for (const entry of pending.values()) { clearTimeout(entry.timeout); entry.reject(new Error('Repository channel closed')); }
      pending.clear();
    },
  };
}

export function acceptSameOriginRepository({ window: hostWindow, expectedSource, capability, adapter }) {
  if (!hostWindow?.location?.origin || hostWindow.location.origin === 'null' || !expectedSource ||
    typeof capability !== 'string' || capability.length < 32) throw new Error('An explicit same-origin peer and session capability are required');
  const connections = new Set();
  const receive = event => {
    if (event.origin !== hostWindow.location.origin || event.source !== expectedSource ||
      event.data?.kind !== KIND || event.data?.capability !== capability || event.ports.length !== 1) return;
    const connection = serveRepositoryPort(event.ports[0], adapter); connections.add(connection);
  };
  hostWindow.addEventListener('message', receive);
  return { close() { hostWindow.removeEventListener('message', receive); for (const connection of connections) connection.close(); } };
}

export function connectSameOriginRepository({ window: hostWindow, targetWindow, capability }) {
  const origin = hostWindow?.location?.origin;
  if (!origin || origin === 'null' || !targetWindow || typeof capability !== 'string' || capability.length < 32) throw new Error('Explicit same-origin repository host required');
  const channel = new MessageChannel();
  targetWindow.postMessage({ kind: KIND, capability }, origin, [channel.port2]);
  return repositoryPortClient(channel.port1);
}
