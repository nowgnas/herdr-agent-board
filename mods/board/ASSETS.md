# Assets / credits — mods/board

| File | What | Source / license |
| --- | --- | --- |
| `cats.svg` | 고양이 정원 spritesheet: 9 coats × 8 frames (sit / walk ×2 / sleep, right- and left-facing) + 1 row of decor (grass tuft, two flowers, stone), 16×16 px per frame | Original pixel art drawn for this repo (no third-party assets). The pixel data lives in `cat-sprites.js`; `cats.svg` is generated from it by `node scripts/build-cat-sheet.mjs`. Same license as this repository. |
| `preview.svg` | layout preview | Original, this repo. |

Do not hand-edit `cats.svg`: change the `"…"` pixel rows / palettes in
`cat-sprites.js` and re-run the build script. `tests/garden.test.mjs` fails
if the committed sheet drifts from the generator.
