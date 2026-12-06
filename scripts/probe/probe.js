// StudioProTools Probe
// Read-only test: finds out (1) whether a script can write binary files and (2) what tracks, instrument parts
// and notes expose, especially CC / pitch bend data. It never changes the song.
// Output (in the Studio Pro user content folder):
//   StudioProTools-probe-report.txt   what was found
//   StudioProTools-bytes-*.bin        byte-writing tests (expected content: bytes 0..255 in order)

var REPORT = 'StudioProTools-probe-report.txt';
var lines = [];
function log(s) { lines.push(String(s)); try { Host.Console.writeLine(String(s)); } catch (e) {} }

var SKIP = { constructor: 1, hasOwnProperty: 1, isPrototypeOf: 1, propertyIsEnumerable: 1, toLocaleString: 1, toString: 1, valueOf: 1,
  __defineGetter__: 1, __defineSetter__: 1, __lookupGetter__: 1, __lookupSetter__: 1, __proto__: 1 };

// All property / method names of an object, walking the prototype chain.
function members(o) {
  var out = [], seen = {}, p = o, depth = 0;
  while (p && depth < 6) {
    var names = [];
    try { names = Object.getOwnPropertyNames(p); } catch (e) {}
    for (var i = 0; i < names.length; i++) {
      var n = names[i]; if (seen[n] || SKIP[n]) continue; seen[n] = 1;
      var t; try { t = typeof o[n]; } catch (e) { t = 'error'; }
      out.push(n + ':' + t);
    }
    try { p = Object.getPrototypeOf(p); } catch (e) { p = null; }
    depth++;
  }
  try { for (var k in o) { if (!seen[k] && !SKIP[k]) { seen[k] = 1; var t2; try { t2 = typeof o[k]; } catch (e) { t2 = 'error'; } out.push(k + ':' + t2); } } } catch (e) {}
  return out;
}
// Short description of a value: primitive value, or the object's members.
function describe(v) {
  if (v === null) return 'null';
  var t = typeof v;
  if (t !== 'object' && t !== 'function') { var s = String(v); return t + ' = ' + (s.length > 120 ? s.substr(0, 120) + '…' : s); }
  if (t === 'function') return 'function';
  var m = members(v);
  return 'object {' + m.join(', ') + '}';
}
// Values of all non-function properties.
function values(o) {
  var m = members(o), out = [];
  for (var i = 0; i < m.length; i++) {
    var parts = m[i].split(':'); if (parts[1] === 'function') continue;
    var v; try { v = o[parts[0]]; } catch (e) { v = '(error)'; }
    var s = (v !== null && typeof v === 'object') ? '[object]' : String(v);
    out.push(parts[0] + '=' + (s.length > 60 ? s.substr(0, 60) + '…' : s));
  }
  return out.join(', ');
}

