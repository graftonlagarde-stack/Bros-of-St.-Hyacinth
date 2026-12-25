import { useEffect, useState } from "react";
import { API_BASE, api } from "../../lib/api";

// ─── LINK PREVIEW ────────────────────────────────────────────────────────────
export const URL_REGEX = /https?:\/\/[^\s<>"']+/g;

export function extractUrls(text) {
  return text ? [...new Set(text.match(URL_REGEX) || [])] : [];
}

export function LinkPreview({ url, onLoad }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const token = api.getToken();
    fetch(`${API_BASE}/api/link-preview?url=${encodeURIComponent(url)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(r => r.json())
      .then(d => {
        if (!cancelled && d.title) { setData(d); }
        else if (!cancelled) setFailed(true);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [url]);

  // Scroll to bottom whenever preview card appears (text-only, no image)
  useEffect(() => {
    if (data && !data.image && onLoad) onLoad();
  }, [data]);

  if (failed || !data) return null;

  return (
    <a href={url} target="_blank" rel="noopener noreferrer"
      style={{ display:"block", marginTop:8, textDecoration:"none",
        background:"rgba(0,0,0,0.45)", border:"1px solid rgba(136,255,0,0.2)",
        borderLeft:"3px solid rgba(136,255,0,0.6)", borderRadius:10,
        overflow:"hidden", color:"inherit", cursor:"pointer" }}
      onClick={e => e.stopPropagation()}>
      {data.image && (
        <img src={data.image} alt="" style={{ width:"100%", maxHeight:140, objectFit:"cover", display:"block" }}
          onLoad={() => { if (onLoad) onLoad(); }}
          onError={e => { e.target.style.display = "none"; if (onLoad) onLoad(); }} />
      )}
      <div style={{ padding:"8px 10px" }}>
        {data.siteName && (
          <div style={{ fontSize:10, color:"rgba(136,255,0,0.7)", fontFamily:"'Orbitron',sans-serif",
            letterSpacing:1, marginBottom:3, textTransform:"uppercase" }}>
            {data.siteName}
          </div>
        )}
        <div style={{ fontSize:13, fontWeight:700, color:"#e8f8e8", lineHeight:1.3, marginBottom:3 }}>
          {data.title.length > 80 ? data.title.slice(0, 80) + "…" : data.title}
        </div>
        {data.description && (
          <div style={{ fontSize:11, color:"rgba(200,220,200,0.7)", lineHeight:1.4 }}>
            {data.description.length > 120 ? data.description.slice(0, 120) + "…" : data.description}
          </div>
        )}
        <div style={{ fontSize:10, color:"rgba(136,255,0,0.45)", marginTop:4 }}>{data.domain}</div>
      </div>
    </a>
  );
}
