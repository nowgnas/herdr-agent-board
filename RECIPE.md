# 고양이 정원 (Cat Garden)

A dark workspace layout ("Board") for Herdr that pairs a pixel-art **Cat garden** (or toggleable 4-column **Kanban**) of every agent terminal across your spaces with a live workspace split (path tabs, active terminal panes, and a toggleable diff/Markdown/code preview), a left sidebar of spaces and monthly Claude/Codex skill & cost stats, and a collapsible right-hand Files column of uncommitted changes, lazy file tree, recent commits, and today's markdown todo list with a growing pixel pet.

- **Highlight — 워크트리 만들고 바로 IDE로 열기**: `board-worktree` creates a git worktree and opens a new space on its folder (`space.new`); in the active space, the header's `"IDE로 열기"` / `"Open in IDE"` button opens `board-ide-menu` (IntelliJ IDEA, Rider, Cursor, VS Code) for the space's current working folder (first live terminal `cwd`, else `space.folder`). Remote spaces (`space.machine`) are refused.

![Board](preview.png)

## What you see

Root window (`layouts/board.json`): `row`, `titlebar: "none"`, `traffic_lights: [12, 12]`, `ui_font: "Geist"`, `font_size: 14`, `ui_font_size: 14`, `terminal_padding: [12, 10]`, theme `{ light: "paper", dark: "board-readable-dark" }`. Dark palette (`themes/board-readable-dark.json`): `canvas: "#10151e"`, `chrome: "#18202c"`, `background: "#171c26"`, `surface: "#202a38"`, `popover: "#242f40"`, `raised: "#2b384b"`, `hover: "#314158"`, `selected: "#344d6e"`, `border: "#52647d"`, `input: "#6d819e"`, `foreground: "#e6edf7"`, `muted: "#bac9dc"`, `dim: "#a3b4cc"`, `accent: "#99c5ff"`, `working: "#f4cf82"`, `blocked: "#ffa0a8"`, `done: "#98e0ae"`, `idle: "#b1bfd2"`.

From left to right, top to bottom:

- **Left sidebar (`sidebar`)**: `230px` (`min: 180`, `max: 420`), `1px` `border` border and divider:
  - **Spaces & tabs (`board-sidebar-list`, `min: 100`)**: `36px` header (`"Spaces & tabs"` + `+`), scrollable space groups (`26px` row, worktree color dot, folder path, optional machine name, `+` button) and indented `24px` tab rows with `5px` status dots.
  - **Skills · harness (`board-usage`, `190px`, `min: 36`, `max: 400`)**: `36px` collapsible header (`"스킬 · 하네스"` / `"Skills · harness"`), account-wide monthly Claude + Codex estimated USD cost, and current-path Claude/Codex Skill & Forge session ratios, top 3 skills, and cost.
