/*!
 * Track Sheet logic: turn a .song into a plain data object describing the session.
 * Depends on lib/songfile.js (window.SongFile in the browser, require() in Node).
 */
(function (root, factory) {
  const SF = typeof module !== 'undefined' && module.exports ? require('../lib/songfile.js') : root.SongFile;
  const api = factory(SF);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TrackSheet = api;
})(typeof self !== 'undefined' ? self : this, function (SF) {
  'use strict';
  const { readZip, readText, parseXml, findAll, find, child } = SF;

  const uidOf = (node, xid) => { const u = node && node.c.find(ch => ch.tag === 'UID' && ch.a['x:id'] === xid); return u ? u.a.uid : null; };
  const objUid = s => (s && /^\{[^}]+\}/.exec(s) || [null])[0];
  const num = v => (v === undefined || v === null || v === '' ? NaN : Number(v));

  /** Linear gain -> dB text. Studio stores fader and send levels as linear gain (1 = 0 dB). */
  function dbText(g) {
    g = num(g); if (isNaN(g)) return '';
    if (g <= 0.000001) return '-∞';
    const d = 20 * Math.log10(g);
    return (Math.abs(d) < 0.05 ? '0.0' : (d > 0 ? '+' : '') + d.toFixed(1)) + ' dB';
  }
  /** Pan 0..1 (0.5 = centre) -> "C", "L40", "R100" */
  function panText(p) {
    p = num(p); if (isNaN(p)) return '';
    const v = Math.round((p - 0.5) * 200);
    return v === 0 ? 'C' : (v < 0 ? 'L' + -v : 'R' + v);
  }
  /** ARGB hex "FF1E170F" -> "#1E170F" (alpha 0 / garbage -> null) */
  function colorOf(c) {
    const m = /([0-9A-Fa-f]{8})$/.exec(c || ''); if (!m) return null;
    if (m[1].slice(0, 2) === '00') return null;
    return '#' + m[1].slice(2).toUpperCase();
  }
  /** Plugin format from Studio's subCategory: "(Native)/EQ" -> Built-in, "VST3" -> VST3 */
  function formatOf(sub) {
    if (!sub) return '';
    if (/^\(Native\)/.test(sub)) return 'Built-in';
    const f = sub.split('/')[0];
    return /vst3/i.test(f) ? 'VST3' : /vst/i.test(f) ? 'VST2' : /^au|audio ?unit/i.test(f) ? 'AU' : /aax/i.test(f) ? 'AAX' : f;
  }
  function pluginFromSlot(slot) {
    const dd = child(slot, 'deviceData'), ci = find(slot, n => n.a['x:id'] === 'classInfo');
    const plugin = ci ? ci.a.name : (dd ? dd.a.name : '?');
    const label = dd && dd.a.name && dd.a.name !== plugin ? dd.a.name : '';
    return { plugin, label, format: formatOf(ci && ci.a.subCategory), kind: ci ? ci.a.category : '', bypassed: slot.a.bypass === '1' };
  }
  /** Insert slots of an Inserts / PostFaderInserts / AudioBusMixFX container */
  function insertsOf(container) {
    if (!container) return [];
    return container.c.filter(s => s.tag === 'Attributes' && !s.a['x:id'] && child(s, 'deviceData')).map(pluginFromSlot);
  }
  function sendsOf(ch) {
    const s = child(ch, 'Sends'); if (!s) return [];
    return s.c.filter(x => x.tag === 'Attributes' && /^Send/.test(x.a.name || '')).map(x => {
      const d = x.c.find(c => c.tag === 'Connection' && c.a['x:id'] === 'destination');
      return { to: d ? d.a.friendlyName : '?', level: dbText(x.a.level), prefader: x.a.prefader === '1', bypassed: x.a.bypass === '1' };
    });
  }
  function channelInfo(ch) {
    const dest = ch.c.find(c => c.tag === 'Connection' && c.a['x:id'] === 'destination');
    const rec = child(ch, 'RecordUnit'), port = rec && rec.c.find(c => c.tag === 'Connection');
    const sp = child(ch, 'speakerType');
    return {
      uid: uidOf(ch, 'uniqueID'), kind: ch.tag, name: ch.a.label || ch.a.name || '',
      format: sp ? sp.a.type : '', volume: dbText(ch.a.gain), pan: panText(ch.a.pan),
      mute: ch.a.mute === '1', solo: ch.a.solo === '1', color: colorOf(ch.a.color),
      output: dest ? dest.a.friendlyName : '', input: port ? port.a.friendlyName : '',
      inserts: insertsOf(child(ch, 'Inserts')), post: insertsOf(child(ch, 'PostFaderInserts')),
      mixfx: insertsOf(child(ch, 'AudioBusMixFX')), sends: sendsOf(ch)
    };
  }

  // beats -> bar number (1-based) using the time-signature map
  function barMapper(tsSegs) {
    const segs = tsSegs.length ? tsSegs : [{ start: 0, num: 4, den: 4 }];
    return beats => {
      let bar = 1, prevStart = 0, bpb = segs[0].num * 4 / segs[0].den;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i]; if (s.start > beats) break;
        if (i > 0) bar += (s.start - prevStart) / bpb;
        prevStart = s.start; bpb = s.num * 4 / s.den;
      }
      return bar + (beats - prevStart) / bpb;
    };
  }
  const fmtBar = b => { const r = Math.round(b * 100) / 100; return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, ''); };
  const fmtTime = sec => { if (!isFinite(sec)) return ''; const m = Math.floor(sec / 60), s = Math.round(sec - m * 60); return m + ':' + String(s === 60 ? 59 : s).padStart(2, '0'); };

  /** Build the sheet from a .song file's bytes. */
  async function buildSheet(buf) {
    const entries = readZip(buf);
    const x = async n => parseXml(await readText(entries, n));
    const metaX = await x('metainfo.xml'), songX = await x('Song/song.xml');
    if (!find(songX, 'Song')) throw new Error('No Song/song.xml inside. Is this a Studio One / Studio Pro .song file?');
    const mixX = await x('Devices/audiomixer.xml'), synthX = await x('Devices/audiosynthfolder.xml'), musicX = await x('Devices/musictrackdevice.xml');

    // ---- session ----
    const meta = {}; for (const a of findAll(metaX, 'Attribute')) meta[a.a.id] = a.a.value;
    const notes = (await readText(entries, meta['Document:Notes'] || 'notes.txt')).trim();
    const tsSegs = findAll(songX, 'TimeSignatureMapSegment').map(s => ({ start: num(s.a.start) || 0, num: num(s.a.numerator) || 4, den: num(s.a.denominator) || 4 })).sort((a, b) => a.start - b.start);
    const toBar = barMapper(tsSegs);
    const tempos = findAll(songX, 'TempoMapSegment').map(s => ({ bar: fmtBar(toBar(num(s.a.start) || 0)), bpm: Math.round(60 / num(s.a.tempo) * 100) / 100 })).filter(t => isFinite(t.bpm));
    const session = {
      title: meta['Media:Title'] || meta['Document:Title'] || '', fileTitle: meta['Document:Title'] || '',
      artist: meta['Media:Artist'] || '', album: meta['Media:Album'] || '', songwriter: meta['Media:Songwriter'] || '',
      composer: meta['Media:Composer'] || '', year: meta['Media:Year'] || '', genre: meta['Media:Genre'] || '',
      copyright: meta['Media:Copyright'] || '', creator: meta['Document:Creator'] || '',
      tempo: tempos.length ? tempos[0].bpm : num(meta['Media:Tempo']),
      timeSig: tsSegs.length ? tsSegs[0].num + '/' + tsSegs[0].den : (meta['Media:TimeSignatureNumerator'] ? meta['Media:TimeSignatureNumerator'] + '/' + meta['Media:TimeSignatureDenominator'] : ''),
      key: meta['Media:KeySignature'] && meta['Media:KeySignature'] !== '-' ? meta['Media:KeySignature'] : '',
      sampleRate: num(meta['Media:SampleRate']), bitDepth: num(meta['Media:BitDepth']),
      length: fmtTime(num(meta['Media:Length'])), generator: (meta['Document:Generator'] || '').replace('/', ' '), notes
    };
    const timeSigs = tsSegs.map(s => ({ bar: fmtBar(toBar(s.start)), sig: s.num + '/' + s.den }));

    // ---- structure ----
    const sections = findAll(songX, 'ArrangerEvent').map(e => ({ name: e.a.name || '', start: num(e.a.start) || 0, len: num(e.a.length) || 0 }))
      .filter(s => s.len > 0.01).sort((a, b) => a.start - b.start)
      .map(s => ({ name: s.name, bar: fmtBar(toBar(s.start)), bars: fmtBar(toBar(s.start + s.len) - toBar(s.start)), startBeat: s.start, lenBeat: s.len }));
    const markers = findAll(songX, 'MarkerEvent').filter(m => !/^(2|3)$/.test(m.a.markerType || '')).map(m => ({ name: m.a.name || '', bar: fmtBar(toBar(num(m.a.start) || 0)) }));

    // ---- mixer ----
    const channels = new Map(), byKind = {};
    for (const ch of findAll(mixX, n => /Channel$/.test(n.tag) && n.tag !== 'AudioInputChannel')) {
      const info = channelInfo(ch); if (!info.uid) continue;
      channels.set(info.uid, info); (byKind[ch.tag] = byKind[ch.tag] || []).push(info);
    }
    // instruments: deviceData uid (MIDI target) -> plugin
    const instruments = new Map();
    for (const inst of synthX.c[0] ? synthX.c[0].c.filter(n => n.tag === 'Attributes') : []) {
      const p = pluginFromSlot(inst); const dd = child(inst, 'deviceData');
      const ddUid = uidOf(dd, 'uniqueID'); if (ddUid) instruments.set(ddUid, p);
    }
    const musicCh = new Map();
    for (const mc of findAll(musicX, 'MusicTrackChannel')) {
      const conn = id => mc.c.find(c => c.tag === 'Connection' && c.a['x:id'] === id);
      const rec = child(mc, 'RecordUnit'), port = rec && rec.c.find(c => c.tag === 'Connection');
      musicCh.set(uidOf(mc, 'uniqueID'), { out: conn('instrumentOut'), dest: conn('destination'), input: port ? port.a.friendlyName : '', mute: mc.a.mute === '1', solo: mc.a.solo === '1' });
    }

    // ---- tracks ----
    const tracksNode = find(songX, n => n.tag === 'List' && n.a['x:id'] === 'Tracks');
    const folders = new Map();
    for (const f of findAll(songX, 'FolderTrack')) folders.set(f.a.trackID, { name: f.a.name || 'Folder', parent: f.a.parentFolder || null });
    const folderPath = id => { const out = []; let f = folders.get(id), guard = 0; while (f && guard++ < 20) { out.unshift(f.name); f = folders.get(f.parent); } return out.join(' / '); };
    const tracks = [];
    for (const t of tracksNode ? tracksNode.c : []) {
      if (t.tag === 'FolderTrack') { tracks.push({ type: 'Folder', name: t.a.name || 'Folder', folder: folderPath(t.a.parentFolder), color: colorOf(t.a.color), depth: folderPath(t.a.parentFolder) ? folderPath(t.a.parentFolder).split(' / ').length : 0 }); continue; }
      if (t.tag !== 'MediaTrack' || t.a.global === '1') continue;
      const chUid = uidOf(t, 'channelID'); const folder = folderPath(t.a.parentFolder);
      const tr = { num: t.a.trackNumber || '', name: t.a.name || '', folder, depth: folder ? folder.split(' / ').length : 0, color: colorOf(t.a.color) };
      const fmt = find(t, n => n.a['x:id'] === 'trackFormat');
      if (t.a.mediaType === 'Music') {
        tr.type = 'Instrument';
        const mc = musicCh.get(chUid) || {};
        const outCh = mc.out ? channels.get(objUid(mc.out.a.objectID)) : null;
        const inst = mc.dest ? instruments.get(objUid(mc.dest.a.objectID)) : null;
        Object.assign(tr, outCh ? { ...outCh } : { inserts: [], post: [], mixfx: [], sends: [] });
        tr.uid = chUid; tr.instrument = inst || null; tr.input = mc.input || '';
        tr.mute = !!(mc.mute || (outCh && outCh.mute)); tr.solo = !!(mc.solo || (outCh && outCh.solo));
        tr.format = outCh ? outCh.format : '';
        if (outCh) outCh.usedByTrack = true;
      } else {
        tr.type = 'Audio';
        const ch = channels.get(chUid);
        Object.assign(tr, ch ? { ...ch } : { inserts: [], post: [], mixfx: [], sends: [] });
        tr.format = (fmt && fmt.a.type) || (ch && ch.format) || '';
        if (ch) ch.usedByTrack = true;
      }
      tr.name = t.a.name || tr.name; tr.color = tr.color || colorOf(t.a.color);
      tracks.push(tr);
    }

    const buses = byKind.AudioGroupChannel || [];
    const fx = byKind.AudioEffectChannel || [];
    const outputs = byKind.AudioOutputChannel || [];
    const synthBuses = (byKind.AudioSynthBusChannel || []).filter(c => !c.usedByTrack);
    const vcas = byKind.AudioVCAChannel || [];

    // ---- plugin summary ----
    const pmap = new Map();
    const add = (p, where) => { const k = p.plugin + '|' + p.format; const r = pmap.get(k) || { plugin: p.plugin, format: p.format, kind: p.kind, count: 0, bypassed: 0, where: [] }; r.count++; if (p.bypassed) r.bypassed++; if (!r.where.includes(where)) r.where.push(where); pmap.set(k, r); };
    for (const t of tracks) { if (t.instrument) add(t.instrument, t.name); for (const p of [...(t.inserts || []), ...(t.post || [])]) add(p, t.name); }
    for (const c of [...buses, ...fx, ...outputs, ...synthBuses, ...vcas]) for (const p of [...c.inserts, ...c.post, ...c.mixfx]) add(p, c.name);
    const plugins = [...pmap.values()].sort((a, b) => (a.format === 'Built-in') - (b.format === 'Built-in') || a.plugin.localeCompare(b.plugin));

    const counts = { audio: tracks.filter(t => t.type === 'Audio').length, instrument: tracks.filter(t => t.type === 'Instrument').length, folders: tracks.filter(t => t.type === 'Folder').length };
    return { session, tempos, timeSigs, sections, markers, tracks, buses, fx, outputs, synthBuses, vcas, plugins, counts };
  }

  // ---- CSV of every channel ----
  function toCSV(sheet) {
    const q = v => { const s = v === undefined || v === null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const pl = list => (list || []).map(p => p.plugin + (p.label ? ' (' + p.label + ')' : '') + (p.bypassed ? ' [off]' : '')).join('; ');
    const sn = list => (list || []).map(s => s.to + ' ' + s.level + (s.prefader ? ' pre' : '') + (s.bypassed ? ' [off]' : '')).join('; ');
    const rows = [['Section', '#', 'Name', 'Type', 'Folder', 'Format', 'Input', 'Output', 'Volume', 'Pan', 'Mute', 'Solo', 'Instrument', 'Inserts', 'Sends']];
    for (const t of sheet.tracks) {
      if (t.type === 'Folder') { rows.push(['Tracks', '', t.name, 'Folder', t.folder, '', '', '', '', '', '', '', '', '', '']); continue; }
      rows.push(['Tracks', t.num, t.name, t.type, t.folder, t.format, t.input, t.output, t.volume, t.pan, t.mute ? 'Yes' : '', t.solo ? 'Yes' : '', t.instrument ? t.instrument.plugin + ' (' + t.instrument.format + ')' : '', pl([...(t.inserts || []), ...(t.post || [])]), sn(t.sends)]);
    }
    const ch = (sec, list) => { for (const c of list) rows.push([sec, '', c.name, '', '', c.format, c.input, c.output, c.volume, c.pan, c.mute ? 'Yes' : '', c.solo ? 'Yes' : '', '', pl([...c.inserts, ...c.post, ...c.mixfx]), sn(c.sends)]); };
    ch('Buses', sheet.buses); ch('FX Channels', sheet.fx); ch('Instrument outputs', sheet.synthBuses); ch('VCA', sheet.vcas); ch('Outputs', sheet.outputs);
    return rows.map(r => r.map(q).join(',')).join('\r\n');
  }

  return { buildSheet, toCSV, dbText, panText };
});
