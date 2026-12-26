import { performance } from 'node:perf_hooks';
import { IllustratorBridge } from '../src/bridge.js';

// Read-only: compares one process per call with the persistent connection.
const rounds = Number(process.argv[2] || 15);
async function measure(name, bridge) {
  const times = [];
  try {
    await bridge.run('return app.version;');
    for (let i = 0; i < rounds; i++) { const start = performance.now(); await bridge.run('return app.documents.length;'); times.push(performance.now() - start); }
  } finally { bridge.close(); }
  times.sort((a, b) => a - b);
  return { name, median: Math.round(times[Math.floor(times.length / 2)] * 10) / 10, fastest: Math.round(times[0] * 10) / 10, slowest: Math.round(times.at(-1) * 10) / 10 };
}
const single = new IllustratorBridge();
single.host = null;
const persistent = new IllustratorBridge();
const results = [await measure('one process per call', single), await measure('persistent connection', persistent)];
if (persistent.hostRetry) results[1].name += ' (not available, fell back)';
console.table(results);
