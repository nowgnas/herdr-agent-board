// 고양이 정원의 고양이 스프라이트시트 — 픽셀 데이터가 원본이고, cats.svg는 여기서 만든 결과물입니다.
// 모든 그림은 이 저장소에서 직접 그렸습니다(외부 에셋 없음, ASSETS.md 참고).
//
// Herdr 모드 런타임(gpui-kit)에는 <canvas>도 drawImage도 없습니다. 대신 앱 홈의 SVG를 원래 색으로
// 그리는 image(path)가 있으므로, 픽셀을 <path> 조각으로 찍은 SVG 시트를 shape-rendering="crispEdges"로
// 만들어 어떤 크기로 그려도 경계가 흐려지지 않게 합니다. 화면에서는 프레임 크기 상자에 overflow_hidden을
// 걸고 시트를 음수 오프셋으로 밀어 한 칸만 보이게 합니다(전통적인 스프라이트시트 클리핑).
//
// 파일을 작게 두려고 그림(프레임 10장)은 팔레트 문자마다 <path> 하나로 <defs>에 한 번만 적고,
// 털색마다 그 경로들을 <use fill="…">로 다시 씁니다(털색 10가지 × 문자 10개 = <use> 100개).
//
// 시트를 고친 뒤에는 `node scripts/build-cat-sheet.mjs`로 cats.svg를 다시 만드세요.
// tests/garden.test.mjs가 커밋된 cats.svg와 생성 결과가 같은지 검사합니다.
import { addRuns, mirror, checkArt } from "./pixel-sheet.js";

export const SPRITE = 20;     // 한 프레임의 원본 픽셀 크기
export const SCALE = 2;       // 기본 표시 배율(20px → 40px)
export const CELL = SPRITE * SCALE;
export const SHEET_PATH = "mods/board/cats.svg";

// 열(프레임) 순서. 앉기·기쁨·놀람·잠은 정면이라 한 방향만, 걷기는 좌우 두 방향(GPUI image에는 좌우 반전이 없어
// 시트에 미리 넣어 둡니다). 걷기 두 프레임은 몸통(body)과 다리(legs1·legs2)를 따로 둡니다: 화면에서 몸통은
// 그대로 두고 다리 두 장만 opacity를 서로 반대로 loop해, 반투명해 보이는 순간 없이 다리만 번갈아 움직입니다.
// 걷기 1프레임 = body + legs1, 2프레임 = body + legs2.
export const FRAME = { sit: 0, happy: 1, alert: 2, sleep: 3, bodyR: 4, legs1R: 5, legs2R: 6, bodyL: 7, legs1L: 8, legs2L: 9 };

// 팔레트 문자: . 투명, o 외곽선, b 털, s 털 그늘, l 밝은 털(주둥이·배·발), e 눈, h 눈 반짝임,
// p 코·귀 안쪽·혀, k 볼터치, m 무늬(줄무늬·얼룩), n 큰 얼룩(삼색이의 검은 얼룩 등)
export const CAT_KEYS = "obslehpkmn";

const SIT = [
  "....................",
  "....................",
  "..oo..........oo....",
  ".obpo........opbo...",
  ".obbboooooooobbbo...",
  "obbbbbmbmmbmbbbbbo..",
  "obnnbbbmbbmbbbbbbo..",
  "obnnhebbbbbbhebbbo..",
  "obnbeebbbbbbeebbbo..",
  "obkbeebbbbbbeebkbo..",
  "obkkbbllppllbbkkbo..",
  ".obbbblollolbbbbo...",
  "..oobbbllllbbboo....",
  "...obbllllllbbo.oo..",
  "..obbbllllllbbbo.omo",
  "..obbbllllllbbbbobo.",
  "..osbbllllllbbbbbmo.",
  "..osbbbllllbbbbbbo..",
  "..osllbbbbbbllssso..",
  "...oooooooooooooo...",
];
// 완료: 눈을 감고(^ ^) 입을 벌려 웃습니다.
const HAPPY = SIT.map((row, y) => ({
  7: "obnnebbbbbbbbebbbo..",
  8: "obnebebbbbbbebebbo..",
  9: "obkbbbbbbbbbbbbkbo..",
  11: ".obbbbloppolbbbbo...",
}[y] ?? row));
// 승인 대기: 귀를 쫑긋 세우고 눈을 크게 뜨고 입을 동그랗게.
const ALERT = SIT.map((row, y) => ({
  1: "..o............o....",
  6: "obnneebmbbmbeebbbo..",
  11: ".obbbblloollbbbbo...",
}[y] ?? row));

