import { useEffect, useLayoutEffect, useRef, useState } from "react";

// A long conversation stays light: messages are kept in blocks, and a block far off the
// screen is replaced by an empty space of exactly its height until it comes near again.
const SIZE = 25;            // messages in a block
const NEAR = "2500px 0px";  // how far off the screen a block is still drawn

// Gives each message a block for good, so a block's contents never shift as new messages
// arrive at one end and older ones at the other. `blocks` remembers: message id -> block.
export function intoChunks(messages, blocks) {
  const count = new Map();
  let first = -1, last = -1;
  messages.forEach((m, i) => {
    const b = blocks.get(m.id);
    if (b === undefined) return;
    if (first < 0) first = i;
    last = i;
    count.set(b, (count.get(b) || 0) + 1);
  });
  const put = (m, b) => { blocks.set(m.id, b); count.set(b, (count.get(b) || 0) + 1); };
  if (first < 0) messages.forEach((m, i) => put(m, -Math.floor(i / SIZE)));
  else {
    for (let i = first - 1; i >= 0; i--) {          // newer than all known
      const b = blocks.get(messages[i + 1].id);
      put(messages[i], count.get(b) >= SIZE ? b + 1 : b);
    }
    for (let i = first; i < messages.length; i++) { // in between, then older than all known
      if (blocks.has(messages[i].id)) continue;
      const b = blocks.get(messages[i - 1].id);
      put(messages[i], i > last && count.get(b) >= SIZE ? b - 1 : b);
    }
  }
  const chunks = [];
  messages.forEach((m, i) => {
    const b = blocks.get(m.id), c = chunks[chunks.length - 1];
    if (c && c.key === b) c.end = i + 1;
    else chunks.push({ key: b, start: i, end: i + 1 });
  });
  return chunks;
}

function Chunk({ start, end, gap, renderRow, scroller, width, onShown, id }) {
  const ref = useRef(null);
  const [space, setSpace] = useState(null); // height while empty; null = drawn

  // A different width means different heights: draw it, and measure afresh when it goes
  const [drawnAt, setDrawnAt] = useState(width);
  if (drawnAt !== width) { setDrawnAt(width); if (space !== null) setSpace(null); }

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      const near = entries[entries.length - 1].isIntersecting;
      setSpace(was => near ? null : was ?? parseFloat(getComputedStyle(el).height));
    }, { root: scroller.current, rootMargin: NEAR });
    io.observe(el);
    return () => io.disconnect();
  }, [scroller, width]);

  useLayoutEffect(() => {
    onShown(id, space === null);
    return () => onShown(id, false);
  }, [id, space, onShown]);

  const rows = [];
  if (space === null) for (let i = start; i < end; i++) rows.push(renderRow(i));
  return (
    <div ref={ref} style={{ display: "flex", flexDirection: "column-reverse", gap, flexShrink: 0, height: space ?? undefined }}>
      {rows}
    </div>
  );
}

// The rows of one chat, newest first, for a column-reverse container.
//   scroller: ref to the element that scrolls;  shown: ref the blocks now drawn are kept in
export function MessageChunks({ chunks, gap = 0, renderRow, scroller, shown }) {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scroller]);
  const [onShown] = useState(() => (id, on) => { on ? shown.current.add(id) : shown.current.delete(id); });
  return chunks.map(c => (
    <Chunk key={c.key} id={c.key} start={c.start} end={c.end} gap={gap} renderRow={renderRow}
      scroller={scroller} width={width} onShown={onShown} />
  ));
}
