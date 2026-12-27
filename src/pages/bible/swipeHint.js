// Teaching the swipe between Books and Read without a word: "the peek". Shortly after someone on
// a phone lands on the books, the page drifts aside and shows the edge of the words next door.
// Once each time the site is opened, three times in all, and never again after a swipe.
// Remembered in this browser only.
const PEEKS = "swipe:peeks", KNOWN = "swipe:known";
let thisOpening = false;
const read  = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

export const mayPeek = () => !thisOpening && !read(KNOWN) && (Number(read(PEEKS)) || 0) < 3
  && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
export const peeked  = () => { thisOpening = true; write(PEEKS, String((Number(read(PEEKS)) || 0) + 1)); };
export const swipeLearned = () => write(KNOWN, "1");