- **Center column (`board-content`)**:
  - **Header (`board-header`, `42px`, `window_drag: true`)**: 3-bar `#99c5ff` mark, active space name (or `"Project board"`) `/ Agent board`, `"N agents across M spaces"`, `"IDE로 열기"` / `"Open in IDE"`, `"Files"` toggle, and `KO | EN` toggle.
  - **Split (`board-split`, `5px` `border` divider)**:
    - **Agent area (`board-cards`, `290px`, `min: 100`, `1px` `border`)**:
      - **Cat garden** (default): `30px` toolbar (`고양이 정원 | 칸반` / `Cat garden | Kanban`, space/cat count, status legend, `움직임 켬/끔` / `Motion on/off`), then `garden-field`: `40px` sky (`#7cc8f5` top `12px` / `#a9defc` lower sky, sun, 3 drifting clouds, tiled hills, 2 trees, tiled white fence, 2 bushes), `#6cc24a` lawn holding one `#9edc6c` plot (`2px` `#2f6b2c` border, `20px` `#fff4dd` name+count chip, decorative flowers when `w >= 170px`) per space, and `30px` `#d3975b` ground strip with stone path tiles, 5 props (bicycle, mailbox, pond, watering can, potted plant), and up to 3 wandering cats.
      - **Kanban** (toggled): `32px` filter bar (`viewToggle`, `170px` search input, `Needs you` / `Working` / `Done` / `Idle` chips, worktree branch chips, `초기화` / `Reset`) over 4 equal columns of `58px` cards (`3px` status bar, program icon/name, status pill, tab title, space name, address).
    - **Live workspace (`workspace`, `min: 180`, padding `[8, 12]`)**: `workspace-title` (`26px`, radius `7`, `"Live workspace"` + space/tab), `workspace-tabs` (`28px` horizontal scrollbar of `24px` tabs sharing the focused pane's `cwd` on the active machine), and `board-editor-split` (`row`, `gap: 8`, resizable) holding `live-terminals` (`tab: "active"`, `pane` gap `12`, radius `7`, `lone: true`, `1px` `border`/`accent` focus border, `24px` `pane` header) and `board-preview` (`hidden: true` initially, `weight: 1`, `min: 180`, `36px` header with `전체 파일 보기 / Diff 보기` and `×`, colored unified diff / formatted Markdown / read-only `Editor`).
- **Right Files column (`board-files-column`)**: `320px` (`min: 220`, `max: 700`), `1px` `border` border and divider (toggled via `Files` or `cmd-shift-b`):
  - **Changed files (`board-changes`, `160px`, `min: 26`, `max: 400`)**: `26px` collapsible `"변경된 파일"` / `"Changed files"` header + count badge, flat list of `A`/`M`/`D`/`U` dirty paths.
  - **Files (`board-files`, `min: 120`)**: `42px` `"Files"` header + folder basename, lazy file tree (`28px` rows) with `M`/`A`/`D`/`U` marks and collapsed-folder dirty-count badges; `.html`/`.htm` rows show `↗` and `</>`.
  - **Bottom panels (`board-bottom-panels`, `340px`, `min: 70`, `max: 760`, `1px` divider)**: `board-timeline` (`weight: 170`, `min: 26`, `max: 400`, `"최근 커밋"` / `"Recent commits"`, last 30 commits with expandable file lists and `#f4cf82` tinted own commits) and `board-todo` (`weight: 170`, `min: 26`, `max: 400`, `"Todo · <date>"` header with `📁` picker, pixel pet card, checkable `- [ ]`/`- [x]` rows, `26px` input).

## How it behaves

- **Agent statuses in Cat garden**: plots place `idle` and `done` on the left **rest** side and `working`, `blocked`, `error`, and unknown on the right **lawn** side; cats get one of 8 coats (`hashCode(address) % 8`) and walk between sides via GPUI `.transition("left"/"top", 700ms, ease-in-out)` plus one `760ms` (`WALK_MS + SETTLE_SLACK_MS`) settle timer (latest status wins). Slot tiers step down by plot (`full` `80×78`, `compact` `56×58`, `mini` `46×46`) and widen or wrap rows before falling back to a static list (`garden-compact`).
  - `idle`: `sleep` curled on cushion, floating `"z Z"` (`2200ms` loop), `"대기 · 쉬는 중"` / `"Idle · resting"`.
  - `working`: `walk` (alternating leg frames `420ms` opacity loop, `300ms` `2px` bob, `2600ms` pace on non-`mini`), shimmering `#ffd23f` progress bar (`1600ms` loop when progress unknown), `"작업 중 · 단계 미지정"` / `"Working · phase unknown"`.
  - `done`: `happy` pose, green-check `flag`, 100% `#ffffff` bar, `"완료"` / `"Done"`.
  - `blocked`: `alert` pose, pulsing (`1400ms` opacity loop) `#fff4dd`/`#c2185b` bubble `"! 승인 대기"` (`"! Needs approval"` on `full`, `"! Approval"` on `compact`/`mini` in EN), `"승인 대기 · 단계 미지정"`.
  - `error` (only when `status === "error"`): `alert` pose, `#d9342b` `"에러"`/`"Error"` chip, `#d9342b` plot border.
  - Other: `sit` pose, `"상태 모름"` / `"Unknown status"`.
- **Agent statuses in Kanban**: columns `Needs you` (`blocked`, `#ffa0a8`), `Working` (`working`, `#f4cf82`), `Done` (`done`, `#98e0ae`), `Idle` (`idle`, `#b1bfd2`). `board` also updates `setAgentOrder` to match column order.
- **Motion**: clouds (`14s`/`16s`/`18s` `.loop("left")`) and up to 3 ground wanderers (`22 px/s`, `>= 5000ms` `.loop("left")`) animate natively. `움직임 켬/끔` (`shared("board.garden.motion")`) and `window()?.visible === false` (polled every `1000ms` while motion is on) disable all transitions, loops, and timers.
- **Clicks, keys, hovers, and popups**:
  - Clicking any cat, compact row, or kanban card runs `agent.focus` on its terminal. Hovering shows tooltips on cats, path tabs, spaces/tabs, file rows, and commits.
  - `layout:board` bindings: `cmd-p` opens `board-picker` (`640 × 0.8` top popup: spaces/tabs + 200 recent Claude/Codex sessions; `↑`/`↓`, `Enter`, `ctrl+d` closes tab, `Esc`); `cmd-shift-f` opens `board-find-in-path` (`940 × 0.8` top popup: `200ms` debounced repo search + 9-line context preview); `cmd-shift-o` opens `board-goto-file` (`640 × 0.8` top popup: fuzzy path finder into `board-preview`); `cmd-d` triggers `board.grid-split` (alternating right/down `pane.split`); `cmd-shift-b` runs `layout.toggle:board-files-column`; `cmd-1`..`cmd-9` focus the 1st–9th matching path tab (`tab.select` + `pane.focus`).
  - Header buttons open `board-ide-menu` (`190 × 136` popup: IntelliJ IDEA, Rider, Cursor, VS Code), toggle `board-files-column`, and switch `shared("board.lang")` (`ko`/`en`).
  - Sidebar `+` picks a folder (`space.new`); per-space `+` opens `board-session` (`540 × 260` dialog: `tab.new` or `board-worktree`); right-clicking a space, sidebar tab, or path tab opens `board-menu` (`220px` popup; `"New worktree"` opens `board-worktree` `620 × 400`).
  - Clicking a changed file, non-HTML file, or expanded commit file sets `shared("board.preview")` and shows `board-preview`; clicking `.html`/`.htm` opens the browser (`</>` opens source); clicking a Todo item toggles `- [ ]`/`- [x]` and increments `.pet.json` (6 species, 6 stages at `0/3/8/16/28/45` completed); `📁` sets `shared("board.todo.folder")`.
  - Visibility-aware polling pauses when collapsed/hidden (`panelState`): `board-changes` `10s`, `board-files` `10s` fallback / `30s` git (uses `watchFolder` locally), `board-timeline` `60s`, `board-todo` `15s`, `board-usage` `120s`.

## Built from

- **Layout tree (`layouts/board.json`)**: `root` (`row`) → `sidebar` [`board-sidebar-list` (`board` `role: "sidebar"`), `board-usage`] + `board-content` [`board-header` (`board` `role: "header"`), `board-split` → `board-cards` (`board`), `workspace` [`workspace-title` (`board` `role: "terminals"`), `workspace-tabs` (`board` `role: "path-tabs"`), `board-editor-split` → `live-terminals` (pane header `board` `role: "pane"`), `board-preview` (`hidden: true`)]] + `board-files-column` [`board-changes`, `board-files`, `board-bottom-panels` [`board-timeline`, `board-todo`]].
- **Mods & overlays**:
  - Docked: `board` (roles: unset, `"sidebar"`, `"header"`, `"terminals"`, `"path-tabs"`, `"pane"`), `board-changes`, `board-files`, `board-preview`, `board-timeline`, `board-todo`, `board-usage`.
  - Overlays via `openOverlay` / `mod.open`: `board-picker` (`overlay: { kind: "popup", at: "top", offset: 40, width: 640, height: 0.8 }`, `cloned_from: picker@0.1.16`), `board-find-in-path` (`popup`, `940 × 0.8`), `board-goto-file` (`popup`, `640 × 0.8`), `board-ide-menu` (`popup`, `190 × 136`), `board-menu` (`popup`, `width: 220`, `cloned_from: menu@0.1.16`), `board-session` (`overlay: { width: 540, height: 260 }`), `board-worktree` (`dialog`, `620 × 400`, `cloned_from: worktree@0.1.16`).
  - Shared source: `mods/board-common/` (`gitstatus.js`, `i18n.js`, `limits.js`, `panel.js`, `virtual.js`) is not a mod; `node scripts/sync-common.mjs` copies needed files into each mod's `_common/`.
- **Shipped Herdr dependencies**: light theme `"paper"`, `mods/workspace-chrome/{spinner,search}.svg` (`board-picker`), `mods/workspace-chrome/{x,square-pen,plus,git-branch,terminal,settings,panel-right,square}.svg` (`board-menu`), and shipped `"worktree"` mod (`board-menu` for `open`/`remove`).
- **`herdr` APIs & commands**: imports `agents`, `spaces`, `panes`, `terminals`, `focused`, `layout`, `theme`, `settings`, `window`, `checking`, `home`, `appHome`, `keys`, `props`, `shared`, `setShared`, `setAgentOrder`, `run`, `exec`, `hc`, `openOverlay`, `closeOverlay`, `nextCommand`, `readTextFile`, `writeTextFile`, `watchFolder`, `pickFolder`, `notify`. Commands called via `run`: `agent.focus`, `tab.select`, `tab.new`, `tab.close`, `tab.rename`, `pane.focus`, `pane.split`, `pane.close`, `pane.zoom`, `space.select`, `space.new`, `space.rename`, `space.close`, `terminal.right_click`, `terminal.park`, `layout.toggle`, `layout.show`, `layout.hide`, `layout.resize`.
- **Programs executed**: `git`, `python3` (`mods/board-usage/usage.py`, `mods/board-picker/sessions.py`), `rg` (or `git ls-files` + `grep`), `sh` (or `powershell` on Windows), `mkdir`, `open`/`xdg-open`/`cmd`, IDE CLIs (`idea`, `rider`, `cursor`, `code`), `hc`.
- **Art**: original pixel art — `mods/board/cats.svg` (`400×400`, 10 coats × 10 `20×20` frames) and `mods/board/garden.svg` (`192×108`, 20 props) generated from `mods/board/cat-sprites.js`, `garden-sprites.js`, and `pixel-sheet.js` via `node scripts/build-cat-sheet.mjs`; `mods/board/preview.svg`; `mods/board-files/{chevron-down,chevron-right,file,folder}.svg`; `mods/board-todo/pets.js` (`15×15` pixel grid).
- **Network & external access**: **needs no network access** (zero HTTP/fetch/socket calls). Mods that run programs or read/write outside their own folder:
  - Focused space folder / git repo: `board-changes`, `board-files`, `board-preview`, `board-timeline`, `board-find-in-path`, `board-goto-file`, `board-menu`, `board-worktree`, `board-ide-menu`.
  - User session logs & SQLite: `board-usage/usage.py` reads `~/.claude/projects/*/*.jsonl` and `~/.codex/sessions/**/*.jsonl`; `board-picker/sessions.py` reads `~/.claude/projects/*/*.jsonl` and `~/.codex/state_5.sqlite` (`mode=ro`).
  - Usage cache: `board-usage/usage.py` reads/writes `~/.cache/herdr-agent-board/usage-v4.json` (overridable via `HERDR_AGENT_BOARD_CACHE` or `XDG_CACHE_HOME`).
  - App settings & Todo folder: `board-worktree` reads `<appHome>/settings.json`; `board-todo` reads/writes `<todoFolder>/YYYY/MM/YYYY-MM-DD.md` and `<todoFolder>/.pet.json` (and runs `mkdir -p`).

## Watch out

- **Limits**: `STATUS_LIMIT = 5000` (`board-changes` starts at `200`, `+N` steps of `1000`); `VIRTUAL_MIN_ROWS = 100`; `BOARD_VIRTUAL_MIN_CARDS = 40`; `DIFF_MAX_CHARS = 400000`, `DIFF_MAX_LINES = 5000`; `FILES_PER_FOLDER = 500`, `FILES_TOTAL = 5000`, `FILES_SAVED_LIMIT = 20`; `PICKER_SESSION_LIMIT = 200`; `STATUS_TTL = 5000ms` (`ROOT_TTL = 30000ms`); `Find in Path` `500` results (`--max-count 200` per file, grep fallback `5000` files); `Go to File` `300` results; `Timeline` `30` commits; Cat garden `GARDEN_MAX_CATS = 40`, `NARROW_W = 420`, `MIN_FIELD_H = 192`, fallback `COMPACT_MAX_ROWS = 100`.
- **Fresh-build pitfalls**:
  - Copy `themes/board-readable-dark.json` too — `layouts/board.json` references `"board-readable-dark"`.
  - Herdr blocks imports outside a mod's folder: edit `mods/board-common/` and run `node scripts/sync-common.mjs` rather than editing `_common/` directly.
  - Never hand-edit `cats.svg` or `garden.svg`; run `node scripts/build-cat-sheet.mjs` (`tests/garden.test.mjs` checks equality).
  - `board-todo` starts with no folder (`props.folder` is unset in `layouts/board.json`), so click `📁` in the panel header to choose one.
  - `board-usage` costs are estimates from hardcoded Anthropic token rates and one flat Codex rate (`usage.py`).
  - Remote spaces (`space.machine` set) are unsupported in `board-changes`, `board-timeline`, `board-usage`, `board-find-in-path`, `board-goto-file`, `board-ide-menu`, and `board-files` browser-open.
- **Setup assumptions**: `git` on `PATH` for git panels/worktrees/search; `python3` for `board-usage` and `board-picker` sessions; `rg` optional (`board-find-in-path` falls back to `git ls-files` + `grep`).
- **Dormant/passive details**: `phase` (`design`/`implement`/`review`/`test`) and `status === "error"` are wired in `garden.js` / `garden-view.js`, but Herdr `agents()` does not report them today; ground wanderers (`wander-0..2`) are non-clickable and always face right (GPUI `.loop` has no turnaround flip); hidden-window pause depends on `window()?.visible` (mostly `true` on Wayland); `board-menu`'s `pane` and `global` items from `menu@0.1.16` are unused by `board`.

## Done when

- `herdr-app check mods/<name>` passes for all 14 `board*` mods (`board`, `board-changes`, `board-files`, `board-find-in-path`, `board-goto-file`, `board-ide-menu`, `board-menu`, `board-picker`, `board-preview`, `board-session`, `board-timeline`, `board-todo`, `board-usage`, `board-worktree`).
- `herdr-app do layout.switch --name board` renders the `board-readable-dark` window with the Cat garden showing one plot per space and one cat per terminal.
- Clicking a cat (or Kanban card after toggling `고양이 정원 / 칸반`) focuses its terminal; `움직임 켬/끔`, `Files` (`cmd-shift-b`), and `KO | EN` toggles work; clicking a dirty file or file tree entry opens `board-preview`.
- Both test suites pass: `node --test tests/*.test.mjs` and `python3 -m unittest discover -s tests`.

## Install

```sh
cp -R layouts/board.json ~/.config/herdr-app/layouts/
cp -R themes/board-readable-dark.json ~/.config/herdr-app/themes/
cp -R mods/board*/ ~/.config/herdr-app/mods/
herdr-app do layout.switch --name board
```

Merge `keys.json` (at the repo root) into your own `~/.config/herdr-app/keys.json`:

```json
{
  "layout:board": {
    "cmd-p": "mod.open:board-picker",
    "cmd-shift-f": "mod.open:board-find-in-path",
    "cmd-shift-o": "mod.open:board-goto-file",
    "cmd-d": "board.grid-split",
    "cmd-shift-b": "layout.toggle:board-files-column",
    "cmd-1": "board.path-tab-1",
    "cmd-2": "board.path-tab-2",
    "cmd-3": "board.path-tab-3",
    "cmd-4": "board.path-tab-4",
    "cmd-5": "board.path-tab-5",
    "cmd-6": "board.path-tab-6",
    "cmd-7": "board.path-tab-7",
    "cmd-8": "board.path-tab-8",
    "cmd-9": "board.path-tab-9"
  }
}
```
