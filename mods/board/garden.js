// 고양이 정원의 순수 로직: 상태 저장소, 상태→구역 매핑, 구역 배치, 고양이 목표 좌표(네이티브 트랜지션이 따라감),
// 배경 고양이 길. herdr/gpui를 import하지 않으므로 node:test로 그대로 검사할 수 있습니다
// (tests/garden.test.mjs). 그리기는 garden-view.js가 맡습니다.
import { FRAME, AGENT_COATS, CELL, wanderRow } from "./cat-sprites.js";

// 확인된 작업 단계. agents()에는 아직 단계 정보가 없으므로 지금은 항상 null이지만,
// 에이전트 정보에 phase: "design"|"implement"|"review"|"test"가 생기면 그대로 해당 구역으로 갑니다.
export const PHASES = ["design", "implement", "review", "test"];

// 구역. "unassigned"는 단계가 확인되지 않은 작업 중/승인 대기 에이전트가 머무는 중립 마당,
// "error"는 실제 에러 신호(status === "error")만 들어가는 구석입니다 — 승인 대기는 넣지 않습니다.
export const ZONES = [
  { key: "idle", ko: "대기", en: "Idle" },
  { key: "design", ko: "설계", en: "Design" },
  { key: "implement", ko: "구현", en: "Implement" },
  { key: "review", ko: "리뷰", en: "Review" },
  { key: "test", ko: "테스트", en: "Test" },
  { key: "done", ko: "완료", en: "Done" },
  { key: "unassigned", ko: "단계 미지정", en: "Phase unknown" },
  { key: "error", ko: "에러/막힘", en: "Error / stuck" },
];
export const TOP_ZONES = ["idle", "design", "implement", "review", "test", "done"];

// ---- 상태 저장소: {id, status, phase|null, progress?} ----

const clampProgress = v => Math.max(0, Math.min(100, Math.round(v)));
// agents()의 한 항목을 저장소 항목으로. 확인되지 않은 값은 추측하지 않고 버립니다.
export function toEntry(agent) {
  const entry = { id: agent.address, status: agent.status ?? null, phase: PHASES.includes(agent.phase) ? agent.phase : null };
  if (typeof agent.progress === "number" && Number.isFinite(agent.progress)) entry.progress = clampProgress(agent.progress);
  return entry;
}
const sameEntry = (a, b) => a.status === b.status && a.phase === b.phase && a.progress === b.progress;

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

// ---- 상태 → 구역 ----

export function zoneFor(entry) {
  switch (entry?.status) {
    case "error": return "error";            // 실제 에러 신호만
    case "done": return "done";
    case "idle": return "idle";
    case "working":
    case "blocked": return entry.phase && PHASES.includes(entry.phase) ? entry.phase : "unassigned";
    default: return "unassigned";
  }
}
export const needsApproval = entry => entry?.status === "blocked";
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
    case "idle": return ["대기", "Idle"];
    case "error": return ["에러", "Error"];
    default: return ["상태 모름", "Unknown status"];
  }
}

// ---- 배치 ----

export const PAD = 6, GAP = 6, HEADER = 18;
export const CAT_W = 72, CAT_H = 66;   // 고양이 한 칸: 스프라이트(32) + 이름표 + 상태 + 진행 막대
// 이보다 많으면 정원 대신 간단한 목록(움직임 없음, 앞쪽 COMPACT_MAX_ROWS줄만)으로 보여 줍니다.
export const GARDEN_MAX_CATS = 40, COMPACT_MAX_ROWS = 100;

// 고양이 칸 크기 단계. 한 구역에 고양이가 많으면 들어갈 때까지 작은 칸을 씁니다(구역 안에서는 모두 같은 크기).
// - full:    스프라이트 + 이름표 + 상태 + 진행 막대
// - compact: 스프라이트 + 짧은 이름표 + 진행 막대(상태는 툴팁)
// - mini:    스프라이트 + 진행 막대(이름·상태는 툴팁) — 스프라이트(32px)보다 작아지지 않아 한 마리씩 누를 수 있습니다.
export const TIERS = [
  { key: "full", w: CAT_W, h: CAT_H },
  { key: "compact", w: 48, h: 50 },
  { key: "mini", w: 36, h: 35 },
];
export const MINI = TIERS[TIERS.length - 1];