// Call zero-argument getters/creators whose names look relevant to controller data. Never calls anything that changes things.
var NOTE_PROPS = ['pitch', 'velocity', 'start', 'end', 'length', 'isMuted', 'selected', 'channel', 'noteId', 'releaseVelocity', 'tuning', 'type', 'mediaType', 'name', 'value', 'id'];
var ENV_PROPS = ['identity', 'title', 'name', 'id', 'count', 'length', 'numEnvelopes', 'numPoints', 'numEvents', 'size', 'isEmpty', 'controller', 'type', 'autoreset', 'start', 'value', 'end', 'time', 'position'];
// Read named properties directly (native accessors don't always show up when listing).
function named(o, props) {
  var out = [];
  for (var i = 0; i < props.length; i++) { var v; try { v = o[props[i]]; } catch (e) { continue; } if (v === undefined) continue;
    out.push(props[i] + '=' + ((v !== null && typeof v === 'object') ? '[object]' : String(v))); }
  return out.join(', ');
}
// Look inside an envelopes container: members, named props, and the usual ways of getting items out of it.
function dumpEnvelopes(envs, label) {
  if (!envs) { log(label + ': none'); return; }
  log(label + ' members: ' + members(envs).join(', '));
  log(label + ' named: ' + named(envs, ENV_PROPS));
  var got = [];
  var tryGet = function (how, fn) { try { var x = fn(); if (x !== undefined && x !== null) { got.push(x); log(label + '.' + how + ' -> ' + describe(x)); } } catch (e) { log(label + '.' + how + ' threw: ' + e); } };
  var m = members(envs).join(',');
  if (/createIterator/.test(m)) tryGet('createIterator()', function () { var it = envs.createIterator(); var a = []; iterate(it, 20, function (x) { a.push(x); }); got = got.concat(a); return a.length + ' items'; });
  for (var i = 0; i < 4; i++) {
    if (/getEnvelope:/.test(m)) tryGet('getEnvelope(' + i + ')', function () { return envs.getEnvelope(i); });
    if (/getAt:/.test(m)) tryGet('getAt(' + i + ')', function () { return envs.getAt(i); });
    if (/\bat:/.test(m)) tryGet('at(' + i + ')', function () { return envs.at(i); });
    if (/getItem:/.test(m)) tryGet('getItem(' + i + ')', function () { return envs.getItem(i); });
    try { if (envs[i] !== undefined) { got.push(envs[i]); log(label + '[' + i + '] -> ' + describe(envs[i])); } } catch (e) {}
  }
  try { for (var k in envs) log(label + ' for-in key: ' + k); } catch (e) {}
  // first envelope found: look at its points
  for (var g = 0; g < got.length; g++) {
    var env = got[g]; if (!env || typeof env !== 'object') continue;
    log(label + ' item: ' + named(env, ENV_PROPS) + ' | members: ' + members(env).join(', '));
    var em = members(env).join(',');
    var pts = [];
    try { if (/createIterator/.test(em)) iterate(env.createIterator(), 8, function (pt) { pts.push(pt); }); } catch (e) { log('  points iterator threw: ' + e); }
    for (var q = 0; q < 5 && pts.length < 5; q++) { try { if (/getPoint:/.test(em)) pts.push(env.getPoint(q)); } catch (e) {} }
    for (var r = 0; r < pts.length; r++) if (pts[r]) log('  point ' + r + ': ' + named(pts[r], ENV_PROPS) + ' | members: ' + members(pts[r]).join(', '));
    probeCalls(env, label + ' item');
    if (g >= 2) break;
  }
}

var INTERESTING = /envelope|control|automation|curve|sequence|event|controller|midi|note|cc|part|clip|range|tempo|value|point|lane|expression|bend|pressure|iterator/i;
var DANGEROUS = /remove|delete|set|insert|add|clear|move|split|merge|apply|perform|quantize|transpose|select|edit|create(Track|Event|Part|Region)|write|save|close|undo|redo/i;
function probeCalls(o, label) {
  var m = members(o);
  for (var i = 0; i < m.length; i++) {
    var parts = m[i].split(':'); var n = parts[0];
    if (parts[1] !== 'function' || !INTERESTING.test(n) || DANGEROUS.test(n)) continue;
    if (!/^(get|create|find|count|num|has|is)/.test(n)) continue;
    try { var r = o[n](); log('    ' + label + '.' + n + '() -> ' + describe(r)); }
    catch (e) { log('    ' + label + '.' + n + '() threw: ' + e); }
  }
}
function iterate(it, max, fn) {
  var n = 0;
  try {
    if (it && typeof it.first === 'function') { try { it.first(); } catch (e) {} }
    while (it && !it.done() && n < max) { var x = it.next(); if (x) fn(x, n); n++; }
  } catch (e) { log('    iteration error: ' + e); }
  return n;
}

