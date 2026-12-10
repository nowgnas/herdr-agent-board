// 고양이 정원 화면(board-cards 블록의 기본 보기). 로직은 garden.js(순수), 그림은 cats.svg·garden.svg.
//
// 이 모드는 브라우저가 아니라 Herdr의 네이티브 GPUI에서 돕니다(HTML·CSS·canvas·setTimeout 없음).
// 런타임에서 확인한 것(herdr-app 0.1.18, AGENTS.md "Animate natively", gpui-kit.d.ts, herdr.d.ts)과
// 그에 맞춘 그리기 방식:
// - 그림: image(path)가 앱 홈의 SVG를 원래 색으로 그립니다. 고양이(cats.svg)와 배경·소품(garden.svg)은
//   픽셀 데이터에서 만든 crispEdges SVG 시트이고, 그림 크기 상자에 overflow_hidden + 음수 left/top으로
//   한 칸만 보여 줍니다. 하늘·잔디·흙처럼 넓은 단색 면은 div 배경색, 언덕·울타리·흙길은 타일을 이어 그립니다.
// - 움직임: 프레임마다 다시 그리는 타이머는 쓰지 않습니다(모드를 다시 그리면 창 전체를 다시 그림).
//   · 상태가 바뀐 고양이: 요소 id를 고정하고 left/top을 새 자리로 바꾸면 .transition("left"/"top", WALK_MS)이
//     GPUI 안에서 칸을 가로질러 걸어가게 합니다(쉼터 ↔ 잔디밭).
//   · 걷기 두 프레임: 두 프레임을 겹쳐 두고 opacity를 서로 반대로 .loop — 네이티브로 번갈아 보입니다.
//     위아래 통통은 .loop("top"). 작업 중 고양이는 자리에서 계속 걷고 조금씩 오갑니다(.loop("left")).
//   · 자는 고양이의 "z"는 .loop("top"/"opacity")로 떠오르고, 승인 대기 말풍선은 .loop("opacity")로 숨 쉽니다.
//   · 구름은 .loop("left")로 천천히, 산책 고양이는 땅 줄에서 .loop("left")로 왕복합니다.
//   · 걷기 → 도착 자세 바꾸기만 도착 시각에 한 번 cx.timer.after로 다시 그립니다(상태 변경 1회당 1번).
// - 창 숨김: window()?.visible이 false면 loop/transition 없이 정지 화면을 그립니다. 숨겨진 것을
//   알아채려고 움직임이 켜져 있는 동안만 1초마다 visible을 읽는 타이머(데이터용, 다시 그리지 않음)를
//   두고, false가 되면 한 번 다시 그린 뒤 멈춥니다. 창이 다시 보여 render가 불리면 재개합니다.
//   herdr-app check 중에는 window()가 null이고 checking()이 true라 타이머를 만들지 않습니다.
import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, window, checking, shared, setShared, run, settings } from "herdr";
import { tr } from "./_common/i18n.js";
import {
  createStore, applyAgents, createGarden, syncGarden, resizeGarden, settleGarden, settleDelay, gardenSpaces,
  currentPose, isWalking, progressOf, statusText, needsApproval, hasError, fallbackReason, skyLayout, groundLayout,
  TIERS, SKY_H, GROUND_H, PLOT_HEADER, GARDEN_MAX_CATS, COMPACT_MAX_ROWS, WALK_MS, SETTLE_SLACK_MS,
} from "./garden.js";
import { SPRITE, SHEET_PATH, SHEET_COLS, SHEET_ROWS, FRAME, wanderRow } from "./cat-sprites.js";
import { GARDEN_SHEET_PATH, GARDEN_SHEET_W, GARDEN_SHEET_H, PROPS, PROP_SCALE } from "./garden-sprites.js";

export const VIEW_KEY = "board.cards.view", MOTION_KEY = "board.garden.motion";
export const VISIBILITY_POLL_MS = 1000;
export const cardsView = () => (shared(VIEW_KEY) === "kanban" ? "kanban" : "garden");
export const motionOn = () => shared(MOTION_KEY) !== "off";

