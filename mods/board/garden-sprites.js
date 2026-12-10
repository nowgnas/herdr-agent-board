// 고양이 정원 배경 그림(하늘·해·구름·언덕·나무·울타리·땅·소품) — 픽셀 데이터가 원본이고,
// garden.svg는 `node scripts/build-cat-sheet.mjs`가 여기서 만든 결과물입니다(손으로 고치지 마세요).
// 모든 그림은 이 저장소에서 직접 그렸습니다(외부 에셋 없음, ASSETS.md 참고).
//
// 그림마다 크기가 달라서 시트 위에 줄 단위로 차곡차곡 놓고(packShelves), 각 그림의 자리 {x, y, w, h}를
// PROPS로 내보냅니다. 화면에서는 그 크기 상자에 overflow_hidden을 걸고 시트를 음수 오프셋으로 밀어
// 한 그림만 보이게 합니다(garden-view.js의 prop()).
import { addRuns, packShelves, sheetSvg, checkArt } from "./pixel-sheet.js";

export const GARDEN_SHEET_PATH = "mods/board/garden.svg";
export const PROP_SCALE = 2; // 기본 표시 배율
export const SHEET_W = 96;

// 장면 팔레트(채도 높은 색 + 진한 외곽선)
export const SCENE = {
  o: "#2b2340", // 외곽선
  G: "#3f8f3a", g: "#6cc24a", L: "#a6e36f", // 풀
  h: "#86cf5f", H: "#5aa646", // 먼 언덕
  t: "#9a6236", T: "#64401f", // 나무줄기·나무
  y: "#ffd23f", Y: "#f6a423", // 해·노랑
  w: "#ffffff", c: "#d4ecfb", // 구름
  r: "#ec4a3f", R: "#b22f2a", // 빨강
  k: "#ff8fb1", K: "#e0587f", // 분홍
  u: "#4d9be6", U: "#2f6db5", // 파랑(연못·우체통 깃발 등)
  d: "#d3975b", D: "#a8703d", // 흙길
  s: "#cfc9bd", S: "#968f82", // 돌
  f: "#fff4dd", F: "#d8c49e", // 흰 울타리
  m: "#9aa2b4", M: "#5d6476", // 쇠붙이
  p: "#df7a4b", P: "#a9532c", // 화분
  v: "#9b6bd6", // 보라 꽃
  x: "#1c1a24", // 바퀴
};
export const SCENE_KEYS = Object.keys(SCENE).join("");

