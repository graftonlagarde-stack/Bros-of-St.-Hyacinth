// The "just do it" easter egg, server side: up to which such message each account has had its
// visit in each chat (so nobody gets the same one twice, on any device), and keeping a run of
// them from buzzing everyone's phone each time. The page's side is src/lib/egg.js.
const isEgg = (text) => typeof text === "string" && text.length < 60 && /^\W*just\W+do\W+it\W*$/i.test(text);
const BUZZ_MS = 60 * 1000;

module.exports = function easterEgg({ app, db, guards }) {
  const init = async () => {
    await db.query(`
      CREATE TABLE IF NOT EXISTS egg_seen (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        chat    TEXT NOT NULL,        -- "global", "chapter-<id>" or "private-<id>"
        ts      BIGINT NOT NULL,
        PRIMARY KEY (user_id, chat)
      );
      CREATE TABLE IF NOT EXISTS egg_start (ts BIGINT NOT NULL);  -- older messages never call him
    `);
    await db.query("INSERT INTO egg_start (ts) SELECT $1 WHERE NOT EXISTS (SELECT 1 FROM egg_start)", [Date.now()]);
  };

  const guarded = (fn) => async (req, res) => {
    try { res.set("Cache-Control", "no-store"); await fn(req, res); }
    catch (err) { console.error("egg:", err.message); res.status(500).json({ error: "Server error." }); }
  };

  app.get("/api/egg", ...guards, guarded(async (req, res) => {
    const [{ rows: [first] }, { rows }] = await Promise.all([
      db.query("SELECT MIN(ts) AS ts FROM egg_start"),
      db.query("SELECT chat, ts FROM egg_seen WHERE user_id = $1", [req.userId]),
    ]);
    res.json({ now: Date.now(), start: Number(first?.ts ?? Date.now()), seen: Object.fromEntries(rows.map(r => [r.chat, Number(r.ts)])) });
  }));

  // Only for a chat the account can really be in, so nothing can be piled up here
  app.post("/api/egg", ...guards, guarded(async (req, res) => {
    const { chat, ts } = req.body ?? {};
    const [, kind, id] = (typeof chat === "string" && /^(global|chapter|private)(?:-(\d{1,9}))?$/.exec(chat)) || [];
    if (!kind || (kind === "global") !== (id === undefined) || !Number.isSafeInteger(ts) || ts <= 0) return res.status(400).json({ error: "Bad request." });
    if (kind !== "global") {
      const { rows } = kind === "private"
        ? await db.query("SELECT 1 FROM private_members WHERE chat_id = $1 AND user_id = $2", [id, req.userId])
        : await db.query("SELECT 1 FROM chapters WHERE id = $1", [id]);
      if (!rows[0]) return res.status(404).json({ error: "Not found." });
    }
    await db.query(`INSERT INTO egg_seen (user_id, chat, ts) VALUES ($1, $2, LEAST($3::bigint, $4::bigint))
      ON CONFLICT (user_id, chat) DO UPDATE SET ts = GREATEST(egg_seen.ts, EXCLUDED.ts)`, [req.userId, chat, ts, Date.now()]);
    res.json({ ok: true });
  }));

  // True for a "just do it" that follows another from the same person in the same chat within
  // the minute: it still counts as unread, but does not buzz again
  const buzzed = new Map();
  const quiet = (userId, chat, text) => {
    if (!isEgg(text)) return false;
    const now = Date.now(), key = `${userId} ${chat}`;
    if (now - (buzzed.get(key) ?? 0) < BUZZ_MS) return true;
    for (const [k, at] of buzzed) if (now - at >= BUZZ_MS) buzzed.delete(k);
    buzzed.set(key, now);
    return false;
  };

  return { init, quiet };
};
