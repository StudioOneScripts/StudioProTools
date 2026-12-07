/*!
 * songfile.js - read and write Studio One / Studio Pro .song files in the browser (or Node 18+).
 * Shared by every tool in StudioProTools. No dependencies.
 *
 * Format notes (see docs/song-format.md for details):
 *  - A .song is a ZIP archive.
 *  - Song/song.xml lists tracks; instrument tracks are <MediaTrack mediaType="Music"> holding <MusicPart clipID=...>.
 *  - Song/mediapool.xml maps each clipID (MusicClip mediaID) to Performances/<Track>/<Track>(n).musicx.
 *  - A .musicx part is UBJSON: { timeFormat, events:[notes], envelopes:[{ identity:"Control/N", title, events:[{start,value}] }] }.
 *    start is in beats (omitted when 0); value is normalised 0..1 (x127 for MIDI).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SongFile = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- MIDI CC names ----------
  const CC_NAMES = {0:'Bank Select',1:'Modulation',2:'Breath Control',4:'Foot Controller',5:'Portamento Time',
    6:'Data Entry',7:'Channel Volume',8:'Balance',10:'Pan',11:'Expression',12:'Effect Control 1',13:'Effect Control 2',
    16:'General Purpose 1',17:'General Purpose 2',18:'General Purpose 3',19:'General Purpose 4',64:'Sustain Pedal',
    65:'Portamento',66:'Sostenuto',67:'Soft Pedal',68:'Legato Footswitch',69:'Hold 2',70:'Sound Variation',
    71:'Resonance',72:'Release Time',73:'Attack Time',74:'Cutoff',75:'Decay Time',76:'Vibrato Rate',77:'Vibrato Depth',
    78:'Vibrato Delay',84:'Portamento Control',91:'Reverb Send',92:'Tremolo Depth',93:'Chorus Send',94:'Detune',
    95:'Phaser Depth',96:'Data Increment',97:'Data Decrement',98:'NRPN LSB',99:'NRPN MSB',100:'RPN LSB',101:'RPN MSB'};
  const ccName = n => CC_NAMES[n] || ('Controller ' + n);

  // ---------- CRC32 + raw deflate ----------
  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  async function streamThrough(u8, ts) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(ts)).arrayBuffer()); }
  const inflateRaw = u8 => streamThrough(u8, new DecompressionStream('deflate-raw'));
  const deflateRaw = u8 => streamThrough(u8, new CompressionStream('deflate-raw'));

  // ---------- ZIP read ----------
  function readZip(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('This is not a valid .song file (no ZIP directory found).');
    const count = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
    if (count === 0xFFFF || cdOff === 0xFFFFFFFF) throw new Error('This song uses ZIP64, which is not supported yet.');
    const entries = []; let p = cdOff;
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Damaged song file (bad directory entry).');
      const e = {
        verMade: dv.getUint16(p + 4, true), verNeed: dv.getUint16(p + 6, true), flags: dv.getUint16(p + 8, true),
        method: dv.getUint16(p + 10, true), time: dv.getUint16(p + 12, true), date: dv.getUint16(p + 14, true),
        crc: dv.getUint32(p + 16, true), csize: dv.getUint32(p + 20, true), usize: dv.getUint32(p + 24, true),
        intAttr: dv.getUint16(p + 36, true), extAttr: dv.getUint32(p + 38, true), localOff: dv.getUint32(p + 42, true)
      };
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      e.nameBytes = u8.slice(p + 46, p + 46 + nl);
      e.name = new TextDecoder().decode(e.nameBytes);
      p += 46 + nl + xl + cl;
      const lo = e.localOff;
      if (dv.getUint32(lo, true) !== 0x04034b50) throw new Error('Damaged song file (bad local header).');
      const dataStart = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      e.raw = u8.subarray(dataStart, dataStart + e.csize);
      entries.push(e);
    }
    return entries;
  }
  async function entryData(e) {
    if (e.method === 0) return e.raw;
    if (e.method === 8) return inflateRaw(e.raw);
    throw new Error('Unsupported compression in ' + e.name);
  }

  // ---------- ZIP write (entries not replaced are copied byte-for-byte) ----------
  function writeZip(entries) {
    const parts = [], cds = []; let off = 0;
    for (const e of entries) {
      const flags = e.flags & ~0x0008;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, e.verNeed, true); lh.setUint16(6, flags, true);
      lh.setUint16(8, e.method, true); lh.setUint16(10, e.time, true); lh.setUint16(12, e.date, true);
      lh.setUint32(14, e.crc, true); lh.setUint32(18, e.raw.length, true); lh.setUint32(22, e.usize, true);
      lh.setUint16(26, e.nameBytes.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), e.nameBytes, e.raw);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, e.verMade, true); ch.setUint16(6, e.verNeed, true);
      ch.setUint16(8, flags, true); ch.setUint16(10, e.method, true); ch.setUint16(12, e.time, true);
      ch.setUint16(14, e.date, true); ch.setUint32(16, e.crc, true); ch.setUint32(20, e.raw.length, true);
      ch.setUint32(24, e.usize, true); ch.setUint16(28, e.nameBytes.length, true);
      ch.setUint16(36, e.intAttr, true); ch.setUint32(38, e.extAttr, true); ch.setUint32(42, off, true);
      cds.push(new Uint8Array(ch.buffer), e.nameBytes);
      off += 30 + e.nameBytes.length + e.raw.length;
    }
    const cdSize = cds.reduce((s, a) => s + a.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...cds, new Uint8Array(end.buffer)], { type: 'application/zip' });
  }

  /** Build a new .song from the original entries, replacing the named files' contents. replacements: Map<name, Uint8Array> */
  async function buildSong(entries, replacements) {
    const out = [];
    for (const e of entries) {
      const data = replacements.get(e.name);
      if (!data) { out.push(e); continue; }
      out.push({ ...e, method: 8, verNeed: Math.max(e.verNeed, 20), flags: e.flags & ~0x0008, crc: crc32(data), usize: data.length, raw: await deflateRaw(data) });
    }
    return writeZip(out);
  }

  // ---------- UBJSON (type-preserving: untouched data re-encodes byte-identical) ----------
  const NUM = { i: [1, 'Int8'], U: [1, 'Uint8'], I: [2, 'Int16'], l: [4, 'Int32'], L: [8, 'BigInt64'], d: [4, 'Float32'], D: [8, 'Float64'] };
  function ubDecode(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), td = new TextDecoder(); let p = 0;
    const marker = () => { let m; do { m = String.fromCharCode(u8[p++]); } while (m === 'N'); return m; };
    const val = t => {
      if (t in NUM) { const [n, f] = NUM[t]; const v = dv['get' + f](p, false); p += n; return { t, v }; }
      switch (t) {
        case 'Z': case 'T': case 'F': return { t };
        case 'C': return { t, v: u8[p++] };
        case 'S': case 'H': { const len = val(marker()); const n = Number(len.v); const v = td.decode(u8.subarray(p, p + n)); p += n; return { t, len, v }; }
        case '[': case '{': {
          const obj = t === '{', node = { t, items: [], opt: null };
          let type = null, count = null;
          if (u8[p] === 36) { p++; type = String.fromCharCode(u8[p++]); }
          if (u8[p] === 35) { p++; count = val(marker()); }
          if (type || count) node.opt = { type, count };
          const readKey = () => { const len = val(marker()); const n = Number(len.v); const k = td.decode(u8.subarray(p, p + n)); p += n; return { len, k }; };
          if (count) {
            for (let i = 0; i < Number(count.v); i++) { const key = obj ? readKey() : null; const v = val(type || marker()); node.items.push(obj ? { key, v } : v); }
          } else {
            while (true) {
              if (u8[p] === (obj ? 125 : 93)) { p++; break; }
              if (u8[p] === 78) { p++; continue; }
              const key = obj ? readKey() : null; const v = val(marker()); node.items.push(obj ? { key, v } : v);
            }
          }
          return node;
        }
      }
      throw new Error('Unknown UBJSON marker "' + t + '" at byte ' + (p - 1));
    };
    return val(marker());
  }
  function ubEncode(root) {
    const out = [], te = new TextEncoder();
    const push = (...b) => out.push(Uint8Array.from(b));
    const ch = c => c.charCodeAt(0);
    const enc = (node, typed) => {
      const t = node.t; if (!typed) push(ch(t));
      if (t in NUM) { const [n, f] = NUM[t]; const dv = new DataView(new ArrayBuffer(n)); dv['set' + f](0, node.v, false); out.push(new Uint8Array(dv.buffer)); return; }
      switch (t) {
        case 'Z': case 'T': case 'F': return;
        case 'C': push(node.v); return;
        case 'S': case 'H': enc(node.len, false); out.push(te.encode(node.v)); return;
        case '[': case '{': {
          const obj = t === '{', o = node.opt;
          if (o && o.type) push(36, ch(o.type));
          if (o && o.count) { push(35); enc(o.count, false); }
          for (const it of node.items) {
            if (obj) { enc(it.key.len, false); out.push(te.encode(it.key.k)); enc(it.v, !!(o && o.type)); }
            else enc(it, !!(o && o.type));
          }
          if (!(o && o.count)) push(obj ? 125 : 93);
          return;
        }
      }
      throw new Error('Cannot encode ' + t);
    };
    enc(root, false);
    const r = new Uint8Array(out.reduce((s, a) => s + a.length, 0)); let p = 0;
    for (const a of out) { r.set(a, p); p += a.length; }
    return r;
  }
  const intNode = n => n <= 127 ? { t: 'i', v: n } : n <= 255 ? { t: 'U', v: n } : n <= 32767 ? { t: 'I', v: n } : { t: 'l', v: n };
  /** New UBJSON string node; keeps the old node's length type when the new length fits it. */
  function strNode(s, old) {
    const n = new TextEncoder().encode(s).length;
    let len = intNode(n);
    if (old && old.len) { const lim = { i: 127, U: 255, I: 32767, l: 2147483647 }[old.len.t]; if (lim && n <= lim) len = { t: old.len.t, v: n }; }
    return { t: 'S', len, v: s };
  }
  const getKey = (obj, k) => obj && obj.t === '{' ? obj.items.find(it => it.key.k === k) : undefined;
  const setKey = (obj, k, v) => { const it = getKey(obj, k); if (it) it.v = v; else obj.items.push({ key: { len: intNode(k.length), k }, v }); };
  const numVal = n => n ? Number(n.v) : 0;

  // Studio Pro keeps Scratch Pads on the same timeline, far beyond the song (seen starting at beat 2,400,000,
  // each with its own copy of the tempo and time signature). Anything at or after this beat is scratch-pad material.
  const SCRATCH_PAD_BEAT = 1000000;

  // ---------- XML helpers (regex: Studio XML uses undeclared x: prefixes that break DOMParser) ----------
  const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
  const attr = (tag, name) => { const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"')); return m ? unesc(m[1]) : null; };

  /** Instrument tracks in song.xml order: [{name, id, type, clipIds[]}]. Nested tracks (layers) fold into their top-level track. */
  function parseTracks(songXml) {
    const tracks = [], stack = [];
    const re = /<(\/?)(MediaTrack|MusicPart)\b([^>]*?)(\/?)>/g; let m;
    while ((m = re.exec(songXml))) {
      const [, close, tag, attrs, self] = m;
      if (tag === 'MediaTrack') {
        if (close) { stack.pop(); continue; }
        const t = { name: attr(attrs, 'name') || 'Untitled', type: attr(attrs, 'mediaType'), id: attr(attrs, 'trackID') || ('t' + tracks.length), mute: attr(attrs, 'mute') === '1', clipIds: [], parts: [] };
        if (!stack.length) tracks.push(t);
        if (!self) stack.push(stack.length ? stack[0] : t);
      } else if (!close && stack.length) {
        const id = attr(attrs, 'clipID'); if (!id) continue;
        const n = k => { const v = attr(attrs, k); return v === null ? null : Number(v); };
        stack[0].clipIds.push(id);
        // Placement of the part on the timeline (beats). length null = not set; offset = trimmed start inside the clip.
        stack[0].parts.push({ clipId: id, name: attr(attrs, 'name') || '', start: n('start') || 0, length: n('length'), offset: n('offset') || 0,
          mute: attr(attrs, 'mute') === '1', transpose: n('transpose') || 0, velocity: n('velocity') || 0,
          scratchPad: (n('start') || 0) >= SCRATCH_PAD_BEAT });
      }
    }
    return tracks.filter(t => t.type === 'Music');
  }
  /** clipID -> archive path of its .musicx */
  function parseMediaPool(xml) {
    const map = {}; const re = /<MusicClip\b([^>]*?)(?:\/>|>([\s\S]*?)<\/MusicClip>)/g; let m;
    while ((m = re.exec(xml))) {
      const id = attr(m[1], 'mediaID'); const um = (m[2] || '').match(/url="media:\/\/\/([^"]+)"/);
      if (id && um) { let path = unesc(um[1]); try { path = decodeURIComponent(path); } catch (e) {} map[id] = path; }
    }
    return map;
  }

  /**
   * Load a .song. Returns { entries, tracks, parts, pool, orphanCount, generator }.
 * tracks: instrument tracks [{ name, id, clipIds, parts: [{ clipId, start, length, offset, mute, transpose, velocity }] }]
 * pool: clipID -> archive path
   * parts: Map<archivePath, { entry, doc (UBJSON tree), tracks: Set<trackIndex> }>
   */
  async function loadSong(buf) {
    const entries = readZip(buf);
    const byName = new Map(entries.map(e => [e.name, e]));
    const text = async n => { const e = byName.get(n); return e ? new TextDecoder().decode(await entryData(e)).replace(/^﻿/, '') : ''; };
    const songXml = await text('Song/song.xml');
    if (!songXml) throw new Error('No Song/song.xml inside. Is this a Studio One / Studio Pro .song file?');
    const meta = await text('metainfo.xml');
    const generator = (meta.match(/id="Document:Generator" value="([^"]*)"/) || [])[1] || '';
    const tracks = parseTracks(songXml);
    const pool = parseMediaPool(await text('Song/mediapool.xml'));
    const parts = new Map();
    for (const e of entries) {
      if (!/\.musicx$/i.test(e.name)) continue;
      let doc; try { doc = ubDecode(await entryData(e)); } catch (err) { continue; }
      parts.set(e.name, { entry: e, doc, tracks: new Set() });
    }
    tracks.forEach((t, i) => { for (const id of t.clipIds) { const p = parts.get(pool[id]); if (p) p.tracks.add(i); } });
    const orphanCount = [...parts.values()].filter(p => !p.tracks.size).length;
    return { entries, tracks, parts, pool, orphanCount, generator };
  }

  // ---------- Small tolerant XML parser ----------
  // Studio XML uses undeclared prefixes (x:id), so DOMParser rejects it. This handles elements, attributes,
  // self-closing tags, comments and declarations; text content is ignored (Studio files keep data in attributes).
  // Node: { tag, a: {attr: value}, c: [children] }
  function parseXml(text) {
    const root = { tag: '#root', a: {}, c: [] }, stack = [root];
    const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^>]*>|<(\/?)([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
    const attrRe = /([^\s=]+)\s*=\s*"([^"]*)"/g;
    let m;
    while ((m = re.exec(text))) {
      if (!m[2]) continue;
      if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
      const node = { tag: m[2], a: {}, c: [] }; let am;
      attrRe.lastIndex = 0;
      while ((am = attrRe.exec(m[3]))) node.a[am[1]] = unesc(am[2]);
      stack[stack.length - 1].c.push(node);
      if (!m[4]) stack.push(node);
    }
    return root;
  }
  /** Depth-first search. test: tag name string or (node) => boolean. */
  function findAll(node, test, out = []) {
    const ok = typeof test === 'string' ? n => n.tag === test : test;
    for (const ch of node.c) { if (ok(ch)) out.push(ch); findAll(ch, ok, out); }
    return out;
  }
  const find = (node, test) => findAll(node, test)[0] || null;
  /** Direct child by x:id (Studio's way of naming a child element). */
  const child = (node, xid) => (node && node.c.find(ch => ch.a['x:id'] === xid)) || null;
  /** Read a file in the archive as text (BOM stripped); '' if missing. */
  async function readText(entries, name) {
    const e = entries.find(x => x.name === name);
    return e ? new TextDecoder().decode(await entryData(e)).replace(/^﻿/, '') : '';
  }

  // ---------- .musicx accessors ----------
  const envelopesOf = doc => { const e = getKey(doc, 'envelopes'); return e && e.v.t === '[' ? e.v : null; };
  const ccOf = env => { const id = getKey(env, 'identity'); const m = id && /^Control\/(\d+)$/.exec(id.v.v); return m ? +m[1] : null; };
  const eventsOf = env => { const e = getKey(env, 'events'); return e && e.v.t === '[' ? e.v.items : []; };

  // ---------- Saving a file from a page ----------
  // Inside a Claude artifact, downloads go through the `downloads` capability, which only allows certain
  // extensions (.zip, not .song). On a normal website a plain link download is used.
  const inClaude = typeof window !== 'undefined' && !!(window.claude && typeof window.claude.use === 'function');
  let dlPromise = null;
  /**
   * Save a Blob. Resolves to the filename saved, or throws an Error with .code ('declined', 'unavailable', ...).
   * linkHost (optional element): on a normal website a "click here to save" link is also put there, because some
   * browsers and embedded viewers block a download the page starts by itself but allow one the user clicks.
   */
  let lastUrl = null;
  async function saveFile(blob, filename, linkHost) {
    if (inClaude) {
      dlPromise = dlPromise || window.claude.use('downloads').catch(() => null);
      const dl = await dlPromise;
      if (!dl) { const e = new Error('Downloads are not available in this view.'); e.code = 'unavailable'; throw e; }
      const name = /\.(zip|json|csv|txt)$/i.test(filename) ? filename : filename + '.zip';
      try { await dl.save({ filename: name, data: blob }); } catch (err) { const e = new Error(err && err.message || 'Download failed'); e.code = err && err.code; throw e; }
      return name;
    }
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = lastUrl; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    if (linkHost) {
      linkHost.textContent = '';
      const link = document.createElement('a');
      link.href = lastUrl; link.download = filename; link.className = 'savelink';
      link.textContent = 'Download didn\u2019t start? Click here to save ' + filename;
      linkHost.append(link);
    }
    return filename;
  }

  return { SCRATCH_PAD_BEAT, CC_NAMES, ccName, crc32, inflateRaw, deflateRaw, readZip, entryData, writeZip, buildSong,
    ubDecode, ubEncode, intNode, strNode, getKey, setKey, numVal, parseTracks, parseMediaPool, loadSong,
    parseXml, findAll, find, child, readText, attr, unesc,
    envelopesOf, ccOf, eventsOf, inClaude, saveFile };
});
