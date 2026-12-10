// 픽셀 그림 → SVG 스프라이트시트 생성기(순수 함수). cat-sprites.js와 garden-sprites.js가 함께 씁니다.
//
// 그림은 "문자 한 개 = 픽셀 한 개"인 문자열 줄로 적고, 문자마다 팔레트 색을 붙입니다('.'은 투명).
// 같은 색이 가로로 이어지면 한 조각으로 합치고 색마다 <path> 하나로 모아 파일을 작게 유지합니다.
// shape-rendering="crispEdges"라 Herdr의 image()가 어떤 크기로 그려도 픽셀 경계가 번지지 않습니다.

// rows를 (ox, oy)에 찍어 색 → 경로 조각 목록(byColor)에 더합니다.
export function addRuns(byColor, rows, palette, ox = 0, oy = 0) {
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

export const mirror = rows => rows.map(r => [...r].reverse().join(""));

// 크기가 제각각인 그림들을 폭 width인 시트에 줄 단위로 차곡차곡 놓습니다(입력 순서 그대로라 결과가 항상 같음).
// 돌려주는 값: { rects: {name: {x, y, w, h}}, width, height }
export function packShelves(items, width) {
  const rects = {};
  let x = 0, y = 0, shelf = 0;
  for (const { name, rows } of items) {
    const w = rows[0].length, h = rows.length;
    if (x + w > width) { x = 0; y += shelf + 1; shelf = 0; }
    rects[name] = { x, y, w, h };
    x += w + 1; shelf = Math.max(shelf, h);
  }
  return { rects, width, height: y + shelf };
}

export function sheetSvg(byColor, w, h, scale, comment) {
  const paths = [...byColor].map(([color, d]) => `<path fill="${color}" d="${d.join("")}"/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<!-- ${comment} -->\n`
    + `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">\n`
    + paths.join("\n") + `\n</svg>\n`;
}

// 그림 데이터 검사용: 모든 줄 길이가 같은지, 팔레트에 없는 문자가 없는지.
export function checkArt(name, rows, keys) {
  const w = rows[0]?.length ?? 0, bad = [];
  rows.forEach((r, i) => {
    if (r.length !== w) bad.push(`${name}: ${i}번째 줄 길이 ${r.length} ≠ ${w}`);
    for (const ch of r) if (ch !== "." && !keys.includes(ch)) bad.push(`${name}: ${i}번째 줄의 '${ch}'는 팔레트에 없음`);
  });
  return bad;
}
