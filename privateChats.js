// ─── PRIVATE CHATS ────────────────────────────────────────────────────────────
// Direct messages and member-made groups: text and links only.
//
// Two rules hold everything together:
//  1. They have tables of their own. The ordinary storage cleanup and the public chats
//     never read these, so a private message cannot turn up in, or be cleaned up as, a public one.
//  2. Nothing here is reached without passing `view` (to read) or `change` (to alter), and both
//     begin by asking whether the caller is in that chat. To anyone else, the arch-admin
//     included, a chat they are not in answers exactly like one that does not exist.
const rateLimit = require("express-rate-limit");

const MAX_TEXT = 2000, MAX_NAME = 60, MAX_GROUPS = 3, MAX_MEMBERS = 200, KEEP = 5000;
const DAY = 24 * 60 * 60 * 1000, UNUSED = 183 * DAY, WARNING = 14 * DAY;
const REPORT_BEFORE = 5;   // how many messages before a reported one are shown with it

// Full members only: not those awaiting approval, nor the semi-approved
const FULL = "u.role <> 'new_user' AND NOT (u.limited AND u.role = 'user')";
const NAME = "u.first_name || ' ' || u.last_name";

const idOf = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : null; };
const refuse = (status, error) => Object.assign(new Error(error), { status });
const MISSING = () => refuse(404, "Chat not found.");
const cleanName = (v) => typeof v === "string" ? v.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim() : "";
const idList = (v) => {
  if (!Array.isArray(v) || v.length > MAX_MEMBERS) throw refuse(400, "Choose who to add.");
  const ids = [...new Set(v.map(idOf))];
  if (ids.includes(null)) throw refuse(400, "Choose who to add.");
  return ids;
};

