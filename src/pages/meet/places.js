// Where everyone's bubble goes on a call.
//
// The places are filled in a fixed order around the first person, so each newcomer takes the
// next open one and the others keep their neighbours. When someone leaves, the last person in
// the order takes the empty place and nobody else changes places.
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";

const ACROSS = 1.12, DOWN = 0.95, NAME = 16;  // from one bubble to the next, in bubbles (and room for a name)
export const LEAVE_MS = 320;

// [half-steps across, row]. The orders keep the bubbles as large as they can be at every number.
const WIDE = [[0,0],[2,0],[1,1],[-1,1],[-2,0],[3,1],[4,0],[1,-1],[-1,-1],[3,-1],[-3,1],[-3,-1],[5,1],[5,-1],[-4,0]];
const TALL = [[0,0],[1,1],[1,-1],[-1,1],[-1,-1],[0,2],[2,2],[2,0],[0,-2],[2,-2],[-2,0],[-2,2],[-2,-2],[1,3],[-1,3]];

const span = (c) => {
  const a = c.map((p) => p[0]), b = c.map((p) => p[1]);
  const a0 = Math.min(...a), b0 = Math.min(...b);
  return { a0, b0, wide: ((Math.max(...a) - a0) / 2) * ACROSS, rows: Math.max(...b) - b0 };
};
const sizeIn = (c, w, h) => { const s = span(c); return Math.min(w / (s.wide + 1), (h - NAME - s.rows * NAME) / (s.rows * DOWN + 1)); };

// A bigger call than the lists above: the next place is the open neighbour that shrinks everyone least
function order(list, n, w, h) {
  while (list.length < n) {
    const taken = new Set(list.map(String));
    let best = null, size = -Infinity;
    for (const [a, b] of list) for (const [x, y] of [[2,0],[-2,0],[1,1],[-1,1],[1,-1],[-1,-1]]) {
      const q = [a + x, b + y];
      if (taken.has(String(q))) continue;
      const d = sizeIn([...list, q], w, h);
      if (d > size + 0.01) { size = d; best = q; }
    }
    list.push(best);
  }
  return list.slice(0, n);
}

// n bubbles in the call area (W by H), clear of its edges, the buttons and the member's own
// picture: the size they share and the middle of each
export function arrange(n, W, H) {
  if (!n || !W || !H) return null;
  const tall = W < H, c = tall ? order(TALL, n, 362, 690) : order(WIDE, n, 1040, 700);
  const side = tall ? 14 : 20, x0 = side, x1 = W - side, y0 = 4, y1 = H - 94;
  const own = { x: W - 52, y: H - 126, r: 44 };
  const { a0, b0, wide, rows } = span(c);
  const least = 30;
  for (let D = Math.max(least, Math.floor((x1 - x0) / (wide + 1))); ; D--) {
    const name = Math.max(4, D * 0.06) + 19;  // the name stands above the ring
    const w = (wide + 1) * D, h = rows * (D * DOWN + NAME) + D + name;
    if (D > least && h > y1 - y0) continue;
    const sx = (x1 - x0 - w) / 2, sy = (y1 - y0 - h) / 2;
    let found = null, far = Infinity;
    for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
      const dx = (sx * i) / 6, dy = (sy * j) / 6, off = Math.hypot(dx, dy);
      if (off >= far) continue;
      const at = c.map(([a, b]) => ({
        x: x0 + sx + dx + ((a - a0) / 2) * ACROSS * D + D / 2,
        y: y0 + sy + dy + name + (b - b0) * (D * DOWN + NAME) + D / 2,
      }));
      if (D > least && at.some((p) => Math.hypot(p.x - own.x, p.y - own.y) < D / 2 + own.r)) continue;
      found = at; far = off;
    }
    if (found) return { D, at: found };
  }
}

// Who sits where, kept from one moment to the next. "gone" are those shrinking away.
export function useSeats(remotes) {
  const box = useRef(null);
  const [area, setArea] = useState({ W: 0, H: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setArea((a) => (a.W === el.clientWidth && a.H === el.clientHeight ? a : { W: el.clientWidth, H: el.clientHeight }));
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const [, again] = useReducer((x) => x + 1, 0);
  const all = useRef(null);
  if (!all.current) all.current = { seats: [], people: new Map(), step: 0, plan: null, key: "" };
  const s = all.current;

  // people: in the order they came, and never reordered (moving a video on the page stops it)
  const here = new Map(remotes.map((p) => [p.session_id, p]));
  let changed = false;
  for (const [id, q] of s.people) if (!here.has(id) && !q.gone) {
    q.gone = true; changed = true;
    const i = s.seats.indexOf(id), last = s.seats.pop();
    if (last !== id) s.seats[i] = last;
  }
  const came = remotes.filter((p) => !s.people.has(p.session_id) || s.people.get(p.session_id).gone)
    .sort((a, b) => (new Date(a.joined_at || 0) - new Date(b.joined_at || 0)) || 0);
  for (const p of came) {
    changed = true;
    s.people.set(p.session_id, { gone: false });
    s.seats.push(p.session_id);
  }
  for (const [id, p] of here) s.people.get(id).p = p;
  if (changed) s.step++;
  const key = [s.step, area.W, area.H].join();
  if (key !== s.key) {
    s.key = key;
    const plan = arrange(s.seats.length, area.W, area.H);
    if (plan) s.seats.forEach((id, i) => { s.people.get(id).place = { ...plan.at[i], D: plan.D }; });
  }

  // those who have finished shrinking away
  useEffect(() => {
    const left = [...s.people].filter(([, q]) => q.gone);
    if (!left.length) return;
    const t = setTimeout(() => {
      for (const [id, q] of left) if (q.gone && s.people.get(id) === q) s.people.delete(id);
      again();
    }, LEAVE_MS);
    return () => clearTimeout(t);
  }, [s.step]);

  return { box, step: s.step, list: [...s.people].filter(([, q]) => q.place).map(([id, q]) => ({ id, ...q })) };
}
