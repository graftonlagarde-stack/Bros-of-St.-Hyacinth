// ─── COMMUNITY USER SHAPE (for reference) ─────────────────────────────────────
// { name: string, logs: { [exercise]: { [repCat]: [{weight,ts}] } } }
// ─── LINK PREVIEW ────────────────────────────────────────────────────────────
export const fmtChatTime = (ts) => {
  const diff = Date.now() - ts;
  if (diff < 60000)    return "just now";
  if (diff < 3600000)  return `${Math.floor(diff/60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff/3600000)}h ago`;
  return new Date(ts).toLocaleDateString("en-US", { month:"short", day:"numeric" });
};

// Shorter, for the list of private chats: 2m, 1h, Yesterday, Tuesday, Jan 3
export const fmtListTime = (ts) => {
  const ago = Date.now() - ts, day = (t) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(Date.now()) - day(ts)) / 86400000);
  if (ago < 60000) return "now";
  if (ago < 3600000) return `${Math.floor(ago / 60000)}m`;
  if (days <= 0) return `${Math.floor(ago / 3600000)}h`;
  if (days === 1) return "Yesterday";
  return new Date(ts).toLocaleDateString("en-US", days < 7 ? { weekday: "long" } : { month: "short", day: "numeric" });
};

// Returns up to 2 initials from a display name — first letter of first word
// and first letter of last word (if different). e.g. "John Doe" → "JD", "John" → "JO"
export function initials(name) {
  if (!name) return "??";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Normalize date strings — old system used "Mar 8", new uses "Mar 8, 2026"
// normDate: normalises the session date string for use as a display/grouping key.
// Old sessions: "Jan 15" (no year — stored without year, pre-fix)
// New sessions: "2025-01-15" (ISO, unambiguous)
// Returns the date as-is for grouping — the rawTs field carries the real timestamp.
export const normDate = (d) => d ? d.trim() : d;

// ─── UTILS ────────────────────────────────────────────────────────────────────
// The same with hours: 1:23:22
export const fmtLong = (s) => s < 3600 ? fmtTime(s) : `${Math.floor(s/3600)}:${String(Math.floor(s/60)%60).padStart(2,"0")}:${String(Math.floor(s%60)).padStart(2,"0")}`;
export const fmtTime = (s) => `${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,"0")}`;

export function formatDuration(seconds) {
  if (!seconds) return "0s";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}
