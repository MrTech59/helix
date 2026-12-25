# Optional External Studio / AI Music Stems

By default (`npm run audio`), the Helix promo audio engine synthesizes broadcast-grade 48 kHz procedural soundtracks out-of-the-box with zero external dependencies.

If you want to drop in external studio-produced or AI-generated music stems while keeping all frame-accurate UI foley/SFX, Chaos -> Exhale -> Bliss silence gates, dynamic SFX ducking, and FFmpeg EBU R128 mastering (`-14.0 LUFS`, `<= -1.0 dBTP`), place audio files (`.wav`, `.flac`, `.aiff`, `.mp3`, `.m4a`, or `.ogg`) in this directory using the naming convention below:

## Supported Stem Filenames

### Single Full-Track Music Stems
- `captain-bliss.wav` (aligned to `30.0s`, muted cleanly during `5.5s–6.0s` exhale window)
- `simple-vs-advanced.wav` (aligned to `24.0s`, muted cleanly during `4.5s–5.0s` exhale window)
- `soundtrack.wav` (aligned to `78.0s`, muted cleanly during `11.5s–12.0s` pre-drop silence window)

### Split Chaos + Bliss Stems (for Chaos -> Bliss showcases)
- `captain-bliss.chaos.wav` + `captain-bliss.bliss.wav`
- `simple-vs-advanced.chaos.wav` + `simple-vs-advanced.bliss.wav`

When split stems are provided, the chaos stem plays `0.0s -> chaosEnd` with a clean fade-out, the exhale silence + tactile toggle click plays in the gap, and the bliss stem blooms in smoothly at `blissStart`.

## Workflow
1. Drop your stem file(s) into `promo/assets/stems/`.
2. Run `npm run audio` in `promo/`.
3. The pipeline automatically resamples to 48 kHz stereo, aligns to `promo/src/design/cues.json`, ducks the music under cue-locked SFX, masters via two-pass FFmpeg EBU R128, and records `"musicSource": "external-stem"` in `promo/public/audio/cue-sheet.json`.
