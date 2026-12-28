// The one moving scene behind every page. It is plain JavaScript, outside React:
// nothing a page does can restart or redraw it. One clock drives it at 30 frames a
// second, only the page being shown is drawn, and with nothing to show it stops.
import { needsCanvasForAlpha } from "../lib/browser";
import { makeVideoLookFigure, makePrayingVideoLook } from "./figuresChrome";
import { makeWireFigure, makeWirePraying, makeWireWorkout } from "./figuresSafari";
import { pageArrived } from "../pages";
import { makePlatform, reflect } from "./platform";
import { makeRule } from "./rule";
import { uiLayout } from "../lib/ui";
import { crossShift, project, square, stageSize } from "./layout";
import { preloadModels } from "./three-kit";
import { makeShia } from "./shia";

const FRAME_MS = 1000 / 30;
const FADE_MS = 500;

const MAKERS = needsCanvasForAlpha
  ? {
      boards: (h) => makeWireFigure(h, "/Talking_On_A_Cell_Phone.glb"),
      meet: (h) => makeWireFigure(h, "/Talking.glb"),
      topcharts: (h) => makeWireFigure(h, "/Warming_Up.glb"),
      audio: makeWirePraying,
      workout: makeWireWorkout,
      rule: makeRule,
    }
  : {
      boards: (h) => makeVideoLookFigure(h, "boards"),
      meet: (h) => makeVideoLookFigure(h, "meet"),
      topcharts: (h) => makeVideoLookFigure(h, "topcharts"),
      audio: makePrayingVideoLook,
      workout: (h) => makeVideoLookFigure(h, "workout"),
      rule: makeRule,
    };

// Full-height pages; the rest stop 70px short on computers, above the player
const FULL_HEIGHT = { rule: true, workout: true };
// The point that is centred on a wide window: the figure, or on the Bible page him and the cross
const stageMiddle = (name) => (name === "audio" ? 25 + crossShift() * 0.5 : 110);