// 구역 안 고양이 칸 격자. 고양이 한 칸이 통째로 들어가는 줄·칸만 셉니다.
// 위는 구역 이름 줄 + '! 승인 대기' 말풍선 자리, 양옆 4px, 아래 2px를 비웁니다.
export const BUBBLE_LANE = 8, SLOT_INSET = 4, SLOT_BOTTOM = 2;
export function zoneGrid(rect, tier = TIERS[0]) {
  const aw = rect.w - 2 * SLOT_INSET, ah = rect.h - HEADER - BUBBLE_LANE - SLOT_BOTTOM;
  const cols = Math.max(0, Math.floor(aw / tier.w)), rows = Math.max(0, Math.floor(ah / tier.h));
  return { aw, ah, cols, rows, capacity: cols * rows };
}
// n마리가 들어가는 가장 큰 칸, 가장 작은 칸으로도 안 되면 null
export const tierFor = (rect, n) => TIERS.find(t => zoneGrid(rect, t).capacity >= n) ?? null;

// 빈 구역도 이름과 기본 고양이 한 마리가 들어가는 폭은 남깁니다.
export const MIN_ZONE_W = CAT_W + 2 * SLOT_INSET;
// 높이 h인 구역에 가장 작은 칸으로 n마리를 넣는 데 필요한 폭
function widthFor(n, h) {
  const rows = zoneGrid({ w: Infinity, h }, MINI).rows;
  if (!n) return MIN_ZONE_W;
  if (rows < 1) return Infinity;
  return Math.max(MIN_ZONE_W, Math.ceil(n / rows) * MINI.w + 2 * SLOT_INSET);
}
// 한 줄(위 줄 또는 아래 줄)의 구역 폭. 기본 폭으로 다 들어가면 그대로(구역이 움직이지 않음),
// 아니면 각 구역에 필요한 폭을 먼저 주고 남는 폭을 고르게 나눕니다. 그래도 모자라면 null.
function rowWidths(keys, base, total, h, counts) {
  const n = k => counts?.get(k) ?? 0;
  if (keys.every((k, i) => !n(k) || tierFor({ w: base[i], h }, n(k)))) return base;
  const need = keys.map(k => widthFor(n(k), h)), sum = need.reduce((a, b) => a + b, 0);
  if (sum > total) return null;
  const extra = (total - sum) / keys.length;
  return need.map(w => w + extra);
}

// 위 줄: 대기·설계·구현·리뷰·테스트·완료, 아래 줄: 단계 미지정 마당 + 에러/막힘 구석.
// counts(구역 → 고양이 수)를 주면 붐비는 구역을 넓히고, 어떻게 해도 안 들어가면 null을 돌려줍니다.
export function zoneRects(width, height, counts = null) {
  const innerW = Math.max(0, width - 2 * PAD), innerH = Math.max(0, height - 2 * PAD - GAP);
  const topH = Math.round(innerH * 0.56), bottomH = innerH - topH;
  const topTotal = innerW - GAP * (TOP_ZONES.length - 1), colW = topTotal / TOP_ZONES.length;
  const errW = Math.max(colW, Math.round(innerW * 0.2)), lawnW = innerW - errW - GAP;
  const top = rowWidths(TOP_ZONES, TOP_ZONES.map(() => colW), topTotal, topH, counts);
  const bottom = rowWidths(["unassigned", "error"], [lawnW, errW], innerW - GAP, bottomH, counts);
  if (!top || !bottom) return null;
  const rects = {};
  let x = PAD;
  TOP_ZONES.forEach((key, i) => { rects[key] = { x, y: PAD, w: top[i], h: topH }; x += top[i] + GAP; });
  const y = PAD + topH + GAP;
  rects.unassigned = { x: PAD, y, w: bottom[0], h: bottomH };
  rects.error = { x: PAD + bottom[0] + GAP, y, w: bottom[1], h: bottomH };
  return rects;
}

// 구역 → 고양이 수
export function zoneCounts(store) {
  const counts = new Map();
  for (const id of store.order) {
    const entry = store.entries.get(id);
    if (!entry) continue;
    const zone = zoneFor(entry);
    counts.set(zone, (counts.get(zone) ?? 0) + 1);
  }
  return counts;
}

