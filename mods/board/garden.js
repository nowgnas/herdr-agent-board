// 고양이 정원의 순수 로직: 상태 저장소, 스페이스별 정원 칸(plot) 배치, 칸 안 고양이 자리(목표 좌표 —
// 네이티브 트랜지션이 따라감), 상태별 자세, 배경 장면(하늘·땅·소품)과 산책 고양이 길.
// herdr/gpui를 import하지 않으므로 node:test로 그대로 검사할 수 있습니다(tests/garden.test.mjs).
// 그리기는 garden-view.js가 맡습니다.
//
// 구조: Herdr 스페이스 하나 = 정원 칸 하나(이름표 = 스페이스 이름), 그 스페이스의 터미널(agents() 항목) 하나 =
// 고양이 한 마리. 칸 안은 왼쪽이 "쉼터"(대기·완료 고양이가 방석에서 쉼), 오른쪽이 "잔디밭"(작업 중·승인 대기
// 고양이가 돌아다님)이라, 상태가 바뀌면 고양이가 칸을 가로질러 걸어갑니다.
import { AGENT_COATS, CELL } from "./cat-sprites.js";

// 확인된 작업 단계. agents()에는 아직 단계 정보가 없으므로 지금은 항상 null이지만, 에이전트 정보에
// phase: "design"|"implement"|"review"|"test"가 생기면 상태 문구에 그대로 씁니다(추측은 하지 않음).
export const PHASES = ["design", "implement", "review", "test"];

// ---- 상태 저장소: {id, status, phase|null, progress?, space} ----

const clampProgress = v => Math.max(0, Math.min(100, Math.round(v)));
// agents()의 한 항목을 저장소 항목으로. 확인되지 않은 값은 추측하지 않고 버립니다.
// space(스페이스 id)는 어느 정원 칸에 그릴지 정하는 추가 필드입니다.
export function toEntry(agent) {
  const entry = { id: agent.address, status: agent.status ?? null, phase: PHASES.includes(agent.phase) ? agent.phase : null };
  if (typeof agent.progress === "number" && Number.isFinite(agent.progress)) entry.progress = clampProgress(agent.progress);
  entry.space = agent.space ?? null;
  return entry;
}
const sameEntry = (a, b) => a.status === b.status && a.phase === b.phase && a.progress === b.progress && a.space === b.space;

export function createStore() { return { entries: new Map(), order: [] }; }
// 최신 목록으로 저장소를 갱신하고 무엇이 바뀌었는지 돌려줍니다. 마지막 호출이 항상 이깁니다.
export function applyAgents(store, list) {
  const next = new Map(), changed = [], added = [];
  for (const agent of list) {
    const entry = toEntry(agent), prev = store.entries.get(entry.id);
    if (!prev) added.push(entry.id); else if (!sameEntry(prev, entry)) changed.push(entry.id);
    next.set(entry.id, prev && sameEntry(prev, entry) ? prev : entry);
  }
  const removed = [...store.entries.keys()].filter(id => !next.has(id));
  store.entries = next;
  store.order = list.map(a => a.address);
  return { changed, added, removed };
}

// ---- 상태 → 자리·자세·문구(확인된 신호만) ----

