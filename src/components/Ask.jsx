import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// The site's own "are you sure?" window, in place of the browser's.
//   if (!await ask({ title, text, yes: "Delete", danger: true })) return;
// Cancel, Escape or a press outside answers no.
let show = null;
export const ask = (question) => new Promise(resolve => show ? show({ ...question, resolve }) : resolve(false));

export function AskWindow() {
  const [q, setQ] = useState(null);
  const open = useRef(null), box = useRef(null), before = useRef(null);
  const answer = (yes) => {
    const asked = open.current;
    if (!asked) return;           // already answered
    open.current = null; setQ(null);
    asked.resolve(yes);
  };
  useEffect(() => {
    show = (next) => { answer(false); open.current = next; setQ(next); };
    return () => { show = null; answer(false); };
  }, []);
  useEffect(() => {
    if (!q) return;
    before.current = document.activeElement;
    const [no, yes] = box.current.querySelectorAll("button");
    no.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); answer(false); }
      else if (e.key === "Tab") { e.preventDefault(); (document.activeElement === no ? yes : no).focus(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); before.current?.focus?.({ preventScroll: true }); };
  }, [q]);

  // Straight onto the page body, so that nothing on the page moves or clips it
  return q && createPortal(
    <div className="ask-back" onClick={() => answer(false)}>
      <div ref={box} className={`ask${q.danger ? " ask-danger" : ""}`} role="alertdialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby="ask-text" onClick={e => e.stopPropagation()}>
        <div id="ask-title" className="ask-title">{q.title}</div>
        <div id="ask-text" className="ask-text">{q.text}</div>
        <div className="ask-buttons">
          <button className="btn btn-ghost" onClick={() => answer(false)}>Cancel</button>
          <button className={`btn ${q.danger ? "ask-red" : "btn-primary"}`} onClick={() => answer(true)}>{q.yes}</button>
        </div>
      </div>
    </div>, document.body);
}
