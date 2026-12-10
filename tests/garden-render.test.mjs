// board 모드의 기본 보기(고양이 정원)를 스텁 런타임에서 렌더합니다: 0/1/10마리, 칸반 토글,
// 고양이 클릭 → agent.focus, 빠른 상태 변경 뒤 최신 구역, 네이티브 transition으로 1초 안 이동(가짜 시계),
// 프레임 타이머 없음, 창 숨김·움직임 끔·좁은 창.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
register("./harness/loader.mjs", import.meta.url);
const { byIdPrefix, findAll, motionsOf } = await import("./harness/gpui.mjs");
const { default: Board } = await import("../mods/board/main.js");
const { VISIBILITY_POLL_MS } = await import("../mods/board/garden-view.js");
const { CAT_W, CAT_H, WALK_MS, SETTLE_SLACK_MS } = await import("../mods/board/garden.js");
const { FRAME, CELL } = await import("../mods/board/cat-sprites.js");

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
const mkAgents = list => list.map((status, i) => ({
  address: `t${i + 1}`, pane: `p${i + 1}`, space: "s1", space_name: "demo-app", tab: `tab${i + 1}`, tab_index: i + 1,
  tab_name: `agent ${i + 1}`, status, app: "claude-code", program: { name: "Claude Code" }, title: "", pane_name: null, seq: i, pinned: false, focused: false,
}));
function env(agents = []) {
  globalThis.__herdr = {
    spaces: [{ id: "s1", name: "demo-app", active: true, folder: "/repo", machine: null, tabs: agents.map((a, i) => ({ id: a.tab, name: a.tab_name, named: true, index: i + 1, active: i === 0 })) }],
    panes: agents.map(a => ({ pane: a.pane, tab: a.tab, cwd: "/repo", terminal: a.address })),
    focused: null, agents, shared: new Map(), props: {}, runs: [],
  };
}
beforeEach(() => env());

// 마운트: init → 첫 render → 크기 알림 → 다시 render
function mount(size = { width: 1000, height: 340 }) {
  const view = new Board(), cx = makeCx();
  view.init({}, cx);
  let tree = view.render(cx);
  byIdPrefix(tree, "garden-field")[0].handlers.on_size_change(size, cx);
  return { view, cx, render: () => (tree = view.render(cx)) };
}
const cat = (tree, id) => byIdPrefix(tree, `garden-cat-${id}`)[0];
const pos = node => ({ x: node.props.left, y: node.props.top });
const zoneRect = (tree, key) => { const z = byIdPrefix(tree, `garden-zone-${key}`)[0].props; return { x: z.left, y: z.top, w: z.w, h: z.h }; };
const inZone = (tree, id, key) => { const p = pos(cat(tree, id)), r = zoneRect(tree, key); return p.x >= r.x && p.y >= r.y && p.x + CAT_W <= r.x + r.w + 0.5 && p.y + CAT_H <= r.y + r.h + 0.5; };
// 고양이 요소에 붙은 네이티브 트랜지션, 걷는 중 통통 loop, 지금 그린 스프라이트 열
const transitions = node => motionsOf(node).filter(m => m[0] === "transition").map(m => [m[1], m[2].duration]);
const bobbing = node => motionsOf(node.kids[0]).some(m => m[0] === "loop" && m[1] === "top");
const frameCol = node => -findAll(node.kids[0], n => n.kind === "image")[0].props.left / CELL;
const everyTimers = cx => cx.live().filter(t => !t.once);
const texts = tree => findAll(tree, () => true).flatMap(n => n.kids.filter(k => typeof k === "string"));

