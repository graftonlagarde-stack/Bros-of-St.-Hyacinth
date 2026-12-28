import { useEffect, useRef } from "react";
import { clock } from "../player/clock";
import { canRead, loadBook } from "../pages/bible/readBooks";

// Lights up the orb while the Bible plays. Nothing is loaded or drawn until the first play,
// and nothing at all for people who ask their device for less movement.
export function Corona({ orb, track, playing }) {
  const made = useRef(null), now = useRef(null);
  now.current = { track, playing };

  useEffect(() => {
    if (made.current) { made.current.then(c => c?.play(now.current.playing)); return; }
    if (!playing || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    made.current = import("./coronaLight")
      .then(({ makeCorona }) => (orb.current ? makeCorona(orb.current, () => clock.time()) : null))
      .catch(() => null);
    made.current.then(c => c?.play(now.current.playing));
  }, [playing, orb]);

  // The word times of the book being read (the read-along's own file, fetched once)
  useEffect(() => {
    if (!playing || !made.current) return;
    made.current.then(c => {
      if (!c || now.current.track !== track) return;
      c.setWords(null);
      if (canRead(track)) loadBook(track).then(b => { if (now.current.track === track) c.setWords(b.flatMap(it => it.w)); }).catch(() => {});
    });
  }, [playing, track]);

  useEffect(() => () => { made.current?.then(c => c?.stop()); made.current = null; }, []);
  return null;
}
