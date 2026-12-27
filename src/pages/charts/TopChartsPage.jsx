import { useEffect, useState } from "react";
import { PillScrollText } from "../../components/PillScrollText";
import { useIsMobile, usePolling } from "../../lib/hooks";
import { api } from "../../lib/api";
import { useCommunityPrs } from "../../lib/useCommunityPrs";
import { EXERCISES, EXERCISE_GROUPS, EXERCISE_LIST, EXERCISE_MAP, isBwExercise } from "../../lib/exercises";
import { AvatarInitials, AvatarPhoto } from "../../components/Avatar";
import { RankCard } from "./RankCard";
import { formatDuration } from "../../lib/format";
import { useSwipePeek } from "../../lib/swipePeek";
import PageTitle from "../../components/PageTitle";

// ─── TOP CHARTS PAGE ──────────────────────────────────────────────────────────
export function TopChartsPage({ username, currentUser, mobileScreen, onHasChapter, onGoToWorkout, shown }) {
  const [chartEx, setChartEx]           = useState("Bench Press");
  const [chartGroup, setChartGroup]     = useState("Chest");
  const [chartsTabInternal, setChartsTabInternal] = useState("global");
  const isMobileTC = useIsMobile();
  const chartsTab = (isMobileTC && mobileScreen !== null)
    ? (mobileScreen === "chapter" ? "chapter" : "global")
    : chartsTabInternal;
  const setChartsTab = (val) => { if (!isMobileTC) setChartsTabInternal(val); };
  const [membership, setMembership]     = useState(null);
  const [chapterCommunityPrs, setChapterCommunityPrs] = useState([]);
  const [chapterUsersLoading, setChapterUsersLoading] = useState(false);

  const { communityPrs, myPrs }         = useCommunityPrs(username);
  // Body-weight-adjusted exercises (e.g. Weighted Pull-up) can't be ranked until the user logs a body weight
  const [hasBodyWeight, setHasBodyWeight] = useState(true); // assume yes until loaded, avoids a flash of the prompt
  useEffect(() => {
    api.getBodyWeights().then(d => setHasBodyWeight((d.entries || []).length > 0)).catch(() => {});
  }, [username]);
  const needsBodyWeight = isBwExercise(chartEx) && !hasBodyWeight;
  const chartExDef = EXERCISE_MAP[chartEx] || EXERCISES[0];
  const isBodyweightChart = chartExDef.type === "bodyweight";
  const isDurationChart   = chartExDef.type === "duration";

  useEffect(() => {
    api.getMyMembership().then(m => {
      if (m && m.status === "approved") {
        setMembership(m);
        if (onHasChapter) onHasChapter(true);
      }
    }).catch(() => {});
  }, [username]);

  useEffect(() => {
    if (!membership) return;
    setChapterUsersLoading(true);
    api.getChapterCommunityUsers(membership.chapter_id)
      .then(setChapterCommunityPrs)
      .catch(() => {})
      .finally(() => setChapterUsersLoading(false));
  }, [membership]);

  usePolling(() => {
    if (!membership) return;
    api.getChapterCommunityUsers(membership.chapter_id).then(setChapterCommunityPrs).catch(() => {});
  }, 45000);

  // Unified leaderboard builder using PR data
  const buildLeaderboard = (exercise, communityData, myPrMap) => {
    const entries = [];
    const myVal = myPrMap?.[exercise];
    if (myVal != null && myVal > 0) entries.push({ name: username, weight: myVal, isMe: true, avatarUrl: currentUser?.avatarUrl || null });
    (communityData || []).forEach(u => {
      const v = u.prs?.[exercise];
      if (v != null && v > 0) entries.push({ name: u.name, weight: v, isMe: false, avatarUrl: u.avatarUrl || null });
    });
    return entries.sort((a, b) => b.weight - a.weight);
  };

  const leaders              = buildLeaderboard(chartEx, communityPrs, myPrs);
  const topWeight            = leaders[0]?.weight || 0;
  const chapterLeaders       = buildLeaderboard(chartEx, chapterCommunityPrs, myPrs);
  const chapterTopWeight     = chapterLeaders[0]?.weight || 0;

  // Snapshot table builders (for "All Exercises" card)
  const buildBodyweightLeaderboard      = (ex) => buildLeaderboard(ex, communityPrs, myPrs);
  const buildChapterLeaderboard         = (ex) => buildLeaderboard(ex, chapterCommunityPrs, myPrs);
  const buildChapterBodyweightLeaderboard = buildChapterLeaderboard;

  const medalColors = ["#ffdd00", "#c0c8d4", "#ff9944"];
  const medalLabels = ["#1", "#2", "#3"];

  const isMobile = useIsMobile();
  const peek = useSwipePeek(isMobile && !!shown && !!membership && chartsTab === "global", { chapter: true });

  return (
    <div className="page" style={{position:"relative"}}>
      <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",flexWrap:"wrap",gap:8,marginBottom:4}}>
        <PageTitle text="TOP" accent="CHARTS" style={{marginBottom:0}} />
        {membership && !isMobile && (
          <div style={{display:"flex",borderBottom:"1px solid rgba(136,255,0,0.12)",alignSelf:"flex-end"}}>
            {["global","chapter"].map(tab => (
              <button key={tab} onClick={()=>setChartsTab(tab)}
                style={{padding:"8px 18px",border:"none",background:"none",cursor:"pointer",
                  fontFamily:"'Orbitron',sans-serif",fontSize:9,letterSpacing:2,textTransform:"uppercase",
                  color: chartsTab===tab ? "#88ff00" : "var(--muted)",
                  borderBottom: chartsTab===tab ? "2px solid #88ff00" : "2px solid transparent",
                  transition:"all 0.2s"}}>
                {tab === "global" ? "Global" : membership.chapter_name}
              </button>
            ))}
          </div>
        )}
        {membership && isMobile && (
          <div className="tab-pill" ref={peek.pill}>
            {["global","chapter"].map(tab => (
              <div key={tab} style={{
                width: chartsTab===tab ? 18 : 6, height:6, borderRadius:3, flexShrink:0,
                background: chartsTab===tab ? "#88ff00" : "rgba(136,255,0,0.25)",
                transition:"all 0.25s ease",
              }} />
            ))}
            <PillScrollText label={chartsTab === "global" ? "GLOBAL" : membership.chapter_name.toUpperCase()} />
          </div>
        )}
      </div>
      <div className="page-sub">&ldquo;Non nobis, Domine, non nobis, sed nomini Tuo da gloriam.&rdquo;</div>

      {/* Two-panel carousel — slides between global (0) and chapter (-50%) on mobile */}
      <div style={{overflow: isMobileTC ? "hidden" : "visible"}}>
        <div ref={peek.track} style={{
          display: isMobileTC && membership ? "flex" : "block",
          width:   isMobileTC && membership ? "200%" : "100%",
          transform: isMobileTC && membership && chartsTab === "chapter" ? "translateX(-50%)" : "translateX(0)",
          transition: isMobileTC && membership ? "transform 0.32s cubic-bezier(0.4,0,0.2,1)" : "none",
          alignItems: "flex-start",
        }}>
          {/* Global panel */}
          <div style={{
            width: isMobileTC && membership ? "50%" : "100%", flexShrink: 0,
            display: !isMobileTC && membership && chartsTab === "chapter" ? "none" : "block",
          }}>
        <div style={{marginBottom:20}}>
          <div className="form-label" style={{marginBottom:6}}>Muscle Group</div>
          <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch",marginBottom:10,paddingBottom:4}}>
            <div className="tab-row" style={{flexWrap:"nowrap",minWidth:"max-content"}}>
              {EXERCISE_GROUPS.map(g => (
                <div key={g} className={`tab ${chartGroup===g?"active":""}`} onClick={() => {
                  setChartGroup(g);
                  const first = EXERCISES.find(e => e.group === g);
                  if (first) setChartEx(first.name);
                }}>{g}</div>
              ))}
            </div>
          </div>
          <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch",paddingBottom:4}}>
            <div className="tab-row" style={{flexWrap:"nowrap",minWidth:"max-content"}}>
              {EXERCISES.filter(e => e.group === chartGroup).map(e => (
                <div key={e.name} className={`tab ${chartEx===e.name?"active":""}`} onClick={() => setChartEx(e.name)}>{e.name}</div>
              ))}
            </div>
          </div>
        </div>

      <RankCard username={username} exercise={chartEx} myPr={myPrs[chartEx]} communityPrs={communityPrs} needsBodyWeight={needsBodyWeight} onGoToWorkout={onGoToWorkout} />

      <div className="card">
        <div className="card-title">
          <span style={{fontFamily:"'Orbitron',sans-serif",fontSize:11,color:"var(--accent)",letterSpacing:2,marginRight:8}}>▲▲▲</span>
          {chartEx} Leaderboard
        </div>
        {leaders.length === 0 ? (
          <div style={{textAlign:"center",padding:"32px 0",color:"var(--muted)"}}>No data yet for this exercise.</div>
        ) : (
          <div style={{display:"flex",flexDirection:"column",gap:10}}>
            {leaders.map((entry, i) => {
              const barPct = topWeight > 0 ? (entry.weight / topWeight) * 100 : 0;
              const isTop = i === 0;
              return (
                <div key={entry.name} style={{
                  background: entry.isMe ? "rgba(181,240,60,0.06)" : "var(--surface2)",
                  border: `1px solid ${entry.isMe ? "var(--accent)" : "var(--border)"}`,
                  borderRadius:10, padding:"14px 18px",
                  position:"relative", overflow:"hidden"
                }}>
                  <div style={{
                    position:"absolute", left:0, top:0, bottom:0,
                    width:`${barPct}%`,
                    background: isTop ? "rgba(181,240,60,0.08)" : "rgba(255,255,255,0.02)",
                    borderRadius:10, transition:"width 0.6s ease", pointerEvents:"none"
                  }} />
                  <div style={{position:"relative",display:"flex",alignItems:"center",gap:14}}>
                    <div style={{fontSize:22,width:30,textAlign:"center"}}>
                      {i < 3 ? <span style={{fontFamily:"'Orbitron',sans-serif",fontWeight:900,fontSize:13,color:medalColors[i],textShadow:`0 0 8px ${medalColors[i]}99`,letterSpacing:1}}>{medalLabels[i]}</span> : <span style={{color:"var(--muted)",fontWeight:700,fontSize:13,fontFamily:"'Orbitron',sans-serif"}}>#{i+1}</span>}
                    </div>
                    {entry.avatarUrl
                      ? <AvatarPhoto src={entry.avatarUrl} alt={entry.name} you={entry.isMe} />
                      : <AvatarInitials name={entry.name} bg={entry.isMe ? "var(--accent)" : "var(--surface)"} color={entry.isMe ? "#000" : "var(--text)"} />
                    }
                    <div style={{flex:1}}>
                      <div style={{fontWeight:700,fontSize:14,color: entry.isMe ? "var(--accent)" : "var(--text)"}}>
                        {entry.name}{entry.isMe ? " (You)" : ""}
                      </div>
                      <div style={{fontSize:11,color:"var(--muted)",marginTop:2}}>
                        {barPct < 100 ? `${Math.round(barPct)}% of top ${isBodyweightChart ? "count" : isDurationChart ? "duration" : "lift"}` : "◈ CURRENT LEADER"}
                      </div>
                    </div>
                    <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:22,fontWeight:900,color: isTop ? "var(--accent)" : "var(--chrome)",letterSpacing:2,textShadow: isTop ? "var(--glow-sm)" : "none"}}>
                      {isDurationChart ? formatDuration(entry.weight) : entry.weight} <span style={{fontSize:11,color:"var(--muted)",fontFamily:"'Rajdhani',sans-serif",fontWeight:400}}>{isDurationChart ? "" : isBodyweightChart ? "reps" : "lbs"}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-title"><span style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,color:"var(--accent)",letterSpacing:2,marginRight:8}}>▐▌</span>All Exercises Snapshot</div>
        <div style={{fontSize:12,color:"var(--muted)",marginBottom:16}}>Top PR across the community for each exercise.</div>
        <table className="log-table">
          <thead><tr><th>Exercise</th><th>Leader</th><th>Top</th></tr></thead>
          <tbody>
            {EXERCISE_LIST.map(ex => {
              const exD = EXERCISE_MAP[ex] || { type: "weighted" };
              const board = buildLeaderboard(ex, communityPrs, myPrs);
              const top = board[0];
              return (
                <tr key={ex}>
                  <td><span className="badge">{ex}</span></td>
                  <td>
                    {top ? (
                      <div style={{display:"flex",alignItems:"center",gap:8}}>
                        {top.avatarUrl
                          ? <AvatarPhoto src={top.avatarUrl} alt={top.name} you={top.isMe} />
                          : <AvatarInitials name={top.name} bg={top.isMe ? "var(--accent)" : "var(--surface)"} color={top.isMe ? "#000" : "var(--text)"} />
                        }
                        <span style={{fontWeight:600,color: top.isMe ? "var(--accent)" : "var(--text)"}}>{top.name}{top.isMe?" (You)":""}</span>
                      </div>
                    ) : <span style={{color:"var(--muted)"}}>—</span>}
                  </td>
                  <td style={{fontWeight:700,color:"var(--accent)"}}>{top ? (exD.type === "duration" ? formatDuration(top.weight) : `${top.weight} ${exD.type === "bodyweight" ? "reps" : "lbs"}`) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
          </div>

          {/* Chapter panel */}
          {membership && (
            <div style={{
              width: isMobileTC ? "50%" : "100%", flexShrink: 0,
              display: !isMobileTC && chartsTab === "global" ? "none" : "block",
            }}>
        {chapterUsersLoading ? (
          <div style={{color:"var(--muted)",fontSize:12,padding:28,textAlign:"center",
            fontFamily:"'Orbitron',sans-serif",letterSpacing:2}}>LOADING…</div>
        ) : (
        <>
        <div style={{marginBottom:20}}>
          <div className="form-label" style={{marginBottom:6}}>Muscle Group</div>
          <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch",marginBottom:10,paddingBottom:4}}>
            <div className="tab-row" style={{flexWrap:"nowrap",minWidth:"max-content"}}>
              {EXERCISE_GROUPS.map(g => (
                <div key={g} className={`tab ${chartGroup===g?"active":""}`} onClick={() => {
                  setChartGroup(g);
                  const first = EXERCISES.find(e => e.group === g);
                  if (first) setChartEx(first.name);
                }}>{g}</div>
              ))}
            </div>
          </div>
          <div style={{overflowX:"auto",WebkitOverflowScrolling:"touch",paddingBottom:4}}>
            <div className="tab-row" style={{flexWrap:"nowrap",minWidth:"max-content"}}>
              {EXERCISES.filter(e => e.group === chartGroup).map(e => (
                <div key={e.name} className={`tab ${chartEx===e.name?"active":""}`} onClick={() => setChartEx(e.name)}>{e.name}</div>
              ))}
            </div>
          </div>
        </div>

        <RankCard username={username} exercise={chartEx} myPr={myPrs[chartEx]} communityPrs={chapterCommunityPrs} needsBodyWeight={needsBodyWeight} onGoToWorkout={onGoToWorkout} />

        <div className="card">
          <div className="card-title">
            <span style={{fontFamily:"'Orbitron',sans-serif",fontSize:11,color:"var(--accent)",letterSpacing:2,marginRight:8}}>▲▲▲</span>
            {chartEx} Leaderboard
            <span style={{fontSize:10,color:"var(--muted)",marginLeft:8,fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>· {membership.chapter_name}</span>
          </div>
          {chapterLeaders.length === 0 ? (
            <div style={{textAlign:"center",padding:"32px 0",color:"var(--muted)"}}>No data yet for this exercise in your chapter.</div>
          ) : (
            <div style={{display:"flex",flexDirection:"column",gap:10}}>
              {chapterLeaders.map((entry, i) => {
                const barPct = chapterTopWeight > 0 ? (entry.weight / chapterTopWeight) * 100 : 0;
                const isTop = i === 0;
                const exD = EXERCISE_MAP[chartEx] || { type: "weighted" };
                return (
                  <div key={entry.name} style={{
                    background: entry.isMe ? "rgba(181,240,60,0.06)" : "var(--surface2)",
                    border: `1px solid ${entry.isMe ? "var(--accent)" : "var(--border)"}`,
                    borderRadius:10, padding:"14px 18px",
                    position:"relative", overflow:"hidden"
                  }}>
                    <div style={{
                      position:"absolute", left:0, top:0, bottom:0,
                      width:`${barPct}%`,
                      background: isTop ? "rgba(181,240,60,0.08)" : "rgba(255,255,255,0.02)",
                      borderRadius:10, transition:"width 0.6s ease", pointerEvents:"none"
                    }} />
                    <div style={{position:"relative",display:"flex",alignItems:"center",gap:14}}>
                      <div style={{fontSize:22,width:30,textAlign:"center"}}>
                        {i < 3
                          ? <span style={{fontFamily:"'Orbitron',sans-serif",fontWeight:900,fontSize:13,color:medalColors[i],textShadow:`0 0 8px ${medalColors[i]}99`,letterSpacing:1}}>{medalLabels[i]}</span>
                          : <span style={{color:"var(--muted)",fontWeight:700,fontSize:13,fontFamily:"'Orbitron',sans-serif"}}>#{i+1}</span>}
                      </div>
                      {entry.avatarUrl
                        ? <AvatarPhoto src={entry.avatarUrl} alt={entry.name} you={entry.isMe} />
                        : <AvatarInitials name={entry.name} bg={entry.isMe ? "var(--accent)" : "var(--surface)"} color={entry.isMe ? "#000" : "var(--text)"} />
                      }
                      <div style={{flex:1}}>
                        <div style={{fontWeight:700,fontSize:14,color: entry.isMe ? "var(--accent)" : "var(--text)"}}>
                          {entry.name}{entry.isMe ? " (You)" : ""}
                        </div>
                        <div style={{fontSize:11,color:"var(--muted)",marginTop:2}}>
                          {barPct < 100 ? `${Math.round(barPct)}% of top ${exD.type === "bodyweight" ? "count" : exD.type === "duration" ? "duration" : "lift"}` : "◈ CURRENT LEADER"}
                        </div>
                      </div>
                      <div style={{fontFamily:"'Orbitron',sans-serif",fontSize:22,fontWeight:900,color: isTop ? "var(--accent)" : "var(--chrome)",letterSpacing:2,textShadow: isTop ? "var(--glow-sm)" : "none"}}>
                        {exD.type === "duration" ? formatDuration(entry.weight) : entry.weight} <span style={{fontSize:11,color:"var(--muted)",fontFamily:"'Rajdhani',sans-serif",fontWeight:400}}>{exD.type === "duration" ? "" : exD.type === "bodyweight" ? "reps" : "lbs"}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-title"><span style={{fontFamily:"'Orbitron',sans-serif",fontSize:10,color:"var(--accent)",letterSpacing:2,marginRight:8}}>▐▌</span>All Exercises Snapshot <span style={{fontSize:10,color:"var(--muted)",marginLeft:8,fontFamily:"'Orbitron',sans-serif",letterSpacing:1}}>· {membership.chapter_name}</span></div>
          <div style={{fontSize:12,color:"var(--muted)",marginBottom:16}}>Top PR across your chapter for each exercise.</div>
          <table className="log-table">
            <thead><tr><th>Exercise</th><th>Leader</th><th>Top</th></tr></thead>
            <tbody>
              {EXERCISE_LIST.map(ex => {
                const exD = EXERCISE_MAP[ex] || { type: "weighted" };
                const board = buildChapterLeaderboard(ex);
                const top = board[0];
                return (
                  <tr key={ex}>
                    <td><span className="badge">{ex}</span></td>
                    <td>
                      {top ? (
                        <div style={{display:"flex",alignItems:"center",gap:8}}>
                          {top.avatarUrl
                            ? <AvatarPhoto src={top.avatarUrl} alt={top.name} you={top.isMe} />
                            : <AvatarInitials name={top.name} bg={top.isMe ? "var(--accent)" : "var(--surface)"} color={top.isMe ? "#000" : "var(--text)"} />
                          }
                          <span style={{fontWeight:600,color: top.isMe ? "var(--accent)" : "var(--text)"}}>{top.name}{top.isMe?" (You)":""}</span>
                        </div>
                      ) : <span style={{color:"var(--muted)"}}>—</span>}
                    </td>
                    <td style={{fontWeight:700,color:"var(--accent)"}}>{top ? (exD.type === "duration" ? formatDuration(top.weight) : `${top.weight} ${exD.type === "bodyweight" ? "reps" : "lbs"}`) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
        )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
