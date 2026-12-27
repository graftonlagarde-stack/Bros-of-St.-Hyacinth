import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import PageTitle from "../../components/PageTitle";
import { clock } from "../../player/clock";
import { store } from "../../lib/api";
import { loadBook } from "./readBooks";

// ─── READ ALONG ───────────────────────────────────────────────────────────────
// The words of a book, lit up as they are spoken. Phones: a glass window. Computers: open
// text on the scene. All movement is transforms and fades, so the browser never has to lay
// the page out again while something moves.
const EASE = "cubic-bezier(0.3, 0, 0.1, 1)";
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const SIZES = [0.86, 1, 1.18, 1.36];

const around = (n, len) => [Math.max(0, n - 25), Math.min(len, n + 35)];

// Last entry whose time has come
const lastBefore = (n, at, t) => {
  let lo = 0, hi = n - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (at(m) <= t) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
};

// Which word of a passage is at this point of the screen: the nearest one, if any is close by
const wordAt = (p, x, y) => {
  let best = -1, near = 20;
  const look = (rects, i) => {
    for (const r of rects) {
      const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d < near) { near = d; best = i; }
    }
  };
  const spans = p.querySelectorAll("span > span");
  if (spans.length) { spans.forEach((s, i) => look(s.getClientRects(), i)); return best; }
  const text = p.lastChild, range = document.createRange();
  let from = 0;
  text.data.split(" ").forEach((w, i) => {
    range.setStart(text, from); range.setEnd(text, from + w.length); from += w.length + 1;
    look(range.getClientRects(), i);
  });
  return best;
};

const Passage = memo(function Passage({ item, state }) {
  if (item.k === "chapter" || item.k === "title") return <p className={`rd-mark ${state}`}>{item.t}</p>;
  return (
    <p className={state}>
      {item.v && <sup>{item.v}</sup>}
      {state === "now" ? item.t.split(" ").map((w, i) => <span key={i}><span className="todo">{w}</span>{" "}</span>) : item.t}
    </p>
  );
});

