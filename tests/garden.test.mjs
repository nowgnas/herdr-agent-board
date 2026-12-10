// 고양이 정원 순수 로직(mods/board/garden.js, cat-sprites.js, garden-sprites.js): 상태 저장소, 스페이스 = 정원 칸,
// 터미널 하나 = 고양이 한 마리, 상태별 자리(쉼터/잔디밭)·자세, 목표 좌표·걷는 시간(네이티브 트랜지션이 따라갈 값),
// 붐비는 칸(작은 고양이·넓힌 칸·여러 줄)과 목록 대체, 배경 장면·산책 고양이 길, 그림 시트가 생성기와 같은지.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  toEntry, createStore, applyAgents, sideOf, poseOf, statusText, needsApproval, hasError, progressOf,
  gardenSpaces, groupBySpace, layoutPlots, lawnArea, slotIn, fallbackReason, isNarrow, tierFor, colsWorst,
  createGarden, syncGarden, resizeGarden, settleDelay, settleGarden, isWalking, currentPose, groundLayout, skyLayout,
  PHASES, TIERS, FULL, MINI, WALK_MS, PLOT_HEADER, SKY_H, GROUND_H, MIN_PLOT_W, GARDEN_MAX_CATS, NARROW_W, MIN_FIELD_H,
} from "../mods/board/garden.js";
import { buildSheetSvg, artProblems, SPRITE, AGENT_COATS, FRAME, WALK1, WALK2 } from "../mods/board/cat-sprites.js";
import { buildGardenSvg, artProblems as gardenArtProblems, PROPS, PROP_SCALE } from "../mods/board/garden-sprites.js";
import { SHEET_FILE, GARDEN_FILE } from "../scripts/build-cat-sheet.mjs";

const agent = (address, status, space = "s1", extra = {}) => ({ address, status, space, space_name: space, ...extra });
// 스페이스 목록(spaces()와 같은 모양에서 필요한 것만)
const spacesOf = (...ids) => ids.map(id => ({ id, name: `space ${id}` }));
const DEFAULT = { width: 1000, height: 258 }; // board-cards 기본 크기에서 툴바를 뺀 정원 필드
function setup(list, spaces = spacesOf("s1"), size = DEFAULT) {
  const store = createStore(), g = createGarden();
  applyAgents(store, list);
  const sp = gardenSpaces(spaces, list);
  resizeGarden(g, size.width, size.height, store, sp);
  return { store, g, sp };
}
const update = ({ store, g, sp }, list, now = 0, animate = true) => { applyAgents(store, list); syncGarden(g, store, { now, animate, spaces: sp }); };
const inside = (p, r) => p.x >= r.x - 0.5 && p.y >= r.y - 0.5 && p.x + p.w <= r.x + r.w + 0.5 && p.y + p.h <= r.y + r.h + 0.5;
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// 정원을 보여 주기로 했다면(fallbackReason === null): 고양이마다 자기 스페이스 칸 안(이름표 줄 아래)에 통째로,
// 서로 겹치지 않고, 칸끼리도 겹치지 않으며 모두 잔디 영역 안(하늘·땅 줄 밖)에 있어야 합니다.
function assertGardenOk(list, spaces, size, label = `${size.width}x${size.height}`) {
  const { store, g, sp } = setup(list, spaces, size);
  const reason = fallbackReason(size, store, sp);
  if (reason !== null) return reason;
  const area = lawnArea(size.width, size.height), byKey = new Map(g.plots.map(p => [p.key, p]));
  for (const p of g.plots) assert.ok(inside(p, area), `${label}: 칸 ${p.key}가 잔디 영역 안`);
  for (let i = 0; i < g.plots.length; i++) for (let j = i + 1; j < g.plots.length; j++)
    assert.ok(!overlap(g.plots[i], g.plots[j]), `${label}: 칸 ${g.plots[i].key}와 ${g.plots[j].key}가 겹침`);
  const cats = [...g.cats.values()];
  assert.equal(cats.length, list.length, `${label}: 터미널마다 고양이 한 마리`);
  for (const c of cats) {
    const plot = byKey.get(c.space);
    assert.equal(c.space, store.entries.get(c.id).space, `${label}: ${c.id}는 자기 스페이스 칸에`);
    assert.ok(inside(c, { x: plot.x, y: plot.y + PLOT_HEADER, w: plot.w, h: plot.h - PLOT_HEADER }), `${label}: ${c.id} 전체가 칸 ${plot.key} 안`);
  }
  for (let i = 0; i < cats.length; i++) for (let j = i + 1; j < cats.length; j++)
    assert.ok(!overlap(cats[i], cats[j]), `${label}: ${cats[i].id}와 ${cats[j].id}가 겹침`);
  return null;
}
const statuses = ["idle", "working", "blocked", "done", "working", "idle", "done", "working", "blocked", "idle"];

