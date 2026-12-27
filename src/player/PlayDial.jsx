import { useState } from "react";

// ─── PHONE PLAY BUTTON ────────────────────────────────────────────────────────
// Two pairs of crescents stand either side of the button. Under a finger they squeeze in;
// let go and they spring back, and a ripple runs outward when it plays, inward when it stops.
const crescent = (r, half, thick) => { // the one on the right, thickest in the middle
  const at = (rad, a) => `${(rad * Math.cos(a)).toFixed(2)} ${(rad * Math.sin(a)).toFixed(2)}`;
  const out = [], back = [], n = 24;
  for (let i = 0; i <= n; i++) {
    const a = (i / n * 2 - 1) * half * Math.PI / 180, k = thick * Math.sin(Math.PI * i / n) ** 1.2 / 2;
    out.push(at(r + k, a)); back.unshift(at(r - k, a));
  }
  return `M ${[...out, ...back].join(" L ")} Z`;
};
const INNER = crescent(37, 58, 4.6), OUTER = crescent(44.5, 34, 2.2);

export default function PlayDial({ playing, disabled, onPress }) {
  const [down, setDown] = useState(false);
  const [wave, setWave] = useState({ n: 0, dir: "" }); // each press starts a fresh ripple
  const lift = () => { setDown(false); };
  const press = () => { if (disabled) return; setWave(w => ({ n: w.n + 1, dir: playing ? "in" : "out" })); onPress(); };
  return (
    <div className={`ph-play${down ? " down" : ""}`} onPointerDown={() => { if (!disabled) setDown(true); }}
      onPointerUp={lift} onPointerLeave={lift} onPointerCancel={lift} onClick={press}>
      <svg className="ph-arcs" viewBox="-60 -60 120 120">
        {[1, -1].map(side => <g key={side} transform={`scale(${side} 1)`}>
          <path className="c-in" d={INNER} fill="#88ff00" />
          <path className="c-out" d={OUTER} fill="#00ffb0" />
          {wave.dir && <path key={wave.n} className={`c-wave ${wave.dir}`} d={INNER} fill="#a4ff2e" />}
          {wave.dir && <path key={"s" + wave.n} className={`c-wave late ${wave.dir}`} d={OUTER} fill="#00ffb0" />}
        </g>)}
      </svg>
      <button className="play-btn" disabled={disabled} aria-label={playing ? "Pause" : "Play"}>
        {playing
          ? <svg width="18" height="18" viewBox="0 0 18 18"><rect x="3" y="2" width="4" height="14" rx="1.5" fill="#00ff99"/><rect x="11" y="2" width="4" height="14" rx="1.5" fill="#00ff99"/></svg>
          : <svg width="18" height="18" viewBox="0 0 18 18"><polygon points="4,2 16,9 4,16" fill="#00ff99"/></svg>}
      </button>
    </div>
  );
}
