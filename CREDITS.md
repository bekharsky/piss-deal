# Models and credits

## Renault Duster 2015

- **Renault Duster 2015** by **no_lo_seXD**.
- [Original Sketchfab model](https://sketchfab.com/3d-models/renault-duster-2015-70085280588b440f8e9d6fcff9211c42).
- Licence: [Creative Commons Attribution 4.0 (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/).
- Changes: repainted dark blue, simplified from about 154,500 to 24,823 rendered triangles, and optimized with Meshopt geometry compression and 256px WebP textures. The bundled `assets/renault-duster.glb` is about 630 KB, down from 8.6 MB.

## Barnacle goose

- Original procedural model in `goose.js`, including walking, wing and peck animation.
- No external model, texture or downloaded reference image is included.
- Plumage reference: [Cornell Lab of Ornithology — Barnacle Goose identification](https://www.allaboutbirds.org/guide/Barnacle_Goose/id).

## Snail (legacy asset)

- **Snail** by **Poly by Google**.
- Source: https://poly.pizza/m/aZ_cT-AIu2y
- Licence: **Creative Commons Attribution 3.0 Unported (CC BY 3.0)**, https://creativecommons.org/licenses/by/3.0/
- File: `assets/enemies/snail.glb`.
- Retained in the repository for attribution and asset history; replaced by barnacle geese in gameplay. The geometry and texture in the GLB are unchanged.

## Hero and environment

Bad Bad Boy is a sculpture by Tommi Toija in Helsinki. The game character was prepared from the user-provided `bc222867938641be8050f747614e5d34.glb`.

The city environment is generated in `maps/harbor.js` and `maps/harbor-scenery.js`. Three.js: https://threejs.org/ (MIT).

## Included libraries and fonts

- Three.js **0.180.0**, from the official `three@0.180.0` npm package. The included files are unmodified. MIT licence: `vendor/three-0.180.0/LICENSE`.
- Inter, from `@fontsource-variable/inter@5.3.0`. SIL Open Font License: `vendor/fonts/LICENSE-Inter.txt`.
- Barlow Condensed, from `@fontsource/barlow-condensed@5.3.0`. SIL Open Font License: `vendor/fonts/LICENSE-Barlow-Condensed.txt`.

## Asset preparation tools

Uses meshoptimizer 1.3.0. Copyright (c) 2016–2026, Arseny Kapoulkine (MIT). Used offline to simplify and reorder the hero mesh; no decoder is required by the game. Texture preparation uses Sharp 0.35.5 (Apache-2.0).
