// The glow around the orb. It used to be four large CSS shadows on the orb itself,
// which the browser recalculated at full screen sharpness for every frame: the single
// biggest cost on the site. These are the same four shadows, taken from the same
// picture, but worked out on a small canvas and scaled up. A blur has no fine detail
// to lose, so it looks the same.
const SHADOWS = [[10, "#aaff00cc"], [25, "#88ff0099"], [55, "#55dd0066"], [90, "#33aa0033"]];
const K = 0.25, REACH = 300, EVERY_MS = 1000 / 15; // small canvas scale; how far the glow spreads
export const glowBox = (size) => size + REACH * 2;  // on-page size of the orb with its glow

// Returns a function that draws the glow of `orb` (the video, shown as a disc `size` wide)
function makeGlow(orb, canvas, box) {
  const size = (box - REACH * 2) * K, inset = REACH * K, N = Math.round(box * K), FAR = N * 3;
  const make = () => { const c = document.createElement("canvas"); c.width = c.height = N; return c.getContext("2d"); };
  const out = canvas.getContext("2d"), glow = make(), whole = make();
  canvas.width = canvas.height = N;

  return () => {
    glow.clearRect(0, 0, N, N);
    for (const [blur, color] of SHADOWS) {
      // the orb with the glow so far...
      whole.clearRect(0, 0, N, N);
      whole.drawImage(glow.canvas, 0, 0);
      whole.save();
      whole.beginPath(); whole.arc(N / 2, N / 2, size / 2, 0, Math.PI * 2); whole.clip();
      whole.drawImage(orb, inset, inset, size, size);
      whole.restore();
      // ...casts the next shadow, which goes underneath (only the shadow is drawn:
      // the thing casting it is placed far outside the canvas)
      glow.save();
      glow.globalCompositeOperation = "destination-over";
      glow.shadowColor = color;
      glow.shadowBlur = blur * 2 * K;
      glow.shadowOffsetX = FAR;
      glow.drawImage(whole.canvas, -FAR, 0);
      glow.restore();
    }
    out.clearRect(0, 0, N, N);
    out.drawImage(glow.canvas, 0, 0);
  };
}

export function glowForVideo(video, canvas, size) {
  const draw = makeGlow(video, canvas, glowBox(size));
  let raf = 0, last = 0, seen = -1;
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    if (now - last < EVERY_MS || video.readyState < 2 || video.currentTime === seen) return;
    last = now; seen = video.currentTime;
    draw();
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}