test("toEntry: {id, status, phase|null, progress?} + 스페이스 id, 확인 안 된 값은 버린다", () => {
  assert.deepEqual(toEntry(agent("t1", "working")), { id: "t1", status: "working", phase: null, space: "s1" });
  assert.deepEqual(toEntry(agent("t1", "working", "s2", { phase: "review", progress: 42.4 })), { id: "t1", status: "working", phase: "review", progress: 42, space: "s2" });
  assert.deepEqual(toEntry(agent("t1", "working", "s1", { phase: "deploy", progress: NaN })), { id: "t1", status: "working", phase: null, space: "s1" });
  assert.equal(toEntry(agent("t1", "working", "s1", { progress: 250 })).progress, 100);
});

test("상태 → 자리·자세: 확인된 신호만, 단계는 추측하지 않는다", () => {
  assert.equal(sideOf({ status: "idle" }), "rest");
  assert.equal(sideOf({ status: "done" }), "rest");
  for (const s of ["working", "blocked", "error", "mystery"]) assert.equal(sideOf({ status: s }), "lawn");
  assert.deepEqual(["idle", "done", "blocked", "working", "error", "mystery"].map(s => poseOf({ status: s })),
    ["sleep", "happy", "alert", "walk", "alert", "sit"]);
  assert.deepEqual(statusText({ status: "working", phase: null }), ["작업 중 · 단계 미지정", "Working · phase unknown"]);
  assert.deepEqual(statusText({ status: "blocked", phase: null }), ["승인 대기 · 단계 미지정", "Needs approval · phase unknown"]);
  // 나중에 확인된 phase가 오면 문구에만 씁니다(자리를 추측해서 바꾸지 않음)
  for (const phase of PHASES) assert.ok(!statusText({ status: "working", phase })[0].includes("미지정"));
  assert.equal(sideOf({ status: "working", phase: "review" }), "lawn");
  assert.ok(needsApproval({ status: "blocked" }) && !needsApproval({ status: "working" }));
  assert.ok(!hasError({ status: "blocked" }), "승인 대기는 에러가 아님");
  assert.ok(hasError({ status: "error" }));
  assert.equal(progressOf({ status: "working" }), null);
  assert.equal(progressOf({ status: "done" }), 100);
  assert.equal(progressOf({ status: "working", progress: 30 }), 30);
});

test("applyAgents: 바뀐/추가/삭제 id를 알려 주고 같은 항목은 그대로 둔다(스페이스 이동도 변경)", () => {
  const store = createStore();
  assert.deepEqual(applyAgents(store, [agent("a", "idle"), agent("b", "working")]), { changed: [], added: ["a", "b"], removed: [] });
  const a = store.entries.get("a");
  assert.deepEqual(applyAgents(store, [agent("a", "idle"), agent("b", "done", "s2")]), { changed: ["b"], added: [], removed: [] });
  assert.equal(store.entries.get("a"), a);
  assert.deepEqual(applyAgents(store, [agent("b", "done", "s2")]), { changed: [], added: [], removed: ["a"] });
});