// 쉼터(rest): 대기·완료. 잔디밭(lawn): 작업 중·승인 대기·에러·모르는 상태.
export const sideOf = entry => (entry?.status === "idle" || entry?.status === "done" ? "rest" : "lawn");
// 자세: 대기 → 잠, 완료 → 기쁨(+깃발), 승인 대기 → 놀람(+'! 승인 대기' 말풍선), 작업 중 → 걷기,
// 에러 → 놀람(+에러 표시; 지금 데이터에는 에러 신호가 없음), 그 밖(모름) → 앉기.
export function poseOf(entry) {
  switch (entry?.status) {
    case "idle": return "sleep";
    case "done": return "happy";
    case "blocked": return "alert";
    case "working": return "walk";
    case "error": return "alert";
    default: return "sit";
  }
}
export const needsApproval = entry => entry?.status === "blocked";
// 에러 표시는 실제 에러 신호(status === "error")에만. 승인 대기는 에러가 아닙니다.
export const hasError = entry => entry?.status === "error";
// 진행률: 에이전트가 직접 알려준 값, 아니면 완료(=100)만 확정값. 나머지는 모름(null).
export function progressOf(entry) {
  if (typeof entry?.progress === "number") return entry.progress;
  if (entry?.status === "done") return 100;
  return null;
}
// 상태 문구 [ko, en] — 단계가 없으면 "작업 중 · 단계 미지정"처럼 모른다고 그대로 씁니다.
const PHASE_WORD = { design: ["설계", "Design"], implement: ["구현", "Implement"], review: ["리뷰", "Review"], test: ["테스트", "Test"] };
export function statusText(entry) {
  const phase = PHASE_WORD[entry?.phase];
  switch (entry?.status) {
    case "working": return phase ? [`작업 중 · ${phase[0]}`, `Working · ${phase[1]}`] : ["작업 중 · 단계 미지정", "Working · phase unknown"];
    case "blocked": return phase ? [`승인 대기 · ${phase[0]}`, `Needs approval · ${phase[1]}`] : ["승인 대기 · 단계 미지정", "Needs approval · phase unknown"];
    case "done": return ["완료", "Done"];
    case "idle": return ["대기 · 쉬는 중", "Idle · resting"];
    case "error": return ["에러", "Error"];
    default: return ["상태 모름", "Unknown status"];
  }
}

// ---- 스페이스 → 정원 칸 ----

// spaces() 순서대로 정원 칸을 만들고, spaces()에 없는 스페이스의 에이전트가 있으면(예: 원격) 그 이름으로 뒤에 붙입니다.
// 돌려주는 값: [{key: 스페이스 id, name}]
export function gardenSpaces(spaces, agents) {
  const out = (spaces ?? []).map(s => ({ key: s.id, name: s.name }));
  const seen = new Set(out.map(s => s.key));
  for (const a of agents ?? []) {
    const key = a.space ?? null;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, name: a.space_name ?? String(key ?? "?") });
  }
  return out;
}

// 칸별 고양이 목록(쉼터·잔디밭, 저장소 순서 = Herdr의 스페이스·탭·패널 순서)
export function groupBySpace(store, spaceList) {
  const groups = spaceList.map(s => ({ ...s, rest: [], lawn: [] }));
  const byKey = new Map(groups.map(g => [g.key, g]));
  for (const id of store.order) {
    const entry = store.entries.get(id);
    if (!entry) continue;
    let g = byKey.get(entry.space);
    if (!g) { g = { key: entry.space, name: String(entry.space ?? "?"), rest: [], lawn: [] }; groups.push(g); byKey.set(g.key, g); }
    g[sideOf(entry)].push(entry);
  }
  return groups;
}

// ---- 배치 ----
//
// 정원 필드(board-cards 블록에서 툴바를 뺀 영역) 위에서 아래로: 하늘(SKY_H, 해·구름·언덕·나무·울타리) →
// 잔디(정원 칸들) → 땅(GROUND_H, 흙길·소품·산책 고양이). 정원 칸은 잔디 영역 안에만 놓입니다.
export const SKY_H = 40, GROUND_H = 30, PAD = 6, GAP = 6, LAWN_TOP = 4, LAWN_BOTTOM = 2;
export const PLOT_HEADER = 20, SLOT_INSET = 4, SLOT_BOTTOM = 4;
// 에이전트가 이보다 많으면 정원 대신 간단한 목록(움직임 없음, 앞쪽 COMPACT_MAX_ROWS줄만)으로 보여 줍니다.
export const GARDEN_MAX_CATS = 40, COMPACT_MAX_ROWS = 100;