test("기본 보기는 고양이 정원, 0마리면 구역과 빈 안내만", () => {
  const m = mount(), tree = m.render();
  assert.equal(byIdPrefix(tree, "board-garden").length, 1);
  assert.equal(byIdPrefix(tree, "board-filter-bar").length, 0, "칸반은 그리지 않음");
  assert.equal(byIdPrefix(tree, "garden-cat-").length, 0);
  assert.deepEqual(byIdPrefix(tree, "garden-zone-").map(z => z.props.id).sort(),
    ["design", "done", "error", "idle", "implement", "review", "test", "unassigned"].map(k => `garden-zone-${k}`).sort());
  assert.ok(texts(tree).some(s => s.includes("에이전트가 없어요")));
  assert.ok(byIdPrefix(tree, "wander-").length >= 1, "배경 고양이는 에이전트가 없어도 돌아다님");
});

test("1마리: 완료 구역, 진행 막대 100%, 클릭하면 그 터미널로", () => {
  env(mkAgents(["done"]));
  const m = mount(), tree = m.render();
  const c = cat(tree, "t1");
  assert.ok(c && inZone(tree, "t1", "done"));
  assert.ok(texts(c).includes("agent 1"));
  c.handlers.on_click({}, m.cx);
  assert.deepEqual(globalThis.__herdr.runs.at(-1), ["agent.focus", { terminal: "t1" }]);
});

test("10마리: 승인 대기 말풍선, '작업 중 · 단계 미지정', 에러 구역은 비어 있음", () => {
  env(mkAgents(statuses));
  const m = mount(), tree = m.render();
  assert.equal(byIdPrefix(tree, "garden-cat-").length, 10);
  const want = { idle: "idle", working: "unassigned", blocked: "unassigned", done: "done" };
  statuses.forEach((s, i) => assert.ok(inZone(tree, `t${i + 1}`, want[s]), `t${i + 1}(${s}) → ${want[s]}`));
  assert.deepEqual(byIdPrefix(tree, "garden-bubble-").map(b => b.props.id).sort(), ["garden-bubble-t3", "garden-bubble-t9"]);
  assert.ok(texts(byIdPrefix(tree, "garden-bubble-t3")[0]).includes("! 승인 대기"));
  assert.ok(texts(cat(tree, "t2")).includes("작업 중 · 단계 미지정"));
  assert.ok(texts(byIdPrefix(tree, "garden-zone-error")[0]).some(s => s.includes("에러 신호")), "에러 구역 비어 있음");
  for (const key of ["design", "implement", "review", "test"])
    assert.ok(!texts(byIdPrefix(tree, `garden-zone-${key}`)[0]).some(s => /^\d+$/.test(s)), `${key} 구역 비어 있음`);
});

test("상태가 바뀌면 left/top이 곧바로 새 구역 값, 네이티브 transition(<1초)이 걷게 한다 — 프레임 타이머 없음", () => {
  env(mkAgents(["idle", "working"]));
  const m = mount();
  let tree = m.render();
  assert.deepEqual(transitions(cat(tree, "t1")), [], "크기가 막 정해진 render는 트랜지션 없이 제자리");
  tree = m.render();
  assert.deepEqual(transitions(cat(tree, "t1")), [["left", WALK_MS], ["top", WALK_MS]]);
  assert.ok(WALK_MS < 1000);
  assert.ok(!bobbing(cat(tree, "t1")));
  assert.equal(frameCol(cat(tree, "t1")), FRAME.sleepR, "대기 고양이는 잠");
  assert.deepEqual(everyTimers(m.cx).map(t => t.ms), [VISIBILITY_POLL_MS], "반복 타이머는 1초짜리 창 숨김 감시 하나뿐");
  const notified = m.cx.notified;
  m.cx.tick(5000);
  assert.equal(m.cx.notified, notified, "아무것도 안 바뀌면 다시 그리지 않음");

  globalThis.__herdr.agents = mkAgents(["done", "working"]);
  tree = m.render();
  const c = cat(tree, "t1");
  assert.ok(inZone(tree, "t1", "done"), "목표(트랜지션 끝 값)가 바로 완료 구역");
  assert.deepEqual(transitions(c), [["left", WALK_MS], ["top", WALK_MS]]);
  assert.ok(bobbing(c) && frameCol(c) === FRAME.walk1R, "걷는 동안 걷기 프레임 + 통통");
  const settle = m.cx.live().filter(t => t.once);
  assert.deepEqual(settle.map(t => t.ms), [WALK_MS + SETTLE_SLACK_MS], "도착 시각에 한 번만 다시 그림");
  m.cx.tick(WALK_MS + SETTLE_SLACK_MS);
  assert.equal(m.cx.notified, notified + 1);
  tree = m.render();
  assert.ok(!bobbing(cat(tree, "t1")) && frameCol(cat(tree, "t1")) === FRAME.sitR, "도착 뒤 앉음");
  assert.equal(m.cx.live().filter(t => t.once).length, 0);
});

