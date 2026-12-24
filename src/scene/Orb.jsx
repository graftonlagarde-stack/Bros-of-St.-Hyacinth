import { memo, useEffect, useRef } from "react";
import { glowBox, glowForVideo } from "./orbGlow";
import { PR, needsCanvasForAlpha } from "../lib/browser";

const VIDEO = 343; // on-page size of the video orb
// Safari only. Its live 3D orb is partly see-through, so the cheap glow would show through it.
const GLOW = "blur(0.5px) drop-shadow(0 0 10px #aaff00cc) drop-shadow(0 0 25px #88ff0099) drop-shadow(0 0 55px #55dd0066) drop-shadow(0 0 90px #33aa0033)";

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
  useEffect(() => glowForVideo(video.current, glow.current, VIDEO), []);
  return (
    // one element, because the bubbles after it are placed by counting their neighbours
    <div style={{position:"absolute",inset:0,zIndex:2,pointerEvents:"none"}}>
      <canvas ref={glow} style={centred(glowBox(VIDEO))} />
      <video ref={video} autoPlay muted loop playsInline style={{...centred(VIDEO),borderRadius:"50%",objectFit:"cover",filter:"blur(0.5px)"}}>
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
