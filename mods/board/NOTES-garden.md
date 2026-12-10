# 고양이 정원 (cat garden) — runtime notes

The garden is the default view of the `board-cards` block (`role` unset);
the 고양이 정원 / 칸반 toggle switches to the old kanban (`shared("board.cards.view")`).
Pure logic: `garden.js`. Drawing: `garden-view.js`. Pixel art: `cat-sprites.js` → `cats.svg`.

## What the runtime offers (checked against herdr-app 0.1.18)

Mods run in Herdr's native GPUI (gpui-kit), not a browser: no HTML/CSS,
`<canvas>`, web view, Node APIs or `setTimeout` (`AGENTS.md`, "What you can
and can't do"). Every mod redraw redraws the whole window, so per-frame
redraw timers are explicitly discouraged ("Animate natively, never with a timer").

| Need | Available | Used |
| --- | --- | --- |
| Sprites | `image(path)`: full-color SVG **and PNG** (d.ts says SVG/PNG/JPEG; PNG verified in a real Herdr 0.1.18 window under Xvfb by pointing the sheet at a PNG copy). `svg(path)` is tinted, not usable for color art. | `image("mods/board/cats.svg")`: one `<rect>`-run per pixel, `shape-rendering="crispEdges"`, rasterized at 2× display size so edges stay crisp. A frame is shown by clipping the sheet in a 32×32 `overflow_hidden` box with negative `left/top`. SVG kept (not PNG) because it is generated from the pixel data in `cat-sprites.js` and test-checked against it. |
| Movement | `.transition(prop, {duration, easing})` on `left/top/width/height/opacity`; `.loop(prop, {from,to,period})`; `.spring`; `.frames()` (text only); `svg().spin()` | Agent cat: stable element id, `left/top` set to the target slot, `.transition("left"/"top", WALK_MS=700, ease-in-out)`. GPUI retargets mid-flight, so the latest status always wins. Walking bob: `.loop("top")` on the sprite. |
| Pose swap (walk → sit) | — | One `cx.timer.after(WALK_MS+60)` per status change, then one `cx.notify()`. Not a frame loop. |
| Background cats | `.loop("left")` | They pace back and forth along the free stretches of the 단계 미지정 lawn (avoiding agent cats and the decor). Limitation: `loop` is a symmetric ping-pong with no hook at the turnaround, so a wanderer can't flip its sprite. It walks right-facing both ways, drawn faded as decoration. |
| Approval bubble / unknown progress | `.loop("opacity")`, `.loop("left")` | `! 승인 대기` bubble pulses; working-without-progress bar shimmers. |
| Window hidden | `window()?.visible` (X11: false when unmapped; Wayland mostly stays true, see `herdr.d.ts`) | While motion is on, a 1 s data timer reads `visible`. When it turns false: one redraw without any `loop`/`transition`, then the timer stops. `render` restarts it when visible again. Native motion also stops by itself when not drawn. `null` under `herdr-app check` → treated as visible, and no timers under `checking()`. |

Options/fallbacks: `움직임 켬/끔` (shared `board.garden.motion`) removes every
`transition`/`loop` and timer. Cats are never stacked or clipped: each zone is a
grid of whole 72×66 cat slots (`zoneGrid`, below the header + bubble lane, 4px
side / 2px bottom inset). `fallbackReason()` switches to the static list
(first 100 rows, one clickable row per agent, no timers) when any zone can't
hold even one whole cat (`narrow` — computed from the real zone rects, e.g.
width < 522 or field height < 231), when >40 agents (`many`), or when some zone
has more cats than slots (`crowded`, e.g. 10 idle agents at 700×300). The list
header says which.

## Data rules

Store entry `{id, status, phase|null, progress?}`. `agents()` has no phase yet,
so working/blocked agents go to the neutral 단계 미지정 lawn ('작업 중 · 단계 미지정'),
never to 설계/구현/리뷰/테스트. A future `phase: "design"|"implement"|"review"|"test"`
routes there unchanged. `blocked` gets the '! 승인 대기' bubble and stays out of
에러/막힘, which only takes `status === "error"` (none today, so it stays empty).
