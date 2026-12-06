# Studio Pro scripting notes

Working knowledge for Studio Pro script packages. Sources: the community reference
(https://csources.github.io/Studio-Pro-Scripting-API-Reference/) and the maintainer's own tested function library.
The API is undocumented by Fender/PreSonus: verify anything new in Studio Pro.

## Language
Modern JavaScript works: `let`/`const`, arrow functions, `for…of`, `String.prototype.padStart`.

## Output and dialogs
- `Host.Console.writeLine(text)`: live console output.
- `Host.GUI.alert(text)`, `Host.GUI.ask(text)` (returns 1 for "no"/cancel in the maintainer's usage).

## Files
- Write text: `Host.IO.createTextFile(Host.Url("local://$USERCONTENT/…"))` → `writeLine(s)`, `close()`.
- Read text: `Host.IO.openTextFile(url)` → `readLine()`, `endOfStream`, `close()`.
- `$USERCONTENT` = the Studio Pro user folder (e.g. Documents/Studio Pro). The maintainer keeps script data in
  `$USERCONTENT/Script Support/<folder>/`.
- Binary writing: not possible (see findings below).

## Objects
- Track list without an edit context: `Host.Objects.getObjectByUrl("object://hostapp/DocumentManager/ActiveDocument/TrackList").mainTrackList`
  → `numTracks`, `getTrack(i)`, `numSelectedTracks`, `getSelectedTrack(i)`.
- Track: `name`, `mediaType` ("Audio"/"Music"), `channel` (`mute`, `canDisable`, `disabled`), `isEmpty()`, `createIterator()`.
- Mixer: `Host.Objects.getObjectByUrl("object://hostapp/Studio/ActiveEnvironment/MixerConsole")`
  → `getChannelList(1)` (channels; `numChannels`, `getChannel(i)`, `numSelectedChannels`, `getSelectedChannel(i)`),
  `getChannelList(3).getChannel(0)` (main bus).
  Channel: `volume` (linear, 1 = 0 dB), `pan` (0–1), `label`, `channelType` (e.g. "MusicTrack"),
  `findParameter(name)` (`.value`, `.string`, `.setValue(v, true)`), `find(child)` (e.g. "InputFX", "NotepadItem").
- Transport: `getObjectByUrl("://hostapp/DocumentManager/ActiveDocument/Environment/TransportPanel")`.
- App version: `getObjectByUrl("://studioapp/Application").findParameter("appNameAndVersion").string`.
- Global FX bypass: `getObjectByUrl("object://studioapp/Studio/ActiveEnvironment/FXMaster").findParameter("bypassAll")`.

## Commands and edit functions
- `Host.GUI.Commands.interpretCommand(category, name, clearSelection, Host.Attributes([key, value, …]))`,
  e.g. `("File", "Save New Version", false, Host.Attributes(["Description", name, "Incremental", "0"]))`,
  `("Song", "Export Stems")`.
- Inside an edit task, `context.functions`: `renameEvent(track, name)`, `colorizeEvent(track, color)`, `removeTrack(track)`.
  Colours are ABGR (`0xff000000 | b<<16 | g<<8 | r`).
- Windows: `Host.Objects.WindowManager.openWindow(name)` / `closeWindow(name)` (names include Console, Editor, Inspector,
  MidiMonitor, TempoEditor, SignatureEditor, TrackList, …).

## Findings from the probe (Studio Pro 8.2.0, Windows)
- `Host` has: Interfaces, Results, Classes, Objects, Services, Console, Signals, Locales, SystemInfo, IO, FileTypes,
  Security, GUI, Graphics, Engine, Settings, retain, release, UID, Url, Attributes, DateTime, getPlatform, sleep.
- `Host.IO`: File, findFiles, openTextFile, createTextFile, loadJsonFile, XmlTree, toBase64, fromBase64,
  openPackage, createPackage, getDevelopmentFileLocation.
- Text file objects: `endOfStream`, `readLine`, `writeLine`, `writeString` (undocumented, returns 1).
  **Scripts cannot write binary files** (tested with a read-only probe script, Dec 2026):
  - Strings are written as **UTF-8**: characters 128–255 become two bytes each (e.g. U+0080 → `C2 80`).
  - A character 0 ends the string: nothing after it is written (`writeString` of 0–255 produced an empty file,
    `writeLine` of it produced just CRLF).
  - `Uint8Array` and `ArrayBuffer` are accepted but write nothing (0-byte files).
  - `Host.Classes.createInstance` of guessed stream classes returns null.
  So binary formats such as MIDI can't be produced directly; write text (e.g. JSON) and convert elsewhere.
- `Uint8Array` and `ArrayBuffer` exist; `TextEncoder` does not.
- Track: channel, mediaType ("Music"/"Audio"), mediaType2 ("Pattern" for instrument tracks), number, trackIndex,
  parentFolderID, trackID, isGlobalTrack, layers, name, start, length, offset, isMuted, color, **envelopes**,
  timeContext, isEmpty(), getLayer(), getLayerIndex().
- Instrument track channel: transpose, velocity, mute, solo, label, channelType, input, recordUnit, hasInstrumentOutput,
  getDestinationChannel(), openEditor(), findParameter().
- Track list (context.mainTrackList) iterates tracks; `track.createIterator()` yields its parts.
- Instrument part: name, start, length, offset, isMuted, **envelopes**, createSequenceIterator(), createIterator() (null),
  asEventList(), getTrack(), getRoot(), getSoundVariationForNote(), getLyricsForNote().
- Sequence iterator items list only region, offset and time objects when enumerated; note fields are read by name:
  `pitch`, `velocity` (0–1), `start`, `end`, `length` (beats), `isMuted`, `selected`.
- `part.envelopes` and `track.envelopes` expose only `isEmpty()`. CC / pitch bend lanes in parts are not accessible
  from scripts at all (confirmed earlier by a Fender developer). That is why CC tools edit the .song file instead.