export function createScene(root) {
  const actors = {};
  let shia = null; // the easter egg (lib/egg.js), standing in for the current figure
  let isMobile = false, current = null, raf = 0, last = 0, width = window.innerWidth;

  const actor = (name) => {
    if (actors[name]) return actors[name];
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;top:0;left:0;transform-origin:0 0;pointer-events:none;z-index:-1;display:none;opacity:0;transition:opacity 0.5s ease";
    el.className = needsCanvasForAlpha ? "actor live" : "actor";
    root.appendChild(el);
    // (left on, the class would play the split again whenever he comes back)
    el.addEventListener("animationend", (e) => { if (e.target === el) el.classList.remove("split"); });
    const a = (actors[name] = { el, name, showing: false, goneAt: 0, timer: 0, seen: null });
    a.impl = MAKERS[name]({ el, isMobile: () => isMobile, fullH: !!FULL_HEIGHT[name], name,
      scale: () => uiLayout().k,
      seen: () => a.seen,
      reflect: (canvas, box) => reflect(canvas, box, stageSize(isMobile, !!FULL_HEIGHT[name]), isMobile) });
    a.platform = makePlatform(el, name);
    size(a);
    return a;
  };

  const size = (a) => {
    const u = uiLayout(), s = stageSize(isMobile, !!FULL_HEIGHT[a.name]);
    // On a wide window he moves to the middle of the open space beside the page
    const middle = 224 + project(stageMiddle(a.name), 0, 0, s, isMobile).left;
    const x = isMobile ? 0 : 224 + u.open * (u.stage - middle);
    a.el.style.width = s.W + "px"; a.el.style.height = s.H + "px";
    a.el.style.transform = isMobile ? "" : `translateX(${(x * u.k).toFixed(1)}px) scale(${u.k})`;
    a.platform.layout(s, isMobile);
    // The part of the stage that can show in the window. Figures are drawn as far as this and
    // no further, so it must follow every move or they are cut off along a straight line.
    // (Phones: down to the foot of the screen, which shows when the address bar slides away.)
    a.seen = isMobile
      ? { left: 0, right: s.W, bottom: Math.max(s.H, window.screen.height) }
      : { left: 0, right: Math.ceil(u.W - x), bottom: u.H };
    // (the Bible page keeps its own arrangement: moved over, the cross would end up behind the orb)
    if (isMobile && a.name !== "audio") {
      const p = a.platform.box, mid = project(stageMiddle(a.name), 0, 0, s, true).left;
      const inward = Math.min(0, s.W - 6 - p.right);           // whole ring on screen
      const middle = Math.min(s.W / 2 - mid, s.W - 6 - p.right); // in line with the vanishing point
      a.el.style.setProperty("--in", inward.toFixed(1) + "px");
      a.el.style.setProperty("--mid", middle.toFixed(1) + "px");
      a.seen.left -= Math.ceil(Math.max(0, inward, middle));
      a.seen.right -= Math.floor(Math.min(0, inward, middle));
    }
    a.impl.layout();
    if (shia?.who === a) shia.layout(s, isMobile);
  };

  const tick = (now) => {
    raf = 0;
    let live = false;
    for (const k in actors) {
      const a = actors[k];
      if (!a.showing && a.goneAt && now - a.goneAt >= FADE_MS) { a.goneAt = 0; a.impl.stop(); a.el.style.display = "none"; a.el.classList.remove("split"); }
      if (a.showing || a.goneAt) live = true;
    }
    if (!live) return;
    raf = requestAnimationFrame(tick);
    if (now - last < FRAME_MS) return;
    last = now - ((now - last) % FRAME_MS);
    for (const k in actors) {
      const a = actors[k];
      if (shia?.who === a && shia.here) shia.draw(now); // the figure rests meanwhile
      else if (a.showing || a.goneAt) a.impl.draw(now);
    }
  };
  const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };

  const sizeOf = (a) => stageSize(isMobile, !!FULL_HEIGHT[a.name]);
  const sendAway = () => { const s = shia; if (!s) return; shia = null; s.gone(); s.over(); };

  const hide = (a) => {
    if (shia?.who === a) sendAway();
    a.showing = false;
    a.goneAt = performance.now();
    clearTimeout(a.timer);
    a.el.style.opacity = "0";
  };

  const onResize = () => {
    // On phones running Safari the address bar and keyboard change the height all the
    // time; the figures there have always kept still, so only a new width moves them.
    if (isMobile && needsCanvasForAlpha && window.innerWidth === width) return;
    width = window.innerWidth;
    for (const k in actors) size(actors[k]);
  };
  window.addEventListener("resize", onResize);
  // The colours split once each time his page opens, when the easter egg takes his place
  // and when he gets it back, and at no other time
  const split = (a) => { a.el.classList.remove("split"); void a.el.offsetWidth; a.el.classList.add("split"); };

  // Once things are quiet, fetch the models and get the other pages' figures ready,
  // one at a time and only while the browser has nothing else to do.
  const idle = window.requestIdleCallback ? (f) => requestIdleCallback(f) : (f) => setTimeout(f, 300);
  let over = false;
  const later = setTimeout(async () => {
    await preloadModels(needsCanvasForAlpha);
    for (const name of ["topcharts", "boards", "meet", "audio", "workout"]) {
      await new Promise((r) => idle(r));
      if (over) return;
      await actor(name).impl.prepare?.();
    }
  }, 2500);

  return {
    // ── The easter egg ──
    ready: () => !!actors[current]?.showing,
    // His film is on its way: everything else is made ready, and the ring lights up
    shiaSoon(video) {
      const a = actors[current];
      if (shia || !a?.showing) return;
      shia = makeShia(a.el, video);
      if (shia) { shia.who = a; shia.over = () => {}; }
    },
    // His film is playing: bring him in, or cut to it if he is here already
    shia(video, clip, onGone) {
      const a = actors[current];
      if (!a?.showing) return false;
      this.shiaSoon(video);
      if (!shia) return false;
      if (!shia.here) split(a);
      shia.over = onGone; shia.film(clip, sizeOf(a), isMobile); wake();
      return true;
    },
    shiaLeaves() { shia?.leave(); },
    shiaGone() { const who = shia?.here && shia.who; sendAway(); if (who?.showing) split(who); },
    // Whether a press landed on the figure (or on him)
    onFigure(x, y) {
      const a = actors[current]; if (!a?.showing) return false;
      const m = a.el.getBoundingClientRect(), k = m.width / a.el.offsetWidth, b = square(110, 130, 1.45, sizeOf(a), isMobile, 0.5);
      const l = (x - m.left) / k - b.left, t = (y - m.top) / k - b.top;
      return l >= 0 && l <= b.width && t >= 0 && t <= b.height;
    },
    show(name, mobile) {
      if (mobile !== isMobile) { isMobile = mobile; for (const k in actors) size(actors[k]); }
      if (name === current) return;
      if (current) hide(actors[current]);
      current = name;
      if (!name) return;
      const a = actor(name);
      a.showing = true;
      // The page itself is drawn first; its figure, which fades in anyway, starts right after
      const turn = (a.turn = {});
      pageArrived(name).then(() => setTimeout(() => {
        if (!a.showing || a.turn !== turn) return;
        a.goneAt = 0;
        a.el.style.display = "";
        a.impl.start();
        a.timer = setTimeout(() => {
          a.el.style.opacity = "0.85";
          // The colours split as he fades in; the first time he may still be loading, so then
          // once he is really there
          const go = () => { if (a.showing && a.turn === turn) split(a); };
          Promise.resolve(a.impl.prepare?.()).then(() => { needsCanvasForAlpha ? requestAnimationFrame(go) : go(); });
        }, 200);
        wake();
      }, 50));
    },
    destroy() {
      over = true;
      sendAway();
      clearTimeout(later);
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(raf);
      for (const k in actors) { clearTimeout(actors[k].timer); actors[k].showing = false; actors[k].impl.stop(); actors[k].impl.dispose?.(); actors[k].el.remove(); }
      current = null;
    },
  };
}