export default function ReadAlong({ track, from, onClose, onLeave, isPlaying, tabs }) {
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow]     = useState(-1);
  const [span, setSpan]   = useState([0, 0]);    // which passages are on the page: see "Filling in"
  const [away, setAway]   = useState(false);     // the reader scrolled off to look elsewhere
  const [panel, setPanel] = useState(false);
  const [size, setSize]   = useState(1);
  const root = useRef(null), box = useRef(null), win = useRef(null), head = useRef(null);
  const closing = useRef(false), placed = useRef(false), awayRef = useRef(false), before = useRef(null);
  awayRef.current = away;
  const mobile = window.innerWidth <= 768;

  useEffect(() => { store.get("read:size").then(s => { if (SIZES[s]) setSize(s); }); }, []);
  useEffect(() => {
    let gone = false;
    setItems(null); setFailed(false); setNow(-1); setAway(false); setPanel(false); placed.current = false;
    loadBook(track).then(b => { if (!gone) { const n = Math.max(0, lastBefore(b.length, i => b[i].w[0], clock.time() * 100)); setNow(n); setSpan(around(n, b.length)); setItems(b); } })
      .catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [track]);

  // ── Follow the voice ──
  useEffect(() => {
    if (!items) return;
    let raf, verse = -1, word = -2;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const t = clock.time() * 100 + 6; // a hair early, so a word lights as it is heard
      const v = Math.max(0, lastBefore(items.length, i => items[i].w[0], t));
      if (v !== verse) { verse = v; word = -2; setNow(v); }
      const p = box.current?.querySelector("p.now");
      if (!p || +p.parentElement.dataset.i !== v) return;
      const w = lastBefore(items[v].w.length, i => items[v].w[i], t);
      if (w === word) return;
      word = w;
      const spans = p.querySelectorAll("span > span");
      for (let i = 0; i < spans.length; i++) { const c = i < w ? "said" : i === w ? "word" : "todo"; if (spans[i].className !== c) spans[i].className = c; }
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [items]);

  // ── The text glides a verse at a time ── The page is laid out once in its new state, and
  // each passage in view is then slid from where it was to where it now is.
  const rects = () => {
    const b = box.current.getBoundingClientRect(), m = new Map();
    const kids = box.current.children, at = now - (+kids[0]?.dataset.i || 0);
    for (let i = Math.max(0, at - 45), end = Math.min(kids.length, at + 45); i < end; i++) { // the long books have thousands
      const el = kids[i];
      const r = el.getBoundingClientRect();
      if (r.bottom > b.top - 300 && r.top < b.bottom + 300) m.set(el, r);
    }
    return m;
  };
  const settle = () => {
    const b = box.current, el = b?.querySelector(".is-now");
    if (el) b.scrollTop = el.offsetTop - b.clientHeight * (mobile ? 0.32 : 0.3);
  };
  if (box.current && items && placed.current) before.current = rects(); // still the old picture here
  useLayoutEffect(() => {
    if (!items || !box.current) return;
    const old = before.current; before.current = null;
    if (awayRef.current) return;
    settle();
    if (!placed.current) {        // first sight: verses fade in, starting from the current one
      placed.current = true;
      if (!calm() && !mobile) for (const [el] of rects()) {
        const far = Math.abs(+el.dataset.i - now);
        el.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: 230 + Math.min(far, 6) * 55, easing: EASE, fill: "backwards" });
      }
      return;
    }
    if (!old || calm()) return;
    const k = root.current.getBoundingClientRect().width / root.current.offsetWidth || 1; // the page's own enlargement
    for (const [el, r] of rects()) {
      const o = old.get(el); if (!o) { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500 }); continue; }
      const dy = (o.top - r.top) / k; if (Math.abs(dy) < 0.5) continue;
      const grew = el.classList.contains("is-now");
      el.animate([{ transform: `translateY(${dy}px) scale(${grew && !mobile ? 0.62 : 1})`, opacity: grew ? 0.55 : 0.9 }, { transform: "none", opacity: 1 }], { duration: 620, easing: EASE });
    }
  }, [now, items, away, size, span[0] <= now && now < span[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Filling in ── A long book has thousands of passages. The page opens with those near the
  // voice; the rest join a few at a time once the opening movement is over.
  const top = useRef(null);
  useEffect(() => {
    if (!items) return;
    if (now < span[0] || now >= span[1]) { setSpan(around(now, items.length)); return; } // jumped to another chapter
    if (span[0] === 0 && span[1] === items.length) return;
    const id = setTimeout(() => {
      top.current = { height: box.current.scrollHeight, from: span[0] };
      setSpan([Math.max(0, span[0] - 60), Math.min(items.length, span[1] + 60)]);
    }, span[1] - span[0] <= 60 ? 1100 : 50);
    return () => clearTimeout(id);
  }, [items, span, now]);
  useLayoutEffect(() => { // what joined above pushes the page down: stay where we were
    const t = top.current, b = box.current; top.current = null;
    if (!t || !b || span[0] === t.from) return;
    const first = [...b.children].find(el => +el.dataset.i === t.from);
    if (first) b.scrollTop += first.offsetTop - b.children[0].offsetTop;
  }, [span]);

  // Scrolling by hand lets go of the voice until "Back to reading"
  const letGo = () => { if (!awayRef.current) setAway(true); };
  // (a finger going sideways is on its way back to the books, not looking around)
  const finger = useRef(null);
  const fingerMoved = (e) => {
    const a = finger.current, b = e.touches[0], up = Math.abs(b.clientY - a?.clientY);
    if (a && up > 8 && up > Math.abs(b.clientX - a.clientX)) letGo();
  };

  // Computers: stands exactly where the page's cards stood
  useLayoutEffect(() => {
    if (mobile) return;
    const el = root.current, page = el.parentElement;
    const fit = () => {
      const k = page.getBoundingClientRect().width / page.offsetWidth || 1, cs = getComputedStyle(page), r = page.getBoundingClientRect();
      el.style.left = r.left / k + parseFloat(cs.paddingLeft) + "px";
      el.style.width = page.offsetWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + "px";
    };
    fit(); window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [mobile]);

  // ── Coming in ──
  useLayoutEffect(() => {
    document.body.classList.add("reading");
    const el = root.current;
    if (!calm() && mobile) el.animate([{ transform: "translateX(100%)" }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(0.4,0,0.2,1)" });
    else if (!calm() && from?.name) {
      const title = head.current.querySelector(".title-face"), t = title.getBoundingClientRect(), k = el.getBoundingClientRect().width / el.offsetWidth || 1;
      const s = from.name.height / t.height;
      title.animate([
        { transform: `translate(${(from.name.left - t.left) / k}px, ${(from.name.top - t.top) / k}px) scale(${s})` },
        { transform: "none" }], { duration: 520, easing: EASE });
      title.style.transformOrigin = "0 0";
    }
    else if (!calm() && !mobile) // from the Read tab: the page's title fades out first
      head.current.querySelector(".title-face").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 240, fill: "backwards" });
    return () => document.body.classList.remove("reading");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Going back: the same in reverse, a little quicker; the voice carries on ──
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    document.body.classList.remove("reading");
    if (calm()) return onClose();
    if (mobile) { onLeave(); root.current.animate([{ transform: "none" }, { transform: "translateX(100%)" }], { duration: 320, easing: "cubic-bezier(0.4,0,0.2,1)", fill: "forwards" }); setTimeout(onClose, 320); return; }
    const title = head.current.querySelector(".title-face"), t = title.getBoundingClientRect(), k = root.current.getBoundingClientRect().width / root.current.offsetWidth || 1;
    const o = { duration: 380, easing: EASE, fill: "forwards" };
    box.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" });
    for (const b of root.current.querySelectorAll(".rd-pill")) b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" });
    const name = document.querySelector(".track-row.playing .track-title"), row = name?.getBoundingClientRect();
    if (name) { name.style.visibility = "hidden"; setTimeout(() => { name.style.visibility = ""; }, 380); } // one name, not two
    if (row) title.animate([{ transform: "none" }, { transform: `translate(${(row.left - t.left) / k}px, ${(row.top - t.top) / k}px) scale(${row.height / t.height})` }], o);
    if (mobile) win.current.animate([{ opacity: 1 }, { opacity: 0 }], o);
    setTimeout(onClose, 380);
  };
  useEffect(() => { const esc = (e) => { if (e.key === "Escape") close(); }; window.addEventListener("keydown", esc); return () => window.removeEventListener("keydown", esc); }); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { window.addEventListener("bible-books", close); return () => window.removeEventListener("bible-books", close); }); // eslint-disable-line react-hooks/exhaustive-deps

  const chapters = useMemo(() => (items || []).map((it, i) => ({ ...it, i })).filter(it => it.k === "chapter"), [items]);
  const chapter = items?.[now]?.c || 1;
  const go = (c) => { clock.seek(c.w[0] / 100 - 0.05); setPanel(false); setAway(false); };
  // Pressing a word takes the voice there; pressing a verse's number, to the start of the verse
  const pressed = (e) => {
    if (e.detail > 1 || !window.getSelection().isCollapsed) return; // a double press, or choosing text to copy
    const p = document.elementFromPoint(e.clientX, e.clientY)?.closest(".rd-text p");
    if (!p) return;
    const w = e.target.closest("sup") ? 0 : wordAt(p, e.clientX, e.clientY);
    if (w < 0) return;
    const at = items[+p.parentElement.dataset.i].w[w];
    clock.seek(Math.max(0, at / 100 - 0.05));
    setNow(lastBefore(items.length, i => items[i].w[0], at)); // a heading that is not read aloud shares its moment with the next line
    setAway(false);
  };
  const bigger = () => { const n = (size + 1) % SIZES.length; setSize(n); store.set("read:size", n); };

  return (
    <div className="rd" ref={root} style={{ "--rd": SIZES[size], top: from?.top || 0 }}>
      <div className={"rd-head" + (track.title.length > 10 ? " long" : "")} ref={head}>
        {tabs}
        <PageTitle text="" accent={track.title} />
        <div className="rd-tools">
          {chapters.length > 1 && <button className={"rd-pill" + (panel ? " on" : "")} onClick={() => setPanel(!panel)}><span className="rd-long">{track.title === "Psalms" ? "PSALM " : "CHAPTER "}</span><span className="rd-short">{track.title === "Psalms" ? "PS. " : "CH. "}</span>{chapter} <i>▾</i></button>}
          <button className="rd-pill rd-aa" onClick={bigger} title="Text size"><small>A</small>A</button>
        </div>
      </div>
      <div className={mobile ? "card rd-win" : "rd-open"} ref={win}>
        <div className="rd-text" ref={box} onClick={pressed} onWheel={letGo} onTouchStart={(e) => { finger.current = e.touches[0]; }} onTouchMove={fingerMoved}>
          {items?.slice(span[0], span[1]).map((it, n) => { const i = span[0] + n; return <div key={i} data-i={i} className={i === now ? "is-now" : undefined}><Passage item={it} state={i < now ? "was" : i === now ? "now" : "next"} /></div>; })}
        </div>
        {failed && <div className="rd-fail">The words could not be loaded. Check your connection and open this book again.</div>}
        {away && <button className="rd-back" onClick={() => setAway(false)}>↑ BACK TO READING</button>}
        {panel && <div className="rd-panel"><div className="card-title">{track.title}</div><div className="rd-grid">{chapters.map(c => <button key={c.c} className={c.c === chapter ? "on" : ""} onClick={() => go(c)}>{c.c}</button>)}</div></div>}
      </div>
    </div>
  );
}
