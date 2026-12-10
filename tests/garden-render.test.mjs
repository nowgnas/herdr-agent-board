// board 모드의 기본 보기(고양이 정원)를 스텁 런타임에서 렌더합니다: 스페이스마다 정원 칸(이름표), 터미널마다 고양이,
// 0/1/10마리·붐비는 스페이스·여러 스페이스, 칸반 토글, 고양이 클릭 → agent.focus, 상태 변경 → 네이티브 transition으로
// 1초 안에 쉼터↔잔디밭 이동(가짜 시계), 빠른 변경 뒤 최신 상태, 모든 칸 크기의 '! 승인 대기', 프레임 타이머 없음,
// 창 숨김·움직임 끔·좁은 창·많을 때 목록.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
register("./harness/loader.mjs", import.meta.url);
const { byIdPrefix, findAll, motionsOf } = await import("./harness/gpui.mjs");
const { default: Board } = await import("../mods/board/main.js");
const { VISIBILITY_POLL_MS } = await import("../mods/board/garden-view.js");
const { WALK_MS, SETTLE_SLACK_MS, PLOT_HEADER, SKY_H, GROUND_H } = await import("../mods/board/garden.js");
const { FRAME, SHEET_COLS } = await import("../mods/board/cat-sprites.js");

// 가짜 시계와 타이머: tick(ms)로 시간을 흘리면 등록된 every/after 타이머가 그만큼 불립니다.
let now = 1_000_000;
Date.now = () => now;
function makeCx() {
  const cx = { notified: 0, timers: [] };
  cx.notify = () => { cx.notified++; };
  cx.spawn = fn => Promise.resolve().then(() => fn(cx));
  cx.stop_propagation = () => {};
  cx.timer = {
    every: (ms, fn, once = false) => { const t = { ms, fn, once, due: now + ms, cancelled: false, cancel() { t.cancelled = true; }, is_done: () => t.cancelled }; cx.timers.push(t); return t; },
    after: (ms, fn) => cx.timer.every(ms, fn, true),
  };
  cx.live = () => cx.timers.filter(t => !t.cancelled);
  cx.tick = ms => {
    const end = now + ms;
    for (;;) {
      const next = cx.live().sort((a, b) => a.due - b.due)[0];
      if (!next || next.due > end) break;
      now = next.due; next.due += next.ms; if (next.once) next.cancelled = true; next.fn(cx);
    }
    now = end;
  };
  return cx;
}

const statuses = ["idle", "working", "blocked", "done", "working", "idle", "done", "working", "blocked", "idle"];
// [상태, 스페이스] 목록 → agents(). 스페이스를 안 주면 모두 s1(demo-app).
const mkAgents = list => list.map((item, i) => {
  const [status, space = "s1"] = Array.isArray(item) ? item : [item];
  return { address: `t${i + 1}`, pane: `p${i + 1}`, space, space_name: `name-${space}`, tab: `tab${i + 1}`, tab_index: i + 1,
    tab_name: `agent ${i + 1}`, status, app: "claude-code", program: { name: "Claude Code" }, title: "", pane_name: null, seq: i, pinned: false, focused: false };
});
function env(agents = [], spaceIds = ["s1"]) {
  globalThis.__herdr = {
    spaces: spaceIds.map((id, si) => ({ id, name: `name-${id}`, active: si === 0, folder: "/repo", machine: null,
      tabs: agents.filter(a => a.space === id).map((a, i) => ({ id: a.tab, name: a.tab_name, named: true, index: i + 1, active: i === 0 })) })),
    panes: agents.map(a => ({ pane: a.pane, tab: a.tab, cwd: "/repo", terminal: a.address })),
    focused: null, agents, shared: new Map(), props: {}, runs: [],
  };
}
beforeEach(() => env());

