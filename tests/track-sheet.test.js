// Usage: node tests/track-sheet.test.js path/to/Some.song
// Builds the sheet and checks it is internally consistent; prints a short summary to eyeball.
const fs = require('fs');
const assert = require('assert');
const T = require('../track-sheet/sheet.js');

(async () => {
  const file = process.argv[2];
  if (!file) { console.log('Pass a .song file to test with.'); process.exit(0); }
  const s = await T.buildSheet(fs.readFileSync(file));
  const real = s.tracks.filter(t => t.type !== 'Folder');
  assert.ok(real.length > 0, 'no tracks found');
  for (const t of real) {
    assert.ok(t.name, 'track without a name');
    assert.ok(t.output, `track "${t.name}" has no output`);
    assert.match(t.volume, /dB$/, `track "${t.name}" volume`);
  }
  if (s.outputs.length) assert.ok(s.outputs.some(o => o.name), 'output channel without a name');
  const csv = T.toCSV(s).split('\r\n');
  assert.strictEqual(csv.length, 1 + s.tracks.length + s.buses.length + s.fx.length + s.synthBuses.length + s.vcas.length + s.outputs.length, 'CSV row count');
  assert.strictEqual(T.dbText(1), '0.0 dB'); assert.strictEqual(T.dbText(0), '-∞'); assert.strictEqual(T.panText(0), 'L100');
  console.log(`ok  ${s.session.title}: ${real.length} tracks, ${s.buses.length} buses, ${s.fx.length} FX channels, ${s.sections.length} sections, ${s.plugins.length} plugins`);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