// 고양이 칸 크기 단계. 칸이 붐비면 그 칸만 작은 단계를 씁니다(한 칸 안에서는 모두 같은 크기).
// 모든 단계에 말풍선 줄(lane)이 있어 '! 승인 대기' 전체 글자가 고양이 칸 안에 들어갑니다(bubbleSize).
// - full:    말풍선 줄(12) + 스프라이트(40) + 이름표(13) + 상태 문구(9) + 진행 막대(1+3)
// - compact: 말풍선 줄 + 스프라이트(30) + 짧은 이름표 + 진행 막대(상태는 툴팁)
// - mini:    말풍선 줄 + 스프라이트(30) + 진행 막대(이름·상태는 툴팁)
export const TIERS = [
  { key: "full", w: 80, h: 78, lane: 12, sprite: CELL, bubbleSize: 8.5 },
  { key: "compact", w: 56, h: 58, lane: 11, sprite: CELL * 0.75, bubbleSize: 7 },
  { key: "mini", w: 46, h: 46, lane: 11, sprite: CELL * 0.75, bubbleSize: 7 },
];
export const FULL = TIERS[0], MINI = TIERS[TIERS.length - 1];
// 빈 칸도 이름표와 "빈 자리" 안내가 들어가는 폭
export const MIN_PLOT_W = 104;
// 칸 한 줄의 최소 높이(가장 작은 고양이 한 줄)
export const MIN_PLOT_H = PLOT_HEADER + MINI.h + SLOT_BOTTOM;
// 이보다 좁거나 낮으면(기본 크기 고양이 한 줄이 안 들어가면) 간단한 목록
export const NARROW_W = 420;
export const MIN_FIELD_H = SKY_H + GROUND_H + LAWN_TOP + LAWN_BOTTOM + PLOT_HEADER + FULL.h + SLOT_BOTTOM;

// 잔디 영역(정원 칸들이 놓이는 곳)
export function lawnArea(width, height) {
  return { x: PAD, y: SKY_H + LAWN_TOP, w: Math.max(0, width - 2 * PAD), h: Math.max(0, height - SKY_H - GROUND_H - LAWN_TOP - LAWN_BOTTOM) };
}

// 칸 크기(w×h)에서 tier 고양이 칸 격자: 줄 수·열 수
export function plotGrid(w, h, tier) {
  return { rows: Math.max(0, Math.floor((h - PLOT_HEADER - SLOT_BOTTOM) / tier.h)), cols: Math.max(0, Math.floor((w - 2 * SLOT_INSET) / tier.w)) };
}
// 쉼터는 왼쪽부터, 잔디밭은 오른쪽부터 열을 채우므로 필요한 열 = 쉼터 열 + 잔디밭 열.
// 칸 폭과 고양이 크기는 "고양이 수"만으로 정합니다: n마리가 쉼터·잔디밭에 어떻게 나뉘어도 들어가는 열 수(가장 나쁜 경우).
// 그래서 상태가 바뀌어도(쉼터 ↔ 잔디밭) 칸 폭·고양이 크기는 그대로이고, 그 칸의 고양이만 걸어갑니다.
export function colsWorst(n, rows) {
  let worst = 0;
  for (let a = 0; a <= n; a++) worst = Math.max(worst, Math.ceil(a / rows) + Math.ceil((n - a) / rows));
  return worst;
}
const colsNeeded = (group, rows) => colsWorst(group.rest.length + group.lawn.length, rows);
export function fitsTier(group, w, h, tier) {
  const { rows, cols } = plotGrid(w, h, tier);
  return rows >= 1 && colsNeeded(group, rows) <= cols;
}
// w×h 칸에 이 고양이들이 들어가는 가장 큰 단계, 없으면 null
export const tierFor = (group, w, h) => TIERS.find(t => fitsTier(group, w, h, t)) ?? null;
// tier로 고양이를 다 넣는 데 필요한 칸 폭
function needWidth(group, tier, h) {
  const { rows } = plotGrid(Infinity, h, tier);
  if (rows < 1) return Infinity;
  return Math.max(MIN_PLOT_W, colsNeeded(group, rows) * tier.w + 2 * SLOT_INSET);
}