const SUN = [
  "......YY......",
  ".Y....yy....Y.",
  "..Y........Y..",
  ".....yyyy.....",
  "....yywwyy....",
  "...yywwyyyY...",
  "YY.yyyyyyyY.YY",
  "yy.yyyyyyyY.yy",
  "...yyyyyyYY...",
  "....yyyYYY....",
  ".....YYYY.....",
  "..Y........Y..",
  ".Y....yy....Y.",
  "......YY......",
];
const CLOUD = [
  "........wwww..........",
  "...www.wwwwww.........",
  "..wwwwwwwwwwwww..ww...",
  ".wwwwwwwwwwwwwwwwwwww.",
  "wwwwwwwwwwwwwwwwwwwwww",
  "cwwwwwwwwwwwwwwwwwwwwc",
  ".cccccccccccccccccccc.",
];
const CLOUD_S = [
  "....www.......",
  "..wwwwwww.ww..",
  ".wwwwwwwwwwww.",
  "wwwwwwwwwwwwww",
  ".cccccccccccc.",
];
// 먼 언덕(가로로 이어 붙이는 타일): 왼쪽 끝과 오른쪽 끝 높이가 같게
const HILLS = [
  "..........HHHH..................",
  "......HHHHhhhhHHH...............",
  "....HHhhhhhhhhhhhHH.........HH..",
  "..HHhhhhhhhhhhhhhhhhHH...HHHhhHH",
  "HHhhhhhhhhhhhhhhhhhhhhHHHhhhhhhh",
  "hhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhh",
  "hhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhh",
];
const TREE = [
  "....oooooo....",
  "..ooLLgggGoo..",
  ".oLLggggggGGo.",
  "oLLgggggggggGo",
  "oLggggrggggGGo",
  "oggggggggrgGGo",
  "oggrgggggggGGo",
  ".oGgggggggGGo.",
  "..ooGGGGGGoo..",
  "....ooTtoo....",
  ".....oTto.....",
  ".....oTto.....",
  "....ooTtoo....",
];
const BUSH = [
  "...oooo..ooo....",
  ".ooLLggooLgGoo..",
  "oLLggggggggggGo.",
  "oLgggkgggggkgGGo",
  "oggggggggggggGGo",
  ".oGGGGGGGGGGGGo.",
  "..oooooooooooo..",
];
// 흰 울타리(가로 타일 — 말뚝 4개를 이어 한 장으로)
const FENCE = [
  ".o....",
  "ofo...",
  "ofoooo",
  "offfff",
  "oFFFFF",
  "ofoooo",
  "ofo...",
  "ooo...",
];
const FENCE_TILE = FENCE.map(r => r.repeat(4));
// 땅(가로 타일): 위는 풀 가장자리, 아래는 흙길과 디딤돌
const GROUND = [
  "gLggggLggggggLgggggLgggggggLgggg",
  "gggGgggggGgggggGggGgggggGgggggGg",
  "GdGddGddGdddGddGdGddGdddGddGdddG",
  "dddddddddddddddddddddddddddddddd",
  "ddDdddddddddddDddddddddDdddddddd",
  "dddddddooooddddddddddddooooddddd",
  "ddDdddosssSodDddddddddosssSodddd",
  "ddddddossSSoddddddddddossSSodddd",
  "ddddddooooooddddddddddoooooodddd",
  "ddddddddddddddddddddddddDddddddd",
  "dDdddddddddddDdddddddddddddddddd",
  "ddddddddddddddddddDddddddddddddD",
  "ddddddddDddddddddddddddddddddddd",
  "dddddddddddddddddddddddddddddddd",
];
const BICYCLE = [
  ".............oo.......",
  "...ooo........o.......",
  "....o.......ooo.......",
  "....orrrrrrrro........",
  "...o.r.....r.o........",
  "..oxxxo..o.r.oxxxo....",
  ".ox.r.xo.ooo.x...xo...",
  "ox...r.xo.r.ox..r.xo..",
  "ox....oxooooox...xox..",
  "ox.....xo...ox.....xo.",
  ".ox...xo.....ox...xo..",
  "..oxxxo.......oxxxo...",
];
const WATERING_CAN = [
  "....ooooo.....",
  "...o.....o....",
  "...o.oooooo...",
  "oo..ouuuuuuo..",
  "ouo.ouwuuuuoo.",
  ".ouoouuuuuuouo",
  "..ouuuuuuuuo.o",
  "...oUuuuuuUo..",
  "...oUUUUUUUo..",
  "....ooooooo...",
];
const POT_PLANT = [
  "...o..o...",
  "..oLooLo..",
  ".oLgogLgo.",
  "oLggoggGo.",
  ".oGggggo..",
  "..ogGgGo..",
  "oooooooooo",
  "oppppppPPo",
  ".oooooooo.",
  ".opppppPo.",
  ".oppppPPo.",
  "..opppPo..",
  "..oooooo..",
];
const MAILBOX = [
  "..oooooo..r",
  ".ouuuuuuo.r",
  "ouwuuuuuUorr",
  "ouuuuuuuUor.",
  "ouooooooUo..",
  "ouuuuuuuUo..",
  "oooooooooo..",
  "....otTo....",
  "....otTo....",
  "....otTo....",
  "....otTo....",
  "...ottTTo...",
  "...oooooo...",
].map(r => r.padEnd(12, "."));
const POND = [
  "......oooooooooooo......",
  "...oooUUuuuuuuuuUUooo...",
  ".ooUuuuwwuuuuuuuuuuUUoo.",
  "oUuuuuuuuuuuuuwwuuuuuuUo",
  ".ooUUuuuuuuuuuuuuuuUUoo.",
  "...oooUUUUUUUUUUUUooo...",
  "......oooooooooooo......",
];
// 꽃: q 꽃잎은 색만 바꿔 여러 가지로
const FLOWER = [
  "..q..",
  ".qyq.",
  "..q..",
  "..G.q",
  "G.Gqy",
  ".GG.G",
  "..G..",
];
const flower = petal => FLOWER.map(r => r.replaceAll("q", petal));
// 자는 고양이 방석
const CUSHION = [
  "..oooooooooooooooo..",
  ".okkkkkkkkkkkkkkkko.",
  "okkwkkkkkkkkkkkkkkKo",
  "oKkkkkkkkkkkkkkkkKKo",
  ".oKKKKKKKKKKKKKKKKo.",
  "..oooooooooooooooo..",
];
// 완료 깃발(초록 바탕에 흰 체크)
const FLAG = [
  "oooooooo.",
  "oGGGGGwGo",
  "oGGGGwGGo",
  "oGwGwGGGo",
  "oGGwGGGGo",
  "oooooooo.",
  "o........",
  "o........",
  "o........",
  "oo.......",
];
// 빈 정원 표지판
const SIGN = [
  "oooooooooooo",
  "offfffffffFo",
  "ofFFfFFfFFFo",
  "offfffffffFo",
  "oooooooooooo",
  ".....oTo....",
  ".....oTo....",
  "....ooToo...",
];

const ITEMS = [
  ["hills", HILLS], ["sun", SUN], ["cloud", CLOUD], ["cloudS", CLOUD_S], ["tree", TREE], ["bush", BUSH],
  ["fence", FENCE_TILE], ["ground", GROUND], ["bicycle", BICYCLE], ["can", WATERING_CAN], ["pot", POT_PLANT],
  ["mailbox", MAILBOX], ["pond", POND], ["flowerR", flower("r")], ["flowerY", flower("w")], ["flowerK", flower("k")],
  ["flowerV", flower("v")], ["cushion", CUSHION], ["flag", FLAG], ["sign", SIGN],
].map(([name, rows]) => ({ name, rows }));

const packed = packShelves(ITEMS, SHEET_W);
export const PROPS = packed.rects;
export const GARDEN_SHEET_W = packed.width, GARDEN_SHEET_H = packed.height;

export const artProblems = () => ITEMS.flatMap(({ name, rows }) => checkArt(name, rows, SCENE_KEYS));

export function buildGardenSvg() {
  const byColor = new Map();
  for (const { name, rows } of ITEMS) addRuns(byColor, rows, SCENE, PROPS[name].x, PROPS[name].y);
  return sheetSvg(byColor, GARDEN_SHEET_W, GARDEN_SHEET_H, PROP_SCALE,
    "Generated by scripts/build-cat-sheet.mjs from mods/board/garden-sprites.js. Original pixel art for herdr-agent-board (see ASSETS.md). Do not edit by hand.");
}
