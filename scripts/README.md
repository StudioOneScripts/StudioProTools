# Studio Pro script packages

Source for script packages that run inside Studio Pro. To build a `.package`, zip a folder's files
(at the zip root, not inside a subfolder) and rename the zip:

```
cd scripts/probe && zip -X ../../StudioProTools-Probe.package metainfo.xml classfactory.xml probe.js
```

Install by copying the `.package` into Studio Pro's Scripts folder and restarting Studio Pro:
- Windows: `C:\Program Files\Fender\Studio Pro 8\Scripts\`
- macOS: `/Applications/Studio Pro 8.app/Contents/Scripts/`

| Package | What it does |
|---|---|
| `probe/` | Read-only test (v1.2) of what the scripting API allows: writing binary files, and reading tracks, parts, notes and controller data. Writes a report to the Studio Pro user folder. |
