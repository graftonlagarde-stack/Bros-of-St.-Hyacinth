// The hologram platform under each figure, and his faint reflection in the floor.
// Two flat drawings: one still, one turning slowly. Only the graphics chip moves them.
import { project } from "./layout";

const TILT = 0.21;               // how flat the circle looks from the site's camera
const FEET = { x: 110, y: -70.5 }; // where every figure stands (see standardPose)
const SPREAD = { workout: 1.3 };  // a push-up needs more room than a pair of feet

const ticks = [...Array(72)].map((_, i) => {
  const a = (i / 72) * Math.PI * 2, far = i % 6 ? 84 : 89;
  return `<line x1="${(80 * Math.cos(a)).toFixed(2)}" y1="${(80 * Math.sin(a)).toFixed(2)}" x2="${(far * Math.cos(a)).toFixed(2)}" y2="${(far * Math.sin(a)).toFixed(2)}"/>`;
}).join("");
const svg = (inside) => `<svg viewBox="-100 -100 200 200" fill="none">${inside}</svg>`;
const STILL = svg(`<circle r="80" stroke="#88ff00" stroke-width="7" opacity=".12"/><circle r="80" stroke="#88ff00" stroke-width="3.6" opacity=".22"/><circle r="80" stroke="#b4ff50" stroke-width="1.1"/><circle r="42" stroke="#00ffcc" stroke-width=".7" opacity=".5"/>`);
const TURNING = svg(`<g stroke="#a6ff3c" stroke-width=".8" opacity=".75">${ticks}</g><circle r="63" stroke="#00ffcc" stroke-width="1" opacity=".85" stroke-dasharray="58 8 22 10.95"/>`);

export function makePlatform(el, name) {
  const root = document.createElement("div");
  root.className = "platform";
  root.innerHTML = `<div class="platform-glow"></div><div>${STILL}</div><div class="platform-turn">${TURNING}</div>`;
  el.appendChild(root);
  const api = {
    el: root, box: null,
    layout(size, mobile) {
      const foot = project(FEET.x, FEET.y, 0, size, mobile), head = project(FEET.x, FEET.y + 425, 0, size, mobile);
      const r = (foot.top - head.top) * 0.36 * (SPREAD[name] || 1); // the drawing is a quarter wider than its ring
      root.style.cssText = `left:${foot.left - r}px;top:${foot.top - r}px;width:${2 * r}px;height:${2 * r}px;transform:scaleY(${TILT})`;
      api.box = { left: foot.left - r * 0.9, right: foot.left + r * 0.9 };
    },
  };
  return api;
}

// Mirror a picture of a figure at the line where he touches the floor (Chrome, Safari, Edge)
export function reflect(canvas, box, size, mobile) {
  const floor = project(FEET.x, FEET.y, 0, size, mobile).top + size.H * 0.008;
  const feet = ((floor - box.top) / box.height) * 100;
  canvas.style.webkitBoxReflect =
    `below ${(-2 * (box.top + box.height - floor)).toFixed(1)}px linear-gradient(transparent ${(feet - 34).toFixed(1)}%, rgba(0,0,0,0.26) ${feet.toFixed(1)}%)`;
}
