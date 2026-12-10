// 고양이 정원 화면(board-cards 블록의 기본 보기). 로직은 garden.js(순수), 그림은 cats.svg.
//
// 이 모드는 브라우저가 아니라 Herdr의 네이티브 GPUI에서 돕니다(HTML·CSS·canvas·setTimeout 없음).
// 런타임에서 확인한 것(herdr-app 0.1.18, ~/.config/herdr-app/AGENTS.md "Animate natively",
// gpui-kit.d.ts, herdr.d.ts)과 그에 맞춘 그리기 방식:
// - 그림: image(path)가 앱 홈의 SVG/PNG를 원래 색으로 그립니다(d.ts에 PNG·JPEG도 지원한다고 적혀
//   있고, 실제 Herdr 창에서도 PNG가 그려지는 것을 확인했습니다 — NOTES-garden.md). 그래도 원본을
//   벡터로 두는 편이 확대해도 경계가 또렷해 SVG를 씁니다: cats.svg는 픽셀 하나를 사각형 하나로 찍은
//   crispEdges 시트이고, 프레임 크기 상자에 overflow_hidden + 음수 left/top으로 한 칸만 보여 줍니다.
// - 움직임: 프레임마다 다시 그리는 타이머는 쓰지 않습니다(모드를 다시 그리면 창 전체를 다시 그림).
//   · 에이전트 고양이: 요소 id를 고정하고 left/top을 새 목표로 바꾸면 .transition("left"/"top",
//     WALK_MS)이 GPUI 안에서 걸어가게 합니다. 걷는 동안 스프라이트는 .loop("top")으로 통통 튑니다.
//   · 걷기 → 앉기 자세 바꾸기만 도착 시각에 한 번 cx.timer.after로 다시 그립니다(상태 변경 1회당 1번).
//   · 배경 고양이: .loop("left")로 잔디밭을 네이티브 왕복합니다.
//   · 승인 대기 말풍선은 .loop("opacity"), 진행률을 모르는 작업 중 막대는 .loop("left")로 숨 쉽니다.
// - 창 숨김: window()?.visible이 false면 loop/transition 없이 정지 화면을 그립니다. 숨겨진 것을
//   알아채려고 움직임이 켜져 있는 동안만 1초마다 visible을 읽는 타이머(데이터용, 다시 그리지 않음)를
//   두고, false가 되면 한 번 다시 그린 뒤 멈춥니다. 창이 다시 보여 render가 불리면 재개합니다.
//   herdr-app check 중에는 window()가 null이고 checking()이 true라 타이머를 만들지 않습니다.
import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, window, checking, shared, setShared, run, settings } from "herdr";
import { tr } from "./_common/i18n.js";
import {
  ZONES, createStore, applyAgents, createGarden, syncGarden, resizeGarden, settleGarden, settleDelay, wanderPaths,
  frameOf, isWalking, progressOf, statusText, needsApproval, zoneFor, fallbackReason,
  CAT_W, CAT_H, HEADER, GARDEN_MAX_CATS, COMPACT_MAX_ROWS, WALK_MS, SETTLE_SLACK_MS,
} from "./garden.js";
import { CELL, SHEET_PATH, SHEET_COLS, SHEET_ROWS, DECOR_ROW, FRAME } from "./cat-sprites.js";

export const VIEW_KEY = "board.cards.view", MOTION_KEY = "board.garden.motion";
export const VISIBILITY_POLL_MS = 1000;
export const cardsView = () => (shared(VIEW_KEY) === "kanban" ? "kanban" : "garden");
export const motionOn = () => shared(MOTION_KEY) !== "off";

const zoneColor = key => {
  const t = theme();
  return { idle: t.idle, done: t.done, error: t.ansi1, unassigned: t.muted }[key] ?? t.working;
};

