// 고양이 정원 순수 로직(mods/board/garden.js, cat-sprites.js): 상태 저장소, 상태→구역 매핑,
// 목표 좌표·걷는 시간(네이티브 트랜지션이 따라갈 값), 배경 고양이 왕복 길, 스프라이트시트가 생성기와 같은지.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  toEntry, zoneFor, createStore, applyAgents, createGarden, syncGarden, resizeGarden, settleDelay, settleGarden,
  zoneRects, slotPoint, zoneGrid, fallbackReason, frameOf, isWalking, wanderPaths, progressOf, statusText, needsApproval, isNarrow,
  PHASES, ZONES, TOP_ZONES, WALK_MS, CAT_W, CAT_H, WANDERERS, GARDEN_MAX_CATS, SLOT_BOTTOM, SLOT_INSET,
} from "../mods/board/garden.js";
import { buildSheetSvg, ALL_ART, SPRITE, FRAME, CELL } from "../mods/board/cat-sprites.js";
import { SHEET_FILE } from "../scripts/build-cat-sheet.mjs";

const agent = (address, status, extra = {}) => ({ address, status, ...extra });
const W = 1000, H = 340;
// 정원 하나 + 저장소, 지정한 상태 목록으로 동기화
function setup(list, w = W, h = H) {
  const store = createStore(), g = createGarden();
  applyAgents(store, list);
  resizeGarden(g, w, h, store);
  syncGarden(g, store, { animate: false });
  return { store, g };
}
const update = ({ store, g }, list, now = 0, animate = true) => { applyAgents(store, list); syncGarden(g, store, { now, animate }); };
// 고양이 전체(스프라이트·이름표·상태·진행 막대 = CAT_W×CAT_H)가 구역 안에 있는지
const inRect = (p, r) => p.x >= r.x && p.y >= r.y && p.x + CAT_W <= r.x + r.w + 0.5 && p.y + CAT_H <= r.y + r.h + 0.5;
const overlap = (a, b) => a.x < b.x + CAT_W && b.x < a.x + CAT_W && a.y < b.y + CAT_H && b.y < a.y + CAT_H;
// 정원을 보여 주기로 했다면(fallbackReason === null) 모든 고양이가 자기 구역 안에 통째로 있고 서로 겹치지 않아야 합니다.
function assertGardenOk(w, h, list, label = `${w}x${h}`) {
  const store = createStore(), g = createGarden();
  applyAgents(store, list);
  resizeGarden(g, w, h, store);
  const reason = fallbackReason({ width: w, height: h }, store);
  if (reason !== null) return reason;
  const cats = [...g.cats.values()];
  for (const c of cats) assert.ok(inRect(c, g.rects[c.zone]), `${label}: ${c.id} 전체가 ${c.zone} 안`);
  for (let i = 0; i < cats.length; i++) for (let j = i + 1; j < cats.length; j++)
    assert.ok(!overlap(cats[i], cats[j]), `${label}: ${cats[i].id}와 ${cats[j].id}가 겹침`);
  return null;
}

test("toEntry: {id, status, phase|null, progress?}만 남기고 확인 안 된 값은 버린다", () => {
  assert.deepEqual(toEntry(agent("t1", "working")), { id: "t1", status: "working", phase: null });
  assert.deepEqual(toEntry(agent("t1", "working", { phase: "review", progress: 42.4 })), { id: "t1", status: "working", phase: "review", progress: 42 });
  assert.deepEqual(toEntry(agent("t1", "working", { phase: "deploy", progress: NaN })), { id: "t1", status: "working", phase: null });
  assert.equal(toEntry(agent("t1", "working", { progress: 250 })).progress, 100);
});

