import { useEffect, useRef } from "react";

// ─── POLLING HOOK ─────────────────────────────────────────────────────────────
// Runs a callback at a fixed interval, pausing when the tab is hidden.
// ─── PILL SCROLL TEXT ─────────────────────────────────────────────────────────
export function PillScrollText({ label }) {
  const marqueeRef = useRef(null);
  const needsScroll = label.length > 6;

  useEffect(() => {
    if (!needsScroll || !marqueeRef.current) return;
    const labelW = marqueeRef.current.scrollWidth;
    const windowW = 48;
    const dist = windowW + labelW;
    const duration = dist / 30; // 30px per second
    marqueeRef.current.style.setProperty("--pill-marquee-from", `${windowW}px`);
    marqueeRef.current.style.setProperty("--pill-marquee-to",   `-${labelW}px`);
    marqueeRef.current.style.setProperty("--pill-duration",     `${duration.toFixed(1)}s`);
  }, [label, needsScroll]);

  return (
    <div className={`tab-pill-text${needsScroll ? " scrolling" : ""}`}>
      {needsScroll
        ? <div ref={marqueeRef} className="tab-pill-marquee">{label}</div>
        : <span className="tab-pill-inner">{label}</span>
      }
    </div>
  );
}
