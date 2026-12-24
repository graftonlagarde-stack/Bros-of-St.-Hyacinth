import { useEffect, useRef } from "react";

// Invisible marker rendered as the LAST child of a column-reverse message list
// (i.e. visually at the very top). When it scrolls into view it asks for the
// next page of older messages. `count` changes after each page loads, which
// re-arms the observer so a still-visible marker keeps loading until the
// viewport is filled or history runs out.
export function LoadOlderSentinel({ hasMore, loading, count, onLoad }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !hasMore || loading) return;
    if (typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) onLoad();
    }, { rootMargin: "300px 0px 300px 0px" });
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loading, count, onLoad]);
  if (!hasMore && !loading) return null;
  return (
    <div ref={ref} style={{ minHeight: 24, textAlign: "center", color: "var(--muted)", fontSize: 11, padding: 6, flexShrink: 0 }}>
      {loading ? "Loading earlier messages…" : ""}
    </div>
  );
}
