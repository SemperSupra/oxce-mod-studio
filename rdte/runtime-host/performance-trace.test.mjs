import test from 'node:test';
import assert from 'node:assert/strict';
import { createPerformanceTrace } from './performance-trace.mjs';
test('records elapsed phases once without paths or device identifiers', () => {
  let time = 10;
  const trace = createPerformanceTrace(() => time), end = trace.start('project');
  time = 22; end({ files: 2, bytes: 42, path: 'private' }); end();
  assert.deepEqual(trace.snapshot(), { format: 'oxce-host-performance/v1', elapsedMs: 12,
    phases: [{ name: 'project', durationMs: 12, files: 2, bytes: 42, outcome: 'ok' }] });
  const copy = trace.snapshot(); copy.phases[0].name = 'other';
  assert.equal(trace.snapshot().phases[0].name, 'project');
});
test('bounds retained measurements', () => {
  const trace = createPerformanceTrace(() => 0);
  for (let i = 0; i < 50; i++) trace.start('phase')();
  assert.equal(trace.snapshot().phases.length, 40);
});