test("zoneFor: 확인된 신호만 — idle→대기, done→완료, 단계 없는 작업 중·승인 대기→단계 미지정", () => {
  assert.equal(zoneFor({ status: "idle", phase: null }), "idle");
  assert.equal(zoneFor({ status: "done", phase: null }), "done");
  assert.equal(zoneFor({ status: "working", phase: null }), "unassigned");
  assert.equal(zoneFor({ status: "blocked", phase: null }), "unassigned", "승인 대기는 에러 구역이 아님");
  assert.equal(zoneFor({ status: "error", phase: null }), "error");
  assert.equal(zoneFor({ status: "mystery", phase: null }), "unassigned");
  // 나중에 phase가 생기면 해당 구역으로
  for (const phase of PHASES) {
    assert.equal(zoneFor({ status: "working", phase }), phase);
    assert.equal(zoneFor({ status: "blocked", phase }), phase);
  }
  assert.equal(zoneFor({ status: "idle", phase: "review" }), "idle");
  assert.equal(zoneFor({ status: "done", phase: "test" }), "done");
  assert.deepEqual(ZONES.map(z => z.key).sort(), [...TOP_ZONES, "unassigned", "error"].sort());
});

test("statusText·needsApproval·progressOf: 추측하지 않는다", () => {
  assert.deepEqual(statusText({ status: "working", phase: null }), ["작업 중 · 단계 미지정", "Working · phase unknown"]);
  assert.deepEqual(statusText({ status: "working", phase: "test" }), ["작업 중 · 테스트", "Working · Test"]);
  assert.ok(needsApproval({ status: "blocked" }));
  assert.ok(!needsApproval({ status: "working" }));
  assert.equal(progressOf({ status: "working" }), null);
  assert.equal(progressOf({ status: "blocked" }), null);
  assert.equal(progressOf({ status: "done" }), 100);
  assert.equal(progressOf({ status: "working", progress: 30 }), 30);
});

test("applyAgents: 바뀐/추가/삭제 id를 알려 주고 같은 항목은 그대로 둔다", () => {
  const store = createStore();
  let d = applyAgents(store, [agent("t1", "idle"), agent("t2", "working")]);
  assert.deepEqual(d, { changed: [], added: ["t1", "t2"], removed: [] });
  const t1 = store.entries.get("t1");
  d = applyAgents(store, [agent("t1", "idle"), agent("t2", "done")]);
  assert.deepEqual(d, { changed: ["t2"], added: [], removed: [] });
  assert.equal(store.entries.get("t1"), t1);
  d = applyAgents(store, [agent("t2", "done")]);
  assert.deepEqual(d.removed, ["t1"]);
});

test("zoneRects: 구역끼리 겹치지 않고 정원 안에 있다", () => {
  for (const [w, h] of [[1000, 300], [700, 200], [1600, 500]]) {
    const r = zoneRects(w, h), list = Object.values(r);
    assert.equal(list.length, 8);
    for (const a of list) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= w + 0.01 && a.y + a.h <= h + 0.01);
      for (const b of list) if (a !== b)
        assert.ok(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01);
    }
  }
});

test("slotPoint: 구역 안에 자리 잡고, 많아도 구역 밖으로 나가지 않는다", () => {
  const r = zoneRects(W, H).unassigned;
  for (const n of [1, 3, 10, 25]) for (let i = 0; i < n; i++) {
    const p = slotPoint(r, i, n);
    assert.ok(p.x >= r.x && p.x + CAT_W <= r.x + r.w + 0.5, `x n=${n} i=${i}`);
    assert.ok(p.y >= r.y && p.y + CAT_H <= r.y + r.h, `y n=${n} i=${i}`);
  }
});

