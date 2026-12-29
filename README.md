# Lootopia

A self-contained, Fortnite Chapter 4-era-inspired browser battle royale slice: a real animated skinned character, an explorable island, third-person movement and aim, weapons, bots, a storm circle, loadout/match settings, and opt-in WebSocket multiplayer. The lobby and all match rules are original Lootopia work; the interface takes broad visual cues from the era without using Fortnite branding or game files.

## Play it

### Fast local play (offline after the first load)

Requires Node.js 20.19+.

```sh
npm ci
npm start
```

Open <http://localhost:4173>. `npm start` builds the static client and starts a tiny combined HTTP + WebSocket game server. Solo practice works without accounts, a cloud service, or a network connection once the page and bundled assets have been cached by the browser. The app's service worker caches the app shell and character model for future offline visits.

### Development

```sh
npm ci
npm run launch
```

`npm run launch` starts everything in one terminal: the multiplayer/WebSocket server (port 4173) and the Vite dev server on <http://localhost:5173> (which proxies `/play` to the WebSocket server). Ctrl+C stops both. Use the Vite URL for UI development with online play included; solo matches are available immediately.

On Windows you can also just double-click **`launch.cmd`** in the repo folder (macOS/Linux: `./launch.sh`): it checks for Node, installs dependencies on first run, starts the game, and opens your browser. Port 5173 must be free for the double-click launchers.

Without the launcher, `npm run dev` starts only Vite (solo/bots only locally), and `npm run server` starts only the WebSocket server. `npm start` builds the production client and serves it together with the WebSocket server on <http://localhost:4173>.

### GitHub Pages

A Pages workflow is included. Push this branch or merge it to the repository's default branch, enable **Settings → Pages → GitHub Actions**, and the workflow publishes the static game. Pages supports the solo, bot, and offline paths; it does **not** provide a WebSocket server.

Online play is an explicit lobby option. To enable real players on the Pages build, deploy the included Node server to any public host that supports persistent WebSockets (the included `render.yaml` is a Render Blueprint), then in the match picker turn on **Online Play** and enter the server's secure WebSocket address, such as `wss://your-service.example/play`. Set the address once; it is kept in local storage. For a self-hosted local game, `npm start` already hosts the WebSocket endpoint and the lobby fills the local address automatically. Friends enter the same server address and choose the same playlist/build setting to share a room. No account is needed.

The server is intentionally small and stateless: room membership is the playlist (the client currently runs Zero Build only), and it relays player positions while validating player-vs-player hit checks. The deployment machine must stay online for remote matches; free hosting tiers may sleep while idle. Browser-only GitHub Pages cannot host the online endpoint itself.

## Controls

- **W A S D** move; **mouse** aim and fire; **Shift** sprint.
- **Mouse** rotates the camera; **right mouse button** aims down sights (except with the potion selected); **left mouse button** fires.
- **W A S D** move relative to facing; **Shift** sprints; tap **Ctrl** to toggle crouch on/off; hold **Ctrl** for a moment while sprinting on the ground to slide (it keeps your momentum, speeds up downhill, bleeds speed uphill, and ends when you press **Ctrl** or **Space** again; a slide kicks over whatever it runs into, and a sprint or slide bursts a closed cottage door open, once per sprint; shots fired mid-slide are less accurate); **Space** jumps; **M** opens the fullscreen map.
- **E** collect nearby loot; **Space** jump/dodge; **R** reload; **1 / 2 / 3** switch weapons; **right mouse** uses the shield consumable.
- Press **Escape** for the in-match side menu, resume/settings, or return to lobby. The current slice is Zero Build only. Solo, Duos, and Squads select separate queues; team revives and party matchmaking are not part of this slice.

## Architecture and checks