// 구역 안 i번째(전체 n마리) 고양이 칸: 왼쪽 위 좌표와 칸 크기. n마리가 들어가는 가장 큰 칸(tierFor)을
// 쓰고, 칸끼리 겹치지 않는 격자이며, 한 줄에 다 들어가면 가운데 정렬합니다. 가장 작은 칸으로도
// 안 들어가는 n은 정원으로 그리지 않으므로(fallbackReason) 그때의 좌표는 마지막 칸에 붙여 둘 뿐입니다.
export function slotPoint(rect, i, n) {
  const tier = tierFor(rect, n) ?? MINI;
  const { aw, cols: c, rows: r } = zoneGrid(rect, tier), cols = Math.max(1, c), rows = Math.max(1, r);
  const used = Math.min(n, cols), offX = Math.max(0, (aw - used * tier.w) / 2);
  const col = Math.min(i, cols * rows - 1) % cols, row = Math.min(Math.floor(i / cols), rows - 1);
  return { x: Math.round(rect.x + SLOT_INSET + offX + col * tier.w), y: Math.round(rect.y + HEADER + BUBBLE_LANE + row * tier.h),
    w: tier.w, h: tier.h, tier: tier.key };
}

// 좁은 창: 기본 고양이 한 마리도 통째로 들어가지 않는 구역이 하나라도 있으면(같은 폭 구역으로 계산).
export const isNarrow = size => !size || Object.values(zoneRects(size.width, size.height)).some(r => zoneGrid(r).capacity < 1);

// 정원 대신 목록으로 보여 줄 이유: "narrow"(구역이 고양이보다 작음), "many"(GARDEN_MAX_CATS 초과),
// "crowded"(가장 작은 칸·넓힌 구역으로도 어떤 구역에 다 못 넣음), 정원을 그려도 되면 null.
export function fallbackReason(size, store) {
  if (isNarrow(size)) return "narrow";
  if (store.order.length > GARDEN_MAX_CATS) return "many";
  return zoneRects(size.width, size.height, zoneCounts(store)) ? null : "crowded";
}

// ---- 정원(고양이들) ----
//
// 움직임은 Herdr의 네이티브 모션이 맡습니다. 여기서는 "어디로 가야 하는지"(목표 좌표)와
// "지금 걷는 중으로 보여야 하는지"(walkUntil)만 계산합니다. 프레임마다 위치를 계산하지 않습니다.
// - 에이전트 고양이: 목표가 바뀌면 화면 요소의 left/top이 새 값이 되고,
//   .transition("left"/"top", WALK_MS)이 GPUI 안에서 그 사이를 이어 줍니다. 걷는 도중에 또 바뀌면
//   네이티브 트랜지션이 지금 위치에서 새 목표로 다시 향하므로 항상 마지막 상태가 이깁니다.
// - 배경 고양이: wanderPaths()가 정한 길을 .loop("left")로 왕복합니다(스크립트 개입 없음).

// 상태가 바뀐 고양이가 새 자리까지 걷는 시간(네이티브 트랜지션 길이). 1초보다 짧게.
export const WALK_MS = 700;
// 걷기 자세를 앉기로 되돌리는 한 번짜리 타이머의 여유
export const SETTLE_SLACK_MS = 60;