test("gardenSpaces·groupBySpace: 스페이스마다 칸, 터미널마다 고양이, 에이전트 없는 스페이스는 빈 칸", () => {
  const list = [agent("t1", "idle", "s1"), agent("t2", "working", "s2"), agent("t3", "done", "s2"), agent("t4", "blocked", "remote")];
  const sp = gardenSpaces(spacesOf("s1", "s2", "s3"), list);
  assert.deepEqual(sp.map(s => s.key), ["s1", "s2", "s3", "remote"], "spaces() 순서, 목록에 없는 스페이스는 뒤에");
  assert.equal(sp[3].name, "remote");
  const store = createStore();
  applyAgents(store, list);
  const groups = groupBySpace(store, sp);
  assert.deepEqual(groups.map(g => [g.key, g.rest.map(e => e.id), g.lawn.map(e => e.id)]),
    [["s1", ["t1"], []], ["s2", ["t3"], ["t2"]], ["s3", [], []], ["remote", [], ["t4"]]]);
  assert.deepEqual(gardenSpaces([], []), []);
});

test("0·1·10마리, 여러 스페이스: 고양이는 자기 칸 안, 겹치지 않음", () => {
  assert.equal(assertGardenOk([], spacesOf("s1"), DEFAULT), null);
  assert.equal(assertGardenOk([], [], DEFAULT), null);
  assert.equal(assertGardenOk([agent("t1", "working")], spacesOf("s1"), DEFAULT), null);
  assert.equal(assertGardenOk(statuses.map((s, i) => agent(`t${i}`, s)), spacesOf("s1"), DEFAULT), null);
  const multi = statuses.map((s, i) => agent(`t${i}`, s, `s${i % 4}`));
  assert.equal(assertGardenOk(multi, spacesOf("s0", "s1", "s2", "s3", "s4"), DEFAULT), null);
});

test("쉼터는 왼쪽, 잔디밭은 오른쪽: 상태가 바뀌면 칸을 가로질러 목표가 바뀐다", () => {
  const ctx = setup([agent("t1", "idle")]);
  const plot = ctx.g.plots[0], c = ctx.g.cats.get("t1");
  assert.equal(c.side, "rest");
  assert.ok(c.x < plot.x + plot.w / 2, "쉼터(왼쪽)");
  const restX = c.x;
  update(ctx, [agent("t1", "working")], 1000);
  assert.equal(c.side, "lawn");
  assert.ok(c.x > plot.x + plot.w / 2, "잔디밭(오른쪽)");
  assert.ok(c.x - restX > 200, "눈에 띄게 걸어감");
  assert.ok(isWalking(c, 1000) && c.walkUntil === 1000 + WALK_MS && WALK_MS < 1000, "1초 안에 도착");
  assert.equal(currentPose(c, 1000), "walk");
  assert.equal(currentPose(c, 1000 + WALK_MS), "walk", "작업 중은 도착해도 걷는 자세");
  update(ctx, [agent("t1", "done")], 3000);
  assert.equal(c.side, "rest");
  assert.equal(currentPose(c, 3000 + WALK_MS), "happy");
  assert.equal(settleDelay(ctx.g, 3000), WALK_MS);
});

test("빠르게 여러 번 바뀌면 마지막 상태가 이긴다(목표·걷기 끝 시각 모두 최신), 같은 상태는 걷지 않는다", () => {
  const ctx = setup([agent("t1", "idle"), agent("t2", "working")]);
  let now = 0;
  for (const s of ["working", "blocked", "idle", "done", "working", "blocked", "idle"]) {
    now += 40;
    update(ctx, [agent("t1", s), agent("t2", "working")], now);
  }
  const c = ctx.g.cats.get("t1"), want = slotIn(ctx.g.plots[0], "rest", 0);
  assert.deepEqual({ x: c.x, y: c.y }, { x: want.x, y: want.y });
  assert.equal(c.entry.status, "idle");
  assert.equal(settleDelay(ctx.g, now), WALK_MS);
  assert.equal(currentPose(c, now + WALK_MS), "sleep");
  const before = c.walkUntil;
  update(ctx, [agent("t1", "idle"), agent("t2", "working")], now + 5000);
  assert.equal(c.walkUntil, before, "같은 자리면 다시 걷지 않음");
});

test("승인 대기 → 놀람 자세는 잔디밭 그대로(같은 칸 안), 움직임 끄기는 바로 새 자리", () => {
  const ctx = setup([agent("t1", "working")]);
  const c = ctx.g.cats.get("t1"), x = c.x;
  update(ctx, [agent("t1", "blocked")], 10);
  assert.equal(c.x, x);
  assert.equal(currentPose(c, 10), "alert");
  update(ctx, [agent("t1", "idle")], 20, false);
  assert.ok(!isWalking(c, 20));
  assert.equal(currentPose(c, 20), "sleep");
  update(ctx, [agent("t1", "working")], 30);
  settleGarden(ctx.g);
  assert.equal(settleDelay(ctx.g, 30), null);
});

