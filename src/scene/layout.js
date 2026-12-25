import { uiLayout } from "../lib/ui";

// Where things sit on screen. This is the same camera the site has always used
// (40° lens at height 160, looking at the origin), worked out with plain maths.
const TAN20 = Math.tan((20 * Math.PI) / 180);

export function stageSize(isMobile, fullH) {
  const u = uiLayout();
  return {
    // In the site's own pixels (see lib/ui.js). A window wider than the site's own shape
    // doesn't swing the camera round any further: the figure moves over instead.
    W: isMobile ? u.W : Math.min(u.W, 1440) - 224,
    H: isMobile || fullH ? u.H : u.H - 70,
  };
}

// Bible page: on a narrow stage the cross draws in behind his shoulder, so both fit.
// Returns how far (0 where the page has always had them side by side).
export function crossShift() {
  const { open, room = 0 } = uiLayout();
  return open * 120 * Math.max(0, Math.min(1, (620 - room) / 260));
}

export const cameraSpot = (W, isMobile) => ({ x: isMobile ? 0 : -W * 0.32, y: 160, z: isMobile ? 1200 : 660 });

// World point → pixels inside the stage
export function project(x, y, z, { W, H }, isMobile) {
  const cam = cameraSpot(W, isMobile);
  const d = Math.hypot(cam.x, cam.z);
  const rx = x - cam.x, rz = z - cam.z;
  const depth = (-rx * cam.x - rz * cam.z) / d;
  const side = (rx * cam.z - rz * cam.x) / d;
  return {
    left: ((side / (depth * TAN20 * (W / H)) + 1) / 2) * W,
    top: ((1 - (y - cam.y) / (depth * TAN20)) / 2) * H,
  };
}

// The square a picture or figure fills: centred on a world point, 300 × scale tall
export function square(x, y, scale, size, isMobile, aspect = 1) {
  const c = project(x, y, 0, size, isMobile);
  const t = project(x, y + 150 * scale, 0, size, isMobile);
  const height = 2 * Math.abs(c.top - t.top), width = height * aspect;
  return { left: c.left - width / 2, top: c.top - height / 2, width, height };
}

// Pixel rectangle covering a world-space box, kept inside the part of the stage that can be
// seen ("seen", from engine.js: a figure that has moved over shows more than one screenful)
export function boxOnScreen({ x, y, z }, size, isMobile, seen) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const i of x) for (const j of y) for (const k of z) {
    const p = project(i, j, k, size, isMobile);
    l = Math.min(l, p.left); r = Math.max(r, p.left); t = Math.min(t, p.top); b = Math.max(b, p.top);
  }
  l = Math.max(seen.left, Math.floor(l)); t = Math.max(0, Math.floor(t));
  r = Math.min(seen.right, Math.ceil(r)); b = Math.min(seen.bottom, Math.ceil(b));
  return { left: l, top: t, width: Math.max(1, r - l), height: Math.max(1, b - t) };
}

export function place(el, r) {
  el.style.left = r.left + "px"; el.style.top = r.top + "px";
  el.style.width = r.width + "px"; el.style.height = r.height + "px";
}
