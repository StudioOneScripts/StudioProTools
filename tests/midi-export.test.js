// Usage: node tests/midi-export.test.js path/to/Some.song
// Builds a Type 0 MIDI file with the default channel/sound choices and checks its structure:
// header, one track, every note-on matched by a note-off on the same channel/pitch, channels within 1-16.
const fs = require('fs');
const assert = require('assert');
const M = require('../midi-export/midi.js');

function parse(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  assert.strictEqual(String.fromCharCode(...b.slice(0, 4)), 'MThd');
  assert.strictEqual(dv.getUint16(8), 0, 'format 0'); assert.strictEqual(dv.getUint16(10), 1, 'one track');
  assert.strictEqual(String.fromCharCode(...b.slice(14, 18)), 'MTrk');
  const len = dv.getUint32(18), end = 22 + len; assert.strictEqual(end, b.length, 'track length');
  let i = 22, t = 0; const out = [];
  const vlq = () => { let v = 0, c; do { c = b[i++]; v = (v << 7) | (c & 127); } while (c & 128); return v; };
  while (i < end) {
    t += vlq(); const s = b[i++];
    if (s === 0xFF) { const type = b[i++], l = vlq(); out.push({ t, meta: type }); i += l; }
    else if (s === 0xF0) { const l = vlq(); i += l; out.push({ t, sysex: true }); }
    else { const n = (s & 0xF0) === 0xC0 || (s & 0xF0) === 0xD0 ? 1 : 2; out.push({ t, st: s, d: [...b.slice(i, i + n)] }); i += n; }
  }
  return out;
}

function testReindex() {
  const fresh = () => Array.from({ length: 16 }, () => ({ program: 0, set: false }));
  // 18 melodic tracks (programs 0..17) plus a drum track: at load, channels wrap after 15
  const pool = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
  const a = Array.from({ length: 18 }, (_, i) => ({ include: true, channel: pool[i % 15], program: i }));
  a.splice(4, 0, { include: true, channel: M.DRUM_CH, program: 0 });
  let c = fresh(); c[M.DRUM_CH] = { program: 0, set: true };
  c = M.reindexChannels(a, c);
  const melodic = () => a.filter(x => x.include && x.channel !== M.DRUM_CH).map(x => x.channel + 1);
  assert.deepStrictEqual(melodic().slice(0, 15), [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16]);
  // untick three tracks: everything fits, no wrap, channels run up to 16 and each keeps its own sound
  for (const i of [1, 2, 3]) { a[i].include = false; a[i].detached = true; }
  c = M.reindexChannels(a, c);
  assert.deepStrictEqual(melodic(), [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16]);
  assert.strictEqual(a[4].channel, M.DRUM_CH, 'drums stay on 10');
  const last = a[a.length - 1]; assert.strictEqual(last.channel, 15); assert.strictEqual(c[15].program, last.program);
  // tick one back: it returns in list order with its own sound
  a[1].include = true; c = M.reindexChannels(a, c);
  assert.strictEqual(a[1].channel, 1); assert.strictEqual(c[1].program, 1);
  // a merge chosen by the user survives renumbering
  a[5].shared = true; a[6].shared = true; a[6].channel = a[5].channel;
  a[1].include = false; a[1].detached = true; c = M.reindexChannels(a, c);
  assert.strictEqual(a[5].channel, a[6].channel, 'user merge kept');
  console.log('ok  channels renumber up to 16 without wrapping, sounds follow tracks, user merges are kept');
}

(async () => {
  testReindex();
  const file = process.argv[2];
  if (!file) { console.log('Pass a .song file to test with.'); process.exit(0); }
  const data = await M.loadForExport(fs.readFileSync(file));
  if (!data.tracks.length) { console.log('(no instrument tracks; skipped)'); return; }
  const channels = Array.from({ length: 16 }, () => ({ program: 0 }));
  data.assign.forEach(a => { channels[a.channel].program = a.program; });
  for (const leadIn of [false, true]) {
    const r = M.buildMidi(data, { channels, assign: data.assign, mixer: true, skipMuted: true, markers: true, leadIn });
    const ev = parse(r.bytes);
    assert.strictEqual(ev[ev.length - 1].meta, 0x2F, 'ends with End of Track');
    const open = new Map(); let ons = 0;
    for (const e of ev) {
      if (!e.st) continue; const k = (e.st & 15) * 128 + e.d[0];
      if ((e.st & 0xF0) === 0x90 && e.d[1] > 0) { open.set(k, (open.get(k) || 0) + 1); ons++; }
      if ((e.st & 0xF0) === 0x80) { assert.ok(open.get(k) > 0, 'note-off without note-on'); open.set(k, open.get(k) - 1); }
    }
    assert.ok([...open.values()].every(v => v === 0), 'every note is released');
    assert.strictEqual(ons, r.stats.notes, 'note count');
    console.log(`ok  ${leadIn ? 'with' : 'without'} lead-in: ${r.stats.notes} notes, ${r.stats.controllers} controller events, ${r.stats.channels} channels, ${r.bytes.length} bytes`);
  }
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