test("칸 배치: 다 들어가면 같은 폭(칸이 움직이지 않음), 붐비는 칸만 넓히고 작은 고양이로", () => {
  const sp = spacesOf("a", "b", "c", "d");
  let ctx = setup([agent("t1", "idle", "a"), agent("t2", "working", "b")], sp);
  const widths = ctx.g.plots.map(p => Math.round(p.w));
  assert.ok(widths.every(w => w === widths[0]), "같은 폭");
  assert.ok(ctx.g.plots.every(p => p.tier === "full"));
  // 스페이스 a에 10마리(쉼터 5 + 잔디밭 5)
  const crowded = [...Array(10)].map((_, i) => agent(`a${i}`, i % 2 ? "working" : "idle", "a"));
  ctx = setup([...crowded, agent("b1", "blocked", "b")], sp);
  const [a, b] = ctx.g.plots;
  assert.ok(a.w > b.w + 100, `붐비는 칸이 넓어짐 (${Math.round(a.w)} vs ${Math.round(b.w)})`);
  assert.ok(ctx.g.plots.every(p => p.w >= MIN_PLOT_W));
  assert.equal(assertGardenOk([...crowded, agent("b1", "blocked", "b")], sp, DEFAULT), null);
});

test("기본 크기(1000×258·1200×258): 한 스페이스 10·40마리, 6스페이스 중 하나에 10마리도 정원", () => {
  for (const width of [1000, 1200]) {
    const size = { width, height: 258 };
    assert.equal(assertGardenOk([...Array(10)].map((_, i) => agent(`t${i}`, "idle")), spacesOf("s1"), size), null);
    assert.equal(assertGardenOk(statuses.map((s, i) => agent(`t${i}`, s)), spacesOf("s1"), size), null);
    assert.equal(assertGardenOk([...Array(40)].map((_, i) => agent(`t${i}`, statuses[i % 10])), spacesOf("s1"), size), null);
    const sp = spacesOf("a", "b", "c", "d", "e", "f");
    const list = [...[...Array(10)].map((_, i) => agent(`a${i}`, statuses[i], "a")),
      agent("b1", "working", "b"), agent("b2", "blocked", "b"), agent("c1", "idle", "c"), agent("d1", "done", "d"), agent("d2", "working", "d")];
    assert.equal(assertGardenOk(list, sp, size), null, `${width}: 6스페이스 + 붐비는 스페이스`);
  }
});

test("여러 줄: 스페이스가 많아 한 줄에 못 넣으면 두 줄로, 그래도 안 되면 목록", () => {
  const mk = n => {
    const sp = [...Array(n)].map((_, i) => ({ id: `s${i}`, name: `space ${i}` }));
    return { sp, list: sp.map((s, i) => agent(`t${i}`, statuses[i % 10], s.id)) };
  };
  // 12스페이스: 한 줄 최소 폭(12×104 + 간격)이 넘쳐 두 줄 — 기본 높이와 높은 창 모두 정원
  for (const size of [DEFAULT, { width: 1000, height: 420 }]) {
    const { sp, list } = mk(12);
    assert.equal(assertGardenOk(list, sp, size), null);
    const { g } = setup(list, sp, size);
    assert.equal(new Set(g.plots.map(p => p.y)).size, 2, "두 줄");
  }
  // 30스페이스(고양이 30마리): 기본 높이에서는 세 줄이 안 들어가 목록
  const { sp, list } = mk(30);
  const { store, sp: sp2 } = setup(list, sp, DEFAULT);
  assert.equal(fallbackReason(DEFAULT, store, sp2), "crowded");
});

