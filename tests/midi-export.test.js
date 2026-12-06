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

(async () => {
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