test("slotPoint: 수용량(zoneGrid) 안의 자리는 서로 겹치지 않고 구역 안에 통째로 있다", () => {
  for (const r of [{ x: 0, y: 0, w: 160, h: 100 }, { x: 10, y: 20, w: 160, h: 300 }, { x: 6, y: 6, w: 784, h: 104 }]) {
    const { capacity, rows } = zoneGrid(r);
    assert.ok(capacity >= 1);
    const ps = Array.from({ length: capacity }, (_, i) => slotPoint(r, i, capacity));
    ps.forEach((p, i) => assert.ok(inRect(p, r), `i=${i}`));
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) assert.ok(!overlap(ps[i], ps[j]), `${i}·${j}`);
    if (r.h >= 300) assert.ok(rows >= 2, "넉넉하면 여러 줄");
  }
  assert.equal(zoneGrid({ x: 0, y: 0, w: 70, h: 300 }).capacity, 0, "고양이 하나도 안 들어가는 폭");
  assert.equal(zoneGrid({ x: 0, y: 0, w: 300, h: 80 }).capacity, 0, "고양이 하나도 안 들어가는 높이");
});

test("같은 상태 10마리(520×300): 겹쳐 세우지 않고 목록으로 — 넉넉한 창에서는 각자 다른 자리", () => {
  const idle10 = Array.from({ length: 10 }, (_, i) => agent(`t${i}`, "idle"));
  assert.notEqual(assertGardenOk(520, 300, idle10), null, "520×300에서는 정원 대신 목록");
  assert.equal(assertGardenOk(700, 300, idle10), "crowded", "구역 수용량 초과");
  assert.equal(assertGardenOk(1400, 900, idle10), null, "큰 창에서는 정원");
  const s = setup(idle10, 1400, 900);
  assert.equal(new Set([...s.g.cats.values()].map(c => `${c.x},${c.y}`)).size, 10, "목표 좌표도 모두 다름");
});

test("정원을 보여 주는 모든 크기·분포에서 고양이 전체가 구역 안, 서로 겹치지 않음", () => {
  const sets = [
    [],
    [agent("a", "done")],
    Array.from({ length: 10 }, (_, i) => agent(`i${i}`, "idle")),
    ["idle", "working", "blocked", "done", "working", "idle", "done", "working", "blocked", "idle"].map((s, i) => agent(`m${i}`, s)),
    Array.from({ length: 8 }, (_, i) => agent(`e${i}`, "error")),
    Array.from({ length: 30 }, (_, i) => agent(`w${i}`, "working", { phase: PHASES[i % 4] })),
  ];
  let shown = 0;
  for (let w = 400; w <= 1800; w += 37) for (let h = 120; h <= 900; h += 23) for (const list of sets)
    if (assertGardenOk(w, h, list) === null) shown++;
  assert.ok(shown > 100, "정원이 실제로 그려지는 경우도 충분히 검사");
});

test("대체 화면 경계: 고양이 하나가 통째로 들어가지 않는 구역이 있으면 좁은 창", () => {
  // 고양이 하나가 구역 테두리 여백(양옆 SLOT_INSET, 아래 SLOT_BOTTOM)을 남기고 통째로 들어가는지
  // (좌표 반올림으로 생기는 0.5px는 허용)
  const inner = r => ({ x: r.x + SLOT_INSET - 0.5, y: r.y, w: r.w - 2 * SLOT_INSET + 0.5, h: r.h - SLOT_BOTTOM });
  const oneFits = (w, h) => Object.values(zoneRects(w, h)).every(r => inRect(slotPoint(r, 0, 1), inner(r)));
  // 리뷰 사례: 700×170은 단계 미지정 고양이 하단이 잘리던 크기
  assert.ok(isNarrow({ width: 700, height: 170 }));
  for (let h = 100; h <= 400; h++) assert.equal(isNarrow({ width: 1000, height: h }), !oneFits(1000, h), `1000×${h}`);
  for (let w = 300; w <= 800; w++) assert.equal(isNarrow({ width: w, height: 400 }), !oneFits(w, 400), `${w}×400`);
  // 경계 바로 위/아래
  const minH = Array.from({ length: 400 }, (_, i) => i).find(h => !isNarrow({ width: 1000, height: h }));
  const minW = Array.from({ length: 900 }, (_, i) => i).find(w => !isNarrow({ width: w, height: 400 }));
  assert.ok(isNarrow({ width: 1000, height: minH - 1 }) && isNarrow({ width: minW - 1, height: 400 }));
  assert.ok(oneFits(1000, minH) && oneFits(minW, 400));
  assert.equal(fallbackReason({ width: 1000, height: minH - 1 }, createStore()), "narrow");
  assert.equal(fallbackReason({ width: 1000, height: minH }, createStore()), null);
  const many = createStore();
  applyAgents(many, Array.from({ length: GARDEN_MAX_CATS + 1 }, (_, i) => agent(`x${i}`, "working")));
  assert.equal(fallbackReason({ width: 1800, height: 1200 }, many), "many");
});