test("모든 크기·분포에서: 정원이면 겹침 없이 자기 칸 안, 아니면 이유가 있는 목록", () => {
  const sizes = [[420, 176], [520, 258], [700, 258], [1000, 258], [1200, 258], [1600, 300], [800, 420]];
  const lists = [
    [],
    statuses.map((s, i) => agent(`t${i}`, s)),
    [...Array(16)].map((_, i) => agent(`t${i}`, "idle")),
    [...Array(24)].map((_, i) => agent(`t${i}`, statuses[i % 10], `s${i % 3}`)),
    [...Array(30)].map((_, i) => agent(`t${i}`, i % 3 ? "working" : "idle", i < 25 ? "s0" : "s1")),
  ];
  for (const [w, h] of sizes) for (const list of lists) {
    const reason = assertGardenOk(list, spacesOf("s0", "s1", "s2"), { width: w, height: h }, `${w}x${h}/${list.length}`);
    assert.ok(reason === null || ["narrow", "crowded", "many"].includes(reason));
  }
});

test("대체 화면 경계: 좁은 창·낮은 창은 narrow, 40마리 초과는 many", () => {
  assert.ok(isNarrow(null));
  assert.ok(isNarrow({ width: NARROW_W - 1, height: 300 }));
  assert.ok(isNarrow({ width: 700, height: MIN_FIELD_H - 1 }));
  assert.ok(!isNarrow({ width: NARROW_W, height: MIN_FIELD_H }));
  assert.ok(MIN_FIELD_H <= 258, "기본 크기는 정원");
  const many = [...Array(GARDEN_MAX_CATS + 1)].map((_, i) => agent(`t${i}`, "idle"));
  const { store, sp } = setup(many);
  assert.equal(fallbackReason(DEFAULT, store, sp), "many");
  assert.equal(fallbackReason({ width: 400, height: 260 }, store, sp), "narrow");
});

test("모든 칸 크기에 말풍선 줄이 있고 '! 승인 대기' 전체가 고양이 칸 폭 안에 들어간다", () => {
  // 대략적인 글자 폭: 한글 한 글자 ≈ 글자 크기, '!'·빈칸 ≈ 0.4배, 좌우 여백 + 테두리
  const est = t => 4 * t.bubbleSize + 2 * 0.4 * t.bubbleSize + 2 * (t.key === "full" ? 4 : 2) + 2;
  for (const t of TIERS) {
    assert.ok(t.lane >= 10, `${t.key}: 말풍선 줄`);
    assert.ok(est(t) <= t.w - 2, `${t.key}: 말풍선 ${est(t)} ≤ 칸 ${t.w}`);
    assert.ok(t.w >= 32 && t.sprite >= 30, `${t.key}: 누를 수 있는 크기`);
  }
  assert.equal(FULL.key, "full");
  assert.equal(MINI.key, "mini");
});

test("tierFor·colsWorst: 고양이 수만으로 — 쉼터/잔디밭이 어떻게 나뉘어도 들어가는 가장 큰 단계", () => {
  assert.equal(colsWorst(0, 2), 0);
  assert.equal(colsWorst(1, 2), 1);
  assert.equal(colsWorst(2, 2), 2, "1 + 1");
  assert.equal(colsWorst(4, 2), 3, "1 + 3");
  assert.equal(colsWorst(10, 3), 4);
  const g = (rest, lawn) => ({ rest: [...Array(rest)], lawn: [...Array(lawn)] });
  assert.equal(tierFor(g(1, 0), 104, 180).key, "full");
  assert.equal(tierFor(g(1, 1), 200, 180).key, "full");
  assert.equal(tierFor(g(4, 0), 200, 180).key, "compact", "지금은 한쪽에 몰려 있어도 나뉠 때를 대비");
  assert.equal(tierFor(g(2, 2), 200, 180).key, "compact");
  assert.equal(tierFor(g(5, 5), 200, 180).key, "mini");
  assert.equal(tierFor(g(20, 20), 200, 180), null);
});

