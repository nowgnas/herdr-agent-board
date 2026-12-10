// mods/board/cat-sprites.js의 픽셀 데이터로 mods/board/cats.svg 스프라이트시트를 다시 만듭니다.
// 사용법: node scripts/build-cat-sheet.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildSheetSvg } from "../mods/board/cat-sprites.js";

export const SHEET_FILE = fileURLToPath(new URL("../mods/board/cats.svg", import.meta.url));

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(SHEET_FILE, buildSheetSvg());
  console.log(`wrote ${SHEET_FILE}`);
}
