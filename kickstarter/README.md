# Hope Falls 3D town viewer (Kickstarter)

A web page that shows the APOC town in 3D: drag to orbit, tap markers (hotspots) to read about
locations, and press **Tour** for a guided camera flight. It is a production tool for the campaign
and does not touch the test game.

Live: https://gunpowderstudios.github.io/apoc/kickstarter/

| URL option | What it does |
| --- | --- |
| `?edit` | Authoring panel: copy the current view as a tour stop, click the model to get a hotspot position, record the tour as video, save a 2× still |
| `?tour` | Starts the tour as soon as the town loads |
| `?model=models/other.glb` | Loads a different GLB (handy for comparing exports) |
| `?embed` | Hides the title, for use inside an iframe |
| `?quality=low` / `high` | Forces the quality level (phones get `low` automatically) |

Until `models/town.glb` exists the page shows `models/placeholder-town.glb`, a block model built from
the board data (`npm run town:placeholder`).

## 1. Prepare the scene in Cinema 4D

**Hotspots.** Add a **Null** where each marker should float (a little above the roof) and name it
`HS_` plus a key, for example `HS_hospital`, `HS_casino`. The key must match an entry under
`"hotspots"` in `town.json`, which holds the title and text. Nulls whose key is not in `town.json`
are hidden on the public page but show up in `?edit`, so you can check they came through.
The placeholder uses the game's building ids (`park`, `church`, `hospital`, `police`, `casino`, `bar`,
`gunshop`, `hardwarestore`, `prison`, `bigstorage`, `deptstore`, `salvage`, `dumpsterNE`, `powerplant` and so on);
using the same keys means the text in `town.json` carries straight over.

**Tour cameras.** Add a **Camera** (Perspective) for each stop and name it `CAM_01_overview`,
`CAM_02_park` and so on. The tour visits them in the order listed under `"tour"` in `town.json`
(or by name if that list is empty), flies between them and shows the title and text from `town.json`.
The camera's focal length comes through as its field of view. You can also skip cameras and make
stops in the browser with `?edit` → "Copy this view as a tour stop".

**Materials.** The web uses glTF's standard PBR materials (base colour, roughness, metalness, normal,
emission, opacity). Standard / Physical materials export directly. Redshift node materials and procedural
shaders (noise, layered shaders, ambient occlusion) don't: bake them to image textures first
(Bake Material tag, or Redshift's bake) and put the baked maps on a standard material. Baking lighting
or AO into the base colour gives the closest match to your print renders.

**Keep it web-sized.** Aim for under ~2 million triangles and a compressed file under ~30 MB,
so it opens in a few seconds on a phone. Use instances for repeated props (trees, cars, fences),
and put small details in textures (normal maps) rather than geometry. Delete anything hidden under the board.

## 2. Export

File → Export → **glTF (*.gltf, *.glb)**, with:

- **File Format:** GLB (one binary file)
- **Scale:** any (1 unit = 1 m is easiest); the viewer frames whatever size it gets
- **Cameras:** on (only Perspective and Parallel cameras export)
- **Animation:** off (unless we decide to animate something later)
- **Lights:** off; the viewer has its own sun and sky
- Leave Draco / compression off here: the step below does it and keeps the hotspots

## 3. Compress and put it in place

With Node.js installed, from the repo folder:

```
npm install                                       # once
npm run town:compress -- ~/Desktop/town-export.glb
```

This writes `kickstarter/models/town.glb` (Draco geometry, WebP textures up to 4096 px; add
`--texture 2048` to make it smaller for phones) and prints how many `HS_` and `CAM_` objects
survived. Commit and push `town.glb` and it's live.

Or just put the export in a folder on your computer and ask Claude to compress and publish it.

Name raw exports `*-raw.glb` or keep them in `kickstarter/models/raw/`: those are git-ignored,
because GitHub refuses files over 100 MB.

## 4. Text, look and tour (`town.json`)

- `title`, `subtitle`: the heading in the top-left corner
- `model`, `fallbackModel`: which GLB to load (a full https URL works too, e.g. a CDN)
- `look`: background colour, fog, exposure, environment and sun strength, sun direction, shadows,
  seconds of inactivity before the slow turntable starts (`idleRotateSeconds`, 0 = off).
  If you baked lighting into the textures, try `"sun": 0.8, "environment": 1, "shadows": false`.
- `hotspots`: `"key": { "title": "", "text": "" }`, optionally `"position": [x, y, z]` from `?edit`
  instead of a null
- `tour`: stops with `"camera": "CAM_..."` or `"position"`, `"target"`, `"fov"` from `?edit`,
  plus `"title"`, `"text"` and `"hold"` (seconds)

## 5. Videos and stills for the campaign page

Open `?edit`, pick the record size (1920 × 1080, square or vertical), and press **Record the tour as
video**. The UI is hidden in the recording; captions are left out, so add them in your editor.
Chrome saves WebM (convert to MP4/GIF in any editor), Safari saves MP4. Esc stops the recording.
**Save a still** grabs the current view at twice the screen resolution.

## Hosting notes

- GitHub Pages has a soft bandwidth limit of about 100 GB a month. With a 25 MB town that's roughly
  4,000 full loads. If the campaign link takes off, move `town.glb` to a CDN (e.g. Cloudflare R2 with
  CORS allowed) and put its URL in `"model"`.
- Kickstarter's story editor only embeds video and a few providers (such as Sketchfab) through its
  "Add video" button, so this page is linked from the campaign rather than embedded in it.
