/*!
 * MIDI Export: build a channelized Type 0 Standard MIDI File from a .song.
 * Depends on lib/songfile.js and lib/session.js.
 */
(function (root, factory) {
  const node = typeof module !== 'undefined' && module.exports;
  const SF = node ? require('../lib/songfile.js') : root.SongFile;
  const SS = node ? require('../lib/session.js') : root.SongSession;
  const api = factory(SF, SS);
  if (node) module.exports = api; else root.MidiExport = api;
})(typeof self !== 'undefined' ? self : this, function (SF, SS) {
  'use strict';
  const { getKey, envelopesOf, ccOf, eventsOf, loadSong } = SF;
  // Number from a UBJSON node; anything missing or not numeric (null, string, object) counts as 0.
  const numVal = n => { const v = n ? Number(n.v) : 0; return Number.isFinite(v) ? v : 0; };

  // ---------- General MIDI ----------
  const GM = ['Acoustic Grand Piano','Bright Acoustic Piano','Electric Grand Piano','Honky-tonk Piano','Electric Piano 1','Electric Piano 2','Harpsichord','Clavinet',
    'Celesta','Glockenspiel','Music Box','Vibraphone','Marimba','Xylophone','Tubular Bells','Dulcimer',
    'Drawbar Organ','Percussive Organ','Rock Organ','Church Organ','Reed Organ','Accordion','Harmonica','Tango Accordion',
    'Acoustic Guitar (nylon)','Acoustic Guitar (steel)','Electric Guitar (jazz)','Electric Guitar (clean)','Electric Guitar (muted)','Overdriven Guitar','Distortion Guitar','Guitar Harmonics',
    'Acoustic Bass','Electric Bass (finger)','Electric Bass (pick)','Fretless Bass','Slap Bass 1','Slap Bass 2','Synth Bass 1','Synth Bass 2',
    'Violin','Viola','Cello','Contrabass','Tremolo Strings','Pizzicato Strings','Orchestral Harp','Timpani',
    'String Ensemble 1','String Ensemble 2','Synth Strings 1','Synth Strings 2','Choir Aahs','Voice Oohs','Synth Voice','Orchestra Hit',
    'Trumpet','Trombone','Tuba','Muted Trumpet','French Horn','Brass Section','Synth Brass 1','Synth Brass 2',
    'Soprano Sax','Alto Sax','Tenor Sax','Baritone Sax','Oboe','English Horn','Bassoon','Clarinet',
    'Piccolo','Flute','Recorder','Pan Flute','Blown Bottle','Shakuhachi','Whistle','Ocarina',
    'Lead 1 (square)','Lead 2 (sawtooth)','Lead 3 (calliope)','Lead 4 (chiff)','Lead 5 (charang)','Lead 6 (voice)','Lead 7 (fifths)','Lead 8 (bass + lead)',
    'Pad 1 (new age)','Pad 2 (warm)','Pad 3 (polysynth)','Pad 4 (choir)','Pad 5 (bowed)','Pad 6 (metallic)','Pad 7 (halo)','Pad 8 (sweep)',
    'FX 1 (rain)','FX 2 (soundtrack)','FX 3 (crystal)','FX 4 (atmosphere)','FX 5 (brightness)','FX 6 (goblins)','FX 7 (echoes)','FX 8 (sci-fi)',
    'Sitar','Banjo','Shamisen','Koto','Kalimba','Bagpipe','Fiddle','Shanai',
    'Tinkle Bell','Agogo','Steel Drums','Woodblock','Taiko Drum','Melodic Tom','Synth Drum','Reverse Cymbal',
    'Guitar Fret Noise','Breath Noise','Seashore','Bird Tweet','Telephone Ring','Helicopter','Applause','Gunshot'];
  const FAMILIES = ['Piano','Chromatic Percussion','Organ','Guitar','Bass','Strings','Ensemble','Brass','Reed','Pipe','Synth Lead','Synth Pad','Synth Effects','Ethnic','Percussive','Sound Effects'];
  // Drum kits on channel 10 (program numbers as used by GS/GM2 sound sets; plain GM devices play Standard for all)
  const DRUM_KITS = [[0,'Standard Kit'],[8,'Room Kit'],[16,'Power Kit'],[24,'Electronic Kit'],[25,'TR-808 Kit'],[32,'Jazz Kit'],[40,'Brush Kit'],[48,'Orchestra Kit'],[56,'SFX Kit']];
  const DRUM_CH = 9; // 0-based channel 10

  // Guess a GM sound from a track/instrument name. Returns { drums } or { program }.
  const GUESS = [
    [/drum|kit\b|perc|beat|kick|snare|\bhh\b|hi-?hat|\btom|cymbal|impact|groove ?agent|battery|superior|\bbfd|ezdrummer|addictive drums/i, 'drums'],
    [/bassoon/i, 70], [/contrabass|double bass|basses\b/i, 43], [/fretless/i, 35], [/slap/i, 36], [/synth ?bass|sub ?bass|\b808/i, 38], [/upright|acoustic bass/i, 32], [/pick(ed)? bass/i, 34], [/bass/i, 33],
    [/e\.? ?piano|epiano|rhodes|wurli|electric piano/i, 4], [/harpsi/i, 6], [/clav/i, 7], [/organ|b3|hammond/i, 16], [/piano|grand|keys/i, 0],
    [/glock|bell/i, 9], [/vibe|vibraphone/i, 11], [/marimba/i, 12], [/xylo/i, 13], [/celesta/i, 8],
    [/nylon|classical g/i, 24], [/acoustic g|ac\.? ?g|steel g/i, 25], [/dist|crunch|heavy/i, 30], [/overdrive|drive/i, 29], [/jazz g/i, 26], [/mute(d)? g/i, 28], [/guit|gtr|\bgit\b/i, 27],
    [/pizz/i, 45], [/trem(olo)? str/i, 44], [/violin|fiddle/i, 40], [/viola/i, 41], [/cello/i, 42], [/harp\b/i, 46], [/timpani/i, 47], [/synth ?str/i, 50], [/string|str\b|orch/i, 48],
    [/choir|aah|ooh|voice|vox|vocal/i, 52],
    [/trumpet|tpt/i, 56], [/trombone|tbn/i, 57], [/tuba/i, 58], [/french horn|\bhorn/i, 60], [/synth ?brass/i, 62], [/brass/i, 61],
    [/sop(rano)? sax/i, 64], [/tenor sax/i, 66], [/bari(tone)? sax/i, 67], [/sax/i, 65], [/oboe/i, 68], [/bassoon/i, 70], [/clarinet/i, 71], [/piccolo/i, 72], [/flute/i, 73], [/recorder/i, 74],
    [/pad|atmos|ambient/i, 89], [/lead|mai ?tai|mojito|synth|arp/i, 81], [/sitar/i, 104], [/banjo/i, 105], [/kalimba/i, 108], [/steel ?drum/i, 114]
  ];
  function guessSound(...names) {
    for (const n of names) { if (!n) continue; for (const [re, v] of GUESS) if (re.test(n)) return v === 'drums' ? { drums: true, program: 0 } : { drums: false, program: v }; }
    return null;
  }

  /** Load a song for export: instrument tracks with their parts, mixer info and default channel/sound. */
  async function loadForExport(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const song = await loadSong(u8);
    const sess = await SS.readSession(u8);
    const byId = new Map(sess.tracks.filter(t => t.type === 'Instrument').map(t => [t.trackId, t]));
    const tracks = song.tracks.map(t => {
      const info = byId.get(t.id) || {};
      let notes = 0, ccs = 0, notesAll = 0;
      for (const p of t.parts) {
        if (p.scratchPad) continue; // Scratch Pad parts aren't in the arrangement
        const part = song.parts.get(song.pool[p.clipId]); if (!part) continue;
        const ev = getKey(part.doc, 'events'), n = ev ? ev.v.items.length : 0; notesAll += n;
        if (p.mute) continue;
        notes += n; const envs = envelopesOf(part.doc); if (envs) for (const e of envs.items) ccs += eventsOf(e).length;
      }
      return { id: t.id, name: t.name, mute: !!(t.mute || info.mute), parts: t.parts, instrument: info.instrument ? info.instrument.plugin + (info.instrument.label ? ' (' + info.instrument.label + ')' : '') : '',
        gain: info.volume, pan: info.pan, volumeText: info.volume || '', panText: info.pan || '', notes, notesAll, ccs };
    }).filter(t => t.notesAll > 0); // tracks with no notes at all (even in muted parts) aren't listed
    const hidden = song.tracks.length - tracks.length;
    // default assignment: drums -> 10, others 1, 2, 3... skipping 10; past 15 melodic tracks, channels are reused
    const pool = [...Array(16).keys()].filter(c => c !== DRUM_CH); let next = 0;
    const assign = tracks.map(t => {
      const g = guessSound(t.name, t.instrument), include = true;
      if (g && g.drums) return { include, channel: DRUM_CH, program: 0 };
      return { include, channel: pool[include ? next++ % pool.length : 0], program: g ? g.program : 0 };
    });
    return { song, session: sess, tracks, assign, hidden };
  }

  // ---------- event gathering ----------
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const dbToCC7 = dbText => { const m = /(-?\+?[\d.]+)|(-∞)/.exec(dbText || ''); if (!m) return 100; if (m[2]) return 0; const db = parseFloat(m[1]); return clamp(Math.round(127 * Math.pow(10, db / 40)), 0, 127); };
  const panToCC10 = panText => { if (!panText || panText === 'C') return 64; const v = parseInt(panText.slice(1), 10) || 0; return clamp(Math.round(64 + (panText[0] === 'L' ? -v : v) * 0.635), 0, 127); };

  /**
   * opts: { channels: [{program}] by channel 0-15 (program for ch 10 = drum kit), assign: [{include, channel}] per track,
   *         mixer: bool (use track volume/pan as CC7/CC10), skipMuted: bool, markers: bool, leadIn: bool, ppq }
   * Returns { bytes: Uint8Array, stats }
   */
  function buildMidi(data, opts) {
    const ppq = opts.ppq || 960;
    const { song, session, tracks } = data;
    const firstTs = session.tsMap[0] || { num: 4, den: 4 };
    const lead = opts.leadIn ? firstTs.num * 4 / firstTs.den : 0;
    const tick = beats => { const t = Math.round((beats + lead) * ppq); return Number.isFinite(t) && t > 0 ? Math.min(t, 0x0FFFFFFF) : 0; };
    const ev = []; let seq = 0;
    // priority: 0 meta, 1 sysex, 2 setup, 3 note off, 4 controllers, 5 note on
    const push = (t, pri, bytes) => ev.push({ t, pri, seq: seq++, bytes });
    const meta = (t, type, data) => push(t, 0, [0xFF, type, ...vlq(data.length), ...data]);
    const text = s => Array.from(new TextEncoder().encode(s)).slice(0, 2000);

    // header metas
    meta(0, 0x03, text(session.session.title || 'Untitled'));
    if (session.session.copyright) meta(0, 0x02, text(session.session.copyright));
    // Tempo and time signature: only real changes. Studio Pro also stores far-future copies of the last
    // segment (e.g. at beat 2,400,000); those repeat the same values and are dropped here.
    const tempos = (session.tempoMap.length ? session.tempoMap : [{ start: 0, spb: 60 / (session.session.tempo || 120) }])
      .map(tp => ({ t: tick(tp.start), us: Math.round(tp.spb * 1e6) })).filter(tp => Number.isFinite(tp.us) && tp.us > 0);
    const tss = (session.tsMap.length ? session.tsMap : [{ start: 0, num: 4, den: 4 }]).map(s => ({ t: tick(s.start), num: s.num, den: s.den }));
    const timeline = []; // written once the end of the music is known
    let lastUs = null; tempos.forEach((tp, i) => { const us = Math.min(tp.us, 0xFFFFFF); if (us === lastUs) return; lastUs = us; timeline.push({ t: i === 0 ? 0 : tp.t, type: 0x51, data: [(us >> 16) & 255, (us >> 8) & 255, us & 255] }); });
    let lastSig = null; tss.forEach((s, i) => { const sig = s.num + '/' + s.den; if (sig === lastSig) return; lastSig = sig; timeline.push({ t: i === 0 ? 0 : s.t, type: 0x58, data: [s.num, Math.round(Math.log2(s.den)), 24, 8] }); });
    if (opts.markers) for (const s of session.sections) timeline.push({ t: tick(s.startBeat), type: 0x06, data: text(s.name) });

    // GM system on
    push(0, 1, [0xF0, 0x05, 0x7E, 0x7F, 0x09, 0x01, 0xF7]);

    // channels in use
    const used = new Map(); // ch -> first track index
    tracks.forEach((t, i) => { const a = opts.assign[i]; if (a.include && !(opts.skipMuted && t.mute) && !used.has(a.channel)) used.set(a.channel, i); });
    const setupT = 0;
    for (const [ch, ti] of [...used].sort((a, b) => a[0] - b[0])) {
      const names = tracks.filter((t, i) => opts.assign[i].include && opts.assign[i].channel === ch && !(opts.skipMuted && t.mute)).map(t => t.name);
      meta(0, 0x01, text('Ch ' + (ch + 1) + ': ' + names.join(', ')));
      const prog = clamp(opts.channels[ch].program | 0, 0, 127);
      push(setupT, 2, [0xB0 | ch, 0, 0]); push(setupT, 2, [0xB0 | ch, 32, 0]); push(setupT, 2, [0xC0 | ch, prog]);
      const t = tracks[ti];
      push(setupT, 2, [0xB0 | ch, 7, opts.mixer ? dbToCC7(t.volumeText) : 100]);
      push(setupT, 2, [0xB0 | ch, 10, opts.mixer ? panToCC10(t.panText) : 64]);
    }

    // notes and controllers
    const stats = { notes: 0, controllers: 0, parts: 0, skippedParts: 0, channels: used.size };
    const active = new Map(); // ch*128+pitch -> count (resolved after sort)
    tracks.forEach((t, ti) => {
      const a = opts.assign[ti]; if (!a.include || (opts.skipMuted && t.mute)) return;
      const ch = a.channel;
      for (const p of t.parts) {
        if (p.scratchPad) continue;
        const part = song.parts.get(song.pool[p.clipId]);
        if (!part) continue;
        if (p.mute && opts.skipMuted) { stats.skippedParts++; continue; }
        stats.parts++;
        const lo = p.offset || 0, hi = p.length === null || p.length === undefined ? Infinity : lo + p.length;
        const base = p.start - lo; // clip time -> song beats
        const evs = getKey(part.doc, 'events');
        for (const n of evs ? evs.v.items : []) {
          const s = numVal((getKey(n, 'start') || {}).v), len = numVal((getKey(n, 'length') || {}).v);
          if (s < lo - 1e-9 || s >= hi - 1e-9) continue;
          if (opts.skipMuted && numVal((getKey(n, 'mute') || {}).v)) continue; // note muted inside the part
          const pitch = Math.round(numVal((getKey(n, 'pitch') || {}).v) + (p.transpose || 0));
          if (pitch < 0 || pitch > 127) continue;
          const vel = clamp(Math.round(numVal((getKey(n, 'velocity') || {}).v) * 127), 1, 127);
          const on = tick(base + s); let off = tick(base + Math.min(s + len, hi)); if (off <= on) off = on + 1;
          push(on, 5, [0x90 | ch, pitch, vel]); push(off, 3, [0x80 | ch, pitch, 64]);
          stats.notes++;
        }
        const envs = envelopesOf(part.doc);
        for (const env of envs ? envs.items : []) {
          const cc = ccOf(env); if (cc === null || cc > 129) continue;
          const msg = v => cc < 128 ? [0xB0 | ch, cc, clamp(Math.round(v * 127), 0, 127)]
            : cc === 128 ? (b => [0xE0 | ch, b & 127, b >> 7])(clamp(Math.round(v * 16384), 0, 16383))
            : [0xD0 | ch, clamp(Math.round(v * 127), 0, 127)];
          const pts = eventsOf(env).map((e, i) => ({ s: numVal((getKey(e, 'start') || {}).v), v: numVal((getKey(e, 'value') || {}).v), i })).sort((x, y) => x.s - y.s || x.i - y.i);
          const before = pts.filter(x => x.s < lo - 1e-9).pop();
          if (before) { push(tick(p.start), 4, msg(before.v)); stats.controllers++; }
          let last = before;
          for (const x of pts) { if (x.s < lo - 1e-9 || x.s >= hi - 1e-9) continue; push(tick(base + x.s), 4, msg(x.v)); stats.controllers++; last = x; }
          const auto = getKey(env, 'autoreset');
          if (cc === 128 && auto && numVal(auto.v) && last && Math.abs(last.v - 0.5) > 1e-6) {
            const endBeat = isFinite(hi) ? base + hi : base + last.s;
            push(tick(endBeat), 4, msg(0.5));
          }
        }
      }
    });

    const musicEnd = ev.reduce((m, e) => (e.pri >= 3 ? Math.max(m, e.t) : m), 0);
    for (const m of timeline) if (m.t === 0 || m.t <= musicEnd) meta(m.t, m.type, m.data);
    for (const e of ev) if (e.bytes[0] < 0xF0) for (let k = 1; k < e.bytes.length; k++) e.bytes[k] = Number.isFinite(e.bytes[k]) ? Math.max(0, Math.min(127, e.bytes[k] | 0)) : 0;
    ev.sort((x, y) => x.t - y.t || x.pri - y.pri || x.seq - y.seq);
    // overlapping same-pitch notes on one channel (e.g. merged tracks): only release when the last one ends
    const out = [];
    for (const e of ev) {
      const st = e.bytes[0] & 0xF0;
      if (st === 0x90 || st === 0x80) {
        const k = (e.bytes[0] & 15) * 128 + e.bytes[1], c = active.get(k) || 0;
        if (st === 0x90) { active.set(k, c + 1); if (c > 0) out.push({ t: e.t, bytes: [0x80 | (e.bytes[0] & 15), e.bytes[1], 64] }); }
        else { active.set(k, Math.max(0, c - 1)); if (c > 1) continue; }
      }
      out.push(e);
    }
    const endT = out.length ? out[out.length - 1].t : 0;
    out.push({ t: endT, bytes: [0xFF, 0x2F, 0x00] });
    return { bytes: writeType0(out, ppq), stats };
  }

  // ---------- SMF writer ----------
  function vlq(n) { n = Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 0x0FFFFFFF) : 0; const b = [n & 0x7F]; while ((n >>>= 7)) b.unshift((n & 0x7F) | 0x80); return b; }
  function writeType0(events, ppq) {
    const trk = []; let prev = 0;
    for (const e of events) {
      const t = Math.max(prev, e.t | 0); for (const x of vlq(t - prev)) trk.push(x); prev = t;
      if (e.bytes[0] === 0xF0) { trk.push(0xF0); for (const x of vlq(e.bytes.length - 2)) trk.push(x); for (const x of e.bytes.slice(2)) trk.push(x); } // F0 <len> data... F7
      else for (const x of e.bytes) trk.push(x & 0xFF);
    }
    const out = new Uint8Array(14 + 8 + trk.length), dv = new DataView(out.buffer);
    out.set([0x4D, 0x54, 0x68, 0x64], 0); dv.setUint32(4, 6); dv.setUint16(8, 0); dv.setUint16(10, 1); dv.setUint16(12, ppq);
    out.set([0x4D, 0x54, 0x72, 0x6B], 14); dv.setUint32(18, trk.length); out.set(trk, 22);
    return out;
  }

  /**
   * Renumber channels: each track gets the next channel 1, 2, 3... (skipping 10) in track-list order, and keeps
   * its sound (a.program). Tracks the user put on the same channel on purpose (a.shared) stay together as one group.
   * Drum tracks stay on 10. A track switched off (a.detached) gets a fresh channel when switched back on.
   * Beyond 15 melodic groups the channels wrap, so later tracks merge with earlier ones.
   * Mutates assign; returns the new 16-entry channels array.
   */
  function reindexChannels(assign, channels) {
    const pool = [...Array(16).keys()].filter(c => c !== DRUM_CH);
    const out = Array.from({ length: 16 }, (_, c) => (c === DRUM_CH ? channels[DRUM_CH] : { program: 0, set: false }));
    const groups = new Map(); let n = 0;
    const key = (a, i) => (a.detached ? 'd' + i : a.shared ? 'c' + a.channel : 'u' + i);
    assign.forEach((a, i) => {
      if (!a.include || a.channel === DRUM_CH || groups.has(key(a, i))) return;
      const ch = pool[n++ % pool.length]; groups.set(key(a, i), ch);
      if (!out[ch].set) out[ch] = { program: a.program | 0, set: true };
    });
    assign.forEach((a, i) => {
      if (!a.include || a.channel === DRUM_CH) return;
      a.channel = groups.get(key(a, i)); a.detached = false; // a.program is kept, so a track merged only by wrap-around gets its own sound back later
    });
    return out;
  }

  return { GM, FAMILIES, DRUM_KITS, DRUM_CH, guessSound, loadForExport, buildMidi, reindexChannels };
});