test("상태가 바뀌어도 칸 폭·고양이 크기는 그대로, 그 칸의 고양이만 움직인다", () => {
  const sp = spacesOf("a", "b", "c", "d", "e", "f");
  const base = [...[...Array(10)].map((_, i) => agent(`m${i}`, statuses[i], "a")),
    agent("b1", "working", "b"), agent("b2", "blocked", "b"), agent("b3", "idle", "b"), agent("b4", "working", "b"),
    agent("c1", "idle", "c"), agent("c2", "blocked", "c"), agent("d1", "done", "d"), agent("e1", "working", "e")];
  const ctx = setup(base, sp);
  const shape = () => ctx.g.plots.map(p => [p.key, Math.round(p.x), Math.round(p.w), p.tier]);
  const before = shape(), others = [...ctx.g.cats.values()].filter(c => c.space !== "c").map(c => [c.id, c.x, c.y]);
  for (const s of ["working", "done", "blocked", "idle"]) {
    update(ctx, base.map(a => (a.address === "c1" ? agent("c1", s, "c") : a)), 100);
    assert.deepEqual(shape(), before, `c1 → ${s}: 칸 배치 그대로`);
    assert.deepEqual([...ctx.g.cats.values()].filter(c => c.space !== "c").map(c => [c.id, c.x, c.y]), others, "다른 칸 고양이는 제자리");
  }
});

test("배경: 산책 고양이 길은 땅 줄 안, 소품과 겹치지 않고 정원 칸 아래", () => {
  for (const width of [420, 700, 1000, 1600]) {
    const propW = name => PROPS[name].w * PROP_SCALE;
    const g = groundLayout(width, 258, propW);
    assert.equal(g.top, 258 - GROUND_H);
    assert.ok(g.paths.length >= 1 && g.paths.length <= 3, `${width}: 산책 고양이 ${g.paths.length}`);
    for (const p of g.paths) {
      assert.ok(p.y >= lawnArea(width, 258).y + lawnArea(width, 258).h, "정원 칸 아래(땅 줄)");
      assert.ok(p.y + p.size <= 258 && p.from >= 0 && p.to + p.size <= width && p.to > p.from);
      for (const q of g.props) assert.ok(p.to + p.size <= q.x || p.from >= q.x + q.w, `${width}: ${p.id}가 ${q.name}와 겹침`);
      assert.ok(p.period >= 5000);
    }
    for (const q of g.props) assert.ok(q.x >= 0 && q.x + q.w <= width);
    const s = skyLayout(width);
    for (const c of s.clouds) assert.ok(c.x + c.drift + PROPS[c.name].w * PROP_SCALE <= width);
    assert.ok(s.bushes.length >= 1, `${width}: 덤불`);
    for (const x of s.bushes) {
      assert.ok(x >= 0 && x + PROPS.bush.w * PROP_SCALE <= width);
      for (const t of s.trees) assert.ok(x >= t + PROPS.tree.w * PROP_SCALE || x + PROPS.bush.w * PROP_SCALE <= t, `${width}: 덤불이 나무와 겹침`);
    }
  }
  assert.ok(SKY_H >= PROPS.fence.h * PROP_SCALE + 12, "하늘 줄에 울타리와 언덕");
});

test("그림: 고양이 털색 8가지·자세(앉기·기쁨·놀람·잠·걷기 두 프레임), 커밋된 시트가 생성 결과와 같고 작다", () => {
  assert.deepEqual(artProblems(), []);
  assert.deepEqual(gardenArtProblems(), []);
  assert.ok(AGENT_COATS.length >= 8);
  assert.ok(["sit", "happy", "alert", "sleep", "bodyR", "legs1R", "legs2R", "bodyL"].every(k => k in FRAME));
  assert.notDeepEqual(WALK1, WALK2, "걷기 두 프레임은 다리가 다름");
  assert.equal(WALK1.length, SPRITE);
  const cats = readFileSync(SHEET_FILE, "utf8"), garden = readFileSync(GARDEN_FILE, "utf8");
  assert.equal(cats, buildSheetSvg(), "cats.svg가 cat-sprites.js와 다름 — node scripts/build-cat-sheet.mjs");
  assert.equal(garden, buildGardenSvg(), "garden.svg가 garden-sprites.js와 다름 — node scripts/build-cat-sheet.mjs");
  assert.ok(cats.length < 40_000 && garden.length < 40_000, "시트 파일은 작게");
  assert.ok(cats.includes('shape-rendering="crispEdges"') && garden.includes('shape-rendering="crispEdges"'));
  for (const name of ["sun", "cloud", "hills", "tree", "fence", "ground", "bicycle", "can", "pot", "mailbox", "pond", "cushion", "flag", "sign"])
    assert.ok(PROPS[name], `소품 ${name}`);
});
