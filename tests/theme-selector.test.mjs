// 헤더 테마 선택기: 오래된 settings.json 읽기가 방금 한 선택을 덮어쓰지 않는지 확인합니다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
register("./harness/loader.mjs", import.meta.url);
const { byIdPrefix } = await import("./harness/gpui.mjs");

function makeCx() {
  const cx = { notified: 0, tasks: [], afters: [] };
  cx.notify = () => { cx.notified++; };
  cx.spawn = fn => { const p = Promise.resolve().then(() => fn(cx)); cx.tasks.push(p); return p; };
  cx.timer = { every() {}, after: (ms, fn) => cx.afters.push({ ms, fn }) };
  cx.stop_propagation = () => {};
  return cx;
}
const tick = () => new Promise(r => setTimeout(r, 5));

test("테마 선택: 읽는 중에 라이트를 눌러도 낡은 읽기 값이 선택을 덮어쓰지 않음", async () => {
  const pending = [];
  globalThis.__herdr = {
    props: { role: "header" }, shared: new Map(), spaces: [], panes: [], agents: [],
    readTextFile: () => new Promise(r => pending.push(r)),
  };
  const { default: Board } = await import("../mods/board/main.js");
  const view = new Board(), cx = makeCx();
  view.init({}, cx);
  await tick();
  assert.equal(pending.length, 1, "초기 읽기 진행 중");
  const click = mode => byIdPrefix(view.render(cx), `board-theme-${mode}`)[0].handlers.on_click({}, cx);
  click("light");
  assert.equal(view.appearance, "light");
  pending.shift()(JSON.stringify({ appearance: "dark" })); // 낡은 읽기가 뒤늦게 끝남
  await tick();
  assert.equal(view.appearance, "light", "낡은 값 폐기");
  // 저장 후 파일 기준 재동기화 읽기가 이어짐
  while (pending.length) pending.shift()(JSON.stringify({ appearance: "light" }));
  await tick();
  while (pending.length) pending.shift()(JSON.stringify({ appearance: "light" }));
  await tick();
  assert.equal(view.appearance, "light");
});

test("테마 선택: 버튼은 이모지 대신 텍스트 라벨", async () => {
  globalThis.__herdr = { props: { role: "header" }, shared: new Map(), spaces: [], panes: [], agents: [], readTextFile: async () => null };
  const { default: Board } = await import("../mods/board/main.js");
  const view = new Board(), cx = makeCx();
  view.init({}, cx);
  const labels = ["system", "dark", "light"].map(m => byIdPrefix(view.render(cx), `board-theme-${m}`)[0].kids.join(""));
  assert.ok(labels.every(l => /^[\p{L}]+$/u.test(l)), labels.join());
  assert.equal(new Set(labels).size, 3);
});
