import { memo, useEffect, useRef } from "react";
import { PR, needsCanvasForAlpha } from "../lib/browser";

const GLOW = "blur(0.5px) drop-shadow(0 0 10px #aaff00cc) drop-shadow(0 0 25px #88ff0099) drop-shadow(0 0 55px #55dd0066) drop-shadow(0 0 90px #33aa0033)";

function LiveOrb() {
  const ref = useRef(null);
  useEffect(() => {
    let stop = null, gone = false;
    import("./liveOrb").then(({ startOrb }) => { if (!gone) stop = startOrb(ref.current); }).catch((e) => console.warn("Orb load:", e));
    return () => { gone = true; stop?.(); };
  }, []);
  return <canvas ref={ref} style={{position:"absolute",inset:0,width:"100%",height:"100%",borderRadius:"50%",pointerEvents:"none",zIndex:2,filter:GLOW}} />;
}

// The orb never re-renders once it is up, whatever the page does.
export const Orb = memo(function Orb() {
  return (
    <>
      <div className="xbox-orb" />
      <div style={{position:"absolute",inset:0,borderRadius:"50%",background:"radial-gradient(circle at 50% 55%, transparent 30%, rgba(0,5,0,0.5) 62%, rgba(0,0,0,0.80) 100%)",zIndex:1,pointerEvents:"none"}} />
      {needsCanvasForAlpha
        ? <LiveOrb />
        : <video autoPlay muted loop playsInline
            style={{position:"absolute",width:"343px",height:"343px",left:"50%",top:"50%",transform:"translate(-50%,-50%)",borderRadius:"50%",objectFit:"cover",pointerEvents:"none",zIndex:2,filter:GLOW}}>
            <source src={PR+"Hyacinth_Sphere.webm"} type="video/webm" />
          </video>
      }
      <div className="xbox-bubble" />
      <div className="xbox-bubble" />
      <div className="xbox-bubble" />
      <div className="xbox-bubble" />
      <div className="xbox-bubble" />
    </>
  );
});
