import { PillScrollText } from "../../components/PillScrollText"

// Books | Read, drawn as on Top Charts and Chat: dots on phones, underlined tabs on computers
export default function BibleTabs({ reading, onBooks, onRead, isMobile, pill }) {
  if (isMobile) return (
    <div className="bible-dots">
      <div className="tab-pill bible-pill" ref={pill} role="button" aria-label={reading ? "Back to the books" : "Read along"} onClick={reading ? onBooks : onRead}>
        {[false, true].map(r => <div key={r} style={{ width: reading === r ? 18 : 6, height: 6, borderRadius: 3, flexShrink: 0, background: reading === r ? "#88ff00" : "rgba(136,255,0,0.25)", transition: "all 0.25s ease" }} />)}
        <PillScrollText label={reading ? "READ" : "BOOKS"} />
      </div>
    </div>
  );
  return (
    <div className="bible-tabs">
      {[["Books", false, onBooks], ["Read", true, onRead]].map(([label, r, go]) =>
        <button key={label} className={reading === r ? "on" : ""} onClick={() => { if (reading !== r) go(); }}>{label}</button>)}
    </div>
  );
}