const DEFAULT = { width: 1000, height: 258 }; // layouts/board.json의 290px 패널에서 툴바(30px)·테두리를 뺀 정원 필드
// 마운트: init → 첫 render → 크기 알림 → 다시 render
function mount(size = DEFAULT) {
  const view = new Board(), cx = makeCx();
  view.init({}, cx);
  let tree = view.render(cx);
  byIdPrefix(tree, "garden-field")[0].handlers.on_size_change(size, cx);
  return { view, cx, render: () => (tree = view.render(cx)) };
}
const cat = (tree, id) => findAll(tree, n => n.props.id === `garden-cat-${id}`)[0];
const cats = tree => byIdPrefix(tree, "garden-cat-");
const box = node => ({ x: node.props.left, y: node.props.top, w: node.props.w, h: node.props.h });
const plot = (tree, key) => byIdPrefix(tree, `garden-plot-${key}`)[0];
// 고양이 칸 전체가 그 스페이스 칸 안(이름표 줄 아래)에
const inPlot = (tree, id, key) => { const p = box(cat(tree, id)), r = box(plot(tree, key));
  return p.x >= r.x - 0.5 && p.y >= r.y + PLOT_HEADER - 0.5 && p.x + p.w <= r.x + r.w + 0.5 && p.y + p.h <= r.y + r.h + 0.5; };
const noOverlap = nodes => { const ps = nodes.map(box);
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++)
    assert.ok(ps[i].x + ps[i].w <= ps[j].x || ps[j].x + ps[j].w <= ps[i].x || ps[i].y + ps[i].h <= ps[j].y || ps[j].y + ps[j].h <= ps[i].y,
      `${nodes[i].props.id}와 ${nodes[j].props.id}가 겹침`); };
const transitions = node => motionsOf(node).filter(m => m[0] === "transition").map(m => [m[1], m[2].duration]);
// 고양이 요소 안의 스프라이트 열(시트 image의 left / 프레임 크기)
const frameCols = node => findAll(node, n => n.kind === "image" && n.props.w / SHEET_COLS === n.props.w / SHEET_COLS)
  .filter(n => String(n.props.w).length && n.props.h && n.props.w / n.props.h === SHEET_COLS / 10)
  .map(n => Math.round(-n.props.left / (n.props.w / SHEET_COLS)));
const hasLoop = (node, prop) => findAll(node, n => motionsOf(n).some(m => m[0] === "loop" && m[1] === prop)).length > 0;
const everyTimers = cx => cx.live().filter(t => !t.once);
const texts = tree => findAll(tree, () => true).flatMap(n => n.kids.filter(k => typeof k === "string"));

test("0마리·스페이스 없음: 정원 배경과 안내만, 산책 고양이는 땅 줄에", () => {
  env([], []);
  const tree = mount().render();
  assert.equal(byIdPrefix(tree, "board-garden").length, 1);
  assert.equal(byIdPrefix(tree, "board-filter-bar").length, 0, "칸반은 그리지 않음");
  assert.equal(cats(tree).length, 0);
  assert.equal(byIdPrefix(tree, "garden-plot-").length, 0);
  assert.ok(texts(tree).some(s => s.includes("스페이스가 없어요")));
  const ws = byIdPrefix(tree, "wander-");
  assert.ok(ws.length >= 1, "배경 고양이");
  for (const w of ws) {
    assert.ok(w.props.top >= DEFAULT.height - GROUND_H, "땅 줄");
    const loop = motionsOf(w).find(x => x[0] === "loop" && x[1] === "left");
    assert.ok(loop && loop[2].to > loop[2].from && loop[2].period >= 4000);
    assert.equal(w.handlers.on_click, undefined, "배경 고양이는 클릭 안 됨");
  }
  assert.ok(byIdPrefix(tree, "garden-cloud-").length >= 1, "구름");
});

test("스페이스는 있는데 에이전트 0: 이름표 달린 빈 칸들", () => {
  env([], ["s1", "s2"]);
  const tree = mount().render();
  assert.deepEqual(byIdPrefix(tree, "garden-plot-").map(p => p.props.id), ["garden-plot-s1", "garden-plot-s2"]);
  assert.ok(texts(plot(tree, "s1")).includes("name-s1"));
  assert.ok(texts(plot(tree, "s2")).some(s => s.includes("빈 자리")));
  assert.equal(cats(tree).length, 0);
});

