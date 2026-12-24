import { useState } from "react";
import { api } from "../../lib/api";
import { AvatarPhoto } from "../../components/Avatar";
import { AvatarUpload } from "./AvatarUpload";

// ─── CHAT ALIAS SECTION ────────────────────────────────────────────────────
export function ChatAliasSection({ user, onUpdate }) {
  const [aliasName, setAliasName] = useState(user.chatAliasName || "");
  const [aliasAvatarUrl, setAliasAvatarUrl] = useState(user.chatAliasAvatarUrl || null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved]   = useState(false);
  const [error, setError]   = useState("");

  // Preview: what the user will look like in global chat
  const previewName   = aliasName.trim() || user.displayName;
  // Matches the global chat: with an alias name, never the real photo
  const previewAvatar = aliasAvatarUrl || (aliasName.trim() ? null : user.avatarUrl);
  const previewInitials = aliasName.trim()
    ? aliasName.trim().slice(0, 2).toUpperCase()
    : (user.displayName || "").slice(0, 2).toUpperCase();

  const saveName = async () => {
    setSaving(true); setError(""); setSaved(false);
    try {
      const data = await api.updateChatAliasName(aliasName.trim() || null);
      onUpdate({ chatAliasName: data.chatAliasName });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch { setError("Save failed."); }
    finally { setSaving(false); }
  };

  const divider = { borderTop:"1px solid var(--border)", margin:"20px 0" };
  const label   = { fontSize:10, fontFamily:"'Orbitron',sans-serif", letterSpacing:1, color:"var(--muted)", marginBottom:6 };

  return (
    <div style={{marginTop:24}}>
      <div style={divider} />
      <div style={{fontSize:13,fontWeight:700,marginBottom:4}}>Global Chat Alias</div>
      <div style={{fontSize:11,color:"var(--muted)",marginBottom:16,lineHeight:1.5}}>
        This identity only appears in the global chat. Your real name and photo are used everywhere else.
      </div>

      {/* Preview */}
      <div style={label}>PREVIEW</div>
      <div style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",
        background:"var(--surface2)",borderRadius:8,marginBottom:18,border:"1px solid var(--border)"}}>
        {previewAvatar
          ? <AvatarPhoto src={previewAvatar} alt={previewName} size={36} />
          : <div className="avatar sm" style={{width:36,height:36,fontSize:12,flexShrink:0}}>
              {previewInitials}
            </div>
        }
        <div style={{fontWeight:600,fontSize:13}}>{previewName}</div>
      </div>

      {/* Alias name */}
      <div style={label}>CHAT NICKNAME</div>
      <div style={{display:"flex",gap:8,marginBottom:16}}>
        <input
          value={aliasName}
          onChange={e => { setAliasName(e.target.value); setSaved(false); }}
          placeholder="Leave blank to use your real name"
          maxLength={32}
          style={{flex:1,background:"var(--surface2)",border:"1px solid var(--border)",
            borderRadius:4,padding:"8px 12px",color:"var(--text)",fontSize:13,outline:"none"}}
        />
        <button className="btn" onClick={saveName} disabled={saving}
          style={{padding:"8px 16px",fontSize:11,letterSpacing:1,whiteSpace:"nowrap",
            color: saved ? "#88ff00" : "var(--accent)", borderColor: saved ? "rgba(136,255,0,0.4)" : undefined}}>
          {saving ? "…" : saved ? "SAVED ✓" : "SAVE"}
        </button>
      </div>
      {error && <div style={{color:"#ff4455",fontSize:11,marginBottom:8}}>{error}</div>}

      {/* Alias avatar */}
      <div style={label}>CHAT PHOTO</div>
      <AvatarUpload
        user={{ avatarUrl: aliasAvatarUrl }}
        uploadFn={api.uploadChatAliasAvatar}
        removeFn={api.deleteChatAliasAvatar}
        responseKey="chatAliasAvatarUrl"
        onUpdate={(url) => {
          setAliasAvatarUrl(url);
          onUpdate({ chatAliasAvatarUrl: url });
        }}
      />
    </div>
  );
}
