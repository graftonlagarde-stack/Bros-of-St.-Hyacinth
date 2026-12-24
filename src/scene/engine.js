// The one moving scene behind every page. It is plain JavaScript, outside React:
// nothing a page does can restart or redraw it. One clock drives it at 30 frames a
// second, only the page being shown is drawn, and with nothing to show it stops.
import { needsCanvasForAlpha } from "../lib/browser";
import { makeVideoLookFigure, makePrayingVideoLook } from "./figuresChrome";
import { makeWireFigure, makeWirePraying, makeWireWorkout } from "./figuresSafari";
import { pageArrived } from "../pages";
import { makeRule } from "./rule";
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

export function createScene(root) {
  const actors = {};
  let isMobile = false, current = null, raf = 0, last = 0, width = window.innerWidth;

  const actor = (name) => {
    if (actors[name]) return actors[name];
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;top:0;right:0;pointer-events:none;z-index:-1;display:none;opacity:0;transition:opacity 0.5s ease";
    root.appendChild(el);
    const a = (actors[name] = { el, name, showing: false, goneAt: 0, timer: 0 });
    a.impl = MAKERS[name]({ el, isMobile: () => isMobile, fullH: !!FULL_HEIGHT[name], name });
    size(a);
    return a;
  };

  const size = (a) => {
    a.el.style.left = isMobile ? "0" : "224px";
    a.el.style.bottom = isMobile || FULL_HEIGHT[a.name] ? "0" : "70px";
    a.impl.layout();
  };

  const tick = (now) => {
    raf = 0;
    let live = false;
    for (const k in actors) {
      const a = actors[k];
      if (!a.showing && a.goneAt && now - a.goneAt >= FADE_MS) { a.goneAt = 0; a.impl.stop(); a.el.style.display = "none"; }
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
    if (needsCanvasForAlpha && window.innerWidth === width) return;
    width = window.innerWidth;
    for (const k in actors) size(actors[k]);
  };
  window.addEventListener("resize", onResize);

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
        a.timer = setTimeout(() => { a.el.style.opacity = "0.85"; }, 200);
        wake();
      }, 50));
    },
    destroy() {
      over = true;
      clearTimeout(later);
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(raf);
      for (const k in actors) { clearTimeout(actors[k].timer); actors[k].showing = false; actors[k].impl.stop(); actors[k].impl.dispose?.(); actors[k].el.remove(); }
      current = null;
    },
  };
}
