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
  // 4 tracks on 1, 2 (drums on 10), 3 with sounds 0, 33, kit, 48; track 1 and 3 merged on channel 1 afterwards
  const ch = Array.from({ length: 16 }, () => ({ program: 0, set: false }));
  ch[0] = { program: 0, set: true }; ch[1] = { program: 33, set: true }; ch[2] = { program: 48, set: true }; ch[9] = { program: 32, set: true };
  const a = [{ include: true, channel: 0 }, { include: true, channel: 1 }, { include: true, channel: 9 }, { include: true, channel: 2 }];
  // switch off track 0: others move up, sounds follow
  a[0].include = false; a[0].program = ch[0].program; a[0].detached = true;
  let c = M.reindexChannels(a, ch);
  assert.deepStrictEqual(a.map(x => x.include ? x.channel : '-'), ['-', 0, 9, 1]);
  assert.strictEqual(c[0].program, 33); assert.strictEqual(c[1].program, 48); assert.strictEqual(c[9].program, 32);
  // switch it back on: it returns to channel 1 with its own sound, others move back down
  a[0].include = true; c = M.reindexChannels(a, c);
  assert.deepStrictEqual(a.map(x => x.channel), [0, 1, 9, 2]);
  assert.deepStrictEqual([c[0].program, c[1].program, c[2].program], [0, 33, 48]);
  // merged tracks stay merged
  a[3].channel = 1; c[1] = { program: 33, set: true };
  a[0].include = false; a[0].program = c[0].program; a[0].detached = true; c = M.reindexChannels(a, c);
  assert.deepStrictEqual(a.slice(1).map(x => x.channel), [0, 9, 0]);
  console.log('ok  unticking a track renumbers the other channels and keeps their sounds');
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