test("빠르게 여러 번 바뀌어도 마지막 상태 구역에 선다(걷기 끝 타이머도 하나)", () => {
  env(mkAgents(["idle", "working"]));
  const m = mount();
  m.render();
  for (const s of ["working", "blocked", "idle", "done", "working", "blocked"]) {
    globalThis.__herdr.agents = mkAgents([s, "working"]);
    m.render(); m.cx.tick(40);
  }
  globalThis.__herdr.agents = mkAgents(["idle", "working"]);
  let tree = m.render();
  assert.ok(inZone(tree, "t1", "idle"));
  assert.equal(byIdPrefix(tree, "garden-bubble-").length, 0);
  assert.equal(m.cx.live().filter(t => t.once).length, 1);
  m.cx.tick(1000);
  tree = m.render();
  assert.ok(inZone(tree, "t1", "idle") && !bobbing(cat(tree, "t1")));
});

test("말풍선은 고양이와 같은 트랜지션으로 따라가고 깜빡임은 네이티브 loop", () => {
  env(mkAgents(["blocked"]));
  const m = mount();
  m.render();
  const tree = m.render(), b = byIdPrefix(tree, "garden-bubble-t1")[0];
  assert.deepEqual(transitions(b), [["left", WALK_MS], ["top", WALK_MS]]);
  assert.ok(findAll(b, n => motionsOf(n).some(x => x[0] === "loop" && x[1] === "opacity")).length === 1);
});

test("배경 고양이: 네이티브 loop(left)로 왕복, 클릭 안 됨", () => {
  const m = mount(), tree = m.render();
  const ws = byIdPrefix(tree, "wander-");
  assert.ok(ws.length >= 1, "에이전트가 없어도 배경 고양이");
  for (const w of ws) {
    const loop = motionsOf(w).find(x => x[0] === "loop" && x[1] === "left");
    assert.ok(loop && loop[2].to > loop[2].from && loop[2].period >= 4000);
    assert.equal(w.handlers.on_click, undefined);
  }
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
  assert.equal(byIdPrefix(tree, "garden-cat-").length, 10);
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
  assert.equal(findAll(tree, n => motionsOf(n).length > 0).length, 0, "모든 네이티브 모션 멈춤");
  assert.ok(inZone(tree, "t1", "done"), "숨겨진 동안 바뀐 상태는 바로 그 자리");
  globalThis.__herdr.visible = true;
  tree = m.render();
  assert.equal(m.cx.live().length, 1);
  assert.ok(findAll(tree, n => motionsOf(n).some(x => x[0] === "loop")).length > 0);
});

test("움직임 끔: 타이머 없이 바로 새 자리, 트랜지션·루프 없음", () => {
  env(mkAgents(["idle", "blocked"]));
  const m = mount();
  let tree = m.render();
  byIdPrefix(tree, "garden-motion")[0].handlers.on_click({}, m.cx);
  globalThis.__herdr.agents = mkAgents(["done", "blocked"]);
  tree = m.render();
  assert.equal(m.cx.live().length, 0);
  assert.ok(inZone(tree, "t1", "done"), "걷지 않고 바로 이동");
  assert.equal(findAll(tree, n => motionsOf(n).length > 0).length, 0);
  assert.ok(texts(tree).includes("움직임 끔"));
});