export function hashCode(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
export const coatFor = id => hashCode(String(id)) % AGENT_COATS.length;

export function createGarden() { return { cats: new Map(), size: null, rects: null }; }

// 지금 고양이 수에 맞춘 구역(붐비면 넓힘). 다 못 넣으면 같은 폭 구역(그때는 목록으로 보여 줌).
function layoutRects(g, store) {
  if (!g.size) return null;
  const { width, height } = g.size;
  return zoneRects(width, height, zoneCounts(store)) ?? zoneRects(width, height);
}

// 저장소의 최신 상태로 고양이 목표를 다시 정합니다(now: ms 시계).
// animate=true이고 목표가 바뀌었으면 그 고양이는 now+WALK_MS까지 "걷는 중"입니다.
// animate=false(움직임 끔·창 숨김·크기 변경)면 걷지 않고 그 자리에 바로 섭니다.
export function syncGarden(g, store, { now = 0, animate = true } = {}) {
  for (const id of [...g.cats.keys()]) if (!store.entries.has(id)) g.cats.delete(id);
  g.rects = layoutRects(g, store);
  const byZone = new Map();
  for (const id of store.order) {
    const entry = store.entries.get(id);
    if (!entry) continue;
    const zone = zoneFor(entry);
    if (!byZone.has(zone)) byZone.set(zone, []);
    byZone.get(zone).push(entry);
  }
  for (const [zone, entries] of byZone) entries.forEach((entry, i) => {
    const p = g.rects ? slotPoint(g.rects[zone], i, entries.length) : { x: 0, y: 0 };
    let cat = g.cats.get(entry.id);
    if (!cat) {
      // 처음 보는 고양이는 제자리에서 시작합니다(첫 화면에서 우르르 걷지 않게).
      cat = { id: entry.id, x: p.x, y: p.y, facing: 1, walkUntil: 0, row: coatFor(entry.id) };
      g.cats.set(entry.id, cat);
    } else if (cat.x !== p.x || cat.y !== p.y) {
      if (animate) {
        if (p.x !== cat.x) cat.facing = p.x < cat.x ? -1 : 1;
        cat.walkUntil = now + WALK_MS;
      } else cat.walkUntil = 0;
      cat.x = p.x; cat.y = p.y;
    }
    cat.entry = entry; cat.zone = zone;
    cat.w = p.w ?? CAT_W; cat.h = p.h ?? CAT_H; cat.tier = p.tier ?? "full";
  });
  return g;
}

// 크기가 바뀌면 구역을 다시 계산하고 고양이를 새 자리에 바로 세웁니다(크기 변경은 걷지 않음).
export function resizeGarden(g, width, height, store) {
  if (g.size && g.size.width === width && g.size.height === height) return false;
  g.size = { width, height };
  g.rects = zoneRects(width, height);
  if (store) syncGarden(g, store, { animate: false });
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

// 지금 그릴 스프라이트 열: 걷는 중이면 걷기 프레임, 대기 중이면 잠자기, 그 밖엔 앉기.
// (걷기 두 프레임을 번갈아 그리는 건 네이티브로 할 수 없어 한 프레임 + 위아래 흔들기 loop로 대신합니다.)
export function frameOf(cat, now) {
  const left = cat.facing < 0;
  if (isWalking(cat, now)) return left ? FRAME.walk1L : FRAME.walk1R;
  if (cat.entry?.status === "idle") return left ? FRAME.sleepL : FRAME.sleepR;
  return left ? FRAME.sitL : FRAME.sitR;
}

// ---- 배경 고양이 ----
//
// 정원 크기만으로 정해지는 왕복 길. 화면에서는 .loop("left", {from, to, period})로 네이티브 왕복합니다.
// loop는 앞뒤가 대칭인 왕복이라 돌아올 때 방향을 바꿀 방법(반전 프레임으로 갈아 끼우기)이 없습니다.
// 그래서 배경 고양이는 "오른쪽을 보고 걷는" 한 프레임으로 천천히 오가며, 흐리게(장식) 그립니다.
export const WANDERERS = 3, WANDER_SPEED = 24; // px/s
// 잔디밭(단계 미지정 마당) 바닥 줄에서 에이전트 고양이(이름표·막대 포함)와 오른쪽 아래 장식을 피한
// 빈 구간마다 한 마리씩, 긴 구간부터 n마리까지. cats: 지금 잔디밭에 있는 에이전트 고양이 좌표들.
export function wanderPaths(rects, cats = [], n = WANDERERS) {
  const lawn = rects?.unassigned;
  if (!lawn || lawn.h < HEADER + CELL + 4) return [];
  const y = lawn.y + lawn.h - CELL - 2;
  const lo = lawn.x + 8, hi = lawn.x + lawn.w - CELL - 10; // 오른쪽 아래 장식 자리 비우기
  const blocked = cats.filter(c => c.y + (c.h ?? CAT_H) > y && c.y < y + CELL)
    .map(c => [c.x - 6, c.x + (c.w ?? CAT_W) + 6]).sort((p, q) => p[0] - q[0]);
  const free = [];
  let start = lo;
  for (const [b0, b1] of blocked) { if (b0 > start) free.push([start, b0]); start = Math.max(start, b1); }
  if (hi > start) free.push([start, hi]);
  return free.map(([s, e]) => [Math.round(s), Math.round(Math.min(e, hi) - CELL)])
    .filter(([from, to]) => to - from >= CELL * 1.5)
    .sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]) || p[0] - q[0])
    .slice(0, n)
    .sort((p, q) => p[0] - q[0])
    .map(([from, to], i) => ({ id: `wander-${i}`, row: wanderRow(i), y, from, to,
      period: Math.max(4000, Math.round(2 * (to - from) / WANDER_SPEED * 1000)) }));
}
