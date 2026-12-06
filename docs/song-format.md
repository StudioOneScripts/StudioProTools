# Studio One / Studio Pro `.song` format notes

Reverse-engineered from songs saved by Studio Pro 8.2 (`Document:FormatVersion` 9). PreSonus/Fender
don't publish the format, so treat this as observed behaviour and test new tools against real songs.

## Container

A `.song` is a plain ZIP archive (deflate). Typical contents:

| Path | What it holds |
|---|---|
| `metainfo.xml` | Title, artist, tempo, `Document:Generator` (e.g. `Studio Pro/8.2.0.114903`), `Document:FormatVersion` |
| `Song/song.xml` | Tracks, parts (events) on them, tempo/time-signature maps |
| `Song/mediapool.xml` | Every clip the song uses, with the path of its data |
| `Song/editor.xml` | Editor view state (visible CC lanes, zoom, …) |
| `Devices/*.xml` | Mixer, instruments, routing |
| `Performances/<Track>/<Track>(n).musicx` | Recorded MIDI for one part (see below) |
| `Presets/…` | Instrument and effect presets |

Audio files are **not** inside the `.song`; they live in the song folder's `Media` folder and are
referenced by path. Save edited songs in the original folder so those paths still resolve.

The XML uses `x:id` attributes with no namespace declaration, which makes strict XML parsers
(including the browser's `DOMParser` in XML mode) fail. `lib/songfile.js` reads it with targeted regexes.

## Tracks → parts → data

```xml
<MediaTrack mediaType="Music" name="Brass" trackID="{…}">
  <List x:id="Events">
    <MusicPart clipID="{98BDC9E9-…}" start="8" length="4" name="Brass"/>
```

`clipID` matches a `MusicClip` in `Song/mediapool.xml`:

```xml
<MusicClip mediaID="{98BDC9E9-…}">
  <Url x:id="dataPath" url="media:///Performances/Brass/Brass(3).musicx"/>
```

Several parts (and tracks) can share one clip, for example ghost copies.

## `.musicx` performance data

Binary [UBJSON](https://ubjson.org) (big-endian). Decoded, it looks like this:

```json
{
  "timeFormat": 2,
  "events": [ { "start": 0.5, "pitch": 65, "noteId": 1, "length": 0.25, "velocity": 0.8 } ],
  "envelopes": [
    { "identity": "Control/7", "title": "Channel Volume",
      "events": [ { "start": 1.0, "value": 0.0 }, { "start": 1.25, "value": 0.6 } ] }
  ]
}
```

- Times are in beats, relative to the part. A missing `start` means 0.
- Velocity and CC `value` are normalised to 0–1 (multiply by 127 for MIDI values).
- Each CC lane is one envelope whose `identity` is `Control/<cc number>`. `title` is a display name
  (Studio Pro isn't consistent about it, e.g. both `Volume` and `Channel Volume` appear for CC7).
- Parts can contain empty envelopes (a lane with no events).
- Other envelope identities (pitch bend, aftertouch) haven't been mapped yet.

`lib/songfile.js` decodes UBJSON into a type-preserving tree, so a part that isn't changed
re-encodes byte-for-byte identical.