// 한 줄에 놓을 칸들의 폭. 모두 기본(full) 크기로 같은 폭에 들어가면 같은 폭(칸이 움직이지 않음).
// 아니면 고양이가 가장 많은 칸부터 한 단계씩 작은 고양이로 바꾸며 필요한 폭을 맞추고, 남는 폭은 고르게 나눕니다.
// 가장 작은 고양이로도 안 되면 null.
function rowWidths(groups, total, h) {
  if (!groups.length) return [];
  const equal = total / groups.length;
  if (equal >= MIN_PLOT_W && groups.every(g => fitsTier(g, equal, h, FULL))) return groups.map(() => equal);
  const level = groups.map(() => 0), need = i => needWidth(groups[i], TIERS[level[i]], h);
  for (;;) {
    const widths = groups.map((_g, i) => need(i)), sum = widths.reduce((a, b) => a + b, 0);
    if (sum <= total) {
      if (widths.every(w => w <= equal)) return groups.map(() => equal);
      const extra = (total - sum) / groups.length;
      return widths.map(w => w + extra);
    }
    let pick = -1;
    const cats = i => groups[i].rest.length + groups[i].lawn.length;
    groups.forEach((_g, i) => {
      if (level[i] >= TIERS.length - 1) return;
      if (pick < 0 || cats(i) > cats(pick) || (cats(i) === cats(pick) && widths[i] > widths[pick])) pick = i;
    });
    if (pick < 0) return null;
    level[pick]++;
  }
}

// 정원 칸 배치: 먼저 한 줄에 모두, 안 되면 두 줄·세 줄…(줄마다 칸 수를 고르게). 어떻게 해도 안 되면 null.
// 돌려주는 값: [{key, name, x, y, w, h, tier, rest, lawn}]
export function layoutPlots(width, height, groups) {
  const area = lawnArea(width, height);
  if (!groups.length) return [];
  for (let rows = 1; rows <= groups.length; rows++) {
    const rowH = (area.h - GAP * (rows - 1)) / rows;
    if (rowH < MIN_PLOT_H) break;
    const per = Math.ceil(groups.length / rows), plots = [];
    let ok = true;
    for (let r = 0; r < rows && ok; r++) {
      const chunk = groups.slice(r * per, (r + 1) * per);
      if (!chunk.length) continue;
      const widths = rowWidths(chunk, area.w - GAP * (chunk.length - 1), rowH);
      if (!widths) { ok = false; break; }
      let x = area.x;
      const y = area.y + r * (rowH + GAP);
      chunk.forEach((g, i) => {
        const w = widths[i];
        plots.push({ ...g, x, y, w, h: rowH, tier: (tierFor(g, w, rowH) ?? MINI).key });
        x += w + GAP;
      });
    }
    if (ok) return plots;
  }
  return null;
}

const tierByKey = key => TIERS.find(t => t.key === key) ?? MINI;
// 칸 안 고양이 자리: 쉼터 i번째는 왼쪽부터 열 단위(위→아래), 잔디밭 j번째는 오른쪽부터.
// 돌려주는 값: {x, y, w, h, tier}
export function slotIn(plot, side, i) {
  const tier = tierByKey(plot.tier), { rows: r } = plotGrid(plot.w, plot.h, tier), rows = Math.max(1, r);
  const col = Math.floor(i / rows), row = i % rows;
  const x = side === "rest" ? plot.x + SLOT_INSET + col * tier.w : plot.x + plot.w - SLOT_INSET - (col + 1) * tier.w;
  return { x: Math.round(x), y: Math.round(plot.y + PLOT_HEADER + row * tier.h), w: tier.w, h: tier.h, tier: tier.key };
}

// 정원 대신 목록으로 보여 줄 이유: "narrow"(창이 좁거나 낮아 기본 고양이 한 줄이 안 들어감),
// "many"(GARDEN_MAX_CATS 초과), "crowded"(작은 고양이·넓힌 칸·여러 줄로도 다 못 넣음), 정원을 그려도 되면 null.
export const isNarrow = size => !size || size.width < NARROW_W || size.height < MIN_FIELD_H;
export function fallbackReason(size, store, spaceList = []) {
  if (isNarrow(size)) return "narrow";
  if (store.order.length > GARDEN_MAX_CATS) return "many";
  return layoutPlots(size.width, size.height, groupBySpace(store, spaceList)) ? null : "crowded";
}

