import { useEffect, useRef } from "react";
import { clock } from "../player/clock";
import { canRead, loadBook } from "../pages/bible/readBooks";

// Lights up the orb while the Bible plays, and sends a light round it for each brother on a
// call. Nothing is loaded or drawn until one of them happens, and nothing at all for people
// who ask their device for less movement.
export function Corona({ orb, track, playing, brothers }) {
  const made = useRef(null), now = useRef(null);
  now.current = { track, playing, brothers };

  useEffect(() => {
    if (!made.current) {
      if ((!playing && !brothers) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      made.current = import("./coronaLight")
        .then(({ makeOrbLight }) => (orb.current ? makeOrbLight(orb.current, () => clock.time()) : null))
        .catch(() => null);
    }
    made.current.then(l => { l?.play(now.current.playing); l?.setCount(now.current.brothers); });
  }, [playing, brothers, orb]);

  // The word times of the book being read (the read-along's own file, fetched once)
  useEffect(() => {
    if (!playing || !made.current) return;
    made.current.then(l => {
      if (!l || now.current.track !== track) return;
      l.setWords(null);
      if (canRead(track)) loadBook(track).then(b => { if (now.current.track === track) l.setWords(b.flatMap(it => it.w)); }).catch(() => {});
    });
  }, [playing, track]);

  useEffect(() => () => { made.current?.then(l => l?.stop()); made.current = null; }, []);
  return null;
}