const WALK_HEAD = [
  "....................",
  "....................",
  "....................",
  "....................",
  "....................",
  "...........oo...oo..",
  "..........obpo.opbo.",
  "..........obbbbbbbbo",
  ".o.......obbmbmbbbbo",
  "obo......obbbbbhebbo",
  "omo.....obbbbbbeebko",
  ".obo....obbbbbbbblpo",
  "..obooooobbbbbbbllo.",
  "...obbbmbbmbbbbbbo..",
  "...obbmbbmbblllllo..",
  "...osbbbbbbbllllbo..",
  "...ossbbbbbbbbbbbo..",
];
const BLANK = "....................";
const LEGS1 = [
  "...oboobo..oboobo...",
  "..obo..obo.obo..obo.",
  "..oo...oo..oo...oo..",
];
const LEGS2 = [
  "...oboobo..oboobo...",
  "...oboobo..oboobo...",
  "...oooooo..oooooo...",
];
const WALK_BODY = [...WALK_HEAD, BLANK, BLANK, BLANK];
const legs = rows => [...WALK_HEAD.map(() => BLANK), ...rows];
// 미리보기·검사용 걷기 두 프레임(몸통 + 다리)
export const WALK1 = [...WALK_HEAD, ...LEGS1], WALK2 = [...WALK_HEAD, ...LEGS2];
// 대기: 동그랗게 말아 잡니다(떠오르는 "z"는 화면에서 글자로 따로 그림).
const SLEEP = [
  "....................",
  "....................",
  "....................",
  "....................",
  "....................",
  "....................",
  "....................",
  "....................",
  "...........oo..oo...",
  "..........obpoopbo..",
  "....oooooobbbbbbbbo.",
  "...obbbmbmbbbbbbbbbo",
  "..obbmbbmbbboobboobo",
  "..obbbbbbbbbbkbbbkbo",
  ".osbbbbbbbbbbbllllo.",
  ".osbbbbbbbbbbbbllbo.",
  ".ossbbbbbbbbbbbbbbo.",
  ".osbmbmbmbbbbbbbsso.",
  "..ossssssssssssssso.",
  "...ooooooooooooo....",
];

