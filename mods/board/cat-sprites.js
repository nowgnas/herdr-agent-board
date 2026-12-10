// 고양이 정원 스프라이트시트 — 픽셀 데이터가 원본이고, cats.svg는 여기서 만든 결과물입니다.
// 모든 그림은 이 저장소에서 직접 그렸습니다(외부 에셋 없음, ASSETS.md 참고).
//
// Herdr 모드 런타임(gpui-kit)에는 <canvas>도 drawImage도 없습니다. 대신 앱 홈의 SVG/PNG를
// 원래 색으로 그리는 image(path)가 있으므로, 픽셀 하나를 <rect> 하나로 찍은 SVG 시트를
// shape-rendering="crispEdges"로 만들어 확대해도 경계가 흐려지지 않게 합니다
// (CSS image-rendering: pixelated에 해당하는 효과를 벡터로 얻는 방식).
// 화면에서는 프레임 크기 상자에 overflow_hidden을 걸고 시트를 음수 오프셋으로 밀어
// 한 칸만 보이게 합니다(전통적인 스프라이트시트 클리핑).
//
// 시트를 고친 뒤에는 `node scripts/build-cat-sheet.mjs`로 cats.svg를 다시 만드세요.
// tests/garden.test.mjs가 커밋된 cats.svg와 생성 결과가 같은지 검사합니다.

export const SPRITE = 16;     // 한 프레임의 원본 픽셀 크기
export const SCALE = 2;       // 화면 표시 배율(16px → 32px)
export const CELL = SPRITE * SCALE;
export const SHEET_PATH = "mods/board/cats.svg";

// 열(프레임) 순서. 왼쪽을 보는 프레임은 오른쪽 프레임을 좌우 반전해 만듭니다
// (GPUI image에는 좌우 반전 변환이 없어 시트에 미리 넣어 둡니다).
export const FRAME = { sitR: 0, walk1R: 1, walk2R: 2, sitL: 3, walk1L: 4, walk2L: 5, sleepR: 6, sleepL: 7 };
export const DECOR = { tuft: 0, flower: 1, flowerB: 2, stone: 3 };

// 팔레트 문자: . 투명, o 외곽선, b 털, s 털 그늘, w 흰 털, e 눈, p 코/귀 안쪽
const SIT = [
  "................",
  "..........o...o.",
  ".........opo.opo",
  "........obbbbbbo",
  "........obbebebo",
  "........obbwpwbo",
  "...o....oobbbbo.",
  "..obo..obbbbbo..",
  "..obo.obbbbbbo..",
  "..obo.obbbwwbo..",
  "...obobbbbwwbo..",
  "....obbbbbwwbo..",
  "....obbsbbwwbo..",
  "....obbsbbwbbo..",
  "....osbbobbobo..",
  "....oooooooooo..",
];
const WALK_BODY = [
  "................",
  "................",
  "..........o...o.",
  ".........opo.opo",
  ".........obbbbbo",
  "o.......obbebebo",
  "ob......obbwpwbo",
  "obo....obbbbbbo.",
  ".obooooobbbbbo..",
  "..obbbbbbbbbbo..",
  "..obbsbbbbwwbo..",
  "..obbsbbbbwwbo..",
  "..obbbbbbbbbbo..",
];
const WALK1 = [...WALK_BODY,
  "..ob.ob..ob.ob..",
  ".ob...ob.ob...ob",
  ".oo...oo.oo...oo",
];
const WALK2 = [...WALK_BODY,
  "...obob...obob..",
  "...obob...obob..",
  "...oooo...oooo..",
];
const SLEEP = [
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "..........o..o..",
  ".....oooooopoopo",
  "....obbbbbbbbbbo",
  "...obbbbbbbbbbbo",
  "...obbbbbbbobobo",
  "..obbsbbbbbbbpbo",
  "..obbsbbbbbwwwbo",
  "..osssbbbbbbbbo.",
  "...oooooooooooo.",
];
// 장식(마지막 줄): g 풀, G 진한 풀, f 꽃잎, y 꽃술, r 돌, R 돌 그늘
const TUFT = [
  "................", "................", "................", "................",
  "................", "................", "................", "................",
  "................", "................", "......G...G.....", "...G..Gg.gG..G..",
  "...gG.gGgGg.Gg..", "....gGgGgGgGg...", ".....gggggggg...", "................",
];
const FLOWER = [
  "................", "................", "................", "................",
  "................", "................", ".......f........", "......fyf.......",
  ".......f........", ".......G...f....", ".....G.G..fyf...", "......gG...G....",
  ".......G..GG....", "......gGgGg.....", ".....gggggg.....", "................",
];
const STONE = [
  "................", "................", "................", "................",
  "................", "................", "................", "................",
  "................", "................", "................", "......rrrr......",
  "....rrrrrrrr....", "...rrrrrrRRRr...", "...RRRRRRRRRR...", "................",
];

