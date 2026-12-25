# Bundled sound effects

- `click_001.wav`, `confirmation_001.wav`, and `back_001.wav` are from **Kenney Interface Sounds** by Kenney, distributed under **CC0 1.0 Universal**. Source mirror: [Calinou/kenney-interface-sounds](https://github.com/Calinou/kenney-interface-sounds).
- `impact_metal_medium_000.ogg` and `impact_wood_heavy_000.ogg` are from **Kenney Impact Sounds** by Kenney, distributed under **CC0 1.0 Universal**. Source mirror: [Boyquotes/kenney-impact-sounds-for-godot](https://github.com/Boyquotes/kenney-impact-sounds-for-godot).
- Footsteps and the slide rustle are synthesized at runtime from Web Audio (band-passed noise), tuned to grass; the previously bundled one-shot grass sample was inaudible beyond its attack click and was removed.
- Gunfire is synthesized at runtime from Web Audio; no Fortnite audio was extracted or redistributed. The proprietary Fortnite effects are not bundled.
- `music/lobby.m4a` is the looping lobby music track bundled with the project.

## Procedural ambience

The ambient field — wind, rain, storm rumble, thunder, water lapping, birds and
insects — and the surface-aware footsteps (grass, dirt, road, wood, metal,
snow, wade) are all **synthesized at runtime from Web Audio primitives** in
`src/audio/ambient.ts`, `src/audio/synth.ts` and `src/audio/surface.ts`. No
ambience audio files are bundled or streamed. The reverb impulse response is a
generated exponentially-decaying noise burst. No Fortnite audio was extracted or
redistributed.
