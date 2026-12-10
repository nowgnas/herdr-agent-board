// mods/board/cat-sprites.js·garden-sprites.js의 픽셀 데이터로 고양이 정원 그림 시트를 다시 만듭니다.
//   mods/board/cats.svg   — 고양이(털색 10가지 × 프레임 10장: 앉기·기쁨·놀람·잠·걷기 몸통과 다리 두 장 × 좌우)
//   mods/board/garden.svg — 배경·소품(해·구름·언덕·나무·울타리·흙길·자전거·우체통·연못·물뿌리개·화분·꽃·방석·깃발·표지판)
// 사용법: node scripts/build-cat-sheet.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSheetSvg } from "../mods/board/cat-sprites.js";
import { buildGardenSvg } from "../mods/board/garden-sprites.js";

export const SHEET_FILE = fileURLToPath(new URL("../mods/board/cats.svg", import.meta.url));
export const GARDEN_FILE = fileURLToPath(new URL("../mods/board/garden.svg", import.meta.url));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(SHEET_FILE, buildSheetSvg());
  writeFileSync(GARDEN_FILE, buildGardenSvg());
  console.log(`wrote ${SHEET_FILE}\nwrote ${GARDEN_FILE}`);
}