// ---- 정원(고양이들) ----
//
// 움직임은 Herdr의 네이티브 모션이 맡습니다. 여기서는 "어디로 가야 하는지"(목표 좌표)와
// "지금 걷는 중으로 보여야 하는지"(walkUntil)만 계산합니다. 프레임마다 위치를 계산하지 않습니다.
// 목표가 바뀌면 화면 요소의 left/top이 새 값이 되고, .transition("left"/"top", WALK_MS)이 GPUI 안에서 그 사이를
// 이어 줍니다. 걷는 도중에 또 바뀌면 네이티브 트랜지션이 지금 위치에서 새 목표로 다시 향하므로 항상 마지막 상태가 이깁니다.

// 상태가 바뀐 고양이가 새 자리까지 걷는 시간(네이티브 트랜지션 길이). 1초보다 짧게.
export const WALK_MS = 700;
// 걷기 자세를 도착 자세로 되돌리는 한 번짜리 타이머의 여유
export const SETTLE_SLACK_MS = 60;

export function hashCode(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
export const coatFor = id => hashCode(String(id)) % AGENT_COATS.length;

export function createGarden() { return { cats: new Map(), size: null, plots: [] }; }

// 지금 고양이 수에 맞춘 칸 배치. 다 못 넣으면(목록으로 보여 줄 때) 빈 배열.
function plotsFor(g, store, spaceList) {
  if (!g.size) return [];
  return layoutPlots(g.size.width, g.size.height, groupBySpace(store, spaceList)) ?? [];
}

// 저장소의 최신 상태로 고양이 목표를 다시 정합니다(now: ms 시계).
// animate=true이고 목표가 바뀌었으면 그 고양이는 now+WALK_MS까지 "걷는 중"입니다.
// animate=false(움직임 끔·창 숨김·크기 변경)면 걷지 않고 그 자리에 바로 섭니다.
export function syncGarden(g, store, { now = 0, animate = true, spaces = g.spaces ?? [] } = {}) {
  g.spaces = spaces;
  // 칸 배치가 없어(목록으로 볼 때) 아래 루프를 안 거쳐도 cat.entry는 최신 상태여야 합니다.
  for (const [id, cat] of [...g.cats]) {
    const entry = store.entries.get(id);
    if (entry) cat.entry = entry; else g.cats.delete(id);
  }
  g.plots = plotsFor(g, store, spaces);
  for (const plot of g.plots) for (const side of ["rest", "lawn"]) plot[side].forEach((entry, i) => {
    const p = slotIn(plot, side, i);
    let cat = g.cats.get(entry.id);
    if (!cat) {
      // 처음 보는 고양이는 제자리에서 시작합니다(첫 화면에서 우르르 걷지 않게).
      cat = { id: entry.id, x: p.x, y: p.y, facing: side === "rest" ? -1 : 1, walkUntil: 0, row: coatFor(entry.id) };
      g.cats.set(entry.id, cat);
    } else if (cat.x !== p.x || cat.y !== p.y) {
      if (p.x !== cat.x) cat.facing = p.x < cat.x ? -1 : 1;
      cat.walkUntil = animate ? now + WALK_MS : 0;
      cat.x = p.x; cat.y = p.y;
    }
    cat.entry = entry; cat.space = plot.key; cat.side = side;
    cat.w = p.w; cat.h = p.h; cat.tier = p.tier;
  });
  return g;
}

// 크기가 바뀌면 칸을 다시 계산하고 고양이를 새 자리에 바로 세웁니다(크기 변경은 걷지 않음).
export function resizeGarden(g, width, height, store, spaces) {
  if (g.size && g.size.width === width && g.size.height === height) return false;
  g.size = { width, height };
  if (store) syncGarden(g, store, { animate: false, spaces: spaces ?? g.spaces ?? [] });
  return true;
}

export const isWalking = (cat, now) => cat.walkUntil > now;
// 아직 걷는 고양이가 있으면 마지막 고양이가 도착할 때까지 남은 ms, 없으면 null.
export function settleDelay(g, now) {
  let until = 0;
  for (const cat of g.cats.values()) if (cat.walkUntil > until) until = cat.walkUntil;
  return until > now ? until - now : null;
}
// 움직임을 끄면 걷던 고양이를 모두 그 자리에 세웁니다.
export function settleGarden(g) { for (const cat of g.cats.values()) cat.walkUntil = 0; }

// 지금 보여 줄 자세: 걷는 중(자리 이동)이면 "walk", 아니면 상태 자세(poseOf).
export const currentPose = (cat, now) => (isWalking(cat, now) ? "walk" : poseOf(cat.entry));

// ---- 배경 장면 ----
//
// 하늘: 해(왼쪽), 구름 셋(천천히 좌우로 떠다님 — 네이티브 loop), 먼 언덕, 나무 둘, 흰 울타리, 울타리 앞 덤불 둘.
// 땅: 흙길 타일, 소품(자전거·우체통·연못·물뿌리개·화분), 그 사이 빈 길을 산책 고양이가 왕복합니다.
// 산책 고양이는 땅 줄에만 있어 정원 칸(에이전트 고양이)과 겹치지 않습니다.
export function skyLayout(width) {
  return {
    sun: { x: 14, y: 3 },
    clouds: [
      { name: "cloud", x: Math.round(width * 0.2), y: 3, drift: 26, period: 14000 },
      { name: "cloudS", x: Math.round(width * 0.52), y: 9, drift: 34, period: 18000 },
      { name: "cloud", x: Math.round(width * 0.78), y: 5, drift: 22, period: 16000 },
    ].filter(c => c.x + 60 < width),
    trees: [Math.round(width * 0.36), Math.round(width * 0.66)].filter(x => x + 30 < width),
    bushes: [Math.round(width * 0.5), Math.round(width * 0.88)].filter(x => x + 34 < width),
  };
}

// 소품 이름과 표시 크기(prop 픽셀 × 2)는 garden-sprites.js의 PROPS를 따릅니다. 여기서는 자리(x)만.
export const GROUND_PROPS = [
  { name: "bicycle", at: 0, dx: 10 },
  { name: "mailbox", at: 0.27 },
  { name: "pond", at: 0.47 },
  { name: "can", at: 0.68 },
  { name: "pot", at: 1, dx: -34 },
];
export const WANDERERS = 3, WANDER_SPEED = 22, WANDER_SIZE = CELL * 0.75; // px/s, 산책 고양이 표시 크기
// propW(name) → 소품 표시 폭. 소품 사이 빈 구간마다 한 마리씩, 긴 구간부터 n마리까지 왕복 길.
export function groundLayout(width, height, propW, n = WANDERERS) {
  const top = height - GROUND_H;
  const props = GROUND_PROPS.map(p => {
    const w = propW(p.name);
    const x = Math.round(p.at === 1 ? width + p.dx : p.at === 0 ? p.dx : width * p.at - w / 2);
    return { name: p.name, x, w };
  }).filter(p => p.x >= 0 && p.x + p.w <= width).sort((a, b) => a.x - b.x);
  const free = [];
  let start = 4;
  for (const p of props) { if (p.x - 4 > start) free.push([start, p.x - 4]); start = Math.max(start, p.x + p.w + 4); }
  if (width - 4 > start) free.push([start, width - 4]);
  const paths = free.map(([s, e]) => [Math.round(s), Math.round(e - WANDER_SIZE)])
    .filter(([from, to]) => to - from >= WANDER_SIZE)
    .sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]) || p[0] - q[0])
    .slice(0, n)
    .sort((p, q) => p[0] - q[0])
    .map(([from, to], i) => ({ id: `wander-${i}`, y: top, from, to, size: WANDER_SIZE,
      period: Math.max(5000, Math.round(2 * (to - from) / WANDER_SPEED * 1000)) }));
  return { top, props, paths };
}