test("0·1·10마리: 각자 자기 구역에 있다", () => {
  assert.equal(setup([]).g.cats.size, 0);
  const one = setup([agent("t1", "done")]);
  assert.ok(inRect(one.g.cats.get("t1"), one.g.rects.done));
  const statuses = ["idle", "working", "blocked", "done", "working", "idle", "done", "working", "blocked", "idle"];
  const ten = setup(statuses.map((s, i) => agent(`t${i}`, s)));
  assert.equal(ten.g.cats.size, 10);
  for (const [i, s] of statuses.entries()) {
    const cat = ten.g.cats.get(`t${i}`);
    assert.equal(cat.zone, zoneFor({ status: s, phase: null }));
    assert.ok(inRect(cat, ten.g.rects[cat.zone]), `t${i} in ${cat.zone}`);
  }
  // 설계/구현/리뷰/테스트·에러 구역은 지금 데이터로는 비어 있다
  assert.ok(![...ten.g.cats.values()].some(c => ["design", "implement", "review", "test", "error"].includes(c.zone)));
});

test("상태가 바뀌면 목표가 곧바로 새 구역, WALK_MS(<1초) 동안만 걷는 자세", () => {
  const s = setup([agent("t1", "idle")]);
  const cat = s.g.cats.get("t1");
  assert.ok(!isWalking(cat, 0), "처음 보는 고양이는 제자리에서 시작");
  update(s, [agent("t1", "error")], 1000); // 대기(왼쪽 위) → 에러(오른쪽 아래): 가장 먼 쪽
  assert.ok(inRect(cat, s.g.rects.error), "목표(=트랜지션 끝 값)가 바로 에러 구역");
  assert.ok(isWalking(cat, 1000) && isWalking(cat, 1000 + WALK_MS - 1));
  assert.equal(frameOf(cat, 1000), FRAME.walk1R, "오른쪽으로 걸어감");
  assert.equal(settleDelay(s.g, 1000), WALK_MS);
  assert.ok(WALK_MS < 1000, "1초 안에 도착");
  assert.ok(!isWalking(cat, 1000 + WALK_MS));
  assert.equal(settleDelay(s.g, 1000 + WALK_MS), null);
  assert.equal(frameOf(cat, 1000 + WALK_MS), FRAME.sitR);
  update(s, [agent("t1", "idle")], 5000);
  assert.equal(frameOf(cat, 5000), FRAME.walk1L, "돌아올 땐 왼쪽을 보고 걸음");
  assert.equal(frameOf(cat, 5000 + WALK_MS), FRAME.sleepL, "대기 구역에선 잠");
});

test("빠르게 여러 번 바뀌면 마지막 상태가 이긴다(목표·걷기 끝 시각 모두 최신)", () => {
  const s = setup([agent("t1", "idle"), agent("t2", "working")]);
  const seq = ["working", "blocked", "done", "idle", "working", "done"];
  seq.forEach((st, i) => update(s, [agent("t1", st), agent("t2", "working")], 100 + i * 30));
  const cat = s.g.cats.get("t1"), last = 100 + (seq.length - 1) * 30;
  assert.equal(cat.zone, "done");
  assert.equal(cat.entry.status, "done");
  assert.ok(inRect(cat, s.g.rects.done));
  assert.equal(cat.walkUntil, last + WALK_MS, "마지막 변경부터 WALK_MS");
  assert.ok(last + WALK_MS - 100 < 1000, "첫 변경부터 따져도 1초 안에 멈춤");
});

