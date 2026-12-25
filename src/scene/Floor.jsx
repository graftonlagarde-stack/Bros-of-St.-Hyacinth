import { memo, useEffect, useRef } from "react";
import { uiLayout } from "../lib/ui";

// The grid floor. Its lines really do meet: every line running away from you ends at
// the vanishing point, and the cross lines close up towards the horizon.
//   - the lines running away never move, so they are drawn once per window size;
//   - the cross lines are the same all the way across, so they are drawn on a strip two
//     dots wide, stretched over the screen. Moving them costs next to nothing.
const EYE = 600;                 // distance from the eye to the screen
const LIME = "136,255,0";
const LOOK = {
  computer: { tilt: 82, tile: 80, line: 1, soft: 1.35, secondsAcross: 3.6, gapTile: 80 },
  phone:    { tilt: 88, tile: 20, line: 0.5, soft: 2.3, secondsAcross: 14, gapTile: 20 },
};
const LAYERS = [1, 0.7, 0.45, 0.22]; // a soft-edged line is four, one inside the other

function geometry(W, H) {
  const { k, mobile } = uiLayout();
  const look = mobile ? LOOK.phone : LOOK.computer, a = (look.tilt * Math.PI) / 180;
  const eye = EYE * k, drop = eye / Math.tan(a); // how far the floor falls below the horizon at arm's length
  const horizon = Math.round(1.05 * H / 2 - drop);
  return { W, H, eye, drop, horizon, sin: Math.sin(a), tile: look.tile * k, line: look.line * k, soft: look.soft,
    speed: (1.05 * H - look.gapTile * k) / look.secondsAcross, haze: (mobile ? 46 : 90) * k };
}
// Lines are a touch fainter right at the horizon
const fade = (y, haze) => 0.8 + 0.2 * Math.min(1, y / haze);

function drawAway(canvas, g, dpr) {
  const { W, H, horizon, drop, tile, line, soft, haze } = g, h = H - horizon;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(h * dpr);
  const c = canvas.getContext("2d");
  c.scale(dpr, dpr);
  const near = h / drop, wide = Math.max(line * near, 1.1) * soft, n = Math.ceil(W / 2 / tile / 0.06);
  for (let i = -n; i < n; i++) {
    const X = (i + 0.5) * tile, x = W / 2 + X * near;
    // Far off to the sides the lines close up until they would only be speckle: ease them out
    const apart = ((W / 2) * drop * tile) / (X * X), a = Math.min(1, (apart - 0.8) / 2);
    if (a <= 0) continue;
    c.fillStyle = `rgba(${LIME},${(0.38 / LAYERS.length) * 1.15 * a})`;
    for (const s of LAYERS) {
      const w = (wide * s) / 2;
      c.beginPath(); c.moveTo(x - w, h); c.lineTo(x + w, h); c.lineTo(W / 2 + 0.3, 0); c.lineTo(W / 2 - 0.3, 0); c.fill();
    }
  }
  // ...into a faint even glow, which is what countless fine lines look like from afar
  const far = c.createLinearGradient(0, 0, 0, haze * 0.7);
  far.addColorStop(0, `rgba(${LIME},0.075)`); far.addColorStop(1, `rgba(${LIME},0)`);
  c.fillStyle = far; c.fillRect(0, 0, W, haze * 0.7);
  c.globalCompositeOperation = "destination-in";
  const m = c.createLinearGradient(0, 0, 0, haze);
  m.addColorStop(0, "rgba(0,0,0,0.8)"); m.addColorStop(1, "#000");
  c.fillStyle = m; c.fillRect(0, 0, W, h);
}

function drawAcross(c, g, t) {
  const { H, horizon, drop, eye, sin, tile, line, soft, haze } = g, h = H - horizon;
  c.clearRect(0, 0, 2, h);
  const squash = (sin * drop) / eye;
  for (let y = (t * g.speed) % tile + tile * Math.floor((eye * 0.93) / sin / tile); ; y -= tile) {
    const s = eye / (eye - y * sin);        // how big things look at this distance
    if (s <= 0 || s > 20) continue;         // behind you
    const gap = tile * squash * s * s, at = drop * s;
    const a = Math.min(1, (gap - 1.1) / 1.8);
    if (a <= 0) break;
    const thick = Math.max(line * squash * s * s, 0.75) * soft;
    if (at - thick > h) continue;
    c.fillStyle = `rgba(${LIME},${(0.38 / LAYERS.length) * 1.15 * a * fade(at, haze)})`;
    for (const p of LAYERS) c.fillRect(0, at - (thick * p) / 2, 2, thick * p);
  }
}

export const Floor = memo(function Floor() {
  const root = useRef(null), away = useRef(null), across = useRef(null);
  useEffect(() => {
    const box = root.current;
    let raf = 0, g = null, c = null;
    const fit = () => {
      const W = box.clientWidth, H = box.clientHeight;
      if (!W || !H || !away.current) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      g = geometry(W, H);
      box.style.setProperty("--horizon", g.horizon + "px");
      drawAway(away.current, g, dpr);
      across.current.width = 2; across.current.height = Math.round((H - g.horizon) * dpr);
      c = across.current.getContext("2d");
      c.scale(1, dpr);
      drawAcross(c, g, performance.now() / 1000);
    };
    const tick = (now) => { raf = requestAnimationFrame(tick); if (g) drawAcross(c, g, now / 1000); };
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    fit();
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); };
  }, []);
  return (
    <div ref={root} className="floor" aria-hidden="true">
      <canvas ref={away} /><canvas ref={across} />
      <div className="horizon" />
    </div>
  );
});