test("1마리: 자기 스페이스 칸, 클릭하면 그 터미널로", () => {
  env(mkAgents(["done"]));
  const m = mount(), tree = m.render();
  const c = cat(tree, "t1");
  assert.ok(c && inPlot(tree, "t1", "s1"));
  assert.ok(texts(c).includes("agent 1"));
  assert.ok(texts(c).includes("완료"));
  assert.equal(byIdPrefix(c, "garden-flag-t1").length, 1, "완료 깃발");
  c.handlers.on_click({}, m.cx);
  assert.deepEqual(globalThis.__herdr.runs.at(-1), ["agent.focus", { terminal: "t1" }]);
});

test("여러 스페이스·여러 세션: 칸마다 스페이스 이름, 터미널마다 고양이 한 마리가 자기 칸에", () => {
  const list = mkAgents([["idle", "a"], ["working", "a"], ["blocked", "a"], ["done", "b"], ["working", "b"], ["idle", "c"], ["blocked", "c"]]);
  env(list, ["a", "b", "c", "d"]);
  const m = mount(), tree = m.render();
  assert.equal(cats(tree).length, 7);
  noOverlap(cats(tree));
  for (const a of list) assert.ok(inPlot(tree, a.address.slice(1) && a.address, a.space), `${a.address} → ${a.space}`);
  for (const k of ["a", "b", "c", "d"]) assert.ok(texts(byIdPrefix(tree, `garden-chip-${k}`)[0]).includes(`name-${k}`), `이름표 ${k}`);
  assert.ok(texts(plot(tree, "d")).some(s => s.includes("빈 자리")), "에이전트 없는 스페이스");
  assert.ok(texts(cat(tree, "t2")).includes("작업 중 · 단계 미지정"));
  assert.deepEqual(byIdPrefix(tree, "garden-bubble-").map(b => b.props.id).sort(), ["garden-bubble-t3", "garden-bubble-t7"]);
  assert.ok(texts(byIdPrefix(tree, "garden-bubble-t3")[0]).includes("! 승인 대기"));
  assert.equal(byIdPrefix(tree, "garden-error-").length, 0, "에러 신호가 없으면 에러 표시도 없음");
  for (const k of ["a", "b", "c", "d"]) assert.equal(plot(tree, k).props.border_color, "#2f6b2c", "칸 테두리도 평소 색");
  // 쉼터(대기·완료)는 칸 왼쪽, 잔디밭(작업 중·승인 대기)은 오른쪽
  const mid = k => box(plot(tree, k)).x + box(plot(tree, k)).w / 2;
  assert.ok(box(cat(tree, "t1")).x < mid("a") && box(cat(tree, "t2")).x > mid("a"));
});

test("자세: 대기 = 잠(방석·z), 작업 중 = 걷기(다리 두 장 번갈아), 완료 = 기쁨, 승인 대기 = 놀람", () => {
  env(mkAgents(["idle", "working", "done", "blocked"]));
  const m = mount();
  m.render();
  const tree = m.render();
  assert.deepEqual(frameCols(cat(tree, "t1")), [FRAME.sleep]);
  assert.ok(texts(cat(tree, "t1")).includes("z Z") && hasLoop(cat(tree, "t1"), "top"), "떠오르는 z");
  const walk = frameCols(cat(tree, "t2")).sort((a, b) => a - b);
  assert.deepEqual(walk, [FRAME.bodyR, FRAME.legs1R, FRAME.legs2R].sort((a, b) => a - b), "몸통 + 다리 두 장");
  assert.ok(hasLoop(cat(tree, "t2"), "opacity"), "다리는 opacity loop로 번갈아");
  assert.deepEqual(frameCols(cat(tree, "t3")), [FRAME.happy]);
  assert.deepEqual(frameCols(cat(tree, "t4")), [FRAME.alert]);
});

