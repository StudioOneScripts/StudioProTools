# StudioProTools: notes for Claude

Browser tools for Studio One / Studio Pro `.song` files, served by GitHub Pages from `main`
(https://studioonescripts.github.io/StudioProTools/).

## Conventions
- Static files only: no build step, no frameworks, no server. Everything runs in the visitor's browser; songs are never uploaded.
- Each tool is a folder: `<tool>/index.html` (UI) and `<tool>/<name>.js` (logic, UMD so Node tests can `require` it).
- Shared `.song` reading/writing lives in `lib/songfile.js` (archive, parts, UBJSON, XML) and `lib/session.js`
  (session details, timeline, tracks, mixer, instruments, plugins); add to them rather than copying code into a tool.
- Never modify the user's original file: build a new song with `SongFile.buildSong`, which copies untouched archive entries byte-for-byte.
- Downloads go through `SongFile.saveFile` (handles Claude artifact pages and normal sites).
- Pages share one look: console charcoal / lane blue `#1f6feb`/`#4c9bff` / cable orange `#ff7a1a`, Barlow Condensed + Barlow, light and dark via `light-dark()`. New tools link back to `../` and get a card on the home page and a row in README.
- When a tool's or lib's .js changes, bump the `?v=` on the `<script src>` tags in every page that loads it (GitHub Pages caches files for ~10 minutes).
- Format knowledge goes in `docs/song-format.md`. Update it when you learn something new.

## Testing
- `node tests/<tool>.test.js path/to/Some.song` (Node 18+). Don't commit sample songs: they contain names and file paths.
- Before releasing a tool that writes songs, have the user open an output song in Studio Pro.