// 에이전트 고양이 털색 8가지 + 배경(산책) 고양이 2가지
export const AGENT_COATS = [
  { name: "orange tabby", o: "#3b2417", b: "#f2a04a", s: "#cc742a", l: "#fff3dc", e: "#2b1d14", h: "#ffffff", p: "#ff8fa3", k: "#ffb0bf", m: "#d4701f", n: "#f2a04a" },
  { name: "black", o: "#120f18", b: "#363244", s: "#26222f", l: "#4c475c", e: "#f2d64b", h: "#fffbe0", p: "#ff8fa3", k: "#d9728c", m: "#363244", n: "#363244" },
  { name: "white", o: "#4a4458", b: "#fbfaf7", s: "#d9d4e2", l: "#ffffff", e: "#2b2340", h: "#ffffff", p: "#ff9fb2", k: "#ffc0cd", m: "#efecf3", n: "#fbfaf7" },
  { name: "gray tabby", o: "#262836", b: "#a9afbf", s: "#7c8293", l: "#eef0f5", e: "#1f2230", h: "#ffffff", p: "#ff9fb2", k: "#ffb8c8", m: "#7c8293", n: "#a9afbf" },
  { name: "calico", o: "#3b2a24", b: "#fbf6ee", s: "#ded3c4", l: "#ffffff", e: "#2b1d14", h: "#ffffff", p: "#ff8fa3", k: "#ffb0bf", m: "#f2a04a", n: "#3a3340" },
  { name: "cream", o: "#4a3826", b: "#f6dfb2", s: "#dcbc86", l: "#fffaf0", e: "#2b1d14", h: "#ffffff", p: "#ff9fb2", k: "#ffbcc6", m: "#e6c086", n: "#f6dfb2" },
  { name: "tuxedo", o: "#100e15", b: "#2f2c39", s: "#201e28", l: "#ffffff", e: "#8fdc6a", h: "#ffffff", p: "#ff8fa3", k: "#e0748c", m: "#2f2c39", n: "#2f2c39" },
  { name: "siamese", o: "#3d2e22", b: "#f3e7d3", s: "#b89a7c", l: "#fffaf2", e: "#3a8be0", h: "#ffffff", p: "#e98aa0", k: "#f5b3c0", m: "#8a6a52", n: "#f3e7d3" },
];
export const WANDER_COATS = [
  { name: "brown tabby", o: "#2d2017", b: "#a87b55", s: "#7d5a3c", l: "#f0e3cf", e: "#2d2017", h: "#ffffff", p: "#f08aa0", k: "#e8a0a8", m: "#6e4b30", n: "#a87b55" },
  { name: "lilac", o: "#3a3346", b: "#c9bfd6", s: "#a196b2", l: "#f6f2fa", e: "#3f8f5a", h: "#ffffff", p: "#f39ab2", k: "#f6b8c8", m: "#b0a4c2", n: "#c9bfd6" },
];
export const COATS = [...AGENT_COATS, ...WANDER_COATS];
export const wanderRow = i => AGENT_COATS.length + (i % WANDER_COATS.length);

const FRAME_ART = [SIT, HAPPY, ALERT, SLEEP, WALK_BODY, legs(LEGS1), legs(LEGS2), mirror(WALK_BODY), mirror(legs(LEGS1)), mirror(legs(LEGS2))];
export const SHEET_COLS = FRAME_ART.length;
export const SHEET_ROWS = COATS.length;
export const artProblems = () => FRAME_ART.flatMap((rows, i) => [
  ...checkArt(`frame${i}`, rows, CAT_KEYS),
  ...(rows.length !== SPRITE || rows[0].length !== SPRITE ? [`frame${i}: ${rows[0].length}x${rows.length} ≠ ${SPRITE}x${SPRITE}`] : []),
]);

export function buildSheetSvg() {
  const w = SHEET_COLS * SPRITE, h = SHEET_ROWS * SPRITE;
  // 문자마다 프레임 10장을 가로로 이은 경로 하나(색은 비워 둠 → <use fill>이 채움)
  const byKey = new Map([...CAT_KEYS].map(k => [k, new Map()]));
  FRAME_ART.forEach((art, col) => {
    for (const k of CAT_KEYS) addRuns(byKey.get(k), art, { [k]: k }, col * SPRITE, 0);
  });
  const defs = [...CAT_KEYS].map(k => `<path id="c${k}" d="${byKey.get(k).get(k)?.join("") ?? ""}"/>`);
  const uses = COATS.map((coat, row) => `<g transform="translate(0 ${row * SPRITE})">`
    + [...CAT_KEYS].map(k => `<use xlink:href="#c${k}" fill="${coat[k]}"/>`).join("") + `</g>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<!-- Generated by scripts/build-cat-sheet.mjs from mods/board/cat-sprites.js. Original pixel art for herdr-agent-board (see ASSETS.md). Do not edit by hand. -->\n`
    + `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w * SCALE}" height="${h * SCALE}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">\n`
    + `<defs>\n${defs.join("\n")}\n</defs>\n${uses.join("\n")}\n</svg>\n`;
}