// 시트의 (row, col) 칸 하나. 상자 밖은 잘립니다.
export function sprite(row, col, size = CELL) {
  return div().flex_none().size(size).relative().overflow_hidden()
    .child(image(SHEET_PATH).absolute().left(-col * size).top(-row * size).w(SHEET_COLS * size).h(SHEET_ROWS * size));
}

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
    this.size = null;
    this.snap = false;      // 크기가 막 바뀐 render: 트랜지션 없이 새 자리에 바로
    this.settle = null;     // 걷기 끝 → 앉기 자세로 한 번 다시 그리는 타이머
    this.settleAt = 0;
    this.watch = null;      // 창 숨김 감시(데이터용 타이머)
  }

  stop() {
    this.settle?.cancel(); this.settle = null;
    this.watch?.cancel(); this.watch = null;
  }
  // 정원 대신 간단한 목록을 보여 줄 이유(좁은 창·에이전트 너무 많음·구역 자리 모자람) 또는 null.
  // 고양이를 겹쳐 세우거나 잘라 그리지 않습니다 — 한 마리씩 누를 수 있어야 하므로.
  simple() { return fallbackReason(this.size, this.store); }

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

  render(cx, list, tabLabel) {
    const now = Date.now(), motion = motionOn();
    const animate = motion && !checking() && window()?.visible !== false;
    applyAgents(this.store, list);
    syncGarden(this.g, this.store, { now, animate: animate && !this.snap });
    if (!animate) settleGarden(this.g);
    this.schedule(cx, now, animate);
    const glide = animate && !this.snap;
    this.snap = false;
    const t = theme();
    return v_flex().id("board-garden").size_full().bg(t.canvas)
      .child(this.toolbar(list.length, motion))
      .child(div().id("garden-field").flex_1().min_h(0).relative().overflow_hidden()
        .on_size_change((size, cx) => {
          const z = settings().zoom || 1, s = { width: Math.round(size.width / z), height: Math.round(size.height / z) };
          if (this.size && s.width === this.size.width && s.height === this.size.height) return;
          this.size = s;
          resizeGarden(this.g, s.width, s.height, this.store);
          this.snap = true;
          cx.notify();
        })
        .when(Boolean(this.size), el => this.simple()
          ? el.child(this.compact(list, tabLabel))
          : el.children(this.field(list, tabLabel, { now, animate, glide }))));
  }

  toolbar(count, motion) {
    const t = theme();
    return h_flex().id("garden-toolbar").flex_none().h(30).px(14).gap(8).items_center()
      .bg(t.surface).border_b(1).border_color(t.border)
      .child(viewToggle())
      .child(div().text_size(10).text_color(t.muted).child(tr(`에이전트 ${count}마리`, `${count} agent${count === 1 ? "" : "s"}`)))
      .child(div().flex_1())
      .child(div().id("garden-motion").px(6).py(2).rounded(4).cursor_pointer().text_size(10)
        .border(1).border_color(t.border).bg(motion ? t.surface : t.raised).text_color(motion ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).tooltip(tr("고양이 움직임 켜기/끄기", "Turn cat animation on/off"))
        .on_click((_e, cx) => { setShared(MOTION_KEY, motion ? "off" : "on"); cx.notify(); })
        .child(motion ? tr("움직임 켬", "Motion on") : tr("움직임 끔", "Motion off")));
  }

  field(list, tabLabel, { now, animate, glide }) {
    const t = theme(), g = this.g, rects = g.rects, out = [];
    const counts = new Map();
    for (const cat of g.cats.values()) counts.set(cat.zone, (counts.get(cat.zone) ?? 0) + 1);
    ZONES.forEach((zone, i) => {
      const r = rects[zone.key], n = counts.get(zone.key) ?? 0, color = zoneColor(zone.key);
      // 붐비는 구역을 넓힐 때 구역도 고양이와 같은 네이티브 트랜지션으로 늘어납니다.
      out.push(this.glide(div().id(`garden-zone-${zone.key}`).absolute().left(r.x).top(r.y).w(r.w).h(r.h), glide, true).rounded(6)
        .bg(t.surface).border(1).border_color(zone.key === "error" && n ? color : t.border)
        .child(h_flex().h(HEADER).px(6).gap(4).items_center()
          .child(div().size(6).rounded(6).bg(color).flex_none())
          .child(div().min_w(0).truncate().text_size(10).font_semibold().text_color(t.foreground).child(tr(zone.ko, zone.en)))
          .when(n > 0, el => el.child(div().px(4).rounded(3).bg(t.raised).text_size(8.5).text_color(color).child(String(n)))))
        .when(zone.key === "error" && n === 0, el => el.child(div().px(8).text_size(8.5).text_color(t.muted)
          .child(tr("에러 신호가 오면 여기로 옵니다", "Real error signals land here"))))
        .when(zone.key === "unassigned" && list.length === 0, el => el.child(div().px(8).text_size(10).text_color(t.muted)
          .child(tr("에이전트가 없어요 — 정원 고양이들만 쉬는 중", "No agents yet — only the garden cats are lounging")))));
      if (r.w >= CELL * 2.5 && r.h >= HEADER + CELL + 4)
        out.push(this.glide(div().id(`garden-decor-${zone.key}`).absolute().left(r.x + r.w - CELL - 3).top(r.y + r.h - CELL - 2), glide)
          .opacity(0.85).child(sprite(DECOR_ROW, i % 4)));
    });
    // 배경 고양이(장식): 클릭할 수 없고 에이전트 고양이 아래에 그립니다.
    for (const w of wanderPaths(rects, [...g.cats.values()].filter(c => c.zone === "unassigned"))) {
      const el = div().id(w.id).absolute().top(w.y).left(w.from).opacity(0.8);
      out.push(animate
        ? el.loop("left", { from: w.from, to: w.to, period: w.period, easing: "linear" }).child(this.bob(sprite(w.row, FRAME.walk1R)))
        : el.child(sprite(w.row, FRAME.sitR)));
    }
    const byId = new Map(list.map(a => [a.address, a]));
    const cats = [...g.cats.values()];
    for (const cat of cats) out.push(this.agentCat(cat, byId.get(cat.id), tabLabel, { now, animate, glide }));
    // 말풍선은 다른 고양이에 가리지 않게 맨 위 층에 — 고양이와 같은 트랜지션으로 따라갑니다.
    // 작은 칸(붐비는 구역)에서는 말풍선 대신 고양이 오른쪽 위의 '!' 표시 — 이웃 고양이를 가리지 않게.
    for (const cat of cats) if (needsApproval(cat.entry)) {
      const small = cat.tier !== "full";
      out.push(this.glide(div().id(`garden-bubble-${cat.id}`).absolute()
        .left(small ? cat.x + cat.w - 11 : cat.x + CAT_W / 2 - 4).top(small ? cat.y - 2 : cat.y - 12), glide)
        .child(small ? this.badge(animate) : this.bubble(animate)));
    }
    return out;
  }

  // 새 left/top을 GPUI가 네이티브로 이어 줍니다. 걷는 도중 목표가 또 바뀌면 지금 위치에서 새 목표로.
  glide(el, on, width = false) {
    if (!on) return el;
    const policy = { duration: WALK_MS, easing: "ease-in-out" };
    el = el.transition("left", policy).transition("top", policy);
    return width ? el.transition("width", policy) : el;
  }
  // 걷는 동안 스프라이트를 위아래로 2px 통통(네이티브 loop)
  bob(el) { return el.loop("top", { from: 0, to: -2, period: 260 }); }

  bubble(animate) {
    const t = theme();
    const el = div().px(4).py(1).rounded(4).bg(t.surface).border(1).border_color(t.blocked)
      .text_size(8.5).font_semibold().text_color(t.blocked).child(tr("! 승인 대기", "! Needs approval"));
    return animate ? el.loop("opacity", { from: 0.55, to: 1, period: 1400 }) : el;
  }

  // 작은 칸용 승인 대기 표시(이름·상태 전체는 고양이 툴팁)
  badge(animate) {
    const t = theme();
    const el = div().size(11).rounded(6).bg(t.blocked).flex().items_center().justify_center()
      .text_size(8).font_semibold().text_color(t.canvas).child("!");
    return animate ? el.loop("opacity", { from: 0.55, to: 1, period: 1400 }) : el;
  }

  progressBar(entry, animate, width = 46) {
    const t = theme(), p = progressOf(entry), color = zoneColor(zoneFor(entry));
    const track = div().w(width).h(3).flex_none().rounded(2).bg(t.raised).overflow_hidden().relative();
    if (p !== null) return track.child(div().h_full().rounded(2).bg(color).w(Math.round(width * p / 100)));
    // 진행률을 모르면 채우지 않습니다. 작업 중이면 '진행 중, 얼마인지 모름' 표시만 움직입니다.
    if (entry.status === "working") {
      const bar = div().absolute().top(0).h_full().w(12).rounded(2).bg(color).left(0);
      return track.child(animate ? bar.loop("left", { from: 0, to: width - 12, period: 1600 }) : bar.left((width - 12) / 2));
    }
    return track;
  }

  // 칸 크기(cat.tier)에 따라: full은 이름표·상태·막대, compact는 짧은 이름표·막대, mini는 막대만.
  // 어느 크기든 툴팁에 이름·상태·스페이스·주소가 다 있고 칸 전체를 누를 수 있습니다.
  agentCat(cat, agent, tabLabel, { now, animate, glide }) {
    const t = theme(), entry = cat.entry, name = agent ? tabLabel(agent.tab) : cat.id;
    const [ko, en] = statusText(entry);
    const walking = animate && isWalking(cat, now);
    const body = sprite(cat.row, frameOf(cat, now));
    const w = cat.w ?? CAT_W, h = cat.h ?? CAT_H, tier = cat.tier ?? "full";
    const el = this.glide(v_flex().id(`garden-cat-${cat.id}`).absolute().left(cat.x).top(cat.y).w(w).h(h)
      .items_center().gap(tier === "mini" ? 0 : 1).cursor_pointer().rounded(5).hover(s => s.bg(t.hover)), glide)
      .tooltip(`${name}\n${tr(ko, en)} · ${agent?.space_name ?? ""} · ${cat.id}`)
      .on_click(() => run("agent.focus", { terminal: cat.id }))
      .child(walking ? this.bob(body) : body);
    if (tier === "full") return el
      .child(div().max_w(w).px(4).rounded(3).bg(t.raised).text_size(9).font_semibold().text_color(t.foreground).truncate().child(name))
      .child(div().max_w(w).text_size(8).text_color(t.muted).truncate().child(tr(ko, en)))
      .child(this.progressBar(entry, animate));
    if (tier === "compact") return el
      .child(div().max_w(w).px(2).rounded(3).bg(t.raised).text_size(8).font_semibold().text_color(t.foreground).truncate().child(name))
      .child(this.progressBar(entry, animate, w - 10));
    return el.child(this.progressBar(entry, animate, w - 8));
  }

  fallbackNote(reason) {
    if (reason === "many") return tr(`에이전트가 ${GARDEN_MAX_CATS}마리보다 많아 간단히 보여 줍니다`, `More than ${GARDEN_MAX_CATS} agents: simple list`);
    if (reason === "crowded") return tr("한 구역에 고양이 자리가 모자라 목록으로 보여 줍니다 — 창을 키우면 정원으로", "Not enough room in a zone: simple list — enlarge to see the garden");
    return tr("창이 좁아 간단히 보여 줍니다", "Narrow window: simple list");
  }

  // 대체 화면(좁은 창·너무 많음·구역 자리 모자람): 움직임 없이 한 줄에 한 마리
  compact(list, tabLabel) {
    const t = theme();
    if (!list.length) return div().p(12).text_size(10.5).text_color(t.muted)
      .child(tr("에이전트가 없어요", "No agents yet"));
    return v_flex().id("garden-compact").absolute().inset_0().overflow_y_scrollbar().px(10).py(6).gap(4)
      .child(div().text_size(8.5).text_color(t.muted).child(this.fallbackNote(this.simple())))
      .children(list.slice(0, COMPACT_MAX_ROWS).map(a => {
        const cat = this.g.cats.get(a.address), entry = cat?.entry ?? { id: a.address, status: a.status, phase: null };
        const zone = ZONES.find(z => z.key === zoneFor(entry)), [ko, en] = statusText(entry);
        const col = entry.status === "idle" ? FRAME.sleepR : FRAME.sitR;
        return h_flex().id(`garden-row-${a.address}`).flex_none().h(38).px(4).gap(8).items_center().rounded(5)
          .bg(t.surface).border(1).border_color(t.border).cursor_pointer().hover(s => s.bg(t.hover))
          .on_click(() => run("agent.focus", { terminal: a.address }))
          .child(sprite(cat?.row ?? 0, col))
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(div().truncate().text_size(10.5).font_semibold().text_color(t.foreground).child(tabLabel(a.tab)))
            .child(div().truncate().text_size(8.5).text_color(t.muted).child(`${tr(zone.ko, zone.en)} · ${tr(ko, en)}`)))
          .when(needsApproval(entry), el => el.child(this.bubble(false)))
          .child(this.progressBar(entry, false, 40));
      }))
      .when(list.length > COMPACT_MAX_ROWS, el => el.child(div().id("garden-compact-more").text_size(9).text_color(t.muted)
        .child(tr(`외 ${list.length - COMPACT_MAX_ROWS}마리 — 칸반에서 모두 보기`, `${list.length - COMPACT_MAX_ROWS} more — see Kanban for all`))));
  }
}