// ---------------------------------------------------------------- 1. byte writing
function testBytes() {
  log('== 1. Writing bytes ==');
  log('typeof Uint8Array=' + typeof Uint8Array + ', ArrayBuffer=' + typeof ArrayBuffer + ', TextEncoder=' + typeof TextEncoder);
  log('Host.IO members: ' + members(Host.IO).join(', '));
  var all = ''; for (var b = 0; b < 256; b++) all += String.fromCharCode(b);

  // a) the documented text writer
  try {
    var f = Host.IO.createTextFile(Host.Url('local://$USERCONTENT/StudioProTools-bytes-writeline.bin'));
    if (f) {
      log('text file object members: ' + members(f).join(', '));
      f.writeLine(all); f.close();
      log('a) createTextFile + writeLine: written');
      // read it back inside Studio Pro (shows whether the text layer changes the characters)
      try {
        var rf = Host.IO.openTextFile(Host.Url('local://$USERCONTENT/StudioProTools-bytes-writeline.bin'));
        if (rf) {
          var back = ''; var guard = 0;
          while (!rf.endOfStream && guard++ < 100) back += (back ? '\n' : '') + rf.readLine();
          rf.close();
          var diffs = 0, first = -1;
          for (var q = 0; q < 256; q++) if (back.charCodeAt(q) !== q) { diffs++; if (first < 0) first = q; }
          log('a) read back ' + back.length + ' chars; ' + diffs + ' differ from 0..255' + (first >= 0 ? ' (first at ' + first + ')' : ''));
        }
      } catch (e) { log('a) openTextFile read-back threw: ' + e); }
      // b) writeString with different argument types, each in its own file
      var hi = ''; for (var h = 128; h < 256; h++) hi += String.fromCharCode(h);
      var u = new Uint8Array(256); for (var j = 0; j < 256; j++) u[j] = j;
      var tests = [['string-all', all], ['string-high', hi], ['string-ascii', 'MThd'], ['uint8array', u], ['arraybuffer', u.buffer]];
      for (var ti = 0; ti < tests.length; ti++) {
        try {
          var g = Host.IO.createTextFile(Host.Url('local://$USERCONTENT/StudioProTools-bytes-writeString-' + tests[ti][0] + '.bin'));
          var r = g.writeString(tests[ti][1]); g.close();
          log('b) writeString(' + tests[ti][0] + ') returned ' + describe(r));
        } catch (e) { log('b) writeString(' + tests[ti][0] + ') threw: ' + e); }
      }
    } else log('a) createTextFile returned nothing');
  } catch (e) { log('a) createTextFile threw: ' + e); }

  // c) a few guessed binary-capable classes (creating an instance has no side effects; failures are expected)
  var guesses = ['Host:MemoryStream', 'Host:BinaryStream', 'Host:FileStream', 'CCL:MemoryStream', 'CCL:BinaryStream', 'Host:ByteArray'];
  for (var gi = 0; gi < guesses.length; gi++) {
    try { var inst = Host.Classes.createInstance(guesses[gi]); log('c) createInstance("' + guesses[gi] + '") -> ' + describe(inst)); }
    catch (e) { log('c) createInstance("' + guesses[gi] + '") threw: ' + e); }
  }
  // d) other file-creating functions on Host.IO, if any
  var io = members(Host.IO);
  for (var k = 0; k < io.length; k++) {
    var name = io[k].split(':')[0];
    if (io[k].split(':')[1] !== 'function' || name === 'createTextFile' || !/create|open/i.test(name) || name === 'openTextFile' || /package|xml|folder|directory/i.test(name)) continue;
    try {
      var obj = Host.IO[name](Host.Url('local://$USERCONTENT/StudioProTools-bytes-' + name + '.bin'));
      log('d) Host.IO.' + name + '(url) -> ' + describe(obj));
    } catch (e) { log('d) Host.IO.' + name + '(url) threw: ' + e); }
  }
}