// 에이전트용 털색 6가지 + 배경 고양이용 3가지(배경 고양이는 에이전트와 헷갈리지 않게 따로 둠)
export const AGENT_COATS = [
  { name: "orange", b: "#e8a25a", s: "#c47a36", w: "#fbf3e4", o: "#3a2418", e: "#1d1f27", p: "#f08aa0" },
  { name: "gray", b: "#a7afb8", s: "#78818c", w: "#f4f4f2", o: "#2a2e35", e: "#1d1f27", p: "#f08aa0" },
  { name: "black", b: "#3b3b46", s: "#2a2a33", w: "#6b6b78", o: "#111116", e: "#f3d34a", p: "#e07a90" },
  { name: "cream", b: "#f1dcb4", s: "#d4b384", w: "#fffaf0", o: "#4a3826", e: "#1d1f27", p: "#f08aa0" },
  { name: "blue", b: "#8597bb", s: "#5f6f94", w: "#eef1f7", o: "#1f2535", e: "#1d1f27", p: "#f08aa0" },
  { name: "ginger-white", b: "#d9773e", s: "#a9542a", w: "#ffffff", o: "#3a1f12", e: "#2a6e3f", p: "#f08aa0" },
];
export const WANDER_COATS = [
  { name: "brown", b: "#9c7352", s: "#73523a", w: "#e9dcc9", o: "#2d2017", e: "#1d1f27", p: "#e08a98" },
  { name: "siamese", b: "#eadfcb", s: "#7d6450", w: "#fffaf2", o: "#3d2e22", e: "#3a72c4", p: "#e08a98" },
  { name: "snow", b: "#f3f1ec", s: "#cfcac0", w: "#ffffff", o: "#4a4a52", e: "#2c8a5a", p: "#f08aa0" },
];
const COATS = [...AGENT_COATS, ...WANDER_COATS];
const DECOR_PALETTES = [
  { g: "#6fae5c", G: "#3f7d3a" },
  { g: "#6fae5c", G: "#3f7d3a", f: "#f2f2f2", y: "#f2c83c" },
  { g: "#6fae5c", G: "#3f7d3a", f: "#f29ab0", y: "#f2c83c" },
  { r: "#a7a39b", R: "#7a766f" },
];

export const SHEET_COLS = 8;
export const DECOR_ROW = COATS.length;
export const SHEET_ROWS = COATS.length + 1;
export const wanderRow = i => AGENT_COATS.length + (i % WANDER_COATS.length);

const mirror = rows => rows.map(r => [...r].reverse().join(""));
const FRAME_ART = [SIT, WALK1, WALK2, mirror(SIT), mirror(WALK1), mirror(WALK2), SLEEP, mirror(SLEEP)];
const DECOR_ART = [TUFT, FLOWER, FLOWER, STONE];

// 그림 데이터가 16x16인지(잘못 그린 줄이 없는지) 검사용으로 내보냅니다.
export const ALL_ART = [...FRAME_ART, ...DECOR_ART];

// 같은 색이 가로로 이어지면 한 칸으로 합치고, 색마다 <path> 하나에 모아 파일 크기를 줄입니다.
function runs(rows, palette, ox, oy, byColor) {
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x], color = palette[ch];
      if (!color) { x++; continue; }
      let end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      if (!byColor.has(color)) byColor.set(color, []);
      byColor.get(color).push(`M${ox + x} ${oy + y}h${end - x}v1h-${end - x}z`);
      x = end;
    }
  });
}

export function buildSheetSvg() {
  const w = SHEET_COLS * SPRITE, h = SHEET_ROWS * SPRITE, byColor = new Map();
  COATS.forEach((coat, row) => FRAME_ART.forEach((art, col) => runs(art, coat, col * SPRITE, row * SPRITE, byColor)));
  DECOR_ART.forEach((art, col) => runs(art, DECOR_PALETTES[col], col * SPRITE, DECOR_ROW * SPRITE, byColor));
  const paths = [...byColor].map(([color, d]) => `<path fill="${color}" d="${d.join("")}"/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<!-- Generated by scripts/build-cat-sheet.mjs from mods/board/cat-sprites.js. Original pixel art for herdr-agent-board (see ASSETS.md). Do not edit by hand. -->\n`
    + `<svg xmlns="http://www.w3.org/2000/svg" width="${w * SCALE}" height="${h * SCALE}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">\n`
    + paths.join("\n") + `\n</svg>\n`;
}