test("좁은 창: 간단한 목록, 클릭하면 터미널로, 타이머 없음", () => {
  env(mkAgents(statuses));
  const m = mount({ width: 400, height: 260 });
  const tree = m.render();
  assert.equal(byIdPrefix(tree, "garden-cat-").length, 0);
  assert.equal(byIdPrefix(tree, "garden-row-").length, 10);
  assert.equal(m.cx.live().length, 0);
  byIdPrefix(tree, "garden-row-t4")[0].handlers.on_click({}, m.cx);
  assert.deepEqual(globalThis.__herdr.runs.at(-1), ["agent.focus", { terminal: "t4" }]);
  assert.ok(texts(tree).some(s => s.includes("! 승인 대기")));
});

test("같은 상태 10마리(520×300): 겹친 고양이 대신 한 마리씩 누를 수 있는 목록", () => {
  env(mkAgents(Array(10).fill("idle")));
  const m = mount({ width: 520, height: 300 }), tree = m.render();
  assert.equal(byIdPrefix(tree, "garden-cat-").length, 0, "겹쳐 세우지 않음");
  assert.equal(byIdPrefix(tree, "garden-row-").length, 10);
  byIdPrefix(tree, "garden-row-t7")[0].handlers.on_click({}, m.cx);
  assert.deepEqual(globalThis.__herdr.runs.at(-1), ["agent.focus", { terminal: "t7" }]);
  assert.equal(m.cx.live().length, 0);
});

test("구역 자리가 모자라면(700×300, 대기 10마리) 그 이유를 알려 주는 목록", () => {
  env(mkAgents(Array(10).fill("idle")));
  const tree = mount({ width: 700, height: 300 }).render();
  assert.equal(byIdPrefix(tree, "garden-cat-").length, 0);
  assert.equal(byIdPrefix(tree, "garden-row-").length, 10);
  assert.ok(texts(tree).some(s => s.includes("자리가 모자라")));
});

test("낮은 창(700×170): 고양이가 잘리지 않게 목록으로", () => {
  env(mkAgents(["working", "blocked"]));
  const tree = mount({ width: 700, height: 170 }).render();
  assert.equal(byIdPrefix(tree, "garden-cat-").length, 0);
  assert.equal(byIdPrefix(tree, "garden-row-").length, 2);
});

test("정원으로 그린 고양이는 서로 겹치지 않고 통째로 자기 구역 안", () => {
  env(mkAgents([...statuses, "idle"]));
  const tree = mount({ width: 1200, height: 420 }).render();
  const nodes = byIdPrefix(tree, "garden-cat-");
  assert.equal(nodes.length, 11);
  const ps = nodes.map(pos);
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++)
    assert.ok(ps[i].x + CAT_W <= ps[j].x || ps[j].x + CAT_W <= ps[i].x || ps[i].y + CAT_H <= ps[j].y || ps[j].y + CAT_H <= ps[i].y,
      `${nodes[i].props.id}와 ${nodes[j].props.id}가 겹침`);
  const want = { idle: "idle", working: "unassigned", blocked: "unassigned", done: "done" };
  [...statuses, "idle"].forEach((s, i) => assert.ok(inZone(tree, `t${i + 1}`, want[s]), `t${i + 1}`));
});

test("에이전트가 아주 많으면(500) 정원 대신 앞 100줄 목록, 타이머 없음", () => {
  env(mkAgents(Array.from({ length: 500 }, (_, i) => statuses[i % statuses.length])));
  const m = mount(), tree = m.render();
  assert.equal(byIdPrefix(tree, "garden-cat-").length, 0);
  assert.equal(byIdPrefix(tree, "garden-row-").length, 100);
  assert.equal(byIdPrefix(tree, "garden-compact-more").length, 1);
  assert.equal(m.cx.live().length, 0);
});

test("EN: 구역과 말풍선이 영어로", () => {
  env(mkAgents(["blocked"]));
  globalThis.__herdr.shared.set("board.lang", "en");
  const m = mount(), tree = m.render();
  assert.ok(texts(tree).includes("! Needs approval"));
  assert.ok(texts(tree).includes("Cat garden"));
  assert.ok(texts(tree).includes("Phase unknown"));
});
