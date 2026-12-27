import { ask } from "../../components/Ask";
import { useEffect, useRef, useState } from "react";
import { API_BASE } from "../../lib/api";
import { DEFAULT_SECTION_INDEX, RULE_DEFAULTS } from "./ruleDefaults";
import PageTitle from "../../components/PageTitle";

export function RulePage({ user }) {
  const isArchAdmin = user?.role === "arch_admin";
  const [sectionIndex, setSectionIndex] = useState([]); // ordered list of {id, label} — populated from server
  const [contents, setContents]         = useState({});          // { id: html } — populated from server
  const [loaded, setLoaded]             = useState(false); // true once /api/rule has responded
  const [editMode, setEditMode]         = useState(false);
  const [saving, setSaving]             = useState(false);
  const editorRefs   = useRef({});
  const fileInputRef = useRef(null);
  const [imgTarget, setImgTarget]       = useState(null);
  const [renamingId, setRenamingId]     = useState(null); // id of section being renamed
  const [renameVal, setRenameVal]       = useState("");

  // ── Load all data from server ───────────────────────────────────────────────
  useEffect(() => {
    const token = localStorage.getItem("auth_token");
    fetch(`${API_BASE}/api/rule`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(data => {
        // __index__ is a special key storing the section list as JSON.
        // Its absence means this install has never saved a rule page yet —
        // that's the only case where we fall back to the built-in starter text.
        const isFreshInstall = !data.__index__;
        if (isFreshInstall) {
          setSectionIndex(DEFAULT_SECTION_INDEX);
        } else {
          try { setSectionIndex(JSON.parse(data.__index__)); }
          catch (_) { setSectionIndex(DEFAULT_SECTION_INDEX); }
        }
        const merged = isFreshInstall ? { ...RULE_DEFAULTS } : {};
        // Always take the server's value for a section, even an empty string —
        // otherwise cleared-out content would keep falling back to the
        // hardcoded defaults above.
        Object.entries(data).forEach(([k, v]) => { if (k !== "__index__") merged[k] = v; });
        setContents(merged);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  // Populate editors when entering edit mode
  useEffect(() => {
    if (editMode) {
      sectionIndex.forEach(sec => {
        const el = editorRefs.current[sec.id];
        if (el) el.innerHTML = contents[sec.id] ?? "";
      });
    }
  }, [editMode]);

  // ── Persist helpers ─────────────────────────────────────────────────────────
  const apiPut = async (id, content) => {
    const token = localStorage.getItem("auth_token");
    await fetch(`${API_BASE}/api/rule/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ content }),
    });
  };

  const saveAll = async () => {
    setSaving(true);
    // Save section index
    await apiPut("__index__", JSON.stringify(sectionIndex));
    // Save each section content
    for (const sec of sectionIndex) {
      const html = editorRefs.current[sec.id]?.innerHTML ?? contents[sec.id] ?? "";
      await apiPut(sec.id, html);
      setContents(prev => ({ ...prev, [sec.id]: html }));
    }
    setSaving(false);
  };

  // ── Section management ──────────────────────────────────────────────────────
  const addSection = () => {
    const id          = "section_" + Date.now();
    const label       = "New Section";
    const initialHtml = "<p>Enter text here.</p>";
    setSectionIndex(prev => [...prev, { id, label }]);
    setContents(prev => ({ ...prev, [id]: initialHtml }));
    // The new editor div isn't populated by the edit-mode effect (that only
    // runs when editMode itself changes), so seed it directly once it mounts,
    // then scroll to it.
    setTimeout(() => {
      const el = editorRefs.current[id];
      if (el) {
        el.innerHTML = initialHtml;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 100);
  };

  const removeSection = async (id) => {
    if (!await ask({ title: "Delete Section", text: "Delete this section? This cannot be undone.", yes: "Delete", danger: true })) return;
    setSectionIndex(prev => prev.filter(s => s.id !== id));
    setContents(prev => { const n = { ...prev }; delete n[id]; return n; });
    // Also remove from DB
    await apiPut(id, "");
    await apiPut("__index__", JSON.stringify(sectionIndex.filter(s => s.id !== id)));
  };

  const moveSection = (id, dir) => {
    setSectionIndex(prev => {
      const idx  = prev.findIndex(s => s.id === id);
      const next = idx + dir;
      if (next < 0 || next >= prev.length) return prev;
      const arr = [...prev];
      [arr[idx], arr[next]] = [arr[next], arr[idx]];
      return arr;
    });
  };

  const startRename = (id, label) => { setRenamingId(id); setRenameVal(label); };
  const commitRename = () => {
    if (!renameVal.trim()) { setRenamingId(null); return; }
    setSectionIndex(prev => prev.map(s => s.id === renamingId ? { ...s, label: renameVal.trim() } : s));
    setRenamingId(null);
  };

  // ── execCommand wrapper ─────────────────────────────────────────────────────
  const exec = (cmd, val = null) => document.execCommand(cmd, false, val);

  // ── Image insertion ─────────────────────────────────────────────────────────
  const insertImage = (e) => {
    const file = e.target.files?.[0];
    if (!file || !imgTarget) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const el = editorRefs.current[imgTarget];
      if (!el) return;
      el.focus();
      exec("insertImage", ev.target.result);
      el.querySelectorAll("img").forEach(img => {
        img.style.cssText = "max-width:100%;border-radius:4px;margin:8px 0;display:block;";
      });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
    setImgTarget(null);
  };

  // ── Toolbar ─────────────────────────────────────────────────────────────────
  const TB = {
    cursor:"pointer", background:"rgba(136,255,0,0.07)", border:"1px solid rgba(136,255,0,0.2)",
    color:"var(--chrome)", borderRadius:8, padding:"3px 8px", fontSize:12,
    fontFamily:"'Orbitron',sans-serif", letterSpacing:0.5, transition:"all 0.15s",
  };

  const Toolbar = ({ secId }) => (
    <div style={{ display:"flex", flexWrap:"wrap", gap:4, marginBottom:8,
      padding:"8px", background:"rgba(0,0,0,0.3)",
      border:"1px solid rgba(136,255,0,0.15)", borderRadius:"10px 10px 0 0" }}>
      <button style={TB} title="Bold"          onMouseDown={e=>{e.preventDefault();exec("bold");}}>𝗕</button>
      <button style={TB} title="Italic"        onMouseDown={e=>{e.preventDefault();exec("italic");}}>𝘐</button>
      <button style={TB} title="Underline"     onMouseDown={e=>{e.preventDefault();exec("underline");}}>U̲</button>
      <button style={TB} title="Strikethrough" onMouseDown={e=>{e.preventDefault();exec("strikeThrough");}}>S̶</button>
      <div style={{width:1,background:"rgba(136,255,0,0.2)",margin:"0 2px"}}/>
      <button style={TB} title="Paragraph"     onMouseDown={e=>{e.preventDefault();exec("formatBlock","<p>");}}>¶</button>
      <button style={TB} title="Heading 1"     onMouseDown={e=>{e.preventDefault();exec("formatBlock","<h2>");}}>H1</button>
      <button style={TB} title="Heading 2"     onMouseDown={e=>{e.preventDefault();exec("formatBlock","<h3>");}}>H2</button>
      <button style={TB} title="Blockquote"    onMouseDown={e=>{e.preventDefault();exec("formatBlock","<blockquote>");}}>&ldquo;</button>
      <div style={{width:1,background:"rgba(136,255,0,0.2)",margin:"0 2px"}}/>
      <button style={TB} title="Bullet list"   onMouseDown={e=>{e.preventDefault();exec("insertUnorderedList");}}>• —</button>
      <button style={TB} title="Numbered list" onMouseDown={e=>{e.preventDefault();exec("insertOrderedList");}}>1. —</button>
      <button style={TB} title="Indent"        onMouseDown={e=>{e.preventDefault();exec("indent");}}>→</button>
      <button style={TB} title="Outdent"       onMouseDown={e=>{e.preventDefault();exec("outdent");}}>←</button>
      <div style={{width:1,background:"rgba(136,255,0,0.2)",margin:"0 2px"}}/>
      <button style={TB} title="Insert image"
        onMouseDown={e=>{e.preventDefault();setImgTarget(secId);fileInputRef.current.click();}}>🖼</button>
      <button style={TB} title="Horizontal rule" onMouseDown={e=>{e.preventDefault();exec("insertHorizontalRule");}}>—</button>
    </div>
  );

  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <div className="page" style={{ position:"relative" }}>
      <PageTitle text="RULE OF THE" accent="BROS" />
      <div className="page-sub">&ldquo;Idleness is the enemy of the soul.&rdquo; &mdash; St. Benedict</div>

      <input ref={fileInputRef} type="file" accept="image/*" style={{display:"none"}} onChange={insertImage} />

      {!loaded && (
        <div className="card" style={{ fontFamily:"'Orbitron',sans-serif", fontSize:12, letterSpacing:1, color:"var(--muted)" }}>
          Loading…
        </div>
      )}

      {loaded && sectionIndex.map((sec, idx) => (
        <div key={sec.id} className={editMode && isArchAdmin ? "card unclipped" : "card"} style={{ overflow: editMode && isArchAdmin ? "visible" : "hidden" }}>

          {/* Section header */}
          <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom: editMode && isArchAdmin ? 4 : 16, flexWrap:"wrap" }}>
            {/* Label — editable inline when renaming */}
            {isArchAdmin && editMode && renamingId === sec.id ? (
              <input
                value={renameVal}
                onChange={e => setRenameVal(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") setRenamingId(null); }}
                onBlur={commitRename}
                autoFocus
                style={{ flex:1, background:"rgba(0,0,0,0.4)", border:"1px solid rgba(136,255,0,0.5)",
                  color:"var(--accent)", fontFamily:"'Orbitron',sans-serif", fontSize:11, fontWeight:700,
                  letterSpacing:2, textTransform:"uppercase", padding:"4px 8px", borderRadius:8, outline:"none" }}
              />
            ) : (
              <div className="card-title" style={{ marginBottom:0, flex:1,
                cursor: isArchAdmin && editMode ? "pointer" : "default" }}
                onDoubleClick={() => isArchAdmin && editMode && startRename(sec.id, sec.label)}
                title={isArchAdmin && editMode ? "Double-click to rename" : undefined}>
                {sec.label}
                {isArchAdmin && editMode && (
                  <span style={{ marginLeft:8, fontSize:9, color:"var(--muted)", fontWeight:400, letterSpacing:1 }}>
                    dbl-click to rename
                  </span>
                )}
              </div>
            )}

            {/* Section controls in edit mode */}
            {isArchAdmin && editMode && (
              <div style={{ display:"flex", gap:4, flexShrink:0 }}>
                <button style={{...TB, padding:"2px 7px", fontSize:11}} title="Move up"
                  onMouseDown={e=>{e.preventDefault();moveSection(sec.id,-1);}}>↑</button>
                <button style={{...TB, padding:"2px 7px", fontSize:11}} title="Move down"
                  onMouseDown={e=>{e.preventDefault();moveSection(sec.id,1);}}>↓</button>
                <button style={{...TB, padding:"2px 7px", fontSize:11,
                  color:"rgba(255,80,80,0.8)", borderColor:"rgba(255,80,80,0.3)"}}
                  title="Delete section"
                  onMouseDown={e=>e.preventDefault()} onClick={()=>removeSection(sec.id)}>✕</button>
              </div>
            )}
          </div>

          {isArchAdmin && editMode && <Toolbar secId={sec.id} />}

          <div
            ref={el => { editorRefs.current[sec.id] = el; }}
            contentEditable={isArchAdmin && editMode && !saving}
            suppressContentEditableWarning
            className={(!editMode || !isArchAdmin) ? "rule-card" : ""}
            style={{
              fontSize:13, lineHeight:1.75, color:"#f4ffe8",
              fontFamily:"'Orbitron',sans-serif", letterSpacing:"0.3px",
              outline:"none",
              padding: isArchAdmin && editMode ? "10px 12px" : "0",
              borderRadius: isArchAdmin && editMode ? "0 0 4px 4px" : 3,
              border: isArchAdmin && editMode ? "1px solid rgba(136,255,0,0.2)" : "none",
              borderTop:"none",
              minHeight: isArchAdmin && editMode ? 80 : 0,
              background: isArchAdmin && editMode ? "rgba(0,0,0,0.15)" : "transparent",
              userSelect: (!isArchAdmin || !editMode) ? "none" : "text",
              WebkitUserSelect: (!isArchAdmin || !editMode) ? "none" : "text",
            }}
            {...(!editMode || !isArchAdmin
              ? { dangerouslySetInnerHTML: { __html: contents[sec.id] ?? "" } }
              : {})}
          />
        </div>
      ))}

      <style>{`
        [contenteditable="true"], .rule-card { color:#f4ffe8 !important; }
        [contenteditable="true"] p, .rule-card p { margin:0 0 10px; color:#f4ffe8 !important; }
        [contenteditable="true"] h2, .rule-card h2 { font-size:16px; font-weight:700; color:#88ff00 !important; margin:14px 0 8px; letter-spacing:2px; text-transform:uppercase; }
        [contenteditable="true"] h3, .rule-card h3 { font-size:13px; font-weight:700; color:#f4ffe8 !important; margin:10px 0 6px; letter-spacing:1px; }
        [contenteditable="true"] ul, [contenteditable="true"] ol, .rule-card ul, .rule-card ol { margin:0 0 10px !important; padding-left:28px !important; }
        [contenteditable="true"] ul, .rule-card ul { list-style-type:disc !important; }
        [contenteditable="true"] ol, .rule-card ol { list-style-type:decimal !important; }
        [contenteditable="true"] li, .rule-card li { margin-bottom:4px !important; display:list-item !important; color:#f4ffe8 !important; }
        [contenteditable="true"] ul ul, .rule-card ul ul { list-style-type:circle !important; padding-left:22px !important; }
        [contenteditable="true"] ol ol, .rule-card ol ol { list-style-type:lower-alpha !important; padding-left:22px !important; }
        [contenteditable="true"] blockquote, .rule-card blockquote { margin:12px 0; padding:10px 16px; border-left:2px solid rgba(136,255,0,0.4); background:rgba(136,255,0,0.04); color:#f4ffe8 !important; font-style:italic; border-radius:0 3px 3px 0; }
        [contenteditable="true"] hr, .rule-card hr { border:none; border-top:1px solid rgba(136,255,0,0.2); margin:12px 0; }
        [contenteditable="true"] img, .rule-card img { max-width:100%; border-radius:4px; margin:8px 0; display:block; }
        [contenteditable="true"] strong, .rule-card strong { color:#88ff00 !important; }
        [contenteditable="true"] em, .rule-card em { color:#f4ffe8 !important; font-style:italic; }
      `}</style>

      {/* Bottom toolbar */}
      {isArchAdmin && (
        <div style={{ display:"flex", gap:10, marginTop:8, marginBottom:8, alignItems:"center", flexWrap:"wrap" }}>
          <button className="btn btn-primary btn-sm" disabled={saving}
            onClick={async () => {
              if (editMode) { await saveAll(); setEditMode(false); }
              else { setEditMode(true); }
            }}>
            {editMode ? (saving ? "Saving…" : "💾 Save All & Exit") : "✏️ Edit Rule"}
          </button>
          {editMode && (
            <>
              <button className="btn btn-sm"
                style={{ fontSize:10, padding:"6px 14px", background:"rgba(136,255,0,0.08)",
                  border:"1px solid rgba(136,255,0,0.3)", color:"var(--accent)",
                  fontFamily:"'Orbitron',sans-serif", letterSpacing:1, cursor:"pointer", borderRadius:8 }}
                onClick={addSection}>
                + Add Section
              </button>
              <span style={{ fontSize:10, color:"var(--muted)", fontFamily:"'Orbitron',sans-serif", letterSpacing:1 }}>
                EDIT MODE ACTIVE
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