test("상태가 바뀌면 left/top이 곧바로 반대편 자리, 네이티브 transition(<1초)이 걷게 한다 — 프레임 타이머 없음", () => {
  env(mkAgents(["idle", "working"]));
  const m = mount();
  let tree = m.render();
  assert.deepEqual(transitions(cat(tree, "t1")), [], "크기가 막 정해진 render는 트랜지션 없이 제자리");
  tree = m.render();
  assert.deepEqual(transitions(cat(tree, "t1")), [["left", WALK_MS], ["top", WALK_MS]]);
  assert.ok(WALK_MS < 1000);
  const restX = box(cat(tree, "t1")).x;
  assert.deepEqual(everyTimers(m.cx).map(t => t.ms), [VISIBILITY_POLL_MS], "반복 타이머는 1초짜리 창 숨김 감시 하나뿐");
  const notified = m.cx.notified;
  m.cx.tick(5000);
  assert.equal(m.cx.notified, notified, "아무것도 안 바뀌면 다시 그리지 않음");

  globalThis.__herdr.agents = mkAgents(["working", "working"]);
  tree = m.render();
  const c = cat(tree, "t1");
  assert.ok(box(c).x > restX + 200, "목표(트랜지션 끝 값)가 바로 잔디밭");
  assert.ok(inPlot(tree, "t1", "s1"));
  assert.deepEqual(transitions(c), [["left", WALK_MS], ["top", WALK_MS]]);
  assert.ok(frameCols(c).includes(FRAME.legs1R), "걷는 중");
  assert.deepEqual(m.cx.live().filter(t => t.once).map(t => t.ms), [WALK_MS + SETTLE_SLACK_MS], "도착 시각에 한 번만 다시 그림");
  m.cx.tick(WALK_MS + SETTLE_SLACK_MS);
  assert.equal(m.cx.notified, notified + 1);
  globalThis.__herdr.agents = mkAgents(["done", "working"]);
  tree = m.render();
  assert.equal(box(cat(tree, "t1")).x, restX, "완료되면 쉼터로 돌아감");
  m.cx.tick(WALK_MS + SETTLE_SLACK_MS);
  tree = m.render();
  assert.deepEqual(frameCols(cat(tree, "t1")), [FRAME.happy], "도착 뒤 기쁨 자세");
  assert.equal(m.cx.live().filter(t => t.once).length, 0);
});

test("빠르게 여러 번 바뀌어도 마지막 상태 자리·자세(걷기 끝 타이머도 하나)", () => {
  env(mkAgents(["idle", "working"]));
  const m = mount();
  m.render();
  for (const s of ["working", "blocked", "idle", "done", "working", "blocked"]) {
    globalThis.__herdr.agents = mkAgents([s, "working"]);
    m.render(); m.cx.tick(40);
  }
  globalThis.__herdr.agents = mkAgents(["idle", "working"]);
  let tree = m.render();
  const restX = box(cat(tree, "t1")).x;
  assert.ok(restX < box(plot(tree, "s1")).x + 100, "쉼터");
  assert.equal(byIdPrefix(tree, "garden-bubble-").length, 0);
  assert.equal(m.cx.live().filter(t => t.once).length, 1);
  m.cx.tick(1000);
  tree = m.render();
  assert.equal(box(cat(tree, "t1")).x, restX);
  assert.deepEqual(frameCols(cat(tree, "t1")), [FRAME.sleep]);
});

