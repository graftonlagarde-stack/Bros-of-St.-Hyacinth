import { useEffect, useRef, useState } from "react";

export function usePolling(callback, intervalMs, active = true) {
  const cbRef = useRef(callback);
  useEffect(() => { cbRef.current = callback; }, [callback]);
  useEffect(() => {
    if (!active) return;
    let timerId = null;
    const tick = () => {
      if (document.visibilityState !== "hidden") cbRef.current();
      timerId = setTimeout(tick, intervalMs);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") cbRef.current();
    };
    timerId = setTimeout(tick, intervalMs);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearTimeout(timerId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [intervalMs, active]);
}

export const useIsMobile = () => {
  const [mobile, setMobile] = useState(() => window.innerWidth <= 768);
  useEffect(() => {
    const fn = () => setMobile(window.innerWidth <= 768);
    window.addEventListener("resize", fn);
    return () => window.removeEventListener("resize", fn);
  }, []);
  return mobile;
};

// Runs onShow / onHide at the moment `visible` flips (never on first render).
// Replaces the per-frame requestAnimationFrame polling the backdrops used to do.
export function useVisibilityChange(visible, onShow, onHide) {
  const wasRef  = useRef(visible);
  const showRef = useRef(onShow); showRef.current = onShow;
  const hideRef = useRef(onHide); hideRef.current = onHide;
  useEffect(() => {
    if (visible && !wasRef.current) showRef.current?.();
    else if (!visible && wasRef.current) hideRef.current?.();
    wasRef.current = visible;
  }, [visible]);
}

// onPlay handler for backdrop videos: an autoplaying video whose page isn't open
// is paused straight away, so hidden pages don't decode video in the background.
// The page's own show logic restarts it from frame 0 when the page opens.
export const pauseIfHidden = (visibleRef) => (e) => {
  if (!visibleRef.current) e.currentTarget.pause();
};