// ---------------------------------------------------------------- 2. song data
function testHost() {
  log(''); log('== 0. Host ==');
  log('Host members: ' + members(Host).join(', '));
  try { log('version: ' + Host.Objects.getObjectByUrl('://studioapp/Application').findParameter('appNameAndVersion').string); } catch (e) {}
  try { log('active document: ' + describe(Host.Objects.getObjectByUrl('object://hostapp/DocumentManager/ActiveDocument'))); } catch (e) { log('active document threw: ' + e); }
}
function testSong(context) {
  log(''); log('== 2. Tracks, parts, notes ==');
  var tl = null;
  try { tl = context.mainTrackList; } catch (e) {}
  if (!tl) try { tl = Host.Objects.getObjectByUrl('object://hostapp/DocumentManager/ActiveDocument/TrackList').mainTrackList; log('(track list from object URL)'); } catch (e) {}
  if (!tl) { log('context.mainTrackList is missing'); return; }
  log('track list members: ' + members(tl).join(', '));
  var count = tl.numTracks; log('numTracks = ' + count);
  var dumpedTrack = false, dumpedPart = false, dumpedNote = false;
  for (var t = 0; t < count && t < 40; t++) {
    var tr; try { tr = tl.getTrack(t); } catch (e) { log('getTrack(' + t + ') threw: ' + e); continue; }
    if (!tr) continue;
    log(''); log('Track ' + t + ': ' + values(tr));
    if (tr.mediaType !== 'Music') continue;
    if (!dumpedTrack) { dumpedTrack = true; log('  track members: ' + members(tr).join(', ')); probeCalls(tr, '  track');
      try { dumpEnvelopes(tr.envelopes, '  track.envelopes'); } catch (e) { log('  track.envelopes threw: ' + e); }
      try { if (tr.channel) log('  channel: ' + describe(tr.channel)); } catch (e) {} }
    var it = null; try { it = tr.createIterator(); } catch (e) { log('  createIterator threw: ' + e); }
    var nParts = iterate(it, 50, function (part, i) {
      log('  part ' + i + ': ' + values(part));
      if (dumpedPart) return;
      try { var chk = part.createSequenceIterator(); if (!chk || chk.done()) return; } catch (e) {}
      dumpedPart = true;
      log('    part members: ' + members(part).join(', '));
      probeCalls(part, 'part');
      try { dumpEnvelopes(part.envelopes, '    part.envelopes'); } catch (e) { log('    part.envelopes threw: ' + e); }
      var seq = null; try { seq = part.createSequenceIterator ? part.createSequenceIterator() : null; } catch (e) { log('    createSequenceIterator threw: ' + e); }
      if (seq) {
        log('    sequence iterator members: ' + members(seq).join(', '));
        iterate(seq, 40, function (ev, k) {
          if (k < 5) log('    item ' + k + ': ' + values(ev) + ' | ' + named(ev, NOTE_PROPS));
          if (!dumpedNote) { dumpedNote = true; log('      item members: ' + members(ev).join(', ')); probeCalls(ev, '      item'); }
        });
      }
    });
    log('  parts found: ' + nParts);
  }
}

function ProbeTask() {
  this.interfaces = [Host.Interfaces.IEditTask];
  this.prepareEdit = function (context) { return Host.Results.kResultOk; };
  this.performEdit = function (context) {
    log('StudioProTools probe, ' + new Date());
    try { testHost(); } catch (e) { log('host test failed: ' + e); }
    try { testBytes(); } catch (e) { log('byte test failed: ' + e); }
    try { testSong(context); } catch (e) { log('song test failed: ' + e); }
    var where = '';
    try {
      var url = Host.Url('local://$USERCONTENT/' + REPORT);
      var f = Host.IO.createTextFile(url);
      for (var i = 0; i < lines.length; i++) f.writeLine(lines[i]);
      f.close();
      try { where = url.url || String(url); } catch (e) {}
    } catch (e) { where = 'could not write report: ' + e; }
    try { Host.GUI.alert('Probe finished. Please send these files from your Studio Pro user folder:\n' + REPORT + '\nStudioProTools-bytes-*.bin\n\n' + where); } catch (e) {}
    return Host.Results.kResultOk;
  };
}
function createInstance() { return new ProbeTask(); }
