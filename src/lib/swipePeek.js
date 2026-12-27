import { useLayoutEffect, useRef } from "react";

// Teaching the swipe between two side-by-side pages without a word: "the peek". Shortly after
// someone on a phone lands on the first page, it drifts aside and shows the edge of the one next door.
// The Bible, Top Charts and Chat share the limits: once each time the site is opened, three times
// in all, and never again after a swipe on any of them. One peek is always kept for the chapter
// pages, since a member may join a chapter long after the three are spent.
// Remembered in this browser only.
const PEEKS = "swipe:peeks", CHAPTER = "swipe:chapter", KNOWN = "swipe:known";
let thisOpening = false;
const read  = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const count = () => Number(read(PEEKS)) || 0;

export const swipeLearned = () => write(KNOWN, "1");

const mayPeek = (chapter) => !thisOpening && !read(KNOWN) && (count() < 3 || (chapter && !read(CHAPTER)))
  && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  && !document.activeElement?.matches("input, textarea, select, [contenteditable=true]");
const peeked = (chapter) => { thisOpening = true; write(PEEKS, String(count() + 1)); if (chapter) write(CHAPTER, "1"); };

// ready: the first page is on screen and there is a page next door.
// prepare: called a moment before, to have something on the next page to show.
// Give the returned `track` to what slides and `pill` to the dots.
export function useSwipePeek(ready, { chapter = false, prepare } = {}) {
  const track = useRef(null), pill = useRef(null);
  useLayoutEffect(() => {
    if (!ready || !mayPeek(chapter)) return;
    prepare?.();
    let moves = [];
    // ("translate", not "transform": the slide between the pages owns that one, and they must not collide)
    const id = setTimeout(() => {
      const el = track.current;
      if (!el || !mayPeek(chapter)) return;
      peeked(chapter);
      const o = { duration: 1500 }, out = { translate: "-64px" }, home = { translate: "0px" };
      el.classList.add("peeking");
      const move = el.animate([
        { ...home, easing: "cubic-bezier(.3,0,.1,1)" }, { ...out, offset: .38 },
        { ...out, offset: .56, easing: "cubic-bezier(.4,0,.2,1)" }, home], o);
      move.onfinish = () => { moves = []; el.classList.remove("peeking"); };
      const [here, next] = pill.current?.children || [];
      moves = [move,
        here?.animate([{ width: "18px" }, { width: "12px", offset: .38 }, { width: "12px", offset: .56 }, { width: "18px" }], o),
        next?.animate([{ width: "6px" }, { width: "12px", background: "#88ff00", offset: .38 }, { width: "12px", background: "#88ff00", offset: .56 }, { width: "6px" }], o)];
    }, 900);
    return () => {
      clearTimeout(id);
      const el = track.current;
      if (!moves.length || !el) return;
      // Swiped, pressed or left in the middle of it: what is left of the drift melts into the slide
      const left = parseFloat(getComputedStyle(el).translate) || 0;
      moves.forEach(m => m?.cancel());
      el.classList.remove("peeking");
      el.animate([{ translate: `${left}px` }, { translate: "0px" }], { duration: 320, easing: "cubic-bezier(0.4,0,0.2,1)" });
    };
  }, [ready, chapter]); // eslint-disable-line react-hooks/exhaustive-deps
  return { track, pill };
}
