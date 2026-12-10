// 고양이 정원 순수 로직(mods/board/garden.js, cat-sprites.js): 상태 저장소, 상태→구역 매핑,
// 이동 트윈, 배경 고양이 산책, 스프라이트시트가 생성기와 같은지.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  toEntry, zoneFor, createStore, applyAgents, createGarden, syncGarden, resizeGarden, stepGarden,
  zoneRects, slotPoint, frameOf, progressOf, statusText, needsApproval, seededRng, isNarrow,
  PHASES, ZONES, TOP_ZONES, WALK_MAX_MS, CAT_W, CAT_H,
} from "../mods/board/garden.js";
import { buildSheetSvg, ALL_ART, SPRITE, FRAME } from "../mods/board/cat-sprites.js";
import { SHEET_FILE } from "../scripts/build-cat-sheet.mjs";

const agent = (address, status, extra = {}) => ({ address, status, ...extra });
const W = 1000, H = 300;
// 정원 하나 + 저장소, 지정한 상태 목록으로 동기화
function setup(list, { wanderers = 0 } = {}) {
  const store = createStore(), g = createGarden({ wanderers, rng: seededRng(7) });
  applyAgents(store, list);
  resizeGarden(g, W, H, store);
  syncGarden(g, store, { animate: false });
  return { store, g };
}
const update = ({ store, g }, list, animate = true) => { applyAgents(store, list); syncGarden(g, store, { animate }); };
const run = (g, ms, dt = 100) => { for (let t = 0; t < ms; t += dt) stepGarden(g, dt); };
const inRect = (p, r) => p.x >= r.x && p.y >= r.y && p.x + CAT_W <= r.x + r.w + 0.5 && p.y <= r.y + r.h;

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
    assert.ok(p.y >= r.y && p.y + CAT_H <= r.y + r.h + CAT_H, `y n=${n} i=${i}`);
  }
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

test("상태가 바뀌면 1초 안에 새 구역에 도착한다(가장 먼 거리도)", () => {
  const s = setup([agent("t1", "idle")]);
  const cat = s.g.cats.get("t1"), start = { x: cat.x, y: cat.y };
  update(s, [agent("t1", "error")]); // 대기(왼쪽 위) → 에러(오른쪽 아래): 가장 먼 쪽
  assert.ok(cat.walking);
  stepGarden(s.g, 100);
  assert.ok(cat.x !== start.x || cat.y !== start.y, "첫 틱(100ms)에 이미 움직임");
  assert.ok(frameOf(cat) === FRAME.walk1R || frameOf(cat) === FRAME.walk2R);
  run(s.g, WALK_MAX_MS);
  assert.ok(!cat.walking);
  assert.ok(inRect(cat, s.g.rects.error));
  assert.ok(WALK_MAX_MS + 100 <= 1000, "10fps 틱 지연을 더해도 1초 이내");
});

test("빠르게 여러 번 바뀌면 마지막 상태의 구역에 멈춘다", () => {
  const s = setup([agent("t1", "idle"), agent("t2", "working")]);
  const seq = ["working", "blocked", "done", "idle", "working", "done"];
  for (const st of seq) { update(s, [agent("t1", st), agent("t2", "working")]); stepGarden(s.g, 30); }
  run(s.g, 1000);
  const cat = s.g.cats.get("t1");
  assert.equal(cat.zone, "done");
  assert.equal(cat.entry.status, "done");
  assert.ok(!cat.walking && inRect(cat, s.g.rects.done));
  assert.deepEqual({ x: cat.x, y: cat.y }, { x: cat.tx, y: cat.ty });
});

test("미래의 phase 필드가 오면 설계→구현→리뷰→테스트 구역을 차례로 걷는다", () => {
  const s = setup([agent("t1", "working")]);
  for (const phase of PHASES) {
    update(s, [agent("t1", "working", { phase })]);
    run(s.g, 1000);
    const cat = s.g.cats.get("t1");
    assert.equal(cat.zone, phase);
    assert.ok(inRect(cat, s.g.rects[phase]));
  }
});

test("animate=false면 걷지 않고 바로 옮긴다, 대기 고양이는 잔다", () => {
  const s = setup([agent("t1", "working")]);
  update(s, [agent("t1", "idle")], false);
  const cat = s.g.cats.get("t1");
  assert.ok(!cat.walking && inRect(cat, s.g.rects.idle));
  assert.equal(frameOf(cat), FRAME.sleepR);
});

test("배경 고양이: 쉬다가 정원 안을 돌아다니고, 에이전트 고양이와 따로 논다", () => {
  const s = setup([agent("t1", "idle")], { wanderers: 3 });
  assert.equal(s.g.wanderers.length, 3);
  let walked = 0;
  for (let t = 0; t < 60000; t += 100) {
    stepGarden(s.g, 100);
    for (const w of s.g.wanderers) {
      if (w.walking) walked++;
      assert.ok(w.x >= 0 && w.y >= 0 && w.x <= W && w.y <= H, "정원 밖으로 나가지 않음");
    }
  }
  assert.ok(walked > 0, "한 번은 걸었음");
  assert.ok(!s.g.cats.get("t1").walking, "배경 고양이 때문에 에이전트 고양이가 움직이지 않음");
  assert.ok(!s.g.cats.has("wander-0"));
});

test("크기가 바뀌면 바로 새 자리로, 좁으면 대체 화면", () => {
  const s = setup([agent("t1", "done")], { wanderers: 2 });
  resizeGarden(s.g, 700, 220, s.store);
  const cat = s.g.cats.get("t1");
  assert.ok(!cat.walking && inRect(cat, s.g.rects.done));
  for (const w of s.g.wanderers) assert.ok(w.x <= 700 && w.y <= 220);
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