test("같은 상태가 다시 와도 걷지 않는다", () => {
  const s = setup([agent("t1", "done")]);
  update(s, [agent("t1", "done")], 100);
  assert.equal(settleDelay(s.g, 100), null);
});

test("미래의 phase 필드가 오면 설계→구현→리뷰→테스트 구역으로 간다", () => {
  const s = setup([agent("t1", "working")]);
  PHASES.forEach((phase, i) => {
    update(s, [agent("t1", "working", { phase })], i * 2000);
    const cat = s.g.cats.get("t1");
    assert.equal(cat.zone, phase);
    assert.ok(inRect(cat, s.g.rects[phase]));
  });
});

test("animate=false면 걷지 않고 바로 옮긴다, 대기 고양이는 잔다, settleGarden은 걷기를 끝낸다", () => {
  const s = setup([agent("t1", "working")]);
  update(s, [agent("t1", "idle")], 100, false);
  const cat = s.g.cats.get("t1");
  assert.ok(!isWalking(cat, 100) && inRect(cat, s.g.rects.idle));
  assert.equal(frameOf(cat, 100), FRAME.sleepR);
  update(s, [agent("t1", "done")], 200);
  assert.ok(isWalking(cat, 200));
  settleGarden(s.g);
  assert.ok(!isWalking(cat, 200));
});

test("배경 고양이 길: 잔디밭 바닥에서 에이전트 고양이·장식을 피해 왕복, 정원 안", () => {
  const empty = setup([]);
  const lawn = empty.g.rects.unassigned, paths = wanderPaths(empty.g.rects);
  assert.equal(paths.length, 1, "비어 있으면 한 구간 하나");
  for (const w of paths) {
    assert.ok(w.from >= lawn.x && w.to + CELL <= lawn.x + lawn.w && w.to > w.from);
    assert.ok(w.y >= lawn.y && w.y + CELL <= lawn.y + lawn.h);
    assert.ok(w.period >= 4000);
  }
  const s = setup(["working", "blocked", "working"].map((st, i) => agent(`t${i}`, st)), 1000, 300);
  const cats = [...s.g.cats.values()].filter(c => c.zone === "unassigned");
  const busy = wanderPaths(s.g.rects, cats);
  assert.ok(busy.length >= 1 && busy.length <= WANDERERS);
  for (const w of busy) for (const c of cats)
    assert.ok(w.to + CELL <= c.x || w.from >= c.x + CAT_W, `${w.id}이 ${c.id}의 이름표와 겹치지 않음`);
  assert.deepEqual(wanderPaths({ unassigned: { x: 0, y: 0, w: 50, h: 20 } }), [], "너무 작으면 없음");
});

test("크기가 바뀌면 걷지 않고 바로 새 자리로, 좁으면 대체 화면", () => {
  const s = setup([agent("t1", "done")]);
  resizeGarden(s.g, 700, 220, s.store);
  const cat = s.g.cats.get("t1");
  assert.ok(!isWalking(cat, 0) && inRect(cat, s.g.rects.done));
  assert.ok(isNarrow({ width: 400, height: 300 }));
  assert.ok(isNarrow({ width: 900, height: 120 }));
  assert.ok(!isNarrow({ width: 900, height: 260 }));
  assert.ok(isNarrow(null));
});

test("스프라이트: 모든 그림이 16x16이고 커밋된 cats.svg가 생성 결과와 같다", () => {
  for (const art of ALL_ART) {
    assert.equal(art.length, SPRITE);
    for (const row of art) assert.equal(row.length, SPRITE, row);
  }
  assert.equal(readFileSync(SHEET_FILE, "utf8"), buildSheetSvg(), "node scripts/build-cat-sheet.mjs로 다시 만드세요");
});
