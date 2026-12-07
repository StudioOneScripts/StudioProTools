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

`MusicPart` attributes (positions in beats):
- `start`: where the part sits on the timeline. Missing = 0.
- `length`: the part's length. Notes and CC events in the clip past `offset + length` don't play (trimmed end).
  Notes that cross the end are cut there.
- `offset`: where in the clip the part starts (trimmed start). Seen on audio events; assumed the same for MIDI parts.
- `mute="1"`: muted part. `transpose`: semitones added to every note. `velocity`: Inspector velocity (non-zero not yet seen).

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
- `Control/128` is **pitch bend** (title "Pitch Bend", 0.5 = centre, `autoreset: 1` = return to centre after the part).
  Aftertouch is assumed to be `Control/129` (not yet confirmed with a real song).
- CC lanes are stored as discrete events (two points at the same time = a jump); they are exported as-is.

`lib/songfile.js` decodes UBJSON into a type-preserving tree, so a part that isn't changed
re-encodes byte-for-byte identical.

## Session details (`metainfo.xml`)

`<Attribute id="…" value="…"/>` pairs: `Media:Title`, `Media:Artist`, `Media:Album`, `Media:Songwriter`,
`Media:Year`, `Media:Genre`, `Media:Copyright`, `Media:Tempo`, `Media:TimeSignatureNumerator/Denominator`,
`Media:KeySignature` (`-` when unset), `Media:SampleRate`, `Media:BitDepth`, `Media:Length` (seconds),
`Document:Title` (file title), `Document:Creator`, `Document:Generator`, `Document:Notes` (name of the notes
file, usually `notes.txt`, which holds the song notes as plain text).

## Timeline (`Song/song.xml`)

- Positions with `timeFormat="2"` are in **beats** (quarter notes).
- `TempoMapSegment tempo` is **seconds per beat** (`0.5` = 120 BPM).
- `TimeSignatureMapSegment start numerator denominator`.
- **Scratch Pads** live on the same timeline far beyond the song: each starts at a multiple of 2,400,000 beats
  (2,400,000, 4,800,000, …) with its own copy of the tempo and time-signature segments, and its parts are
  ordinary `MusicPart`s with `start` there. Tools treat anything at or after beat 1,000,000
  (`SongFile.SCRATCH_PAD_BEAT`) as Scratch Pad material and leave it out. Never convert those positions to MIDI
  ticks unchecked: 4.8M beats × 960 ticks overflows 32-bit integer maths.
- Notes can carry `mute: 1` (a muted note inside a part).
- `ArrangerTrack` → `ArrangerEvent name start length` are the song sections (Intro, Verse, …).
- `MarkerTrack` → `MarkerEvent name start markerType`; types 2 and 3 are the built-in Start and End markers.

## Tracks (`Song/song.xml`, `List x:id="Tracks"`)

In arrange order:
- `MediaTrack mediaType="Audio"` / `"Music"` (instrument): `name`, `trackNumber`, `color` (ARGB hex),
  `parentFolder` (folder's trackID), `global="1"` for hidden system tracks (e.g. the video's audio).
  Child `UID x:id="channelID"` links it to its mixer channel (audio) or `MusicTrackChannel` (instrument).
- `FolderTrack name trackID [parentFolder]`.
- `AutomationTrack`: automation lanes shown for buses etc. (not tracks with audio).
- Marker / Chord / Arranger / Lyrics / Video tracks.

## Mixer (`Devices/audiomixer.xml`)

`ChannelGroup` per kind: `AudioInput`, `AudioOutput`, `AudioTrack`, `AudioGroup` (buses), `AudioEffect`
(FX channels), `AudioSynth` (instrument outputs), `AudioSynthBus` (multi-output instrument sums), `AudioListenBus`.
Each channel element (`AudioTrackChannel`, `AudioGroupChannel`, …):

- Attributes: `label` (display name), `gain` (**linear**, 1 = 0 dB), `pan` (0–1, 0.5 = centre), `mute`, `solo`, `color`.
- `UID x:id="uniqueID"`: the id that tracks and connections refer to.
- `Connection x:id="destination" friendlyName="…"`: output.
- `Attributes x:id="RecordUnit"` → `Connection x:id="recordPort" friendlyName="…"`: input.
- `Attributes x:id="Inserts"` (and `PostFaderInserts`, and `AudioBusMixFX` for mix engine FX on outputs):
  one child `Attributes name="FX01" [bypass="1"]` per plugin, containing `Attributes x:id="deviceData" name="…"`
  (user-visible name) and `Attributes x:id="classInfo" name="…" category="AudioEffect" subCategory="(Native)/EQ"`.
  `subCategory` starting `(Native)` = built-in; otherwise it names the format (e.g. `VST3`).
- `Attributes x:id="Sends"` → `Attributes name="Send01" level (linear) prefader bypass` with a destination `Connection`.

## Instruments

- `Devices/musictrackdevice.xml`: one `MusicTrackChannel` per instrument track (`uniqueID` = the track's
  channelID). `Connection x:id="destination"` points at the instrument's `deviceData` uid (MIDI target);
  `Connection x:id="instrumentOut"` points at the mixer channel carrying its audio (an `AudioSynthChannel`,
  or an `AudioSynthBusChannel` for multi-output instruments).
- `Devices/audiosynthfolder.xml`: one entry per instrument with `deviceData` and `classInfo` like an insert,
  and `List x:id="synthChannels"` with its output channel uids.
