// Usage: node tests/cc-remapper.test.js path/to/Some.song
// Checks that every part round-trips byte-identical, that a no-op save keeps every file's contents,
// and that remapping moves CC data where expected (including a swap).
const fs = require('fs');
const assert = require('assert');
const SF = require('../lib/songfile.js');
const R = require('../cc-remapper/remap.js');

(async () => {
  const file = process.argv[2];
  if (!file) { console.log('Pass a .song file to test with.'); process.exit(0); }
  const song = await SF.loadSong(fs.readFileSync(file));
  console.log(`${song.generator}: ${song.tracks.length} instrument tracks, ${song.parts.size} parts`);

  for (const [name, p] of song.parts) {
    const orig = await SF.entryData(p.entry);
    assert.ok(Buffer.from(SF.ubEncode(p.doc)).equals(Buffer.from(orig)), 'UBJSON round trip changed ' + name);
  }
  console.log('ok  every part round-trips byte-identical');

  const reload = async blob => SF.loadSong(new Uint8Array(await blob.arrayBuffer()));
  const noop = await reload(await SF.buildSong(song.entries, new Map()));
  for (const e of song.entries) {
    const o = noop.entries.find(x => x.name === e.name);
    assert.ok(o, 'missing ' + e.name);
    assert.ok(Buffer.from(await SF.entryData(o)).equals(Buffer.from(await SF.entryData(e))), 'changed ' + e.name);
  }
  console.log('ok  saving with no changes keeps every file identical');

  const before = R.summarize(song);
  const used = [...new Set(before.flatMap(m => [...m].filter(([, v]) => v.events).map(([cc]) => cc)))];
  if (!used.length) { console.log('(no CC data in this song; remap tests skipped)'); return; }
  const a = used[0], b = a === 1 ? 11 : 1;
  const total = (sum, cc) => sum.reduce((s, m) => s + ((m.get(cc) || {}).events || 0), 0);

  const swapped = R.summarize(await reload((await R.applyRemap(song, [{ scope: 'all', from: a, to: b }, { scope: 'all', from: b, to: a }])).blob));
  assert.strictEqual(total(swapped, b), total(before, a), 'swap: CC' + a + ' events should now be on CC' + b);
  assert.strictEqual(total(swapped, a), total(before, b), 'swap: CC' + b + ' events should now be on CC' + a);
  console.log(`ok  swapping CC${a} <-> CC${b} moves the right events`);

  const merged = R.summarize(await reload((await R.applyRemap(song, [{ scope: 'all', from: a, to: b }])).blob));
  assert.strictEqual(total(merged, a), 0);
  assert.strictEqual(total(merged, b), total(before, a) + total(before, b));
  console.log(`ok  remapping CC${a} -> CC${b} keeps every event`);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
