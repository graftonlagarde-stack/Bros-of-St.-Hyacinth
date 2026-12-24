// How the site fits a computer window.
// It was composed for a window of about 1440 × 800. Bigger windows show that same
// picture larger ("k" is how much). A window that is wider than that shape has room
// to spare beside the page: the page then stands next to the menu, and the figure
// moves out from behind it to a stage of his own on the right.
// All measurements are in the site's own pixels, before enlarging. Phones: no change.
const BASE_W = 1440, BASE_H = 800, MENU = 360, PAD = 48;
const canScale = !!window.CSS?.supports?.("zoom", "1");
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export function uiLayout(w = window.innerWidth, h = window.innerHeight) {
  if (w <= 768) return { mobile: true, k: 1, W: w, H: h, open: 0 };
  const k = canScale ? Math.max(1, Math.min(2.5, w / BASE_W, h / BASE_H)) : 1;
  const W = w / k, H = h / k;
  const spare = Math.max(0, W - 1800); // on the very widest windows everything spreads out a little
  const page = Math.min(1240, Math.max(1000 - 80 * smooth((W - BASE_W) / 120), Math.min(1000, W - 682)) + spare * 0.4);
  const left = 400 + spare * 0.2;
  const edge = left + page - PAD; // where the page's cards end
  return {
    mobile: false, k, W, H, page, left, edge,
    wide: W > BASE_W + 0.5,
    open: smooth((W - BASE_W) / 160), // 0: figure behind the page, 1: on his own stage
    stage: (edge + W) / 2,            // the middle of that stage
    room: W - edge,                   // and its width
  };
}

// Hands the numbers to the stylesheet
export function applyUi() {
  const u = uiLayout(), root = document.documentElement, s = root.style;
  root.classList.toggle("ui-wide", !!u.wide);
  s.setProperty("--ui", u.k);
  s.setProperty("--page-w", u.wide ? u.page + "px" : "1000px");
  s.setProperty("--page-left", u.wide ? u.left - MENU + "px" : "auto");
  s.setProperty("--chat-right", u.wide ? u.W - u.edge - 28 + "px" : "0px");
}
applyUi();
window.addEventListener("resize", applyUi);