// 같은 스페이스에 n마리(쉼터·잔디밭 반반, 승인 대기 포함) → 칸 크기 단계별로 '! 승인 대기' 전체 글자
for (const [n, size, tier] of [[2, DEFAULT, "full"], [30, DEFAULT, "compact"], [40, DEFAULT, "mini"]]) test(`'! 승인 대기' 전체 글자는 ${tier} 칸에서도(${n}마리)`, () => {
  env(mkAgents([...Array(n)].map((_, i) => (i % 2 ? "blocked" : "idle"))));
  const m = mount(size);
  m.render();
  const tree = m.render();
  assert.equal(cats(tree).length, n, "목록으로 바뀌지 않음");
  noOverlap(cats(tree));
  for (let i = 2; i <= n; i += 2) {
    const c = cat(tree, `t${i}`), b = byIdPrefix(c, `garden-bubble-t${i}`)[0];
    assert.ok(b, `t${i} 말풍선`);
    assert.ok(texts(b).includes("! 승인 대기"), `t${i}: 전체 글자`);
  }
  const tiers = new Set(cats(tree).map(c => c.props.w));
  assert.equal(tiers.size, 1);
  assert.equal({ 80: "full", 56: "compact", 46: "mini" }[[...tiers][0]], tier);
});

test("기본 크기, 한 스페이스 10마리 + 다른 스페이스들: 붐비는 칸만 넓어지고 모두 정원", () => {
  const list = mkAgents([...statuses.map(s => [s, "busy"]), ["working", "s2"], ["idle", "s3"], ["blocked", "s4"]]);
  env(list, ["busy", "s2", "s3", "s4", "s5"]);
  for (const width of [1000, 1200]) {
    const m = mount({ width, height: 258 }), tree = m.render();
    assert.equal(cats(tree).length, 13);
    assert.equal(byIdPrefix(tree, "garden-row-").length, 0, "목록으로 바뀌지 않음");
    noOverlap(cats(tree));
    for (const a of list) assert.ok(inPlot(tree, a.address, a.space), `${width}: ${a.address}`);
    assert.ok(box(plot(tree, "busy")).w > box(plot(tree, "s2")).w + 100, "붐비는 칸이 넓음");
    cat(tree, "t6").handlers.on_click({}, m.cx);
    assert.deepEqual(globalThis.__herdr.runs.at(-1), ["agent.focus", { terminal: "t6" }]);
    // 작은 칸에서도 이름과 상태는 툴팁으로
    assert.ok(cats(tree).every(n => typeof n.props.tooltip === "string" && n.props.tooltip.includes(`agent ${n.props.id.slice(12)}`)));
  }
});

test("고양이는 하늘·땅 줄이 아니라 잔디(정원 칸) 위에만", () => {
  env(mkAgents(statuses.map((s, i) => [s, `s${i % 3}`])), ["s0", "s1", "s2"]);
  const tree = mount().render();
  for (const c of cats(tree)) { const b = box(c); assert.ok(b.y >= SKY_H && b.y + b.h <= DEFAULT.height - GROUND_H, c.props.id); }
});

test("붐벼서 칸 폭이 바뀌면 칸도 같은 네이티브 transition으로", () => {
  env(mkAgents([["idle", "a"], ["working", "b"]]), ["a", "b", "c"]);
  const m = mount();
  m.render();
  globalThis.__herdr.agents = mkAgents([...[...Array(12)].map((_, i) => [i % 2 ? "working" : "idle", "a"]), ["working", "b"]]);
  const tree = m.render(), z = plot(tree, "a");
  assert.ok(z.props.w > 400, "칸 a가 넓어짐");
  assert.deepEqual(transitions(z), [["left", WALK_MS], ["top", WALK_MS], ["width", WALK_MS], ["height", WALK_MS]]);
});

test("칸반 토글: 칸반을 그리고 타이머를 멈춘다, 다시 정원으로", () => {
  env(mkAgents(statuses));
  const m = mount();
  let tree = m.render();
  byIdPrefix(tree, "board-view-kanban")[0].handlers.on_click({}, m.cx);
  tree = m.render();
  assert.equal(byIdPrefix(tree, "board-garden").length, 0);
  assert.equal(byIdPrefix(tree, "board-filter-bar").length, 1);
  assert.equal(byIdPrefix(tree, "agent-").length, 10, "칸반 카드 10장");
  assert.equal(m.cx.live().length, 0, "정원 타이머 멈춤");
  byIdPrefix(tree, "board-view-garden")[0].handlers.on_click({}, m.cx);
  tree = m.render();
  assert.equal(cats(tree).length, 10);
  assert.equal(m.cx.live().length, 1);
});

