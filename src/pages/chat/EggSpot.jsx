import { useEffect, useRef } from "react";
import { eggOnScreen } from "../../lib/egg";

// Sits inside a "just do it" message and says when that message is really on the screen.
//   chat: which chat it is in (null while the page itself is out of sight)
export function EggSpot({ chat, id, ts }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!chat || typeof IntersectionObserver === "undefined") return;
    let off = null;
    const io = new IntersectionObserver((entries) => {
      const here = entries[entries.length - 1].isIntersecting;
      if (here && !off) off = eggOnScreen(chat, id, ts);
      else if (!here && off) { off(); off = null; }
    });
    io.observe(ref.current);
    return () => { io.disconnect(); off?.(); };
  }, [chat, id, ts]);
  return <span ref={ref} aria-hidden="true" style={{ position: "absolute", top: "50%", left: "50%", width: 1, height: 1, pointerEvents: "none" }} />;
}
