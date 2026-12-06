/*!
 * CC Remapper logic. Depends on lib/songfile.js (window.SongFile in the browser, require() in Node).
 */
(function (root, factory) {
  const SF = typeof module !== 'undefined' && module.exports ? require('../lib/songfile.js') : root.SongFile;
  const api = factory(SF);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CCRemap = api;
})(typeof self !== 'undefined' ? self : this, function (SF) {
  'use strict';
  const { getKey, strNode, numVal, envelopesOf, ccOf, eventsOf, ccName, ubEncode, buildSong } = SF;

  /** Per track (by index): Map<cc, {events, parts}> */
  function summarize(song) {
    const rows = song.tracks.map(() => new Map());
    for (const p of song.parts.values()) {
      const envs = envelopesOf(p.doc); if (!envs) continue;
      for (const env of envs.items) {
        const cc = ccOf(env); if (cc === null) continue;
        for (const ti of p.tracks) { const r = rows[ti].get(cc) || { events: 0, parts: 0 }; r.events += eventsOf(env).length; r.parts++; rows[ti].set(cc, r); }
      }
    }
    return rows;
  }

  /** rules: [{scope:'all'|trackIndex, from, to}]. Track rules override all-tracks rules. */
  function mappingFor(rules, trackSet) {
    const map = new Map();
    for (const r of rules) if (r.scope === 'all') map.set(r.from, r.to);
    for (const r of rules) if (r.scope !== 'all' && trackSet.has(r.scope)) map.set(r.from, r.to);
    return map;
  }

  /** Remap one part in place. Rules apply simultaneously (swaps work); lanes that collide are merged by start time. */
  function remapDoc(doc, map) {
    const envs = envelopesOf(doc); if (!envs) return { changed: false, moved: 0, merged: 0 };
    let changed = false, moved = 0, merged = 0;
    const out = [], byCC = new Map();
    const items = envs.items.map(env => { const cc = ccOf(env); const to = cc !== null && map.has(cc) ? map.get(cc) : cc; return { env, cc, to }; });
    for (const it of items) if (it.cc !== null && it.to === it.cc) byCC.set(it.cc, it.env);
    for (const it of items) {
      if (it.cc === null) { out.push(it.env); continue; }
      if (it.to !== it.cc) {
        changed = true; moved += eventsOf(it.env).length;
        const idItem = getKey(it.env, 'identity'); idItem.v = strNode('Control/' + it.to, idItem.v);
        const tItem = getKey(it.env, 'title'); if (tItem) tItem.v = strNode(ccName(it.to), tItem.v);
      }
      const owner = byCC.get(it.to);
      if (owner && owner !== it.env) {
        const evs = getKey(owner, 'events'), add = eventsOf(it.env);
        if (add.length) {
          merged += add.length;
          const all = [...evs.v.items, ...add].map((e, i) => ({ e, i, s: numVal((getKey(e, 'start') || {}).v) }));
          all.sort((a, b) => a.s - b.s || a.i - b.i);
          evs.v.items = all.map(x => x.e);
        }
        changed = true; continue;
      }
      byCC.set(it.to, it.env);
      out.push(it.env);
    }
    envs.items = out;
    return { changed, moved, merged };
  }

  /** Apply rules to a loaded song. Returns { blob, files, moved, merged }. The loaded song is not modified. */
  async function applyRemap(song, rules) {
    const repl = new Map(); let files = 0, moved = 0, merged = 0;
    for (const [name, p] of song.parts) {
      const map = mappingFor(rules, p.tracks.size ? p.tracks : new Set(['__none']));
      if (!map.size) continue;
      const doc = structuredClone(p.doc);
      const r = remapDoc(doc, map);
      if (!r.changed) continue;
      files++; moved += r.moved; merged += r.merged;
      repl.set(name, ubEncode(doc));
    }
    return { blob: await buildSong(song.entries, repl), files, moved, merged };
  }

  return { summarize, mappingFor, remapDoc, applyRemap };
});
