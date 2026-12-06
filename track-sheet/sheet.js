/*!
 * Track Sheet: CSV export. Session reading lives in lib/session.js.
 */
(function (root, factory) {
  const SS = typeof module !== 'undefined' && module.exports ? require('../lib/session.js') : root.SongSession;
  const api = factory(SS);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TrackSheet = api;
})(typeof self !== 'undefined' ? self : this, function (SS) {
  'use strict';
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

  return { buildSheet: SS.buildSheet, toCSV, dbText: SS.dbText, panText: SS.panText };
});