test("창이 숨겨지면 감시 타이머가 한 번 다시 그리고 멈춘다: loop·transition 없는 정지 화면, 다시 보이면 재개", () => {
  env(mkAgents(["working", "blocked"]));
  const m = mount();
  m.render();
  globalThis.__herdr.visible = false;
  const notified = m.cx.notified;
  m.cx.tick(VISIBILITY_POLL_MS);
  assert.equal(m.cx.notified, notified + 1);
  assert.equal(m.cx.live().length, 0);
  globalThis.__herdr.agents = mkAgents(["done", "blocked"]);
  let tree = m.render();
  assert.equal(m.cx.live().length, 0, "숨겨진 동안은 시작하지 않음");
  assert.equal(findAll(tree, n => motionsOf(n).length > 0).length, 0, "모든 네이티브 모션 멈춤(구름·산책 고양이 포함)");
  assert.deepEqual(frameCols(cat(tree, "t1")), [FRAME.happy], "숨겨진 동안 바뀐 상태는 바로 그 자리·자세");
  globalThis.__herdr.visible = true;
  tree = m.render();
  assert.equal(m.cx.live().length, 1);
  assert.ok(findAll(tree, n => motionsOf(n).some(x => x[0] === "loop")).length > 0);
});

test("움직임 끔: 타이머 없이 바로 새 자리, 트랜지션·루프 없음(정지 걷기 프레임)", () => {
  env(mkAgents(["idle", "working"]));
  const m = mount();
  let tree = m.render();
  byIdPrefix(tree, "garden-motion")[0].handlers.on_click({}, m.cx);
  globalThis.__herdr.agents = mkAgents(["working", "working"]);
  tree = m.render();
  assert.equal(m.cx.live().length, 0);
  assert.ok(box(cat(tree, "t1")).x > box(plot(tree, "s1")).x + box(plot(tree, "s1")).w / 2, "걷지 않고 바로 잔디밭");
  assert.equal(findAll(tree, n => motionsOf(n).length > 0).length, 0);
  assert.deepEqual(frameCols(cat(tree, "t1")).sort(), [FRAME.bodyR, FRAME.legs1R].sort());
  assert.ok(texts(tree).includes("움직임 끔"));
});

test("좁은 창: 간단한 목록(스페이스 이름 포함), 클릭하면 터미널로, '! 승인 대기' 전체 글자, 타이머 없음", () => {
  env(mkAgents(statuses));
  const m = mount({ width: 400, height: 260 });
  const tree = m.render();
  assert.equal(cats(tree).length, 0);
  assert.equal(byIdPrefix(tree, "garden-row-").length, 10);
  assert.equal(m.cx.live().length, 0);
  byIdPrefix(tree, "garden-row-t4")[0].handlers.on_click({}, m.cx);
  assert.deepEqual(globalThis.__herdr.runs.at(-1), ["agent.focus", { terminal: "t4" }]);
  assert.ok(texts(byIdPrefix(tree, "garden-row-t3")[0]).includes("! 승인 대기"));
  assert.ok(texts(byIdPrefix(tree, "garden-row-t3")[0]).some(s => s.includes("name-s1")));
});

test("정원에서 낮은 창으로 줄인 뒤(칸 배치 불가) 상태가 바뀌면 목록도 최신 상태('! 승인 대기' 포함)", () => {
  env(mkAgents(["working", "idle"]));
  const m = mount();
  let tree = m.render();
  assert.equal(cats(tree).length, 2, "처음엔 정원");
  byIdPrefix(tree, "garden-field")[0].handlers.on_size_change({ width: 300, height: 120 }, m.cx);
  globalThis.__herdr.agents = mkAgents(["blocked", "done"]);
  tree = m.render();
  assert.equal(byIdPrefix(tree, "garden-row-").length, 2, "목록으로");
  const row1 = byIdPrefix(tree, "garden-row-t1")[0], row2 = byIdPrefix(tree, "garden-row-t2")[0];
  assert.ok(texts(row1).includes("! 승인 대기"), "승인 대기 말풍선");
  assert.ok(texts(row1).some(s => s.includes("승인 대기")) && !texts(row1).some(s => s.includes("작업 중")), "옛 상태가 아님");
  assert.ok(texts(row2).some(s => s.includes("완료")), "대기 → 완료");
});

