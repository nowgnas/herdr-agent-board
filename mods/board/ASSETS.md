# Assets / credits — mods/board

All art in this mod is original pixel art drawn for this repo. There are no
third-party assets, and it uses the same license as this repository.

| File | What | Source |
| --- | --- | --- |
| `cats.svg` | 고양이 정원 cat spritesheet: 10 coats (8 agent coats: orange tabby, black, white, gray tabby, calico, cream, tuxedo, siamese; 2 wanderer coats: brown tabby, lilac) × 10 frames of 20×20 px (sit, happy, alert, sleep (curled), walk body + two leg frames facing right, and the same mirrored facing left) | Generated from the pixel rows and palettes in `cat-sprites.js`. |
| `garden.svg` | Garden background sheet (96×54 px): sun, two clouds, hills tile, tree, bush, fence tile, ground (path stones) tile, bicycle, watering can, potted plant, mailbox, pond, four flowers, cushion, flag, sign | Generated from the pixel rows and palette in `garden-sprites.js`. |
| `pixel-sheet.js` | Shared generator: turns `"…"` pixel rows into a `crispEdges` SVG (one `<path>` per colour), packs props onto the sheet, checks the art | Code, this repo. |
| `preview.svg` | layout preview | Original, this repo. |

Do not hand-edit `cats.svg` or `garden.svg`. Change the pixel rows or palettes
in `cat-sprites.js` / `garden-sprites.js`, then run
`node scripts/build-cat-sheet.mjs`, which rewrites both sheets.
`tests/garden.test.mjs` fails if a committed sheet drifts from the generator.