module.exports = function privateChats({ app, db, guards, archOnly, sendPushToUser, isEmoji, quiet }) {
  const init = () => db.query(`
    CREATE TABLE IF NOT EXISTS private_chats (
      id            SERIAL PRIMARY KEY,
      name          TEXT,                    -- groups only; a direct chat has none
      pair          TEXT UNIQUE,             -- direct chats only: "lower:higher" account numbers
      founder_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,  -- cleared when they leave
      made_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,  -- kept: counts to their limit
      can_add       BOOLEAN NOT NULL DEFAULT TRUE,
      can_rename    BOOLEAN NOT NULL DEFAULT TRUE,
      can_send      BOOLEAN NOT NULL DEFAULT TRUE,
      need_approval BOOLEAN NOT NULL DEFAULT FALSE,
      last_at       BIGINT NOT NULL,         -- last thing anyone wrote
      warned_at     BIGINT                   -- when members were told it is about to be deleted
    );
    CREATE TABLE IF NOT EXISTS private_members (
      chat_id  INTEGER NOT NULL REFERENCES private_chats(id) ON DELETE CASCADE,
      user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      is_admin BOOLEAN NOT NULL DEFAULT FALSE,
      hidden   BOOLEAN NOT NULL DEFAULT FALSE, -- direct chats: not in this person's list until someone writes
      from_id  INTEGER NOT NULL DEFAULT 0,     -- sees only messages after this one
      read_id  INTEGER NOT NULL DEFAULT 0,     -- has seen everything up to this one
      PRIMARY KEY (chat_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS private_members_user ON private_members (user_id);
    CREATE TABLE IF NOT EXISTS private_messages (
      id        SERIAL PRIMARY KEY,
      chat_id   INTEGER NOT NULL REFERENCES private_chats(id) ON DELETE CASCADE,
      user_id   INTEGER REFERENCES users(id) ON DELETE CASCADE,
      ts        BIGINT NOT NULL,
      text      TEXT NOT NULL,
      is_system BOOLEAN NOT NULL DEFAULT FALSE
    );
    CREATE INDEX IF NOT EXISTS private_messages_chat ON private_messages (chat_id, id DESC);
    CREATE INDEX IF NOT EXISTS private_messages_user ON private_messages (user_id);
    CREATE TABLE IF NOT EXISTS private_reactions (
      message_id INTEGER NOT NULL REFERENCES private_messages(id) ON DELETE CASCADE,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji      TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS private_requests (  -- people a member wants added, awaiting an admin
      chat_id INTEGER NOT NULL REFERENCES private_chats(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      by_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (chat_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS private_blocks (
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, blocked_id)
    );
    CREATE TABLE IF NOT EXISTS private_reports (   -- a copy of just what was reported
      id          SERIAL PRIMARY KEY,
      chat_id     INTEGER REFERENCES private_chats(id) ON DELETE SET NULL,
      chat_name   TEXT NOT NULL,
      message_id  INTEGER NOT NULL,
      reporter_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      ts          BIGINT NOT NULL,
      messages    JSONB NOT NULL,
      UNIQUE (reporter_id, message_id)
    );
  `);

  // ── The two ways in ─────────────────────────────────────────────────────────
  const IN = `SELECT c.*, m.is_admin, m.hidden, m.from_id, m.read_id FROM private_chats c
    JOIN private_members m ON m.chat_id = c.id AND m.user_id = $2 WHERE c.id = $1`;

  // Reading: `chat` is the chat together with the caller's own membership
  async function view(chatId, userId) {
    const id = idOf(chatId);
    const { rows } = id ? await db.query(IN, [id, userId]) : { rows: [] };
    if (!rows[0]) throw MISSING();
    return rows[0];
  }

  // Altering: one at a time per chat, membership checked again once it is our turn. Anything
  // that fails undoes the whole change. `fn` may return a function to run once it is saved.
  async function transaction(fn) {
    const c = await db.connect();
    let after;
    try {
      await c.query("BEGIN");
      after = await fn((sql, p) => c.query(sql, p).then(r => r.rows));
      await c.query("COMMIT");
    } catch (err) {
      await c.query("ROLLBACK").catch(() => {});
      throw err;
    } finally { c.release(); }
    return typeof after === "function" ? after() : after;
  }
  const change = (chatId, userId, fn) => transaction(async q => {
    const id = idOf(chatId);
    if (!id) throw MISSING();
    await q("SELECT 1 FROM private_chats WHERE id = $1 FOR UPDATE", [id]);
    const [chat] = await q(IN, [id, userId]);
    if (!chat) throw MISSING();
    return fn(q, chat);
  });
  const groupOnly = (chat) => { if (chat.pair) throw refuse(400, "That is only for groups."); };
  const adminOnly = (chat) => { groupOnly(chat); if (!chat.is_admin) throw refuse(403, "Only the group's admins can do that."); };

  // ── Small shared pieces ─────────────────────────────────────────────────────
  const nameOf = async (q, id) => (await q(`SELECT ${NAME} AS name FROM users u WHERE id = $1`, [id]))[0]?.name;
  const note = (q, chatId, text) =>  // a line in the chat such as "Thomas Hale left"
    q("INSERT INTO private_messages (chat_id, ts, text, is_system) VALUES ($1, $2, $3, TRUE)", [chatId, Date.now(), text]);
  const otherOf = (chat, me) => Number(chat.pair.split(":").find(x => Number(x) !== Number(me)));
  const blockBetween = async (q, a, b) => {
    const rows = await q("SELECT user_id FROM private_blocks WHERE (user_id = $1 AND blocked_id = $2) OR (user_id = $2 AND blocked_id = $1)", [a, b]);
    return { mine: rows.some(r => r.user_id === a), theirs: rows.some(r => r.user_id === b) };
  };
  // Of these people, the ones the caller may bring into a chat. Someone who blocked the caller
  // is left out in the same way as someone who is not a full member, so neither shows.
  const reachable = async (q, me, ids) => (await q(`
    SELECT u.id, ${NAME} AS name FROM users u WHERE u.id = ANY($2::int[]) AND u.id <> $1 AND ${FULL}
      AND NOT EXISTS (SELECT 1 FROM private_blocks b WHERE b.user_id = u.id AND b.blocked_id = $1)
    ORDER BY u.first_name, u.last_name`, [me, ids]));
  const addMembers = async (q, chatId, people) => {
    const [{ n }] = await q("SELECT COUNT(*)::int AS n FROM private_members WHERE chat_id = $1", [chatId]);
    if (n + people.length > MAX_MEMBERS) throw refuse(400, `A group can have up to ${MAX_MEMBERS} members.`);
    // They see what is written from now on, beginning with the line that says they were added
    await q(`INSERT INTO private_members (chat_id, user_id, from_id, read_id)
      SELECT $1, x, m.top, m.top FROM unnest($2::int[]) x,
        (SELECT COALESCE(MAX(id), 0) AS top FROM private_messages WHERE chat_id = $1) m
      ON CONFLICT DO NOTHING`, [chatId, people.map(p => p.id)]);
    await q("DELETE FROM private_requests WHERE chat_id = $1 AND user_id = ANY($2::int[])", [chatId, people.map(p => p.id)]);
  };
  // A group with nobody left goes, and one with no admin gets one at random.
  // Direct chats go once neither person keeps a copy.
  const TIDY = [
    `DELETE FROM private_chats c WHERE ($1::int IS NULL OR c.id = $1)
       AND NOT EXISTS (SELECT 1 FROM private_members m WHERE m.chat_id = c.id AND NOT (c.pair IS NOT NULL AND m.hidden))`,
    `UPDATE private_members m SET is_admin = TRUE FROM (
       SELECT DISTINCT ON (x.chat_id) x.chat_id, x.user_id FROM private_members x JOIN private_chats c ON c.id = x.chat_id
       WHERE c.pair IS NULL AND ($1::int IS NULL OR c.id = $1)
         AND NOT EXISTS (SELECT 1 FROM private_members a WHERE a.chat_id = c.id AND a.is_admin)
       ORDER BY x.chat_id, random()) pick
     WHERE m.chat_id = pick.chat_id AND m.user_id = pick.user_id`,
  ];
  const tidy = async (q, chatId = null) => { for (const sql of TIDY) await q(sql, [chatId]); };

  // The app icon's number: brought back in step with what is really unread
  const recount = (userId) => db.query(`
    UPDATE unread_counts SET count = (
      SELECT COUNT(*) FROM private_members m JOIN private_messages x
        ON x.chat_id = m.chat_id AND x.id > GREATEST(m.read_id, m.from_id) AND x.user_id <> $1
      WHERE m.user_id = $1)
    WHERE user_id = $1 AND type = 'private-chat'`, [userId]);
  const tell = (userId, title, body, chatId, hush = false) =>
    sendPushToUser(userId, { title, body: body.slice(0, 300), tag: `private-${chatId}`, url: `/?go=chat/private-${chatId}`, notifType: "private-chat", quiet: hush });
  const others = async (q, chatId, me) => (await q(`
    SELECT m.user_id FROM private_members m JOIN users u ON u.id = m.user_id
    WHERE m.chat_id = $1 AND m.user_id <> $2 AND ${FULL}`, [chatId, me])).map(r => r.user_id);

  // ── Routes ──────────────────────────────────────────────────────────────────
  // Every one: signed in, a full member, and (through view/change) in the chat
  const route = (method, path, fn, ...more) => app[method](`/api/private${path}`, ...guards, ...more, async (req, res) => {
    try {
      res.set("Cache-Control", "no-store");
      res.json((await fn(req, Number(req.userId))) ?? { ok: true });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error(`private ${method} ${path}:`, err.message);  // never the message's text
      res.status(500).json({ error: "Server error." });
    }
  });
  // Per account, so that nobody can flood the others
  const slow = (max, minutes, error) => rateLimit({
    windowMs: minutes * 60 * 1000, max, keyGenerator: req => `u${req.userId}`,
    message: { error }, standardHeaders: true, legacyHeaders: false,
  });
  const sending  = slow(40, 1, "You are sending messages too quickly. Please wait a moment.");
  const inviting = slow(60, 60, "Too many changes in a short time. Please try again later.");
  const tapping  = slow(120, 1, "Too many changes in a short time. Please try again later.");

  // Whom a chat can be started with
  route("get", "/people", async (req, me) => (await db.query(
    `SELECT u.id, ${NAME} AS name, u.avatar_url AS avatar FROM users u WHERE u.id <> $1 AND ${FULL} ORDER BY u.first_name, u.last_name`, [me])).rows);

  // The caller's chats, the latest written in first
  route("get", "", async (req, me) => {
    const { rows } = await db.query(`
      SELECT c.id, c.name, c.pair, c.last_at, c.can_send, m.is_admin,
        l.text, l.user_id AS last_by, l.is_system, l.first_name AS last_name,
        p.people, p.n AS members, un.n AS unread,
        CASE WHEN m.is_admin THEN (SELECT COUNT(*)::int FROM private_requests r WHERE r.chat_id = c.id) ELSE 0 END AS waiting
      FROM private_members m
      JOIN private_chats c ON c.id = m.chat_id
      LEFT JOIN LATERAL (
        SELECT x.text, x.user_id, x.is_system, u.first_name FROM private_messages x LEFT JOIN users u ON u.id = x.user_id
        WHERE x.chat_id = c.id AND x.id > m.from_id ORDER BY x.id DESC LIMIT 1) l ON TRUE
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS n, json_agg(json_build_object('id', u.id, 'name', ${NAME}, 'first', u.first_name, 'avatar', u.avatar_url)
          ORDER BY pm.is_admin DESC, u.first_name) AS people
        FROM private_members pm JOIN users u ON u.id = pm.user_id WHERE pm.chat_id = c.id AND pm.user_id <> $1) p ON TRUE
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS n FROM (SELECT 1 FROM private_messages x
          WHERE x.chat_id = c.id AND x.id > GREATEST(m.read_id, m.from_id) AND x.user_id <> $1 LIMIT 100) few) un ON TRUE
      WHERE m.user_id = $1 AND NOT m.hidden
      ORDER BY c.last_at DESC, c.id DESC`, [me]);
    return rows.map(r => ({
      id: r.id, group: !r.pair, admin: r.is_admin && !r.pair,
      name: r.pair ? (r.people?.[0]?.name ?? "Former member") : r.name,
      people: (r.people || []).slice(0, 4), members: r.members + 1,
      at: Number(r.last_at), unread: r.unread, waiting: r.waiting,
      maySend: r.pair ? !!r.people : r.can_send || r.is_admin,
      last: r.text == null ? null : { text: r.text.slice(0, 120), mine: r.last_by === me, by: r.is_system ? null : r.last_name },
    }));
  });

  // One other person: a direct chat (the one they already have, if there is one). More: a group.
  route("post", "", async (req, me) => {
    const ids = idList(req.body.people).filter(id => id !== me);
    if (!ids.length) throw refuse(400, "Choose at least one person.");
    return transaction(async q => {
      const people = await reachable(q, me, ids);
      if (people.length !== ids.length) throw refuse(400, ids.length === 1 ? "A chat with this member could not be started." : "Some of these members could not be added.");
      if (!req.body.group) {
        if (ids.length !== 1) throw refuse(400, "A group needs a name.");
        const pair = [me, ids[0]].sort((a, b) => a - b).join(":");
        const [c] = await q(`INSERT INTO private_chats (pair, last_at) VALUES ($1, $2)
          ON CONFLICT (pair) DO UPDATE SET pair = EXCLUDED.pair RETURNING id`, [pair, Date.now()]);
        // It appears in the other's list only once something is written
        await q(`INSERT INTO private_members (chat_id, user_id, hidden) VALUES ($1, $2, FALSE), ($1, $3, TRUE)
          ON CONFLICT (chat_id, user_id) DO UPDATE SET hidden = private_members.hidden AND EXCLUDED.hidden`, [c.id, me, ids[0]]);
        return { id: c.id };
      }
      const name = cleanName(req.body.name);
      if (!name) throw refuse(400, "Give the group a name.");
      if (name.length > MAX_NAME) throw refuse(400, `A group's name can have up to ${MAX_NAME} characters.`);
      await q("SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE", [me]);  // two at once must not pass the limit
      const [{ n }] = await q("SELECT COUNT(*)::int AS n FROM private_chats WHERE made_by = $1", [me]);
      if (n >= MAX_GROUPS) throw refuse(400, `You can make up to ${MAX_GROUPS} groups. Delete one to make another.`);
      const [c] = await q("INSERT INTO private_chats (name, founder_id, made_by, last_at) VALUES ($1, $2, $2, $3) RETURNING id", [name, me, Date.now()]);
      await q("INSERT INTO private_members (chat_id, user_id, is_admin) VALUES ($1, $2, TRUE)", [c.id, me]);
      await addMembers(q, c.id, people);
      const mine = await nameOf(q, me);
      await note(q, c.id, `${mine} made this group`);
      return () => { for (const p of people) tell(p.id, name, `${mine} added you to this group`, c.id); return { id: c.id }; };
    });
  }, inviting);

  // Everything the page behind the ⋯ shows
  route("get", "/:id", async (req, me) => {
    const chat = await view(req.params.id, me);
    const q = (sql, p) => db.query(sql, p).then(r => r.rows);
    const members = await q(`
      SELECT u.id, ${NAME} AS name, u.avatar_url AS avatar, m.is_admin AS admin, u.id = $2 AS founder
      FROM private_members m JOIN users u ON u.id = m.user_id
      WHERE m.chat_id = $1 ORDER BY u.id = $3 DESC, m.is_admin DESC, u.first_name, u.last_name`, [chat.id, chat.founder_id ?? 0, me]);
    if (chat.pair) return { id: chat.id, group: false, members, blocked: (await blockBetween(q, me, otherOf(chat, me))).mine };
    return {
      id: chat.id, group: true, name: chat.name, admin: chat.is_admin, members,
      rules: { canAdd: chat.can_add, canRename: chat.can_rename, canSend: chat.can_send, needApproval: chat.need_approval },
      waiting: chat.is_admin ? await q(`SELECT u.id, ${NAME} AS name, u.avatar_url AS avatar, b.first_name || ' ' || b.last_name AS by
        FROM private_requests r JOIN users u ON u.id = r.user_id JOIN users b ON b.id = r.by_id WHERE r.chat_id = $1 ORDER BY 2`, [chat.id]) : [],
    };
  });

  // Rename (whoever may) and permissions (admins)
  route("patch", "/:id", (req, me) => change(req.params.id, me, async (q, chat) => {
    groupOnly(chat);
    if (req.body.name !== undefined) {
      if (!chat.is_admin && !chat.can_rename) throw refuse(403, "Only the group's admins can change its name.");
      const name = cleanName(req.body.name);
      if (!name || name.length > MAX_NAME) throw refuse(400, `A group's name can have 1 to ${MAX_NAME} characters.`);
      if (name !== chat.name) {
        await q("UPDATE private_chats SET name = $2 WHERE id = $1", [chat.id, name]);
        await note(q, chat.id, `${await nameOf(q, me)} renamed the group “${name}”`);
      }
    }
    for (const [key, column] of [["canAdd", "can_add"], ["canRename", "can_rename"], ["canSend", "can_send"], ["needApproval", "need_approval"]]) {
      const on = req.body[key];
      if (on === undefined) continue;
      adminOnly(chat);
      if (typeof on !== "boolean") throw refuse(400, "On or off?");
      if (on === chat[column]) continue;
      await q(`UPDATE private_chats SET ${column} = $2 WHERE id = $1`, [chat.id, on]);
      if (key === "canSend") await note(q, chat.id, on ? "Every member can send messages again" : "Only admins can send messages now");
    }
  }), tapping);

  // The whole group, for everyone (admins); a direct chat, from the caller's own list only
  route("delete", "/:id", (req, me) => change(req.params.id, me, async (q, chat) => {
    if (!chat.pair) { adminOnly(chat); await q("DELETE FROM private_chats WHERE id = $1", [chat.id]); return; }
    await q(`UPDATE private_members SET hidden = TRUE, from_id = top, read_id = top
      FROM (SELECT COALESCE(MAX(id), 0) AS top FROM private_messages WHERE chat_id = $1) t WHERE chat_id = $1 AND user_id = $2`, [chat.id, me]);
    await tidy(q, chat.id);
    return () => recount(me).then(() => undefined);
  }), tapping);

  route("post", "/:id/members", (req, me) => change(req.params.id, me, async (q, chat) => {
    groupOnly(chat);
    if (!chat.is_admin && !chat.can_add) throw refuse(403, "Only the group's admins can add members.");
    const already = new Set((await q("SELECT user_id FROM private_members WHERE chat_id = $1", [chat.id])).map(r => r.user_id));
    const ids = idList(req.body.people).filter(id => !already.has(id));
    const people = await reachable(q, me, ids);
    if (!people.length || people.length !== ids.length) throw refuse(400, "Some of these members could not be added.");
    const mine = await nameOf(q, me), names = people.map(p => p.name).join(", ");
    if (chat.need_approval && !chat.is_admin) {
      for (const p of people) await q("INSERT INTO private_requests (chat_id, user_id, by_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [chat.id, p.id, me]);
      const admins = await q("SELECT user_id FROM private_members WHERE chat_id = $1 AND is_admin", [chat.id]);
      return () => { for (const a of admins) tell(a.user_id, chat.name, `${mine} would like to add ${names}`, chat.id); return { waiting: true }; };
    }
    await addMembers(q, chat.id, people);
    await note(q, chat.id, `${mine} added ${names}`);
    return () => { for (const p of people) tell(p.id, chat.name, `${mine} added you to this group`, chat.id); };
  }), inviting);

  // An admin's answer to a member's wish to add someone
  route("post", "/:id/requests/:user", (req, me) => change(req.params.id, me, async (q, chat) => {
    adminOnly(chat);
    const [asked] = await q("DELETE FROM private_requests WHERE chat_id = $1 AND user_id = $2 RETURNING by_id", [chat.id, idOf(req.params.user)]);
    if (!asked) throw refuse(404, "Someone has already answered this.");
    if (req.body.yes !== true) return;
    const [person] = (await reachable(q, asked.by_id, [idOf(req.params.user)]));
    if (!person) throw refuse(400, "This member could not be added.");
    await addMembers(q, chat.id, [person]);
    await note(q, chat.id, `${await nameOf(q, me)} let ${person.name} in`);
    return () => { tell(person.id, chat.name, "You were added to this group", chat.id); };
  }), tapping);

  const target = async (q, chat, req, me) => {
    adminOnly(chat);
    const id = idOf(req.params.user);
    const [m] = id && id !== me ? await q("SELECT user_id, is_admin FROM private_members WHERE chat_id = $1 AND user_id = $2", [chat.id, id]) : [];
    if (!m) throw refuse(404, "That member is not in this group.");
    if (id === chat.founder_id) throw refuse(403, "The member who made this group stays its admin.");
    return m;
  };
  route("patch", "/:id/members/:user", (req, me) => change(req.params.id, me, async (q, chat) => {
    const m = await target(q, chat, req, me);
    if (typeof req.body.admin !== "boolean") throw refuse(400, "Admin or not?");
    if (m.is_admin === req.body.admin) return;
    await q("UPDATE private_members SET is_admin = $3 WHERE chat_id = $1 AND user_id = $2", [chat.id, m.user_id, req.body.admin]);
    if (req.body.admin) await note(q, chat.id, `${await nameOf(q, m.user_id)} is now an admin`);
  }), tapping);
  route("delete", "/:id/members/:user", (req, me) => change(req.params.id, me, async (q, chat) => {
    const m = await target(q, chat, req, me);
    await q("DELETE FROM private_members WHERE chat_id = $1 AND user_id = $2", [chat.id, m.user_id]);
    await note(q, chat.id, `${await nameOf(q, me)} removed ${await nameOf(q, m.user_id)}`);
    return () => recount(m.user_id).then(() => undefined);
  }), tapping);

  // Leaving. The only admin may name a successor; otherwise one is picked at random.
  route("post", "/:id/leave", (req, me) => change(req.params.id, me, async (q, chat) => {
    groupOnly(chat);
    if (chat.is_admin && req.body.successor !== undefined) {
      const [s] = await q("UPDATE private_members SET is_admin = TRUE WHERE chat_id = $1 AND user_id = $2 AND user_id <> $3 RETURNING user_id",
        [chat.id, idOf(req.body.successor), me]);
      if (!s) throw refuse(400, "Choose someone who is in this group.");
    }
    await q("DELETE FROM private_members WHERE chat_id = $1 AND user_id = $2", [chat.id, me]);
    await q("UPDATE private_chats SET founder_id = NULL WHERE id = $1 AND founder_id = $2", [chat.id, me]);
    await tidy(q, chat.id);
    if ((await q("SELECT 1 FROM private_chats WHERE id = $1", [chat.id])).length) await note(q, chat.id, `${await nameOf(q, me)} left`);
    return () => recount(me).then(() => undefined);
  }), tapping);

  // ── Messages ────────────────────────────────────────────────────────────────
  // Shaped like the other chats' messages, so the same message list shows them
  const reactionsOf = async (ids) => {
    const map = {};
    if (ids.length) for (const r of (await db.query(`
      SELECT r.message_id, r.emoji, ${NAME} AS name FROM private_reactions r JOIN users u ON u.id = r.user_id
      WHERE r.message_id = ANY($1::int[]) ORDER BY 3`, [ids])).rows) ((map[r.message_id] ??= {})[r.emoji] ??= []).push(r.name);
    return map;
  };
  const MESSAGE = `SELECT x.id, x.user_id, x.ts, x.text, x.is_system, ${NAME} AS name, u.avatar_url
    FROM private_messages x LEFT JOIN users u ON u.id = x.user_id`;
  const shape = (r, reactions = {}) => ({
    id: r.id, userId: r.user_id, author: r.name ?? "", avatarUrl: r.avatar_url ?? null, ts: Number(r.ts), text: r.text,
    chapterId: null, media: null, mediaExtra: [], isSystem: r.is_system, reactions: reactions[r.id] || {},
  });

  route("get", "/:id/messages", async (req, me) => {
    const chat = await view(req.params.id, me);
    const since = Number(req.query.since) || null, before = Number(req.query.before) || null;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
    const { rows } = await db.query(`${MESSAGE} WHERE x.chat_id = $1 AND x.id > $2
      AND ($3::bigint IS NULL OR x.ts > $3) AND ($4::bigint IS NULL OR x.ts < $4) ORDER BY x.id DESC LIMIT $5`,
      [chat.id, chat.from_id, since, before, since ? 500 : limit]);
    const reactions = await reactionsOf(rows.map(r => r.id));
    return rows.map(r => shape(r, reactions));
  });

  // Which of the messages being looked at still exist, and their reactions
  route("get", "/:id/messages/state", async (req, me) => {
    const chat = await view(req.params.id, me);
    const from = Number(req.query.from), to = Number(req.query.to);
    if (!Number.isFinite(from) || !Number.isFinite(to)) throw refuse(400, "from and to are required.");
    const { rows } = await db.query(`SELECT id, ts FROM private_messages
      WHERE chat_id = $1 AND id > $2 AND ts BETWEEN $3 AND $4 ORDER BY id DESC LIMIT 400`, [chat.id, chat.from_id, from, to]);
    const ids = rows.map(r => r.id);
    return { from: rows.length === 400 ? Number(rows[399].ts) + 1 : from, to, ids, reactions: await reactionsOf(ids) };
  });

  route("post", "/:id/messages", (req, me) => change(req.params.id, me, async (q, chat) => {
    const text = typeof req.body.text === "string" ? req.body.text.replace(/\0/g, "").trim() : "";
    if (!text) throw refuse(400, "Message cannot be empty.");
    if (text.length > MAX_TEXT) throw refuse(400, `A message can have up to ${MAX_TEXT.toLocaleString("en-US")} characters.`);
    const to = await others(q, chat.id, me);
    if (chat.pair) {
      const block = await blockBetween(q, me, otherOf(chat, me));
      if (block.mine) throw refuse(403, "You blocked this member. Unblock them to write.");
      if (block.theirs || !to.length) throw refuse(403, "This message could not be delivered.");
    } else if (!chat.can_send && !chat.is_admin) throw refuse(403, "Only admins can send messages in this group.");
    const ts = Date.now();
    const [{ id }] = await q("INSERT INTO private_messages (chat_id, user_id, ts, text) VALUES ($1, $2, $3, $4) RETURNING id", [chat.id, me, ts, text]);
    await q("UPDATE private_chats SET last_at = $2, warned_at = NULL WHERE id = $1", [chat.id, ts]);
    await q("UPDATE private_members SET hidden = FALSE, read_id = CASE WHEN user_id = $2 THEN $3 ELSE read_id END WHERE chat_id = $1", [chat.id, me, id]);
    const [row] = await q(`${MESSAGE} WHERE x.id = $1`, [id]);
    return () => {
      const hush = quiet(me, `private-${chat.id}`, text);
      for (const u of to) tell(u, chat.pair ? row.name : chat.name, chat.pair ? text : `${row.name}: ${text}`, chat.id, hush);
      return shape(row);
    };
  }), sending);

  route("post", "/:id/read", async (req, me) => {
    const chat = await view(req.params.id, me);
    // Never past what is really there, so later messages still count as unread
    await db.query(`UPDATE private_members SET read_id = GREATEST(read_id, LEAST($3::int,
        (SELECT COALESCE(MAX(id), 0) FROM private_messages WHERE chat_id = $1)))
      WHERE chat_id = $1 AND user_id = $2`, [chat.id, me, idOf(req.body.upTo) ?? 0]);
    await recount(me);
    // Everything unread on the site, so the app knows when its icon's number can go
    const { rows } = await db.query("SELECT COALESCE(SUM(count), 0)::int AS n FROM unread_counts WHERE user_id = $1", [me]);
    return { ok: true, totalRemaining: rows[0].n };
  });

  // A message of this chat that the caller can see
  const seen = async (q, chat, mid) => {
    const [m] = await q("SELECT * FROM private_messages WHERE id = $1 AND chat_id = $2 AND id > $3 AND NOT is_system", [idOf(mid), chat.id, chat.from_id]);
    if (!m) throw refuse(404, "Message not found.");
    return m;
  };

  route("post", "/:id/messages/:mid/reaction", (req, me) => change(req.params.id, me, async (q, chat) => {
    const { emoji } = req.body;
    if (emoji != null && !isEmoji(emoji)) throw refuse(400, "Reactions must be an emoji.");
    const m = await seen(q, chat, req.params.mid);
    if (chat.pair) {
      const block = await blockBetween(q, me, otherOf(chat, me));
      if (block.mine || block.theirs) throw refuse(403, "This reaction could not be delivered.");
    }
    if (emoji == null) await q("DELETE FROM private_reactions WHERE message_id = $1 AND user_id = $2", [m.id, me]);
    else await q(`INSERT INTO private_reactions (message_id, user_id, emoji) VALUES ($1, $2, $3)
      ON CONFLICT (message_id, user_id) DO UPDATE SET emoji = EXCLUDED.emoji`, [m.id, me, emoji]);
    const still = emoji != null && m.user_id !== me && (await others(q, chat.id, me)).includes(m.user_id);
    const mine = still && await nameOf(q, me);
    return async () => {
      if (still) sendPushToUser(m.user_id, { title: chat.pair ? mine : chat.name, body: `${mine} reacted ${emoji} to your message`, tag: "bsh-reaction", url: `/?go=chat/private-${chat.id}`, notifType: "reaction" });
      return { reactions: (await reactionsOf([m.id]))[m.id] || {} };
    };
  }), tapping);

  // A group's admins may delete a message in it, as a chapter's admin may in theirs
  route("delete", "/:id/messages/:mid", (req, me) => change(req.params.id, me, async (q, chat) => {
    adminOnly(chat);
    const m = await seen(q, chat, req.params.mid);
    await q("DELETE FROM private_messages WHERE id = $1", [m.id]);
  }), tapping);

  // ── Blocking and reporting ──────────────────────────────────────────────────
  route("post", "/:id/block", (req, me) => change(req.params.id, me, async (q, chat) => {
    if (!chat.pair) throw refuse(400, "Blocking is for direct chats.");
    const other = otherOf(chat, me);
    if (req.body.on === true) await q("INSERT INTO private_blocks (user_id, blocked_id) SELECT $1, id FROM users WHERE id = $2 ON CONFLICT DO NOTHING", [me, other]);
    else if (req.body.on === false) await q("DELETE FROM private_blocks WHERE user_id = $1 AND blocked_id = $2", [me, other]);
    else throw refuse(400, "On or off?");
  }), tapping);

  // Copies the message and the few before it that the caller could see. That copy is all the
  // arch-admin is ever given of a private chat.
  route("post", "/:id/messages/:mid/report", (req, me) => change(req.params.id, me, async (q, chat) => {
    const m = await seen(q, chat, req.params.mid);
    if (m.user_id === me) throw refuse(400, "This is your own message.");
    const rows = await q(`${MESSAGE} WHERE x.chat_id = $1 AND x.id > $2 AND x.id <= $3 AND NOT x.is_system ORDER BY x.id DESC LIMIT $4`,
      [chat.id, chat.from_id, m.id, REPORT_BEFORE + 1]);
    await q(`INSERT INTO private_reports (chat_id, chat_name, message_id, reporter_id, ts, messages) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT DO NOTHING`, [chat.id, chat.pair ? "Direct chat" : chat.name, m.id, me, Date.now(),
      JSON.stringify(rows.reverse().map(r => ({ author: r.name, ts: Number(r.ts), text: r.text, reported: r.id === m.id })))]);
    const arch = await q("SELECT id FROM users WHERE role = 'arch_admin' AND id <> $1", [me]);
    return () => { for (const a of arch) sendPushToUser(a.id, { title: "Bros of St. Hyacinth", body: "A private message was reported. See it on your profile.", tag: "private-report", url: "/?go=profile/reports", notifType: "chapter-membership" }); };
  }), slow(20, 60, "Too many reports in a short time. Please try again later."));

  // ── The arch-admin ──────────────────────────────────────────────────────────
  // Which groups exist and who is in them, and what was reported. No messages, and no
  // sign that a direct chat exists unless one of the two reported it.
  route("get", "/admin/overview", async () => ({
    groups: (await db.query(`SELECT c.id, c.name, c.last_at::float8 AS at,
        (SELECT json_agg(json_build_object('id', u.id, 'name', ${NAME}, 'admin', m.is_admin) ORDER BY m.is_admin DESC, u.first_name)
         FROM private_members m JOIN users u ON u.id = m.user_id WHERE m.chat_id = c.id) AS members
      FROM private_chats c WHERE c.pair IS NULL ORDER BY LOWER(c.name), c.id`)).rows,
    reports: (await db.query(`SELECT r.id, r.chat_name AS chat, r.chat_id IS NOT NULL AS exists, r.ts::float8 AS ts, r.messages, ${NAME} AS by
      FROM private_reports r LEFT JOIN users u ON u.id = r.reporter_id ORDER BY r.ts DESC LIMIT 100`)).rows,
  }), archOnly);
  route("delete", "/admin/groups/:id", async (req) => {
    const { rowCount } = await db.query("DELETE FROM private_chats WHERE id = $1 AND pair IS NULL", [idOf(req.params.id)]);
    if (!rowCount) throw refuse(404, "Group not found.");
  }, archOnly);
  // Done with a report, and, if asked, the reported chat goes for everyone
  route("delete", "/admin/reports/:id", async (req) => transaction(async q => {
    const [r] = await q("DELETE FROM private_reports WHERE id = $1 RETURNING chat_id", [idOf(req.params.id)]);
    if (!r) throw refuse(404, "Report not found.");
    if (req.body?.chat === true && r.chat_id) await q("DELETE FROM private_chats WHERE id = $1", [r.chat_id]);
  }), archOnly);

  // ── Upkeep, every six hours ─────────────────────────────────────────────────
  // Keeps each chat's newest messages, and deletes chats unused for six months,
  // two weeks after telling their members.
  async function upkeep(now = Date.now()) {
    try {
      const { rows: full } = await db.query("SELECT chat_id FROM private_messages GROUP BY chat_id HAVING COUNT(*) > $1", [KEEP]);
      for (const c of full) await db.query(`DELETE FROM private_messages WHERE chat_id = $1 AND id <=
        (SELECT id FROM private_messages WHERE chat_id = $1 ORDER BY id DESC OFFSET $2 LIMIT 1)`, [c.chat_id, KEEP]);
      await db.query("DELETE FROM private_chats WHERE last_at < $1 AND warned_at < $2", [now - UNUSED, now - WARNING]);
      const { rows: quiet } = await db.query(`UPDATE private_chats SET warned_at = $2 WHERE last_at < $1 AND warned_at IS NULL RETURNING id, name`, [now - UNUSED + WARNING, now]);
      for (const c of quiet) {
        const on = new Date(now + WARNING + DAY / 4).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });
        const says = `Nobody has written here for almost six months. This chat will be deleted after ${on} unless someone writes in it.`;
        await note((sql, p) => db.query(sql, p), c.id, says);
        const { rows } = await db.query(`SELECT m.user_id FROM private_members m JOIN users u ON u.id = m.user_id WHERE m.chat_id = $1 AND NOT m.hidden AND ${FULL}`, [c.id]);
        for (const m of rows) tell(m.user_id, c.name || "Private chat", says, c.id);
      }
      await afterAccountDeleted();
    } catch (err) { console.error("private upkeep:", err.message); }
  }
  // An account that is deleted takes its places in chats with it
  const afterAccountDeleted = () => tidy((sql, p) => db.query(sql, p)).catch(err => console.error("private tidy:", err.message));

  return { init, upkeep, afterAccountDeleted };
};