test("낮은 창(700×170): 고양이가 잘리지 않게 목록으로", () => {
  env(mkAgents(["working", "blocked"]));
  const tree = mount({ width: 700, height: 170 }).render();
  assert.equal(cats(tree).length, 0);
  assert.equal(byIdPrefix(tree, "garden-row-").length, 2);
});

test("기본 크기 수용량 경계: 한 스페이스 40마리는 정원, 41마리는 목록", () => {
  env(mkAgents([...Array(40)].map((_, i) => statuses[i % 10])));
  let tree = mount().render();
  assert.equal(cats(tree).length, 40);
  noOverlap(cats(tree));
  env(mkAgents([...Array(41)].map((_, i) => statuses[i % 10])));
  tree = mount().render();
  assert.equal(cats(tree).length, 0);
  assert.equal(byIdPrefix(tree, "garden-row-").length, 41);
  assert.ok(texts(tree).some(s => s.includes("40마리보다 많아")));
});

test("자리가 정말 모자라면(30스페이스) 이유를 알려 주는 목록, 칸이 넉넉해지면 같은 id로 다시 정원", () => {
  const ids = [...Array(30)].map((_, i) => `s${i}`);
  env(mkAgents(ids.map(id => ["idle", id])), ids);
  const m = mount();
  let tree = m.render();
  assert.equal(cats(tree).length, 0);
  assert.equal(byIdPrefix(tree, "garden-row-").length, 30);
  assert.ok(texts(tree).some(s => s.includes("자리가 모자라")));
  globalThis.__herdr.spaces = globalThis.__herdr.spaces.slice(0, 5);
  globalThis.__herdr.agents = mkAgents(ids.slice(0, 5).map(id => ["working", id]));
  tree = m.render();
  assert.equal(cats(tree).length, 5, "다시 정원");
  noOverlap(cats(tree));
});

test("에이전트가 아주 많으면(500) 정원 대신 앞 100줄 목록, 타이머 없음", () => {
  env(mkAgents(Array.from({ length: 500 }, (_, i) => statuses[i % statuses.length])));
  const m = mount(), tree = m.render();
  assert.equal(cats(tree).length, 0);
  assert.equal(byIdPrefix(tree, "garden-row-").length, 100);
  assert.equal(byIdPrefix(tree, "garden-compact-more").length, 1);
  assert.equal(m.cx.live().length, 0);
});

test("EN: 말풍선·토글·상태 문구가 영어로", () => {
  env(mkAgents(["blocked", "working"]));
  globalThis.__herdr.shared.set("board.lang", "en");
  const m = mount(), tree = m.render();
  assert.ok(texts(tree).includes("! Needs approval"));
  assert.ok(texts(tree).includes("Cat garden"));
  assert.ok(texts(tree).includes("Working · phase unknown"));
});

test("EN: 작은 칸(compact·mini)에서는 칸 폭에 맞는 짧은 말풍선 '! Approval'", () => {
  env(mkAgents([...Array(40)].map((_, i) => (i % 2 ? "blocked" : "idle"))));
  globalThis.__herdr.shared.set("board.lang", "en");
  const m = mount();
  m.render();
  const tree = m.render(), b = byIdPrefix(cat(tree, "t2"), "garden-bubble-t2")[0];
  assert.equal(cat(tree, "t2").props.w, 46, "mini 칸");
  assert.ok(texts(b).includes("! Approval"));
});