// 장면 색(테마와 상관없이 밝은 정원 — 참고한 픽셀 아트처럼 채도 높은 색과 진한 외곽선)
export const SCENE_COLORS = {
  skyTop: "#7cc8f5", sky: "#a9defc", grass: "#6cc24a", ground: "#d3975b",
  plot: "#9edc6c", plotEdge: "#2f6b2c", plotError: "#d9342b",
  chip: "#fff4dd", ink: "#2b2340", muted: "#2f5a2a",
  bubble: "#fff4dd", bubbleInk: "#c2185b", errorChip: "#d9342b",
  barTrack: "#2f6b2c", barWork: "#ffd23f", barDone: "#ffffff", barOther: "#cfe8fb",
};
const C = SCENE_COLORS;
const tierOf = key => TIERS.find(t => t.key === key) ?? TIERS[0];

// 고양이 시트의 (row, col) 프레임 하나를 size×size로. 상자 밖은 잘립니다.
export function sprite(row, col, size = SPRITE * 2) {
  return div().flex_none().size(size).relative().overflow_hidden()
    .child(image(SHEET_PATH).absolute().left(-col * size).top(-row * size).w(SHEET_COLS * size).h(SHEET_ROWS * size));
}
// 배경 시트의 그림 하나(PROPS[name])를 scale배로
export function prop(name, scale = PROP_SCALE) {
  const r = PROPS[name];
  return div().flex_none().w(r.w * scale).h(r.h * scale).relative().overflow_hidden()
    .child(image(GARDEN_SHEET_PATH).absolute().left(-r.x * scale).top(-r.y * scale).w(GARDEN_SHEET_W * scale).h(GARDEN_SHEET_H * scale));
}
// 고양이 이름표: 탭 이름. 한 탭에 터미널(패널)이 여럿이면 고양이마다 패널 이름 또는 "#2"처럼 순번을 붙입니다.
export function catLabels(list, tabLabel) {
  const perTab = new Map();
  for (const a of list) perTab.set(a.tab, [...(perTab.get(a.tab) ?? []), a.address]);
  return a => {
    const base = tabLabel(a.tab), mates = perTab.get(a.tab) ?? [];
    if (mates.length < 2) return base;
    return a.pane_name ? `${base} · ${a.pane_name}` : `${base} #${mates.indexOf(a.address) + 1}`;
  };
}
const propW = name => PROPS[name].w * PROP_SCALE, propH = name => PROPS[name].h * PROP_SCALE;
const at = (el, x, y) => el.absolute().left(x).top(y);

