// ─── FIGURE BACKDROP ──────────────────────────────────────────────────────────
// ─── PRE-RENDER PATH ──────────────────────────────────────────────────────────
export const PR = "/Pre-Render/";

// Detect whether this browser needs the canvas+MOV approach for correct alpha.
// Safari (and Safari-engine browsers) support HEVC (hvc1) — Chrome and Firefox don't.
// Safari's <video> element renders WebM alpha incorrectly even though it technically
// supports VP9. The fix: serve MOV and draw frames via canvas instead.
export const needsCanvasForAlpha = (() => {
  const v = document.createElement("video");
  return v.canPlayType('video/mp4; codecs="hvc1"') !== "";
})();
