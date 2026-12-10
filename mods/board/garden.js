// 고양이 정원의 순수 로직: 상태 저장소, 상태→구역 매핑, 구역 배치, 목표 지점으로의 이동(트윈),
// 배경 고양이 산책. herdr/gpui를 import하지 않으므로 node:test로 그대로 검사할 수 있습니다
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
export const NARROW_W = 520, NARROW_H = 170;
export const isNarrow = size => !size || size.width < NARROW_W || size.height < NARROW_H;

// 위 줄: 대기·설계·구현·리뷰·테스트·완료, 아래 줄: 단계 미지정 마당 + 에러/막힘 구석
export function zoneRects(width, height) {
  const innerW = Math.max(0, width - 2 * PAD), innerH = Math.max(0, height - 2 * PAD - GAP);
  const topH = Math.round(innerH * 0.56), bottomH = innerH - topH;
  const colW = (innerW - GAP * (TOP_ZONES.length - 1)) / TOP_ZONES.length;
  const rects = {};
  TOP_ZONES.forEach((key, i) => { rects[key] = { x: PAD + i * (colW + GAP), y: PAD, w: colW, h: topH }; });
  const errW = Math.max(colW, Math.round(innerW * 0.2)), lawnW = innerW - errW - GAP, y = PAD + topH + GAP;
  rects.unassigned = { x: PAD, y, w: lawnW, h: bottomH };
  rects.error = { x: PAD + lawnW + GAP, y, w: errW, h: bottomH };
  return rects;
}

// 구역 안 i번째(전체 n마리) 고양이 칸의 왼쪽 위. 자리가 모자라면 겹쳐서라도 구역 안에 둡니다.
export function slotPoint(rect, i, n) {
  const x0 = rect.x + 4, y0 = rect.y + HEADER, aw = Math.max(CAT_W, rect.w - 8), ah = Math.max(CAT_H, rect.h - HEADER - 2);
  const cols = Math.max(1, Math.floor(aw / CAT_W));
  const rows = Math.max(1, Math.ceil(n / cols));
  const used = Math.min(n, cols);
  const stepX = n <= cols ? CAT_W : (aw - CAT_W) / Math.max(1, cols - 1);
  const offX = n <= cols ? (aw - used * CAT_W) / 2 : 0;
  const stepY = rows === 1 ? 0 : Math.min(CAT_H, (ah - CAT_H) / (rows - 1));
  const col = i % cols, row = Math.floor(i / cols);
  return { x: Math.round(x0 + offX + col * stepX), y: Math.round(y0 + row * stepY) };
}

// ---- 정원(고양이들) ----

// 상태가 바뀐 고양이는 아무리 멀어도 WALK_MAX_MS 안에 도착합니다(10fps 틱 지연을 더해도 1초 이내).
export const WALK_MAX_MS = 800, AGENT_MIN_SPEED = 160, WANDER_SPEED = 36;
export const WANDER_REST_MIN = 2500, WANDER_REST_MAX = 7000;