// '고양이 정원 / 칸반' 전환(두 보기의 툴바에 같은 모양으로 들어갑니다)
export function viewToggle() {
  const t = theme(), current = cardsView();
  return h_flex().id("board-view-toggle").flex_none().rounded(4).overflow_hidden().border(1).border_color(t.border)
    .children([["garden", "고양이 정원", "Cat garden"], ["kanban", "칸반", "Kanban"]].map(([key, ko, en]) =>
      div().id(`board-view-${key}`).px(7).py(2).cursor_pointer().text_size(10).font_semibold()
        .bg(current === key ? t.selected : t.surface).text_color(current === key ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_click((_e, cx) => { setShared(VIEW_KEY, key); cx.notify(); })
        .child(tr(ko, en))));
}

export class GardenView {
  constructor() {
    this.store = createStore();
    this.g = createGarden();
    this.spaces = [];
    this.size = null;
    this.snap = false;      // 크기가 막 바뀐 render: 트랜지션 없이 새 자리에 바로
    this.settle = null;     // 걷기 끝 → 도착 자세로 한 번 다시 그리는 타이머
    this.settleAt = 0;
    this.watch = null;      // 창 숨김 감시(데이터용 타이머)
  }

  stop() {
    this.settle?.cancel(); this.settle = null;
    this.watch?.cancel(); this.watch = null;
  }
  // 정원 대신 간단한 목록을 보여 줄 이유(좁은 창·에이전트 너무 많음·자리 모자람) 또는 null.
  // 고양이를 겹쳐 세우거나 잘라 그리지 않습니다 — 한 마리씩 누를 수 있어야 하므로.
  simple() { return fallbackReason(this.size, this.store, this.spaces); }

  // 타이머는 둘뿐이고 둘 다 프레임 애니메이션이 아닙니다.
  schedule(cx, now, animate) {
    const wait = animate ? settleDelay(this.g, now) : null;
    if (wait === null) { this.settle?.cancel(); this.settle = null; }
    else if (!this.settle || this.settleAt !== now + wait) {
      this.settle?.cancel();
      this.settleAt = now + wait;
      this.settle = cx?.timer?.after(wait + SETTLE_SLACK_MS, tcx => { this.settle = null; tcx.notify(); }) ?? null;
    }
    const watching = animate && Boolean(this.size) && !this.simple();
    if (!watching) { this.watch?.cancel(); this.watch = null; }
    else if (!this.watch && cx?.timer) this.watch = cx.timer.every(VISIBILITY_POLL_MS, tcx => {
      if (window()?.visible !== false) return;
      this.watch?.cancel(); this.watch = null;
      tcx.notify(); // 정지 화면으로 한 번 — 다시 보이면 render가 재개합니다
    });
  }

  // list: agents(), spaceList: spaces(), tabLabel: 탭 이름
  render(cx, list, tabLabel, spaceList = []) {
    const now = Date.now(), motion = motionOn();
    const animate = motion && !checking() && window()?.visible !== false;
    this.spaces = gardenSpaces(spaceList, list);
    applyAgents(this.store, list);
    syncGarden(this.g, this.store, { now, animate: animate && !this.snap, spaces: this.spaces });
    if (!animate) settleGarden(this.g);
    this.schedule(cx, now, animate);
    const glide = animate && !this.snap;
    this.snap = false;
    const t = theme();
    return v_flex().id("board-garden").size_full().bg(t.canvas)
      .child(this.toolbar(list.length, this.spaces.length, motion))
      .child(div().id("garden-field").flex_1().min_h(0).relative().overflow_hidden().bg(C.grass)
        .on_size_change((size, cx) => {
          const z = settings().zoom || 1, s = { width: Math.round(size.width / z), height: Math.round(size.height / z) };
          if (this.size && s.width === this.size.width && s.height === this.size.height) return;
          this.size = s;
          resizeGarden(this.g, s.width, s.height, this.store, this.spaces);
          this.snap = true;
          cx.notify();
        })
        .when(Boolean(this.size), el => this.simple()
          ? el.child(this.compact(list, tabLabel))
          : el.children(this.field(list, tabLabel, { now, animate, glide }))));
  }

  toolbar(count, spaceCount, motion) {
    const t = theme();
    return h_flex().id("garden-toolbar").flex_none().h(30).px(14).gap(8).items_center()
      .bg(t.surface).border_b(1).border_color(t.border)
      .child(viewToggle())
      .child(div().text_size(10).text_color(t.muted).child(tr(`스페이스 ${spaceCount}곳 · 고양이(터미널) ${count}마리`,
        `${spaceCount} space${spaceCount === 1 ? "" : "s"} · ${count} cat${count === 1 ? "" : "s"} (terminals)`)))
      .child(div().flex_1().min_w(0).truncate().text_size(9).text_color(t.muted)
        .child(tr("잠 = 대기 · 걷기 = 작업 중 · 깃발 = 완료 · ! = 승인 대기", "asleep = idle · walking = working · flag = done · ! = needs approval")))
      .child(div().id("garden-motion").flex_none().px(6).py(2).rounded(4).cursor_pointer().text_size(10)
        .border(1).border_color(t.border).bg(motion ? t.surface : t.raised).text_color(motion ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).tooltip(tr("고양이 움직임 켜기/끄기", "Turn cat animation on/off"))
        .on_click((_e, cx) => { setShared(MOTION_KEY, motion ? "off" : "on"); cx.notify(); })
        .child(motion ? tr("움직임 켬", "Motion on") : tr("움직임 끔", "Motion off")));
  }

  // ---- 배경: 하늘 · 땅 ----
  sky(width, animate) {
    const out = [], s = skyLayout(width);
    out.push(at(div(), 0, 0).w(width).h(SKY_H).bg(C.sky));
    out.push(at(div(), 0, 0).w(width).h(12).bg(C.skyTop));
    for (let x = 0; x < width; x += propW("hills")) out.push(at(prop("hills"), x, SKY_H - 28));
    out.push(at(prop("sun"), s.sun.x, s.sun.y));
    for (const [i, c] of s.clouds.entries()) {
      const el = at(div().id(`garden-cloud-${i}`), c.x, c.y).child(prop(c.name));
      out.push(animate ? el.loop("left", { from: c.x, to: c.x + c.drift, period: c.period, easing: "ease-in-out" }) : el);
    }
    for (const x of s.trees) out.push(at(prop("tree"), x, SKY_H - propH("tree") - 6));
    for (let x = 0; x < width; x += propW("fence")) out.push(at(prop("fence"), x, SKY_H - propH("fence")));
    for (const x of s.bushes) out.push(at(prop("bush"), x, SKY_H - propH("bush")));
    return out;
  }

  ground(width, height, animate) {
    const out = [], g = groundLayout(width, height, propW);
    out.push(at(div(), 0, g.top).w(width).h(GROUND_H).bg(C.ground));
    for (let x = 0; x < width; x += propW("ground")) out.push(at(prop("ground"), x, g.top));
    for (const p of g.props) out.push(at(prop(p.name), p.x, g.top + GROUND_H - propH(p.name) - 1));
    // 산책 고양이(장식): 땅 줄에서만 왕복하므로 정원 칸의 에이전트 고양이와 겹치지 않습니다. 클릭 안 됨.
    for (const [i, w] of g.paths.entries()) {
      const el = at(div().id(w.id), w.from, w.y);
      out.push(animate
        ? el.loop("left", { from: w.from, to: w.to, period: w.period, easing: "linear" }).child(this.walker(wanderRow(i), 1, w.size, true))
        : el.child(this.walker(wanderRow(i), 1, w.size, false)));
    }
    return out;
  }

  field(list, tabLabel, { now, animate, glide }) {
    const { width, height } = this.size, out = [...this.sky(width, animate), ...this.ground(width, height, animate)];
    if (!this.g.plots.length) out.push(at(div().id("garden-empty"), 0, SKY_H + 20).w(width).flex().justify_center()
      .child(div().px(10).py(4).rounded(4).bg(C.chip).border(1).border_color(C.ink).text_size(10.5).text_color(C.ink)
        .child(tr("스페이스가 없어요 — 스페이스를 만들면 정원 한 칸이 생겨요", "No spaces yet — each space becomes a garden plot"))));
    for (const plot of this.g.plots) out.push(this.plot(plot, glide));
    const byId = new Map(list.map(a => [a.address, a])), label = catLabels(list, tabLabel);
    for (const cat of this.g.cats.values()) out.push(this.agentCat(cat, byId.get(cat.id), label, { now, animate, glide }));
    return out;
  }

  // 스페이스 하나 = 정원 칸 하나: 이름표(스페이스 이름 + 고양이 수), 빈 칸이면 "빈 자리" 표지판
  plot(plot, glide) {
    const n = plot.rest.length + plot.lawn.length, error = [...plot.rest, ...plot.lawn].some(hasError);
    const flowers = plot.w >= 170;
    const el = this.glide(v_flex().id(`garden-plot-${plot.key}`), glide, true).absolute().left(plot.x).top(plot.y).w(plot.w).h(plot.h)
      .rounded(3).bg(C.plot).border(2).border_color(error ? C.plotError : C.plotEdge)
      .child(h_flex().flex_none().h(PLOT_HEADER - 2).w_full().px(4).gap(4).items_center().justify_center()
        .when(flowers, e => e.child(prop("flowerR")).child(prop("flowerY")))
        .child(h_flex().id(`garden-chip-${plot.key}`).min_w(0).max_w(Math.max(40, plot.w - (flowers ? 90 : 16))).h(15).px(5).gap(4)
          .items_center().rounded(3).bg(C.chip).border(1).border_color(C.ink).tooltip(plot.name)
          .child(div().min_w(0).truncate().text_size(9.5).font_semibold().text_color(C.ink).child(plot.name))
          .child(div().flex_none().px(3).rounded(2).bg(C.ink).text_size(8).font_semibold().text_color(C.chip).child(String(n))))
        .when(flowers, e => e.child(prop("flowerK")).child(prop("flowerV"))));
    if (n > 0) return el;
    return el.child(v_flex().flex_1().min_h(0).items_center().justify_center().gap(3).pb(PLOT_HEADER / 2)
      .child(prop("sign"))
      .child(div().text_size(8.5).text_color(C.muted).child(tr("빈 자리 · 고양이 없음", "Empty · no cats here"))));
  }

  // 새 left/top을 GPUI가 네이티브로 이어 줍니다. 걷는 도중 목표가 또 바뀌면 지금 위치에서 새 목표로.
  glide(el, on, size = false) {
    if (!on) return el;
    const policy = { duration: WALK_MS, easing: "ease-in-out" };
    el = el.transition("left", policy).transition("top", policy);
    return size ? el.transition("width", policy).transition("height", policy) : el;
  }

  // 걷는 고양이: 몸통은 그대로, 다리 두 장의 opacity를 서로 반대로 loop → 네이티브로 다리만 번갈아, 위아래로 통통.
  walker(row, facing, size, animate) {
    const [body, l1, l2] = facing < 0 ? [FRAME.bodyL, FRAME.legs1L, FRAME.legs2L] : [FRAME.bodyR, FRAME.legs1R, FRAME.legs2R];
    const step = { period: 420, easing: "ease-in-out" };
    const legs1 = at(sprite(row, l1, size), 0, 0), legs2 = at(sprite(row, l2, size), 0, 0);
    return div().relative().size(size).flex_none().when(animate, e => e.loop("top", { from: 0, to: -2, period: 300 }))
      .child(animate ? legs1.loop("opacity", { from: 1, to: 0, ...step }) : legs1)
      .when(animate, e => e.child(legs2.loop("opacity", { from: 0, to: 1, ...step })))
      .child(at(sprite(row, body, size), 0, 0));
  }

  // 말풍선 줄: 승인 대기 → '! 승인 대기'(한국어는 모든 크기에서 전체 글자), 잠 → 떠오르는 z, 에러 → 에러 표시
  lane(cat, tier, pose, animate) {
    const row = h_flex().h(tier.lane).w_full().flex_none().justify_center().items_center().relative();
    if (needsApproval(cat.entry)) {
      const b = div().id(`garden-bubble-${cat.id}`).flex_none().px(tier.key === "full" ? 4 : 2).rounded(3).bg(C.bubble)
        .border(1).border_color(C.bubbleInk).text_size(tier.bubbleSize).font_semibold().text_color(C.bubbleInk)
        .child(tr("! 승인 대기", tier.key === "full" ? "! Needs approval" : "! Approval")); // 영어 전체 문구는 작은 칸 폭을 넘음
      return row.child(animate ? b.loop("opacity", { from: 0.75, to: 1, period: 1400 }) : b);
    }
    if (hasError(cat.entry)) return row.child(div().id(`garden-error-${cat.id}`).px(3).rounded(3).bg(C.errorChip)
      .text_size(tier.bubbleSize).font_semibold().text_color("#ffffff").child(tr("에러", "Error")));
    if (pose === "sleep") {
      const z = div().absolute().left(Math.round(tier.w / 2 + tier.sprite / 4)).top(0).text_size(9).font_semibold().text_color(C.ink).child("z Z");
      return row.child(animate ? z.loop("top", { from: 2, to: -2, period: 2200 }).loop("opacity", { from: 0.35, to: 1, period: 2200 }) : z);
    }
    return row;
  }

  // 스프라이트 상자: 자세별 프레임 + 방석(잠) / 깃발(완료)
  body(cat, tier, pose, animate, now) {
    const size = tier.sprite, box = div().relative().w(tier.w).h(size).flex_none().flex().justify_center();
    if (pose === "walk") {
      // 작업 중: 자리에서 계속 걷고 조금씩 오갑니다(큰 칸). 자리 이동 중이면 오가지 않고 걷기만.
      const pace = animate && !isWalking(cat, now) && tier.key !== "mini" ? Math.round((tier.w - size) / 3) : 0;
      const w = div().relative().size(size).flex_none().child(this.walker(cat.row, cat.facing, size, animate));
      return box.child(pace ? w.loop("left", { from: -pace / 2, to: pace / 2, period: 2600 }) : w);
    }
    const col = { sleep: FRAME.sleep, happy: FRAME.happy, alert: FRAME.alert }[pose] ?? FRAME.sit;
    const scale = size / SPRITE;
    // 방석은 고양이보다 넓게, 고양이 아래쪽 절반쯤에 깔아 둡니다.
    const cs = scale * 1.4;
    if (pose === "sleep") box.child(at(prop("cushion", cs), (tier.w - PROPS.cushion.w * cs) / 2, size - PROPS.cushion.h * cs * 0.55));
    box.child(sprite(cat.row, col, size).relative());
    if (pose === "happy") box.child(at(div().id(`garden-flag-${cat.id}`), tier.w / 2 + size / 2 - 2, size - PROPS.flag.h * scale * 0.6)
      .child(prop("flag", scale * 0.6)));
    return box;
  }

  progressBar(entry, animate, width = 46) {
    const p = progressOf(entry);
    const track = div().w(width).h(3).flex_none().rounded(2).bg(C.barTrack).overflow_hidden().relative();
    if (p !== null) return track.child(div().h_full().rounded(2).bg(entry.status === "done" ? C.barDone : C.barWork).w(Math.round(width * p / 100)));
    // 진행률을 모르면 채우지 않습니다. 작업 중이면 '진행 중, 얼마인지 모름' 표시만 움직입니다.
    if (entry.status === "working") {
      const bar = div().absolute().top(0).h_full().w(12).rounded(2).bg(C.barWork).left(0);
      return track.child(animate ? bar.loop("left", { from: 0, to: width - 12, period: 1600 }) : bar.left((width - 12) / 2));
    }
    return track;
  }

  // 터미널 하나 = 고양이 한 마리. 칸 크기(cat.tier)에 따라: full은 이름표·상태·막대, compact는 짧은 이름표·막대,
  // mini는 막대만. 어느 크기든 말풍선 줄에 '! 승인 대기' 전체 글자, 툴팁에 이름·상태·스페이스·주소, 칸 전체를 누를 수 있습니다.
  agentCat(cat, agent, label, { now, animate, glide }) {
    const entry = cat.entry, name = agent ? label(agent) : cat.id;
    const [ko, en] = statusText(entry), tier = tierOf(cat.tier), pose = animate ? currentPose(cat, now) : currentPose({ ...cat, walkUntil: 0 }, now);
    const el = this.glide(v_flex().id(`garden-cat-${cat.id}`).absolute().left(cat.x).top(cat.y).w(tier.w).h(tier.h)
      .items_center().cursor_pointer().rounded(4).hover(s => s.bg("#ffffff33")), glide)
      .tooltip(`${name}\n${tr(ko, en)} · ${agent?.space_name ?? ""} · ${cat.id}`)
      .on_click(() => run("agent.focus", { terminal: cat.id }))
      .child(this.lane(cat, tier, pose, animate))
      .child(this.body(cat, tier, pose, animate, now));
    if (tier.key === "full") return el
      .child(div().flex_none().h(13).max_w(tier.w - 2).px(4).rounded(3).bg(C.chip).border(1).border_color(C.ink).text_size(8.5).font_semibold()
        .text_color(C.ink).truncate().child(name))
      .child(div().flex_none().h(9).max_w(tier.w).text_size(7).text_color(C.ink).truncate().child(tr(ko, en)))
      .child(div().flex_none().h(1))
      .child(this.progressBar(entry, animate, 50));
    if (tier.key === "compact") return el
      .child(div().flex_none().h(12).max_w(tier.w - 2).px(2).rounded(3).bg(C.chip).border(1).border_color(C.ink).text_size(7.5).font_semibold()
        .text_color(C.ink).truncate().child(name))
      .child(div().flex_none().h(1))
      .child(this.progressBar(entry, animate, tier.w - 14));
    return el.child(this.progressBar(entry, animate, tier.w - 12));
  }

  fallbackNote(reason) {
    if (reason === "many") return tr(`에이전트가 ${GARDEN_MAX_CATS}마리보다 많아 간단히 보여 줍니다`, `More than ${GARDEN_MAX_CATS} agents: simple list`);
    if (reason === "crowded") return tr("정원 칸에 고양이 자리가 모자라 목록으로 보여 줍니다 — 창을 키우면 정원으로", "Not enough room in the garden: simple list — enlarge to see the garden");
    return tr("창이 좁아 간단히 보여 줍니다", "Narrow window: simple list");
  }

  // 대체 화면(좁은 창·너무 많음·자리 모자람): 움직임 없이 한 줄에 한 마리
  compact(list, tabLabel) {
    const t = theme(), label = catLabels(list, tabLabel);
    if (!list.length) return div().p(12).text_size(10.5).text_color(t.muted)
      .child(tr("에이전트가 없어요", "No agents yet"));
    return v_flex().id("garden-compact").absolute().inset_0().bg(t.canvas).overflow_y_scrollbar().px(10).py(6).gap(4)
      .child(div().text_size(8.5).text_color(t.muted).child(this.fallbackNote(this.simple())))
      .children(list.slice(0, COMPACT_MAX_ROWS).map(a => {
        const cat = this.g.cats.get(a.address), entry = this.store.entries.get(a.address) ?? { id: a.address, status: a.status, phase: null, space: a.space };
        const [ko, en] = statusText(entry);
        const col = { idle: FRAME.sleep, done: FRAME.happy, blocked: FRAME.alert }[entry.status] ?? FRAME.sit;
        return h_flex().id(`garden-row-${a.address}`).flex_none().h(38).px(4).gap(8).items_center().rounded(5)
          .bg(t.surface).border(1).border_color(t.border).cursor_pointer().hover(s => s.bg(t.hover))
          .on_click(() => run("agent.focus", { terminal: a.address }))
          .child(sprite(cat?.row ?? 0, col, 30))
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(div().truncate().text_size(10.5).font_semibold().text_color(t.foreground).child(label(a)))
            .child(div().truncate().text_size(8.5).text_color(t.muted).child(`${a.space_name ?? ""} · ${tr(ko, en)}`)))
          .when(needsApproval(entry), el => el.child(div().flex_none().px(4).py(1).rounded(4).bg(C.bubble).border(1).border_color(C.bubbleInk)
            .text_size(8.5).font_semibold().text_color(C.bubbleInk).child(tr("! 승인 대기", "! Needs approval"))))
          .child(this.progressBar(entry, false, 40));
      }))
      .when(list.length > COMPACT_MAX_ROWS, el => el.child(div().id("garden-compact-more").text_size(9).text_color(t.muted)
        .child(tr(`외 ${list.length - COMPACT_MAX_ROWS}마리 — 칸반에서 모두 보기`, `${list.length - COMPACT_MAX_ROWS} more — see Kanban for all`))));
  }
}
