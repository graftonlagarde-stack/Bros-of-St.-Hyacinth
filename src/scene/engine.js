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
import { crossShift, project, stageSize } from "./layout";
import { preloadModels } from "./three-kit";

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
      if (a.showing || a.goneAt) a.impl.draw(now);
    }
  };
  const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };

  const hide = (a) => {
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
  // Pointing at the figure (he lies behind the page, so the pointer never really touches him)
  // He answers a pointer that stops on him, not one passing by, and then rests a few seconds.
  const DWELL_MS = 160, REST_MS = 4000;
  const COVERS = ".card,.stat-tile,.rank-card,.page-title,.sidebar,.btn,button,input,select,.composer,.msg-bubble";
  let on = false, dwell = 0, splitAt = -Infinity; // is the pointer on him now; when the colours last split
  const split = (a) => {
    splitAt = performance.now();
    a.el.classList.remove("split"); void a.el.offsetWidth; a.el.classList.add("split");
  };
  const onPoint = (e) => {
    if (isMobile || !current || e.pointerType === "touch") return;
    const a = actors[current], r = a.platform.el.getBoundingClientRect(), w = r.width * 0.36, x = r.left + r.width / 2;
    const covered = e.target.closest?.(COVERS);
    const now = !covered && Math.abs(e.clientX - x) < w && e.clientY < r.bottom && e.clientY > r.bottom - (current === "workout" ? r.width * 0.5 : r.width * 1.7);
    if (now === on) return;
    on = now;
    clearTimeout(dwell);
    if (on) dwell = setTimeout(() => { if (on && a.showing && a.name === current && performance.now() - splitAt > REST_MS) split(a); }, DWELL_MS);
  };
  window.addEventListener("pointermove", onPoint, { passive: true });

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
    show(name, mobile) {
      if (mobile !== isMobile) { isMobile = mobile; for (const k in actors) size(actors[k]); }
      if (name === current) return;
      on = false;
      clearTimeout(dwell);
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
          // The colours split once, when he is loaded and has faded in far enough to be seen
          const from = performance.now(), here = () => a.showing && a.turn === turn;
          Promise.resolve(a.impl.prepare?.()).then(() => {
            if (here()) a.timer = setTimeout(() => { if (here()) split(a); }, Math.max(120, 350 - (performance.now() - from)));
          });
        }, 200);
        wake();
      }, 50));
    },
    destroy() {
      over = true;
      clearTimeout(later);
      clearTimeout(dwell);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPoint);
      cancelAnimationFrame(raf);
      for (const k in actors) { clearTimeout(actors[k].timer); actors[k].showing = false; actors[k].impl.stop(); actors[k].impl.dispose?.(); actors[k].el.remove(); }
      current = null;
    },
  };
}
