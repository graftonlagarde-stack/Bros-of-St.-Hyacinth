import { memo, useEffect, useRef } from "react";
import { glowBox, glowForVideo } from "./orbGlow";
import { PR, needsCanvasForAlpha } from "../lib/browser";

const VIDEO = 343; // on-page size of the video orb
// The original glow. Safari keeps it because its live 3D orb is partly see-through, so the
// cheap glow would show through it; so do browsers that can't do the trick below.
const GLOW = "blur(0.5px) drop-shadow(0 0 10px #aaff00cc) drop-shadow(0 0 25px #88ff0099) drop-shadow(0 0 55px #55dd0066) drop-shadow(0 0 90px #33aa0033)";

// The glow reaches far past the orb. Its canvas is the size of the orb and only the picture
// spills out, like a shadow. A canvas as large as the glow would count as part of the page,
// so short pages would scroll.
const cheapGlow = !!window.CSS?.supports?.("object-view-box", "inset(1%)") && CSS.supports("overflow-clip-margin", "content-box");
const SPILL = {overflow:"visible",objectViewBox:`inset(${(glowBox(VIDEO) - VIDEO) / 2 / glowBox(VIDEO) * 100}%)`};

const centred = (size) => ({position:"absolute",width:size,height:size,left:"50%",top:"50%",transform:"translate(-50%,-50%)",pointerEvents:"none",zIndex:2});

function LiveOrb() {
  const ref = useRef(null);
  useEffect(() => {
    let stop = null, gone = false;
    import("./liveOrb").then(({ startOrb }) => { if (!gone) stop = startOrb(ref.current); }).catch((e) => console.warn("Orb load:", e));
    return () => { gone = true; stop?.(); };
  }, []);
  return <canvas ref={ref} style={{position:"absolute",inset:0,width:"100%",height:"100%",borderRadius:"50%",pointerEvents:"none",zIndex:2,filter:GLOW}} />;
}

function VideoOrb() {
  const video = useRef(null), glow = useRef(null);
  useEffect(() => cheapGlow ? glowForVideo(video.current, glow.current, VIDEO) : undefined, []);
  return (
    // one element, because the bubbles after it are placed by counting their neighbours
    <div style={{position:"absolute",inset:0,zIndex:2,pointerEvents:"none"}}>
      {cheapGlow && <canvas ref={glow} style={{...centred(VIDEO),...SPILL}} />}
      <video ref={video} autoPlay muted loop playsInline style={{...centred(VIDEO),borderRadius:"50%",objectFit:"cover",filter:cheapGlow ? "blur(0.5px)" : GLOW}}>
        <source src={PR+"Hyacinth_Sphere.webm"} type="video/webm" />
      </video>
    </div>
  );
}

// The orb never re-renders once it is up, whatever the page does.
export const Orb = memo(function Orb() {
  return (
    <>
      <div className="xbox-orb" />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(circle at 50% 55%, transparent 30%, rgba(0,5,0,0.5) 62%, rgba(0,0,0,0.80) 100%)",zIndex:1,pointerEvents:"none"}} />
      {needsCanvasForAlpha
        ? <LiveOrb />
        : <VideoOrb />
      }
      <div className="xbox-bubble" />
      <div className="xbox-bubble" />
      <div className="xbox-bubble" />
      <div className="xbox-bubble" />
      <div className="xbox-bubble" />
    </>
  );
});

// Instrument marks around the orb, above and below the menu (computers only)
const arc = (r, from, to) => {
  const p = (d) => [r * Math.cos((d * Math.PI) / 180), r * Math.sin((d * Math.PI) / 180)].map((n) => n.toFixed(2)).join(" ");
  return `M${p(from)}A${r} ${r} 0 0 1 ${p(to)}`;
};
export const OrbDial = memo(function OrbDial() {
  return (
    <svg className="orb-dial" viewBox="-270 -270 540 540" fill="none" aria-hidden="true">
      <g stroke="#88ff00" strokeWidth="2" opacity="0.6"><path d={arc(238, -74, -51)} /><path d={arc(238, 51, 66)} /></g>
      <g stroke="#00ffcc" strokeWidth="7" strokeDasharray="1.5 7" opacity="0.45"><path d={arc(252, -80, -52)} /><path d={arc(252, 52, 62)} /></g>
    </svg>
  );
});
