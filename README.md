# Studio Pro Tools

Free browser-based utilities for Studio One / Studio Pro `.song` files.
Everything runs locally in the browser: songs are never uploaded.

**Live site:** https://studioonescripts.github.io/StudioProTools/

## Tools

| Tool | What it does |
|---|---|
| [CC Remapper](cc-remapper/) | Move recorded MIDI CC data from one controller to another (e.g. CC2 → CC1) on any instrument track. |
| [Track Sheet](track-sheet/) | Printable session sheet: details, sections, tracks with routing/levels/plugins/sends, buses, FX channels, plugin list. CSV export. |
| [MIDI Export](midi-export/) | Channelized Type 0 MIDI file: each instrument track gets a channel (1–16) and a GM sound; notes, CCs, pitch bend, tempo, time signatures. |

## Layout

```
index.html            Home page listing the tools
lib/songfile.js       Shared library: read/write .song (ZIP), decode/encode .musicx (UBJSON), find tracks and parts
lib/session.js        Shared library: session details, timeline, tracks, mixer channels, instruments, plugins
<tool>/index.html     One folder per tool
<tool>/*.js           The tool's own logic (usable from Node for tests)
docs/song-format.md   What we know about the .song format
tests/                Node tests (run against your own sample songs)
```

## Adding a tool

1. Create a folder, e.g. `my-tool/`, with an `index.html` that loads `../lib/songfile.js`.
2. Put the tool's logic in a separate `.js` file in that folder so it can be tested in Node.
3. Add a card for it to the home page (`index.html`) and a row to the table above.

## Testing

Requires Node 18 or later. Sample songs aren't committed (they can contain personal details),
so pass your own:

```
node tests/cc-remapper.test.js path/to/Some.song
node tests/track-sheet.test.js path/to/Some.song
node tests/midi-export.test.js path/to/Some.song
```

## Disclaimer

Independent project, not affiliated with Fender or PreSonus. Always keep backups of your songs.
