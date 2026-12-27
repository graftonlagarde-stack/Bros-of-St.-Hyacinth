import { PERMANENT_TRACKS } from "./tracks";
import PageTitle from "../../components/PageTitle";
import { lazy, Suspense, useEffect, useRef } from "react";
import { useIsMobile } from "../../lib/hooks";
import BibleTabs from "./BibleTabs";
import { mayPeek, peeked } from "./swipeHint";
import { canRead, loadBook } from "./readBooks";

const ReadAlong = lazy(() => import("./ReadAlong"));

// ─── AUDIO PAGE ───────────────────────────────────────────────────────────────
export function AudioPage({ currentTrack, setCurrentTrack, isPlaying, setIsPlaying, reading, setReading, shown }) {
  const tracks = PERMANENT_TRACKS;

  // Pressing a book starts it and opens its words
  const play = (track, e) => {
    if (currentTrack?.id !== track.id) setCurrentTrack(track);
    setIsPlaying(true);
    openReader(e.currentTarget);
  };

  // Have the words of the chosen book ready before the page slides over
  useEffect(() => { if (canRead(currentTrack)) { import("./ReadAlong"); loadBook(currentTrack).catch(() => {}); } }, [currentTrack]);
  // Next or previous led to a book without words yet, or the page is left: back to the list
  useEffect(() => { if (reading && !canRead(currentTrack)) { document.body.classList.remove("reading"); setReading(null); } }, [currentTrack, reading, setReading]);
  useEffect(() => () => setReading(null), [setReading]);

  const page = useRef(null);
  const isMobile = useIsMobile();
  function openReader(row) {
    setReading({
      name: row?.querySelector(".track-title").getBoundingClientRect(),
      top:  isMobile ? page.current.closest(".main").scrollTop : 0,
    });
  }
  // The peek (see swipeHint.js)
  const list = useRef(null);
  useEffect(() => {
    if (!isMobile || !shown || reading || !mayPeek()) return;
    const id = setTimeout(() => {
      if (!mayPeek()) return;
      peeked();
      const el = list.current, o = { duration: 1500 }, out = { transform: "translateX(-64px)" };
      el.classList.add("peeking");
      const move = el.animate([
        { transform: "none", easing: "cubic-bezier(.3,0,.1,1)" }, { ...out, offset: .38 },
        { ...out, offset: .56, easing: "cubic-bezier(.4,0,.2,1)" }, { transform: "none" }], o);
      move.onfinish = move.oncancel = () => el.classList.remove("peeking");
      const [books, words] = page.current.querySelectorAll(".bible-pill > div");
      books.animate([{ width: "18px" }, { width: "12px", offset: .38 }, { width: "12px", offset: .56 }, { width: "18px" }], o);
      words.animate([{ width: "6px" }, { width: "12px", background: "#88ff00", offset: .38 }, { width: "12px", background: "#88ff00", offset: .56 }, { width: "6px" }], o);
    }, 900);
    return () => clearTimeout(id);
  }, [isMobile, shown, reading]);
  const toBooks = () => window.dispatchEvent(new Event("bible-books"));

  return (
    <div ref={page} className={"page bible" + (reading ? " bible-reading" : "")} style={{position:"relative"}}>
      {isMobile && <BibleTabs reading={!!reading} isMobile onBooks={toBooks} onRead={() => openReader()} />}
      {reading && <Suspense fallback={null}><ReadAlong track={currentTrack} from={reading} isPlaying={isPlaying} onClose={() => setReading(null)} tabs={!isMobile && <BibleTabs reading onBooks={toBooks} />} /></Suspense>}
      <div className="bible-list" ref={list}>
      {isMobile && <div className="card bible-next" aria-hidden="true"><p><sup>1</sup>In the days of one of the judges, when the judges ruled, there came a famine in the land.</p><p><sup>2</sup>He was named Elimelech, and his wife, Noemi: and his two sons.</p><p><sup>3</sup>And Elimelech the husband of Noemi died: and she remained with her sons.</p></div>}
      {!isMobile && <BibleTabs reading={false} onRead={() => openReader()} />}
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
                onClick={(e) => play(t, e)}>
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
                onClick={(e) => play(t, e)}>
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
    </div>
  );
}
