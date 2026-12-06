# Studio Pro scripting notes

Working knowledge for script packages (see `scripts/`). Sources: the community reference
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
- Binary writing: unknown, being tested by `scripts/probe`.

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
