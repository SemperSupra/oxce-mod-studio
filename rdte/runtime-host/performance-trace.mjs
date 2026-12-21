export function createPerformanceTrace(now = () => performance.now()) {
  const started = now(), phases = [];
  return {
    start(name) {
      const start = now(); let ended = false;
      return (details = {}) => {
        if (ended) return;
        ended = true;
        const { files = 0, bytes = 0, outcome = 'ok' } = details;
        phases.push({ name, durationMs: Math.round((now() - start) * 10) / 10, files, bytes, outcome });
        if (phases.length > 40) phases.shift();
      };
    },
    snapshot() {
      return { format: 'oxce-host-performance/v1', elapsedMs: Math.round((now() - started) * 10) / 10,
        phases: phases.map(p => ({ ...p })) };
    }
  };
}