- **Client:** TypeScript, Vite, Three.js; static output in `dist/` can be hosted by GitHub Pages or any static host.
- **Engine core:** no external engine — `src/engine/` holds the game's own reusable core (math/noise/RNG, DOM helpers, shader-patch kit, canvas textures, collider vocabulary, frame scheduler), `src/shared/wire.ts` holds the client/server protocol types, and `src/game/` builds the game on them. See [`docs/ENGINE.md`](docs/ENGINE.md) for the layer map, extraction catalogue, and rules for new code.
- **Character:** bundled skinned glTF (`public/assets/ual-armed.glb`) with a baked weapon-ready clip set — Idle, Walk, Run, Sprint, CrouchIdle, CrouchWalk, Slide, Jump, Fall — and a `weapon_socket` bone in the rig that the rifle/shotgun are parented to. The model is built by `scripts/build-character.mjs` (`npm run build:character`) from the CC0 Quaternius UAL mannequin (`assets/ual-mannequin.glb`, see `assets/UAL-NOTICE.md`): mocap locomotion/crouch/slide/jump clips with the arms re-posed to a rifle hold via IK; the game only crossfades clips and never poses bones or positions weapons per frame. All game assets needed at runtime ship locally, including the fonts.
- **Server:** small Node HTTP + `ws` service at `/play`; no third-party account, analytics, or game API.
- `npm run build` — type-check and production build.
- `npm run build:character` — rebuild `ual-armed.glb` from `assets/ual-mannequin.glb` with the weapon-hold mocap clips.
- `npm run test:character` — verifies the shipped character model matches the generator output and passes structural/placement checks.
- `npm run test:multiplayer` — spins up the server and checks room matching, roster replication, and authoritative player damage.
- `npm run check` — type-check, engine/physics/character/multiplayer smoke tests, and production build.
- `npm run test:engine` — guards the extracted engine core (see `docs/ENGINE.md`).
- `npm run electron` — builds `dist/` and launches Lootopia as a Windows desktop app via Electron (press **F11** for borderless fullscreen).
- `launch.cmd` / `npm run launch:desktop` — automatically syncs `node_modules` when `package.json`/`package-lock.json` change or packages/Electron binary are missing, clears stale Vite cache when reinstalling, starts the local multiplayer server (`4173`) + Vite dev server (`5173`), and launches the Electron desktop window (stopping all servers when the window closes).
- `npm run dist:win` — builds Windows installers/portable executables (`release/Lootopia-*-portable.exe` and NSIS installer).

## The storm

The storm wall is the island's only boundary: nothing else stops a player walking away from the centre. `src/game/stormRules.ts` holds its timing and damage and is shared by the client, the bots and the multiplayer server, so the wall on screen is the line that hurts. The eye starts at 56 m, holds for 65 s, then closes to 12 m. Damage grows with distance past the wall, so running straight out is fatal at roughly 120-145 m.

## World rendering

The island is built from procedural plant, rock and building generators plus a set of KTX2 surface textures (albedo + height, normal, roughness + AO) in `public/assets/world/tex`.

- **Graphics benchmark:** open `/?benchmark` for a fixed camera, field of view, time of day and population, with frame, CPU and (where the browser exposes GPU timers) GPU milliseconds, draw calls and triangles. Other cameras: `/?benchmark=meadow`, `bend`, `village`, `frost`.
- **Debug channels:** add `&view=albedo`, `normals`, `roughness`, `bakedao`, `shadow`, `ao` or `wireframe`.
- **Adaptive quality:** `src/game/quality.ts` watches the median frame time and trades resolution, MSAA and vegetation range to hold 60 fps.
- **Reference captures:** before/after images from the benchmark cameras are in `docs/graphics/`.

To rebuild the textures (Python with numpy, scipy, pillow, numba; Node with `ktx2-encoder` and `sharp`):

```bash
cd scripts/build-world && mkdir -p out
python textures.py ../../assets/world-src out
python foliage.py ../../assets/world-src out
python clouds.py out
node encode.mjs out ../../public/assets/world/tex
```

## Stylized PBR Asset & Lightmap Pipeline

Drop Blender-authored or CC0 `.glb` world kits (Meshopt/KTX2 supported) into `public/assets/world/` and register them in `public/assets/world/manifest.json` — `src/game/world/assetLoader.ts` automatically loads them, attaches Cascaded Shadow Maps (`CSM`), and binds baked UV2 (`uv1`) lightmaps and AO maps.

To bake Cycles global illumination lightmaps locally with Blender:

```bash
blender --background island.blend --python blender/bake_lightmaps.py -- --out public/assets/world --res 2048 --samples 64
```

## Third-party asset attribution

The painted source textures in `assets/world-src/` were AI-generated for this project; `public/basis/` is the Basis Universal transcoder shipped with Three.js (Apache-2.0).

The bundled `public/assets/ual-armed.glb` derives from `assets/ual-mannequin.glb`, the Quaternius Universal Animation Library mannequin (kept in the repo as the build source, CC0 public domain — see [`assets/UAL-NOTICE.md`](assets/UAL-NOTICE.md)); its mocap locomotion/crouch/slide/jump clips carry generator-authored weapon-hold arm poses (see `scripts/build-character.mjs`). Bundled interface and impact effects are Kenney CC0; footsteps, slide rustle, and weapon reports are synthesized locally because Fortnite's proprietary sound files are not redistributed. See [`public/audio/ATTRIBUTION.md`](public/audio/ATTRIBUTION.md). Font packages carry their respective SIL Open Font Licenses in `node_modules`.
