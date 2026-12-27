import { PERMANENT_TRACKS } from "./tracks";
import PageTitle from "../../components/PageTitle";
import { lazy, Suspense, useEffect } from "react";
import { canRead, loadBook } from "./readBooks";

const ReadAlong = lazy(() => import("./ReadAlong"));

// ─── AUDIO PAGE ───────────────────────────────────────────────────────────────
export function AudioPage({ currentTrack, setCurrentTrack, isPlaying, setIsPlaying, reading, setReading }) {
  const tracks = PERMANENT_TRACKS;

  const play = (track) => {
    if (currentTrack?.id === track.id) setIsPlaying(!isPlaying);
    else { setCurrentTrack(track); setIsPlaying(true); }
  };

  // Have the words of the chosen book ready before "Read along" is pressed
  useEffect(() => { if (canRead(currentTrack)) { import("./ReadAlong"); loadBook(currentTrack).catch(() => {}); } }, [currentTrack]);
  // Next or previous led to a book without words yet, or the page is left: back to the list
  useEffect(() => { if (reading && !canRead(currentTrack)) { document.body.classList.remove("reading"); setReading(null); } }, [currentTrack, reading, setReading]);
  useEffect(() => () => setReading(null), [setReading]);

  const openReader = (e) => {
    e.stopPropagation();
    const row = e.currentTarget.closest(".track-row"), scroller = row.closest(".main");
    setReading({
      name: row.querySelector(".track-title").getBoundingClientRect(),
      card: row.closest(".card").getBoundingClientRect(),
      top:  window.innerWidth <= 768 ? scroller.scrollTop : 0,
    });
  };

  return (
    <div className={"page" + (reading ? " bible-reading" : "")} style={{position:"relative"}}>
      {reading && <Suspense fallback={null}><ReadAlong track={currentTrack} from={reading} isPlaying={isPlaying} onClose={() => setReading(null)} /></Suspense>}
      <PageTitle text="HOLY" accent="BIBLE" />
      <div className="page-sub">&ldquo;Ignorance of Scripture is ignorance of Christ.&rdquo; &mdash; St. Jerome</div>

      <div className="bible-grid" style={{display:"grid", gridTemplateColumns:"1fr 1fr", gap:20}}>

        <div className="card" style={{background:"linear-gradient(160deg,rgba(0,22,13,0.55) 0%,rgba(0,7,4,0.35) 50%,rgba(0,3,2,0.42) 100%)"}}>
          <div style={{marginBottom:12}}>
            <div className="card-title" style={{marginBottom:0}}>Old Testament</div>
          </div>
          {tracks.filter(t => t.id <= 46).map((t, i) => {
            const active = currentTrack?.id === t.id;
            return (
              <div key={t.id} className={`track-row ${active ? "playing" : ""}`}
                style={{display:"flex", alignItems:"center", cursor:"pointer"}}
                onClick={() => play(t)}>
                <div className="track-num" style={{color: active && isPlaying ? "var(--accent)" : "var(--muted)"}}>
                  {active && isPlaying
                    ? <svg width="13" height="13" viewBox="0 0 13 13" style={{display:"block",filter:"drop-shadow(0 0 4px #00ff99)"}}>
                        <polygon points="2,1 12,6.5 2,12" fill="#00ff99"/>
                      </svg>
                    : i + 1}
                </div>
                <div style={{flex:1}}>
                  <div className="track-title" style={{fontSize:14, fontWeight:600}}>{t.title}</div>
                </div>
                {active && (canRead(t)
                  ? <button className="rd-pill rd-open-it" onClick={openReader}>READ ALONG</button>
                  : <div style={{fontSize:11, color:"var(--accent)", fontWeight:600, marginRight:8}}>
                      {isPlaying ? "NOW PLAYING" : "PAUSED"}
                    </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="card" style={{background:"linear-gradient(160deg,rgba(0,22,13,0.55) 0%,rgba(0,7,4,0.35) 50%,rgba(0,3,2,0.42) 100%)"}}>
          <div style={{marginBottom:12}}>
            <div className="card-title" style={{marginBottom:0}}>
              New Testament
              <span style={{marginLeft:"auto", fontFamily:"'Rajdhani',sans-serif", fontSize:12, fontWeight:500, letterSpacing:0.3, lineHeight:1, textTransform:"none", textShadow:"none", color:"rgba(190,255,215,0.75)"}}>Read by an AI voice</span>
            </div>
          </div>
          {tracks.filter(t => t.id >= 47).map((t, i) => {
            const active = currentTrack?.id === t.id;
            return (
              <div key={t.id} className={`track-row ${active ? "playing" : ""}`}
                style={{display:"flex", alignItems:"center", cursor:"pointer"}}
                onClick={() => play(t)}>
                <div className="track-num" style={{color: active && isPlaying ? "var(--accent)" : "var(--muted)"}}>
                  {active && isPlaying
                    ? <svg width="13" height="13" viewBox="0 0 13 13" style={{display:"block",filter:"drop-shadow(0 0 4px #00ff99)"}}>
                        <polygon points="2,1 12,6.5 2,12" fill="#00ff99"/>
                      </svg>
                    : i + 47}
                </div>
                <div style={{flex:1}}>
                  <div className="track-title" style={{fontSize:14, fontWeight:600}}>{t.title}</div>
                </div>
                {active && (canRead(t)
                  ? <button className="rd-pill rd-open-it" onClick={openReader}>READ ALONG</button>
                  : <div style={{fontSize:11, color:"var(--accent)", fontWeight:600, marginRight:8}}>
                      {isPlaying ? "NOW PLAYING" : "PAUSED"}
                    </div>
                )}
              </div>
            );
          })}
        </div>

      </div>

      {/* Attribution footnote */}
      <div style={{
        marginTop:32, paddingTop:16, borderTop:"1px solid rgba(136,255,0,0.07)",
        color:"var(--muted)", fontSize:10, lineHeight:1.7, letterSpacing:0.3,
      }}>
        <div style={{marginBottom:6, fontFamily:"'Orbitron',sans-serif", fontSize:9, letterSpacing:2, textTransform:"uppercase"}}>
          Attributions
        </div>
        <div><span style={{color:"var(--text)"}}>Audio recordings:</span>{" "}
          <a href="https://www.youtube.com/@TraditionalCatholicAudiobooks" target="_blank" rel="noreferrer"
            style={{color:"var(--muted)",textDecoration:"underline"}}>Traditional Catholic Audiobooks</a>
        </div>
        <div><span style={{color:"var(--text)"}}>3D models:</span>{" "}
          <a href="https://free3d.com/3d-model/male-base-mesh-arshlevon-sizes-22492.html" target="_blank" rel="noreferrer"
            style={{color:"var(--muted)",textDecoration:"underline"}}>Male Base Mesh by arshlevon — free3d.com</a>
        </div>
      </div>

    </div>
  );
}