export function hashCode(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
export const coatFor = id => hashCode(String(id)) % AGENT_COATS.length;

// 시드가 있는 작은 난수(테스트에서 재현 가능하게)
export function seededRng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

export function createGarden({ wanderers = 3, rng = Math.random } = {}) {
  return { cats: new Map(), wanderers: Array.from({ length: wanderers }, (_, i) => ({ id: `wander-${i}`, kind: "wander", row: wanderRow(i), placed: false })),
    size: null, rects: null, rng, clock: 0 };
}

function retarget(cat, tx, ty, animate) {
  if (cat.tx === tx && cat.ty === ty) return;
  cat.tx = tx; cat.ty = ty;
  if (!animate) { cat.x = tx; cat.y = ty; cat.walking = false; return; }
  const d = Math.hypot(tx - cat.x, ty - cat.y);
  cat.speed = Math.max(AGENT_MIN_SPEED, d / (WALK_MAX_MS / 1000));
  cat.walking = d > 0.5;
  if (!cat.walking) { cat.x = tx; cat.y = ty; }
}

// 저장소의 최신 상태로 고양이 목표를 다시 정합니다. animate=false면 바로 그 자리로 옮깁니다.
export function syncGarden(g, store, { animate = true } = {}) {
  for (const id of [...g.cats.keys()]) if (!store.entries.has(id)) g.cats.delete(id);
  const byZone = new Map();
  for (const id of store.order) {
    const entry = store.entries.get(id);
    if (!entry) continue;
    const zone = zoneFor(entry);
    if (!byZone.has(zone)) byZone.set(zone, []);
    byZone.get(zone).push(entry);
  }
  for (const [zone, entries] of byZone) entries.forEach((entry, i) => {
    let cat = g.cats.get(entry.id);
    const p = g.rects ? slotPoint(g.rects[zone], i, entries.length) : { x: 0, y: 0 };
    if (!cat) {
      // 처음 보는 고양이는 제자리에서 시작합니다(첫 화면에서 우르르 걷지 않게).
      cat = { id: entry.id, kind: "agent", x: p.x, y: p.y, tx: p.x, ty: p.y, walking: false, speed: 0, facing: 1, tick: 0, row: coatFor(entry.id) };
      g.cats.set(entry.id, cat);
    } else retarget(cat, p.x, p.y, animate);
    cat.entry = entry; cat.zone = zone;
  });
  return g;
}

const randomSpot = g => ({
  x: Math.round(PAD + g.rng() * Math.max(0, g.size.width - 2 * PAD - CELL)),
  y: Math.round(PAD + g.rng() * Math.max(0, g.size.height - 2 * PAD - CELL)),
});

// 크기가 바뀌면 구역을 다시 계산하고 에이전트 고양이는 새 자리로 바로 옮깁니다(크기 변경은 걷지 않음).
export function resizeGarden(g, width, height, store) {
  if (g.size && g.size.width === width && g.size.height === height) return false;
  const prev = g.size;
  g.size = { width, height };
  g.rects = zoneRects(width, height);
  for (const w of g.wanderers) {
    if (!w.placed) { const p = randomSpot(g); Object.assign(w, p, { tx: p.x, ty: p.y, walking: false, facing: 1, tick: 0, restUntil: g.clock + g.rng() * WANDER_REST_MAX, placed: true }); continue; }
    const sx = prev?.width ? width / prev.width : 1, sy = prev?.height ? height / prev.height : 1;
    const clampX = v => Math.max(PAD, Math.min(Math.max(PAD, width - PAD - CELL), Math.round(v)));
    const clampY = v => Math.max(PAD, Math.min(Math.max(PAD, height - PAD - CELL), Math.round(v)));
    w.x = clampX(w.x * sx); w.y = clampY(w.y * sy); w.tx = clampX(w.tx * sx); w.ty = clampY(w.ty * sy);
  }
  for (const cat of g.cats.values()) { cat.tx = null; cat.ty = null; }
  if (store) syncGarden(g, store, { animate: false });
  return true;
}

// 한 걸음: 목표 쪽으로 speed(px/s)만큼. 도착했으면 true.
function advance(cat, dt) {
  const dx = cat.tx - cat.x, dy = cat.ty - cat.y, d = Math.hypot(dx, dy);
  if (dx !== 0) cat.facing = dx < 0 ? -1 : 1;
  const move = cat.speed * dt / 1000;
  if (move >= d) { cat.x = cat.tx; cat.y = cat.ty; cat.walking = false; return true; }
  cat.x += dx / d * move; cat.y += dy / d * move; cat.tick++;
  return false;
}

// dt(ms)만큼 시간을 흘립니다. 화면이 바뀌었으면(누가 움직였으면) true.
export function stepGarden(g, dt) {
  let changed = false;
  g.clock += dt;
  for (const cat of g.cats.values()) if (cat.walking) { advance(cat, dt); changed = true; }
  if (!g.size) return changed;
  for (const w of g.wanderers) {
    if (!w.placed) continue;
    if (w.walking) {
      changed = true;
      if (advance(w, dt)) w.restUntil = g.clock + WANDER_REST_MIN + g.rng() * (WANDER_REST_MAX - WANDER_REST_MIN);
    } else if (g.clock >= w.restUntil) {
      const p = randomSpot(g);
      w.tx = p.x; w.ty = p.y; w.speed = WANDER_SPEED; w.walking = true; changed = true;
    }
  }
  return changed;
}

// 지금 그릴 스프라이트 열: 걷는 중이면 걷기 두 프레임을 번갈아, 대기 중이면 잠자기, 그 밖엔 앉기.
export function frameOf(cat) {
  const left = cat.facing < 0;
  if (cat.walking) return (cat.tick % 2 === 0) ? (left ? FRAME.walk1L : FRAME.walk1R) : (left ? FRAME.walk2L : FRAME.walk2R);
  if (cat.kind === "agent" && cat.entry?.status === "idle") return left ? FRAME.sleepL : FRAME.sleepR;
  return left ? FRAME.sitL : FRAME.sitR;
}
export const isWalking = g => [...g.cats.values()].some(c => c.walking) || g.wanderers.some(w => w.walking);
