// ─── BROTHERS OF ST. HYACINTH — BACKEND SERVER (Postgres) ───────────────────
//
// Stack: Node.js + Express + PostgreSQL (via pg) + JWT auth
//
// API SURFACE:
//   POST   /api/auth/register         — create account
//   POST   /api/auth/login            — log in, receive JWT
//   GET    /api/auth/me               — verify token, return user info
//   DELETE /api/auth/account          — delete own account (password x2)
//   GET    /api/community/users       — all users' lift logs (excluding caller)
//   GET    /api/board/messages        — newest page (50); ?since=ts for new, ?before=ts for older pages
//   POST   /api/board/messages        — post a new message
//   POST   /api/board/reactions       — toggle a reaction on a message
//   GET    /api/push/vapid-public-key   — get VAPID public key
//   POST   /api/push/subscribe          — save push subscription
//   DELETE /api/push/subscribe          — remove push subscription
//
// BACKGROUND JOBS:
//   On boot + every 6h: purge orphan Cloudinary assets, then delete oldest
//   messages if Postgres >90% or Cloudinary >90% full (target: 80%)
// ─────────────────────────────────────────────────────────────────────────────

require("dotenv").config();
const express   = require("express");
const compression = require("compression");
const cors      = require("cors");
const rateLimit = require("express-rate-limit");
const path     = require("path");
const fs       = require("fs");
const bcrypt   = require("bcryptjs");
const jwt      = require("jsonwebtoken");
const { Pool } = require("pg");
const cloudinary  = require("cloudinary").v2;
const multer      = require("multer");
const streamifier = require("streamifier");
const webpush     = require("web-push");
const http        = require("http");
const https       = require("https");
const dns         = require("dns");
const net         = require("net");
const zlib        = require("zlib");

const app        = express();
const PORT       = process.env.PORT || 4000;
// The key that signs sign-ins. It must be a long random value set in Railway's
// variables. Two earlier values were published in the public GitHub repository, so
// they are refused (recognized by fingerprint). If the key is missing or refused, the
// server still runs, with a random key made at startup: everyone stays signed in until
// the server restarts, and nobody can forge a sign-in.
const LEAKED_JWT_SECRET_FINGERPRINTS = new Set([
  "68b9f3fb47212d934194cdc4c285b3bcc559d0346267ec58d8a0fe7e015a29fb",
  "8d6a90dfc998798aef0638c94194ff18feed7c3a48f82b183cbffb2ef6f4c54a",
]);
const JWT_SECRET = (() => {
  const crypto = require("crypto");
  const configured = process.env.JWT_SECRET || "";
  const fingerprint = crypto.createHash("sha256").update(configured).digest("hex");
  if (configured.length >= 32 && !LEAKED_JWT_SECRET_FINGERPRINTS.has(fingerprint)) return configured;
  console.error(
    "⚠ JWT_SECRET is " + (configured ? (LEAKED_JWT_SECRET_FINGERPRINTS.has(fingerprint) ? "a published value" : "too short (needs 32+ characters)") : "not set") +
    ". Using a temporary random key: members will be signed out whenever the server restarts. Set a new JWT_SECRET in Railway."
  );
  return crypto.randomBytes(48).toString("hex");
})();
if (!process.env.TURNSTILE_SECRET_KEY) {
  console.warn("⚠ TURNSTILE_SECRET_KEY is not set: the sign-up CAPTCHA is not being checked.");
}

// ── Cloudinary ────────────────────────────────────────────────────────────────
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Multer — memory storage (no disk writes; we stream directly to Cloudinary)
const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 100 * 1024 * 1024 }, // 100 MB max
});
// Profile photos: the app sends a 600x600 crop, so 10 MB is far more than it needs
const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 10 * 1024 * 1024 },
});

// ── Web Push (VAPID) ──────────────────────────────────────────────────────────
// Generate keys once with: node -e "const wp=require('web-push');console.log(wp.generateVAPIDKeys())"
// Then set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY in Railway environment variables.
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(
    "mailto:graftonlagarde@protonmail.com",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
}
const POSTGRES_LIMIT_BYTES    = 1 * 1024 * 1024 * 1024; // 1 GB (Railway free tier)
const CLOUDINARY_LIMIT_BYTES  = 25 * 1024 * 1024 * 1024; // 25 GB (Cloudinary free tier)
const CLEANUP_THRESHOLD       = 0.90; // trigger at 90%
const CLEANUP_TARGET          = 0.80; // clean down to 80%

// ── Body-weight-adjusted exercises ────────────────────────────────────────────
// For these weighted exercises part of the user's own body weight is moved along
// with the added weight, so a plain Epley estimate on the added weight alone
// badly understates strength. The value is the fraction of body weight that
// counts as load (approximate): pull-ups and dips move essentially all of it.
// A back extension moves only the head/arms/trunk above the hips (~60-68% of body
// mass), but that mass sits closer to the hip than a plate held at the chest, so in
// plate-equivalent terms (torque about the hip) it counts as ~0.45.
// Keep in sync with BW_FRACTIONS in App.js.
const BW_FRACTIONS = {
  "Weighted Pull-up":        1.0,
  "Weighted Dips":           1.0,
  "Weighted Back Extension": 0.45,
};
const isBwExercise = (ex) => Object.prototype.hasOwnProperty.call(BW_FRACTIONS, ex);

// ── Database ──────────────────────────────────────────────────────────────────
// Railway injects DATABASE_URL automatically when you add a Postgres addon.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false,
});

const db = {
  connect: () => pool.connect(),
  query: (sql, params) => pool.query(sql, params),
};

// ── Storage cleanup ───────────────────────────────────────────────────────────

// ── Stream a buffer directly to Cloudinary (no temp files) ───────────────────
function streamUploadToCloudinary(buffer, options) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (err, result) => {
      if (err) reject(err);
      else resolve(result);
    });
    streamifier.createReadStream(buffer).pipe(stream);
  });
}

// ── Delete stale pending uploads (abandoned before send) ──────────────────────
async function purgeStaleUploads() {
  try {
    const STALE_MS = 30 * 60 * 1000; // 30 minutes
    const cutoff   = Date.now() - STALE_MS;
    const { rows } = await db.query(
      "SELECT public_id, resource_type FROM pending_uploads WHERE uploaded_at < $1",
      [cutoff]
    );
    if (rows.length === 0) return;
    for (const row of rows) {
      try {
        await cloudinary.uploader.destroy(row.public_id, { resource_type: row.resource_type });
      } catch (e) {
        console.warn(`⚠ Could not delete stale Cloudinary asset ${row.public_id}:`, e.message);
      }
      await db.query("DELETE FROM pending_uploads WHERE public_id = $1", [row.public_id]);
    }
    console.log(`🧹 Purged ${rows.length} stale upload(s).`);
  } catch (err) {
    console.error("purgeStaleUploads error:", err.message);
  }
}

// Deletes a Cloudinary file. Cloudinary's destroy needs the real resource type
// ("image", "video" or "raw" — "auto" is not accepted). Uploads store video and
// audio as "video" and everything else as "image" (see /api/upload), so that type
// is tried first; if Cloudinary reports "not found", the other types are tried.
async function deleteCloudinaryAsset(publicId, mimeType) {
  if (!publicId) return false;
  const t = String(mimeType || "").toLowerCase();
  const first = (t.startsWith("video/") || t.startsWith("audio/")) ? "video" : "image";
  const order = [first, ...["image", "video", "raw"].filter(x => x !== first)];
  for (const resource_type of order) {
    try {
      const r = await cloudinary.uploader.destroy(publicId, { resource_type });
      if (r && r.result === "ok") return true;
    } catch (err) {
      console.warn(`⚠ Cloudinary delete failed for ${publicId} (${resource_type}):`, err.message);
    }
  }
  return false;
}

// Deletes every Cloudinary file attached to a message row (main + extra attachments).
// Only files in the chat upload folder are deleted with a message. Any other file a
// message names (profile photos, Bible audio) is left alone; if nothing else uses it,
// the regular orphan cleanup removes it as before.
async function deleteMessageMedia(row) {
  const isChatUpload = (id) => typeof id === "string" && id.startsWith("bros-of-st-hyacinth/");
  if (isChatUpload(row.media_public_id)) await deleteCloudinaryAsset(row.media_public_id, row.media_type);
  if (row.media_extra) {
    let extras = [];
    try { extras = JSON.parse(row.media_extra) || []; } catch (_) {}
    for (const m of extras) if (m && isChatUpload(m.publicId)) await deleteCloudinaryAsset(m.publicId, m.type);
  }
}

// The Bible recordings are never cleaned up. Files added through Cloudinary's own website
// sit in the bible-audio folder but get an address without the folder's name (for example
// "Ruth-trimmed_nrc9lb"), so the folder and the "-trimmed" name each protect a file too.
const isBibleAudio = (asset) =>
  asset.public_id.startsWith("bible-audio/") ||
  asset.asset_folder === "bible-audio" ||
  /^[A-Za-z-]+-trimmed(_[a-z0-9]+)?$/.test(asset.public_id);

async function purgeOrphanCloudinaryAssets() {
  try {
    const { rows } = await db.query(
      "SELECT media_public_id, media_extra FROM messages WHERE media_public_id IS NOT NULL OR media_extra IS NOT NULL"
    );
    const knownIds = new Set();
    for (const row of rows) {
      if (row.media_public_id) knownIds.add(row.media_public_id);
      if (row.media_extra) {
        for (const m of JSON.parse(row.media_extra)) {
          if (m.publicId) knownIds.add(m.publicId);
        }
      }
    }
    // Also protect profile photos AND chat-alias photos. Each is protected by its stored
    // public ID and, as a safeguard, by the ID read from its URL (older rows may lack one).
    const { rows: avatarRows } = await db.query(`
      SELECT id, avatar_url, avatar_public_id, chat_alias_avatar_url, chat_alias_avatar_public_id
      FROM users
      WHERE avatar_url IS NOT NULL OR avatar_public_id IS NOT NULL
         OR chat_alias_avatar_url IS NOT NULL OR chat_alias_avatar_public_id IS NOT NULL
    `);
    const aliasPhotos = []; // [{ userId, publicId }] — checked for existence after listing
    for (const row of avatarRows) {
      const avatarId = row.avatar_public_id || cloudinaryIdFromUrl(row.avatar_url);
      if (avatarId) knownIds.add(avatarId);
      const aliasId = row.chat_alias_avatar_public_id || cloudinaryIdFromUrl(row.chat_alias_avatar_url);
      if (aliasId) {
        knownIds.add(aliasId);
        aliasPhotos.push({ userId: row.id, publicId: aliasId });
      }
    }
    const existingImageIds = new Set(); // every image currently in Cloudinary
    let orphanCount = 0;
    // Cloudinary requires separate calls per resource_type — "auto" is not valid for listing
    for (const resourceType of ["image", "video", "raw"]) {
      let nextCursor = null;
      do {
        const params = { max_results: 500, resource_type: resourceType };
        if (nextCursor) params.next_cursor = nextCursor;
        const result = await cloudinary.api.resources(params);
        for (const asset of result.resources) {
          if (resourceType === "image") existingImageIds.add(asset.public_id);
          if (isBibleAudio(asset)) continue;
          if (!knownIds.has(asset.public_id)) {
            try {
              await cloudinary.uploader.destroy(asset.public_id, { resource_type: resourceType });
              orphanCount++;
            } catch (e) {
              console.warn(`⚠ Could not delete orphan ${asset.public_id}:`, e.message);
            }
          }
        }
        nextCursor = result.next_cursor;
      } while (nextCursor);
    }
    if (orphanCount > 0) console.log(`🧹 Purged ${orphanCount} orphan Cloudinary assets.`);

    // Clear alias-photo records whose file no longer exists in Cloudinary, so the chat
    // stops pointing at a dead image. Runs only after the full listing succeeded.
    let clearedAliases = 0;
    for (const { userId, publicId } of aliasPhotos) {
      if (existingImageIds.has(publicId)) continue;
      await db.query(
        "UPDATE users SET chat_alias_avatar_url = NULL, chat_alias_avatar_public_id = NULL WHERE id = $1",
        [userId]
      );
      clearedAliases++;
    }
    if (clearedAliases > 0) console.log(`🧹 Cleared ${clearedAliases} missing chat-alias photo record(s).`);
  } catch (err) {
    console.error("purgeOrphanCloudinaryAssets error:", err.message);
  }
}

// Extracts a Cloudinary public ID from a delivery URL, e.g.
// https://res.cloudinary.com/x/image/upload/v123/chat-aliases/abc.png → "chat-aliases/abc"
function cloudinaryIdFromUrl(url) {
  if (!url || typeof url !== "string") return null;
  const m = url.match(/\/upload\/(?:[^/]+\/)*?v\d+\/(.+?)(?:\.[a-z0-9]+)?$/i);
  return m ? m[1] : null;
}

async function getStorageUsage() {
  let pgBytes = 0;
  try {
    const { rows } = await db.query("SELECT pg_database_size(current_database()) AS size");
    pgBytes = Number(rows[0].size);
  } catch (err) {
    console.error("Could not read Postgres size:", err.message);
  }
  let cloudinaryBytes = 0;
  try {
    const usage = await cloudinary.api.usage();
    cloudinaryBytes = usage.storage.usage;
  } catch (err) {
    console.error("Could not read Cloudinary usage:", err.message);
  }
  return {
    pg:         { bytes: pgBytes,         limit: POSTGRES_LIMIT_BYTES,  pct: pgBytes / POSTGRES_LIMIT_BYTES },
    cloudinary: { bytes: cloudinaryBytes, limit: CLOUDINARY_LIMIT_BYTES, pct: cloudinaryBytes / CLOUDINARY_LIMIT_BYTES },
  };
}

// ── Storage cleanup ───────────────────────────────────────────────────────────
// When Postgres or Cloudinary passes CLEANUP_THRESHOLD (90%), deletes the oldest chat
// messages (global and chapter alike) to bring usage back to CLEANUP_TARGET (80%).
// It measures ONCE, works out how many bytes must go, picks just enough of the oldest
// messages using their stored sizes, then deletes them in one pass. (It never loops on
// re-measuring: Postgres doesn't shrink after DELETE and Cloudinary's usage figures
// aren't live, so a measure-and-repeat loop would delete everything.)
// Safety: one run never deletes more than CLEANUP_MAX_SHARE of all messages.
// Set CLEANUP_DRY_RUN=true in Railway to only log what would be deleted.
const CLEANUP_MAX_SHARE = 0.20;

async function runStorageCleanup() {
  try {
    const dryRun = process.env.CLEANUP_DRY_RUN === "true";
    const usage = await getStorageUsage();
    console.log(`📊 Storage — Postgres: ${(usage.pg.pct*100).toFixed(1)}% | Cloudinary: ${(usage.cloudinary.pct*100).toFixed(1)}%`);
    const pgOver  = usage.pg.pct >= CLEANUP_THRESHOLD;
    const cldOver = usage.cloudinary.pct >= CLEANUP_THRESHOLD;
    if (!pgOver && !cldOver) return;
    console.log(`⚠ Storage threshold exceeded — planning cleanup${dryRun ? " (DRY RUN — nothing will be deleted)" : ""}…`);

    // Cloudinary's usage figure lags behind deletions, so subtract what recent runs already freed
    await db.query("CREATE TABLE IF NOT EXISTS storage_cleanup_runs (ran_at BIGINT NOT NULL, cloudinary_freed BIGINT NOT NULL DEFAULT 0)");
    const { rows: [recent] } = await db.query(
      "SELECT COALESCE(SUM(cloudinary_freed), 0) AS freed FROM storage_cleanup_runs WHERE ran_at > $1",
      [Date.now() - 48 * 60 * 60 * 1000]
    );
    const cldEffective = Math.max(0, usage.cloudinary.bytes - Number(recent.freed));
    const cldNeed = cldOver ? cldEffective - CLEANUP_TARGET * usage.cloudinary.limit : 0;
    let   pgNeed  = pgOver  ? usage.pg.bytes        - CLEANUP_TARGET * usage.pg.limit        : 0;

    // All messages, oldest first, with the sizes needed to plan
    const { rows: msgs } = await db.query(`
      SELECT id, ts, media_bytes, media_type, media_public_id, media_extra, pg_column_size(m.*) AS row_bytes
      FROM messages m ORDER BY ts ASC, id ASC
    `);
    if (msgs.length === 0) { console.warn("⚠ Cleanup: no messages to delete — storage is used by something else."); return; }
    const maxCount = Math.max(1, Math.floor(msgs.length * CLEANUP_MAX_SHARE));

    // Cloudinary bytes a message frees (main file + extra attachments)
    const mediaBytesOf = (m) => {
      let b = m.media_public_id ? Number(m.media_bytes) || 0 : 0;
      if (m.media_extra) {
        try { for (const x of JSON.parse(m.media_extra) || []) if (x && x.publicId) b += Number(x.bytes) || 0; } catch (_) {}
      }
      return b;
    };

    // Postgres: scale row sizes up to real on-disk size (indexes, overhead)
    const { rows: [tbl] } = await db.query("SELECT pg_total_relation_size('messages') AS bytes");
    const tableBytes = Number(tbl.bytes) || 0;
    const rowTotal   = msgs.reduce((n, m) => n + (Number(m.row_bytes) || 0), 0) || 1;
    const diskFactor = tableBytes / rowTotal;
    const pgBytesOf  = (m) => (Number(m.row_bytes) || 0) * diskFactor;
    if (pgNeed > 0 && tableBytes < pgNeed) {
      console.warn(`⚠ Cleanup: Postgres needs ${(pgNeed/1e6).toFixed(1)} MB freed but all chat messages total only ${(tableBytes/1e6).toFixed(1)} MB — something else is filling the database. Skipping Postgres cleanup.`);
      pgNeed = 0;
    }

    // If deleting ALL chat media still couldn't reach the target, Cloudinary is filled by
    // something else (e.g. permanent files) — don't wipe chat media for nothing.
    let cldNeedAdj = cldNeed;
    if (cldNeedAdj > 0) {
      const allMedia = msgs.reduce((n, m) => n + mediaBytesOf(m), 0);
      if (allMedia < cldNeedAdj) {
        console.warn(`⚠ Cleanup: Cloudinary needs ${(cldNeedAdj/1e6).toFixed(1)} MB freed but all chat media totals only ${(allMedia/1e6).toFixed(1)} MB — something else is filling Cloudinary. Skipping Cloudinary cleanup.`);
        cldNeedAdj = 0;
      }
    }

    // Pick: oldest media messages until Cloudinary is covered, then oldest of any kind for Postgres
    const picked = new Map();
    let cldFreed = 0, pgFreed = 0, capped = false;
    if (cldNeedAdj > 0) {
      for (const m of msgs) {
        if (cldFreed >= cldNeedAdj) break;
        const mb = mediaBytesOf(m);
        if (mb === 0) continue;
        if (picked.size >= maxCount) { capped = true; break; }
        picked.set(m.id, m); cldFreed += mb; pgFreed += pgBytesOf(m);
      }
    }
    if (pgNeed > 0) {
      for (const m of msgs) {
        if (pgFreed >= pgNeed) break;
        if (picked.has(m.id)) continue;
        if (picked.size >= maxCount) { capped = true; break; }
        picked.set(m.id, m); pgFreed += pgBytesOf(m); cldFreed += mediaBytesOf(m);
      }
    }
    if (picked.size === 0) { console.log("Cleanup: nothing needs deleting (recent cleanups already cover it, or nothing suitable)."); return; }

    const list = [...picked.values()];
    const span = `${new Date(Number(list[0].ts)).toISOString().slice(0,10)} → ${new Date(Number(list[list.length-1].ts)).toISOString().slice(0,10)}`;
    console.log(`🧾 Cleanup plan: ${list.length} of ${msgs.length} messages (${span}); frees ~${(cldFreed/1e6).toFixed(1)} MB Cloudinary, ~${(pgFreed/1e6).toFixed(1)} MB Postgres.`);
    if (capped) console.warn(`⚠ Cleanup capped at ${Math.round(CLEANUP_MAX_SHARE*100)}% of messages — this run will NOT reach the ${Math.round(CLEANUP_TARGET*100)}% target. Check what is using storage.`);
    else if ((cldNeedAdj > 0 && cldFreed < cldNeedAdj) || (pgNeed > 0 && pgFreed < pgNeed))
      console.warn(`⚠ Cleanup: not enough deletable chat data to reach the ${Math.round(CLEANUP_TARGET*100)}% target. Check what is using storage.`);
    if (dryRun) { console.log("🧪 Dry run — nothing deleted."); return; }

    // Delete files, then rows
    for (const m of list) await deleteMessageMedia(m);
    const ids = list.map(m => m.id);
    for (let i = 0; i < ids.length; i += 500) {
      await db.query("DELETE FROM messages WHERE id = ANY($1::int[])", [ids.slice(i, i + 500)]);
    }
    // Hand the freed space back so the size reading actually drops (brief lock on these tables only)
    try {
      await db.query("VACUUM FULL messages");
      await db.query("VACUUM FULL reactions");
    } catch (e) {
      console.warn("⚠ Cleanup: VACUUM FULL failed:", e.message);
    }
    await db.query("INSERT INTO storage_cleanup_runs (ran_at, cloudinary_freed) VALUES ($1, $2)", [Date.now(), Math.round(cldFreed)]);
    const after = await getStorageUsage();
    console.log(`✅ Cleanup complete — deleted ${list.length} messages. Postgres now ${(after.pg.pct*100).toFixed(1)}% (Cloudinary figures update with a delay).`);
  } catch (err) {
    console.error("runStorageCleanup error:", err.message);
  }
}

// The global chat and each chapter's chat keep their newest messages; older ones go, files
// and all, however much storage is free. (Private chats have their own rule: privateChats.js)
const CHAT_KEEP = 20000;
async function trimChats(keep = CHAT_KEEP) {
  if (process.env.CLEANUP_DRY_RUN === "true") return;
  try {
    const { rows: old } = await db.query(`
      SELECT id, media_public_id, media_type, media_extra FROM (
        SELECT id, media_public_id, media_type, media_extra,
          ROW_NUMBER() OVER (PARTITION BY chapter_id ORDER BY ts DESC, id DESC) AS place FROM messages
      ) ranked WHERE place > $1`, [keep]);
    for (const m of old) await deleteMessageMedia(m);
    for (let i = 0; i < old.length; i += 500)
      await db.query("DELETE FROM messages WHERE id = ANY($1::int[])", [old.slice(i, i + 500).map(m => m.id)]);
    if (old.length) console.log(`Chats trimmed to their newest ${keep}: ${old.length} old messages deleted.`);
  } catch (err) { console.error("trimChats error:", err.message); }
}

// Adds the year to a legacy year-less session date: "Nov 8" → "Nov 8, 2026".
// The year comes from the session's creation time (ms), read in Eastern time; a
// Dec/Jan mismatch across New Year is corrected. Dates that already have a year,
// or are in any other format, are returned unchanged.
function withSessionYear(dateText, tsMs) {
  if (typeof dateText !== "string") return dateText;
  const text = dateText.trim();
  const m = text.match(/^([A-Za-z]{3}) +(\d{1,2})$/);
  if (!m) return dateText;
  const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
  const textMonth = MONTHS.indexOf(m[1].toLowerCase());
  const created = new Date(Number(tsMs) || Date.now());
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric" }).formatToParts(created);
  let year = Number(parts.find(p => p.type === "year").value);
  const createdMonth = Number(parts.find(p => p.type === "month").value) - 1;
  if (textMonth === 11 && createdMonth === 0) year -= 1;      // "Dec 31" created just after New Year
  else if (textMonth === 0 && createdMonth === 11) year += 1; // "Jan 1" created just before New Year
  return `${text}, ${year}`;
}

// ── Create tables on first boot ───────────────────────────────────────────────
async function initDb() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id          SERIAL PRIMARY KEY,
      first_name  TEXT NOT NULL,
      last_name   TEXT NOT NULL,
      email       TEXT NOT NULL UNIQUE,
      password    TEXT NOT NULL,
      role        TEXT NOT NULL DEFAULT 'user',
      avatar_url        TEXT,
      avatar_public_id  TEXT,
      email_verified    BOOLEAN NOT NULL DEFAULT false,
      created_at  BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
    );

    -- Add email_verified to existing deployments
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false;

    CREATE TABLE IF NOT EXISTS email_verifications (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token      TEXT NOT NULL UNIQUE,
      expires_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lift_logs (
      id          SERIAL PRIMARY KEY,
      user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      exercise    TEXT NOT NULL,
      rep_cat     INTEGER NOT NULL,
      weight      NUMERIC NOT NULL,
      date        TEXT NOT NULL,
      ts          BIGINT NOT NULL,
      created_at  BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
    );

    CREATE TABLE IF NOT EXISTS meetings (
      id              SERIAL PRIMARY KEY,
      title           TEXT NOT NULL,
      created_by      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scheduled_at    BIGINT NOT NULL,
      daily_room_name TEXT NOT NULL,
      daily_room_url  TEXT NOT NULL,
      active_participants INTEGER NOT NULL DEFAULT 0,
      join_count      INTEGER NOT NULL DEFAULT 0,
      created_at      BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
    );

    CREATE TABLE IF NOT EXISTS meeting_invitees (
      id                SERIAL PRIMARY KEY,
      meeting_id        INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
      user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status            TEXT NOT NULL DEFAULT 'invited',
      notified_reminder BOOLEAN NOT NULL DEFAULT FALSE,
      UNIQUE(meeting_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS workout_sessions (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date       TEXT NOT NULL,
      created_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
      UNIQUE(user_id, date)
    );

    CREATE TABLE IF NOT EXISTS session_sets (
      id               SERIAL PRIMARY KEY,
      session_id       INTEGER NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
      user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      exercise         TEXT NOT NULL,
      set_type         TEXT NOT NULL, -- 'weighted' | 'bodyweight' | 'duration'
      weight           NUMERIC,
      reps             INTEGER,
      duration_seconds INTEGER,
      migrated         BOOLEAN NOT NULL DEFAULT FALSE,
      created_at       BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
    );

    CREATE TABLE IF NOT EXISTS personal_records (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      exercise   TEXT NOT NULL,
      value      NUMERIC NOT NULL,
      updated_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
      UNIQUE(user_id, exercise)
    );

    CREATE TABLE IF NOT EXISTS body_weight_logs (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      weight     NUMERIC(6,2) NOT NULL,
      logged_at  BIGINT NOT NULL,  -- start of the day the weigh-in applies to (client local midnight, ms)
      created_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
      UNIQUE(user_id, logged_at)
    );

    -- Body fat measurements (U.S. Navy method inputs). The percentage is computed in the app.
    CREATE TABLE IF NOT EXISTS body_fat_logs (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      height_in  NUMERIC(5,2) NOT NULL,
      neck_in    NUMERIC(5,2) NOT NULL,
      waist_in   NUMERIC(5,2) NOT NULL,
      age        INTEGER NOT NULL,
      logged_at  BIGINT NOT NULL,  -- start of the day the measurement applies to (client local midnight, ms)
      created_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
      UNIQUE(user_id, logged_at)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id               SERIAL PRIMARY KEY,
      user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      author           TEXT NOT NULL,
      ts               BIGINT NOT NULL,
      text             TEXT NOT NULL DEFAULT '',
      media_url        TEXT,
      media_type       TEXT,
      media_bytes      INTEGER DEFAULT 0,
      media_public_id  TEXT,
      is_system        BOOLEAN NOT NULL DEFAULT FALSE,
      created_at       BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
    );

    CREATE TABLE IF NOT EXISTS reactions (
      message_id  INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      emoji       TEXT NOT NULL,
      username    TEXT NOT NULL,
      PRIMARY KEY (message_id, emoji, username)
    );

    CREATE TABLE IF NOT EXISTS pending_uploads (
      id            SERIAL PRIMARY KEY,
      public_id     TEXT NOT NULL UNIQUE,
      resource_type TEXT NOT NULL DEFAULT 'image',
      user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      uploaded_at   BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint   TEXT NOT NULL UNIQUE,
      p256dh     TEXT NOT NULL,
      auth       TEXT NOT NULL,
      created_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT
    );
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS unread_counts (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type    TEXT NOT NULL DEFAULT 'global-chat',
      count   INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, type)
    );
  `);
  // Migrate any existing single-column rows to the new schema
  await db.query(`
    ALTER TABLE unread_counts ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'global-chat';
  `);
  // Fix primary key — old table had PK on (user_id) only, needs (user_id, type)
  // Drop the old PK and add the composite one if it doesn't already exist
  await db.query(`
    DO $$
    BEGIN
      -- Drop old single-column primary key if it exists
      IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'unread_counts_pkey'
          AND contype = 'p'
          AND array_length(conkey, 1) = 1
      ) THEN
        ALTER TABLE unread_counts DROP CONSTRAINT unread_counts_pkey;
        ALTER TABLE unread_counts ADD PRIMARY KEY (user_id, type);
      END IF;
    END$$;
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS password_resets (
      id         SERIAL PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token      TEXT NOT NULL UNIQUE,
      expires_at BIGINT NOT NULL
    );
  `);
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user';`);
  // Raised on every password reset; sign-ins issued before it no longer work
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;`);
  // True while this invitee is in the meeting's call (so a leave only counts once, and only for someone who joined)
  await db.query(`ALTER TABLE meeting_invitees ADD COLUMN IF NOT EXISTS in_call BOOLEAN NOT NULL DEFAULT FALSE;`);
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;`);
  await db.query(`ALTER TABLE meetings ADD COLUMN IF NOT EXISTS join_count INTEGER NOT NULL DEFAULT 0;`);
  await db.query(`ALTER TABLE meetings ADD COLUMN IF NOT EXISTS active_participants INTEGER NOT NULL DEFAULT 0;`);
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_public_id TEXT;`);
  // A semi-approved member: everything but Chat and the Rule. Only admins are told.
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS limited BOOLEAN NOT NULL DEFAULT false;`);
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS chat_alias_name TEXT;`);
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS chat_alias_avatar_url TEXT;`);
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS chat_alias_avatar_public_id TEXT;`);
  // Who reacted, so global chat can show his chat alias instead of his real name.
  // alias = the alias he had at the time, shown if his account is later deleted.
  await db.query(`ALTER TABLE reactions ADD COLUMN IF NOT EXISTS user_id INTEGER;`);
  await db.query(`ALTER TABLE reactions ADD COLUMN IF NOT EXISTS alias TEXT;`);
  // Older reactions carry only a real name: link each to its member where exactly one has that name
  await db.query(`
    UPDATE reactions r SET user_id = m.id, alias = m.chat_alias_name
    FROM (
      SELECT MIN(id) AS id, first_name || ' ' || last_name AS name, MIN(chat_alias_name) AS chat_alias_name
      FROM users GROUP BY first_name || ' ' || last_name HAVING COUNT(*) = 1
    ) m
    WHERE r.user_id IS NULL AND r.username = m.name;
  `);
  await db.query(`ALTER TABLE session_sets ADD COLUMN IF NOT EXISTS migrated BOOLEAN NOT NULL DEFAULT FALSE;`);

  // Step 1: Mark all pre-launch session_sets as migrated (catches any rows from broken migrations)
  await db.query(`
    UPDATE session_sets SET migrated = TRUE
    WHERE migrated = FALSE AND created_at < 1748131200000
  `);

  // Step 2 removed — deduplication was incorrectly deleting legitimate rep-category
  // entries from the old system (one entry per rep_cat per day was correct behavior).
  // True duplicates (same exercise, same rep_cat, same date) are handled by the
  // migration guard in Step 3 which only runs once.

  // Step 2b: Give legacy year-less session dates ("Nov 8") their year ("Nov 8, 2026"),
  // taken from when each session was created. Runs before Step 3 (which uses the same
  // dating) and only touches rows that still lack a year, so it is a no-op after the first boot.
  const { rows: yearlessSessions } = await db.query(
    "SELECT id, date, created_at FROM workout_sessions WHERE date ~ '^[A-Za-z]{3} +[0-9]{1,2}$'"
  );
  for (const s of yearlessSessions) {
    try {
      await db.query("UPDATE workout_sessions SET date = $1 WHERE id = $2", [withSessionYear(s.date, s.created_at), s.id]);
    } catch (e) {
      console.warn(`⚠ Could not add year to session ${s.id} (${s.date}):`, e.message);
    }
  }
  if (yearlessSessions.length > 0) console.log(`📅 Added years to ${yearlessSessions.length} workout session date(s).`);

  // Step 3: The old logging system (lift_logs) is brought into the new one a single time.
  // Once that has succeeded it is written down in one_time_jobs and never runs again, so a set
  // that was later corrected or deleted cannot come back. lift_logs stays only as a backup:
  // nothing reads or writes it any more.
  await db.query("CREATE TABLE IF NOT EXISTS one_time_jobs (name TEXT PRIMARY KEY, done_at BIGINT NOT NULL)");
  const { rows: imported } = await db.query("SELECT 1 FROM one_time_jobs WHERE name = 'lift_logs_import'");
  if (!imported[0]) {
    const BODYWEIGHT_EXERCISES = ["Pull-up", "Push-up", "Dips"];
    const { rows: legacyLogs } = await db.query("SELECT * FROM lift_logs ORDER BY ts ASC");
    for (const log of legacyLogs) {
      const isBodyweight = BODYWEIGHT_EXERCISES.includes(log.exercise);
      let prValue;
      if (isBodyweight) {
        prValue = Number(log.weight);
      } else {
        const reps = Number(log.rep_cat) || 1;
        const w    = Number(log.weight);
        prValue = reps === 1 ? w : Math.round(w * (1 + reps / 30));
      }
      // Body-weight-adjusted exercises get their PRs from recomputeBodyweightPrs()
      // (it needs the user's body weight); never seed them with the plain formula.
      if (!isBwExercise(log.exercise)) {
      await db.query(`
        INSERT INTO personal_records (user_id, exercise, value, updated_at)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (user_id, exercise) DO UPDATE
          SET value = GREATEST(personal_records.value, $3),
              updated_at = CASE WHEN $3 > personal_records.value THEN $4 ELSE personal_records.updated_at END
      `, [log.user_id, log.exercise, prValue, Number(log.ts)]);
      }
      const { rows: sessRows } = await db.query(`
        INSERT INTO workout_sessions (user_id, date, created_at)
        VALUES ($1, $2, $3)
        ON CONFLICT (user_id, date) DO UPDATE SET date = EXCLUDED.date
        RETURNING id
      `, [log.user_id, withSessionYear(log.date, log.ts), Number(log.ts)]);
      const sessionId = sessRows[0].id;
      // Only insert if this exact rep_cat entry doesn't already exist
      await db.query(`
        INSERT INTO session_sets (session_id, user_id, exercise, set_type, weight, reps, duration_seconds, migrated, created_at)
        SELECT $1, $2, $3, $4, $5, $6, NULL, TRUE, $7
        WHERE NOT EXISTS (
          SELECT 1 FROM session_sets
          WHERE session_id = $1 AND exercise = $3 AND migrated = TRUE
            AND reps = $6
            AND (weight = $5 OR ($5 IS NULL AND weight IS NULL))
        )
      `, [
        sessionId, log.user_id, log.exercise,
        isBodyweight ? "bodyweight" : "weighted",
        isBodyweight ? null : Number(log.weight),
        isBodyweight ? Number(log.weight) : Number(log.rep_cat),
        Number(log.ts),
      ]);
    }
    await db.query("INSERT INTO one_time_jobs (name, done_at) VALUES ('lift_logs_import', $1) ON CONFLICT DO NOTHING", [Date.now()]);
    console.log(`📦 Old lift logs imported for the last time (${legacyLogs.length}).`);
  }
  // Body-weight-adjusted exercises have no PR until the user logs a body weight.
  // Clears PRs left over from the old (added-weight-only) formula; idempotent.
  await db.query(
    "DELETE FROM personal_records WHERE exercise = ANY($1) AND user_id NOT IN (SELECT DISTINCT user_id FROM body_weight_logs)",
    [Object.keys(BW_FRACTIONS)]
  );
  // Re-derive the stored PRs of every user who has a body weight on file, so a change to
  // BW_FRACTIONS (or the formula) takes effect on the next boot. Idempotent.
  try {
    const { rows: bwUsers } = await db.query("SELECT DISTINCT user_id FROM body_weight_logs");
    for (const u of bwUsers) await recomputeBodyweightPrs(Number(u.user_id));
  } catch (err) {
    console.error("recompute body-weight PRs on boot:", err.message);
  }
  await db.query(`
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS media_extra TEXT;
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS chapters (
      id          SERIAL PRIMARY KEY,
      name        TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at  BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
      active      BOOLEAN NOT NULL DEFAULT true
    );
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS chapter_memberships (
      id           SERIAL PRIMARY KEY,
      chapter_id   INTEGER NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role         TEXT NOT NULL DEFAULT 'member',
      status       TEXT NOT NULL DEFAULT 'pending',
      requested_at BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT,
      resolved_at  BIGINT,
      UNIQUE(user_id)
    );
  `);
  // The chapter a new user said is nearest (none: they said none, or have not said yet)
  await db.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS near_chapter_id INTEGER REFERENCES chapters(id) ON DELETE SET NULL;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS near_answered BOOLEAN NOT NULL DEFAULT false;
  `);
  // Site admins and chapter admins are the same people, each for their own chapter (see
  // requireAdmin): a chapter's admin is a site admin, and nobody else is but the arch-admin
  await db.query(`
    UPDATE users SET role = 'admin' WHERE role = 'user' AND NOT limited AND id IN
      (SELECT user_id FROM chapter_memberships WHERE role = 'admin' AND status = 'approved');
    UPDATE users SET role = 'user' WHERE role = 'admin' AND id NOT IN
      (SELECT user_id FROM chapter_memberships WHERE role = 'admin' AND status = 'approved')
  `);
  // A brother's request to start a chapter: one each, kept until it is approved, cancelled
  // or replaced (a declined one stays so they can see it was declined)
  await db.query(`
    CREATE TABLE IF NOT EXISTS chapter_proposals (
      user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      name         TEXT NOT NULL,
      description  TEXT NOT NULL DEFAULT '',
      status       TEXT NOT NULL DEFAULT 'pending',
      requested_at BIGINT NOT NULL
    );
  `);
  await db.query(`
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS chapter_id INTEGER;
  `);
  // A message keeps its chapter's number for good, even after the chapter is deleted.
  // The link used to be cleared on deletion, and a message with no chapter is a global
  // one: a deleted chapter's private messages would have appeared in global chat.
  // Chapter numbers are never reused, so no member can reach those messages afterwards.
  const { rows: chapterLinks } = await db.query(`
    SELECT conname FROM pg_constraint
    WHERE contype = 'f' AND conrelid = 'messages'::regclass AND confrelid = 'chapters'::regclass
  `);
  for (const c of chapterLinks) await db.query(`ALTER TABLE messages DROP CONSTRAINT "${c.conname}"`);
  // Picture and video sizes, so the chat can keep their space while they load
  await db.query(`
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS media_width  INTEGER;
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS media_height INTEGER;
  `);
  // Lets the chat find its newest messages without reading them all
  await db.query(`
    CREATE INDEX IF NOT EXISTS messages_global_ts  ON messages (ts DESC) WHERE chapter_id IS NULL;
    CREATE INDEX IF NOT EXISTS messages_chapter_ts ON messages (chapter_id, ts DESC) WHERE chapter_id IS NOT NULL;
  `);
  // Retroactively hard-delete any chapters that were previously only deactivated
  await db.query(`DELETE FROM chapters WHERE active = false;`);

  // Ensure the arch-admin account always has the correct role
  await db.query(`
    UPDATE users SET role = 'arch_admin'
    WHERE LOWER(email) = LOWER('graftonlagarde@protonmail.com');
  `);

  await db.query(`
    CREATE TABLE IF NOT EXISTS rule_sections (
      id      TEXT PRIMARY KEY,  -- e.g. 'introduction'
      content TEXT NOT NULL DEFAULT ''
    );
  `);
  // Seed default empty rows for each section
  const sections = ['introduction','guiding_principles','exercise_plan','prayer','discipline','monastic_habit'];
  for (const id of sections) {
    await db.query(
      "INSERT INTO rule_sections (id, content) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
      [id, '']
    );
  }
  await privateChats.init();
  await easterEgg.init();
  console.log("✅ Database tables ready.");
}

// ── Middleware ─────────────────────────────────────────────────────────────────
// Gzip text replies (JSON, HTML, JS). Videos, images and audio are already
// compressed formats, so compression() leaves them alone.
app.use(compression());
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "2mb" }));

// Trust Railway's proxy so rate limiting uses the real client IP
app.set("trust proxy", 1);

// Rate limiter for auth routes — 10 attempts per 15 minutes per IP
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: "Too many attempts. Please try again in 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Serve /public folder (FBX models, audio files, etc.)
const publicDir = path.join(__dirname, "public");
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir));
} else {
  console.warn("No /public folder found — static assets will not be served.");
}

// Serve React build folder
const buildDir = path.join(__dirname, "build");
if (fs.existsSync(buildDir)) {
  app.use(express.static(buildDir));
} else {
  console.warn("No /build folder found — run npm run build to generate it.");
}

// Limiter for "resend verification email" — 5 per 15 minutes per IP (kept separate
// from authLimiter so resends don't use up sign-in attempts)
const resendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { error: "Too many attempts. Please try again in 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
});
const RESEND_COOLDOWN_MS = 60 * 1000; // at most one verification email per account per minute

// ── Auth helpers ───────────────────────────────────────────────────────────────
const signToken = (user) =>
  jwt.sign({ sub: Number(user.id), tv: Number(user.token_version) || 0 }, JWT_SECRET, { expiresIn: "90d", algorithm: "HS256" });

const requireAuth = async (req, res, next) => {
  const header = req.headers.authorization || "";
  const token  = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Not authenticated" });
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
  try {
    // A password reset raises token_version, which retires every older sign-in.
    // Sign-ins made before versions existed carry none and count as version 0.
    const { rows } = await db.query("SELECT token_version FROM users WHERE id = $1", [payload.sub]);
    if (!rows[0] || (Number(rows[0].token_version) || 0) !== (Number(payload.tv) || 0))
      return res.status(401).json({ error: "Invalid or expired token" });
  } catch (err) {
    console.error("requireAuth:", err.message);
    return res.status(500).json({ error: "Server error." });
  }
  req.userId = payload.sub;
  next();
};

// Escapes text placed inside an email's HTML
const escapeHtml = (str) => String(str).replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const displayName = (u) => `${u.first_name} ${u.last_name}`;
// The pages an account may open besides Workout and its profile
const pagesFor = (u) =>
  u.role === "new_user" ? [] :
  u.limited && u.role === "user" ? ["topcharts", "meet", "audio"] :
  ["topcharts", "boards", "meet", "audio", "rule"];

const shapeUser = (u) => ({
  id:          Number(u.id),
  firstName:   u.first_name,
  lastName:    u.last_name,
  email:       u.email,
  displayName: displayName(u),
  role:        u.role,
  avatarUrl:   u.avatar_url || null,
  chatAliasName:      u.chat_alias_name || null,
  chatAliasAvatarUrl: u.chat_alias_avatar_url || null,
  pages:              pagesFor(u),
});
// As admins see an account. The "semi" mark must never be sent to anyone else.
const shapeUserForAdmin = (u) => ({
  ...shapeUser(u),
  semi:         u.role === "user" && u.limited,
  nearAnswered: u.near_answered,
  nearChapter:  u.near_chapter,        // only when the query asked for it
});

// Middleware: refuse accounts still waiting for approval. Placed before any file
// upload handler, so a refused upload is never read into memory.
const requireMember = async (req, res, next) => {
  try {
    const { rows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (!rows[0] || rows[0].role === "new_user")
      return res.status(403).json({ error: "Your account is awaiting admin approval." });
    next();
  } catch (err) {
    console.error("requireMember:", err.message);
    return res.status(500).json({ error: "Server error." });
  }
};

// Middleware: require arch_admin or admin role
// An admin's powers over accounts reach only the chapter they run: req.onlyChapter is its
// number, and null for the arch-admin, who reaches everyone. An admin with no chapter is refused.
const requireAdmin = async (req, res, next) => {
  try {
    const { rows } = await db.query(`
      SELECT u.role, cm.chapter_id FROM users u
      LEFT JOIN chapter_memberships cm ON cm.user_id = u.id AND cm.role = 'admin' AND cm.status = 'approved'
      WHERE u.id = $1`, [req.userId]);
    const user = rows[0];
    if (!user || (user.role !== 'arch_admin' && !(user.role === 'admin' && user.chapter_id)))
      return res.status(403).json({ error: "Forbidden." });
    req.userRole = user.role;
    req.onlyChapter = user.role === "admin" ? user.chapter_id : null;
    next();
  } catch (err) {
    return res.status(500).json({ error: "Server error." });
  }
};

// The accounts within an admin's reach, as a condition on users u ($1 is req.onlyChapter):
// all of them, or the chapter's members and those who picked it as nearest and are in no other
const WITHIN_REACH = `($1::int IS NULL
  OR EXISTS (SELECT 1 FROM chapter_memberships m WHERE m.user_id = u.id AND m.status = 'approved' AND m.chapter_id = $1)
  OR (u.near_chapter_id = $1 AND NOT EXISTS (SELECT 1 FROM chapter_memberships m WHERE m.user_id = u.id AND m.status = 'approved')))`;
async function userWithinReach(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return null;
  const { rows } = await db.query(`SELECT u.* FROM users u WHERE u.id = $2 AND ${WITHIN_REACH}`, [req.onlyChapter, id]);
  return rows[0] || null;
}

// Middleware: keeps semi-approved members out of Chat and the Rule, in the same plain
// words as any other refusal, so that nothing says why
const requireAllPages = async (req, res, next) => {
  try {
    const { rows } = await db.query("SELECT role, limited FROM users WHERE id = $1", [req.userId]);
    if (rows[0]?.limited && rows[0].role === "user") return res.status(403).json({ error: "Forbidden." });
    next();
  } catch (err) {
    console.error("requireAllPages:", err.message);
    return res.status(500).json({ error: "Server error." });
  }
};

// ── Bible recordings ───────────────────────────────────────────────────────────
// They sit in a private Cloudflare R2 bucket that nobody can open directly. Approved
// members get an address for each book that works for BIBLE_LINK_SECONDS; the key that
// signs them stays here on the server and is allowed only to read that one bucket.
const R2_HOST   = `${process.env.R2_ACCOUNT_ID || "7066758ed99da2c703a9a39d4de07834"}.r2.cloudflarestorage.com`;
const R2_BUCKET = process.env.R2_BUCKET || "bible-audio";
const BIBLE_LINK_SECONDS = 48 * 60 * 60;
const BIBLE_FILES = [
  "Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Josue",
  "Judges", "Ruth", "I-Kings", "II-Kings", "III-Kings", "IV-Kings",
  "I-Paralipomenon", "II-Paralipomenon", "I-Esdras", "II-Esdras", "Tobias", "Judith",
  "Esther", "Job", "Psalms", "Proverbs", "Ecclesiastes", "Canticle-of-Canticles",
  "Wisdom", "Ecclesiasticus", "Isaias", "Jeremias", "Lamentations", "Baruch",
  "Ezekiel", "Daniel", "Osee", "Joel", "Amos", "Abdias",
  "Jonas", "Micheas", "Nahum", "Habacuc", "Sophonias", "Aggeus",
  "Zacharias", "Malachias", "I-Machabees", "II-Machabees", "Matthew", "Mark",
  "Luke", "John", "Acts", "Romans", "I-Corinthians", "II-Corinthians",
  "Galatians", "Ephesians", "Philippians", "Colossians", "I-Thessalonians", "II-Thessalonians",
  "I-Timothy", "II-Timothy", "Titus", "Philemon", "Hebrews", "James",
  "I-Peter", "II-Peter", "I-John", "II-John", "III-John", "Jude",
  "Apocalypse",
].map(name => `${name}.mp3`);

// Signs a read-only address (AWS Signature Version 4, which R2 uses)
function signBibleLink(file, now = new Date()) {
  const crypto = require("crypto");
  const hmac   = (key, text) => crypto.createHmac("sha256", key).update(text).digest();
  const stamp  = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const scope  = `${stamp.slice(0, 8)}/auto/s3/aws4_request`;
  const path   = `/${R2_BUCKET}/${encodeURIComponent(file)}`;
  const query  = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${process.env.R2_ACCESS_KEY_ID}/${scope}`],
    ["X-Amz-Date", stamp],
    ["X-Amz-Expires", String(BIBLE_LINK_SECONDS)],
    ["X-Amz-SignedHeaders", "host"],
  ].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const request = ["GET", path, query, `host:${R2_HOST}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign  = ["AWS4-HMAC-SHA256", stamp, scope, crypto.createHash("sha256").update(request).digest("hex")].join("\n");
  const key     = ["auto", "s3", "aws4_request"].reduce(hmac, hmac(`AWS4${process.env.R2_SECRET_ACCESS_KEY}`, stamp.slice(0, 8)));
  return `https://${R2_HOST}${path}?${query}&X-Amz-Signature=${hmac(key, toSign).toString("hex")}`;
}

app.get("/api/bible/links", requireAuth, requireMember, (req, res) => {
  if (!process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY)
    return res.status(503).json({ error: "The Bible recordings are not set up yet." });
  res.set("Cache-Control", "no-store");
  res.json({ seconds: BIBLE_LINK_SECONDS, links: Object.fromEntries(BIBLE_FILES.map(f => [f, signBibleLink(f)])) });
});

// ── Helper: load reactions for an array of message ids ────────────────────────
// In global chat a member with an alias is listed under it, as his messages are; chapter
// chat uses real names. The viewer's own reactions always come back under his real name,
// which only he receives: the app uses it to mark them as "You".
async function loadReactions(messageIds, viewerId) {
  if (!messageIds.length) return {};
  const placeholders = messageIds.map((_, i) => `$${i + 1}`).join(", ");
  const { rows } = await db.query(
    `SELECT r.message_id, r.emoji,
            CASE
              WHEN m.chapter_id IS NOT NULL OR r.user_id = $${messageIds.length + 1} THEN r.username
              WHEN u.id IS NULL THEN COALESCE(r.alias, r.username)
              ELSE COALESCE(u.chat_alias_name, r.username)
            END AS username
     FROM reactions r
     JOIN messages m ON m.id = r.message_id
     LEFT JOIN users u ON u.id = r.user_id
     WHERE r.message_id IN (${placeholders})`,
    [...messageIds, viewerId]
  );
  const map = {};
  for (const r of rows) {
    if (!map[r.message_id]) map[r.message_id] = {};
    if (!map[r.message_id][r.emoji]) map[r.message_id][r.emoji] = [];
    map[r.message_id][r.emoji].push(r.username);
  }
  return map;
}

// ── Helper: keep only attachment file IDs this sender may claim ───────────────
// The browser sends each attachment's Cloudinary ID. Deleting a message deletes the
// files with those IDs, so an ID is kept only if it is in the chat upload folder and
// is not someone else's pending upload or attachment. Otherwise the ID is dropped:
// the attachment still shows (its address is kept); only the file link is removed.
const CHAT_UPLOAD_PREFIX = "bros-of-st-hyacinth/";
async function mayClaimUpload(userId, publicId) {
  if (typeof publicId !== "string" || !publicId.startsWith(CHAT_UPLOAD_PREFIX)) return false;
  const { rows } = await db.query(`
    SELECT 1 FROM pending_uploads WHERE public_id = $1 AND user_id <> $2
    UNION ALL
    SELECT 1 FROM messages WHERE user_id <> $2
      AND (media_public_id = $1 OR (media_extra IS NOT NULL AND strpos(media_extra, $3) > 0))
    LIMIT 1`,
    [publicId, userId, JSON.stringify(publicId)]
  );
  return rows.length === 0;
}
async function cleanMessageMedia(userId, media, extraItems) {
  let cleanMedia = media && typeof media === "object" ? { ...media } : null;
  if (cleanMedia?.publicId && !(await mayClaimUpload(userId, cleanMedia.publicId))) cleanMedia.publicId = null;
  let cleanExtra = null;
  if (extraItems) {
    cleanExtra = [];
    for (const m of extraItems) {
      if (m && typeof m === "object" && m.publicId && !(await mayClaimUpload(userId, m.publicId))) cleanExtra.push({ ...m, publicId: "" });
      else cleanExtra.push(m);
    }
  }
  return { media: cleanMedia, extraItems: cleanExtra };
}

// The longest message, in every chat
const MAX_MESSAGE = 2000;
const TOO_LONG = "A message can have up to 2,000 characters.";
const badText = (text) => text != null && typeof text !== "string" ? "Message must be text." : text?.trim().length > MAX_MESSAGE ? TOO_LONG : null;

// ── Helper: a picture's width or height as the browser measured it, or null ────
const mediaSize = (v) => (Number.isInteger(v) && v > 0 && v <= 20000 ? v : null);

// ── Helper: the current state of the messages someone is looking at ───────────
// Which messages between two times still exist, and their reactions. The chat asks for
// this as it checks for new messages, so others' reactions and deletions show up too.
const STATE_LIMIT = 400;
async function messageState(chapterId, req) {
  const from = Number(req.query.from), to = Number(req.query.to);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  const { rows } = await db.query(
    `SELECT m.id, m.ts FROM messages m LEFT JOIN users u ON u.id = m.user_id
     WHERE ${chapterId === null ? "m.chapter_id IS NULL" : "m.chapter_id = $4"} AND m.ts BETWEEN $1 AND $2
       AND (u.role IS NULL OR u.role != 'new_user')
     ORDER BY m.ts DESC LIMIT $3`,
    chapterId === null ? [from, to, STATE_LIMIT] : [from, to, STATE_LIMIT, chapterId]
  );
  const ids = rows.map(r => Number(r.id));
  return {
    // When there were too many to list, only the part after this time is complete
    from: rows.length === STATE_LIMIT ? Number(rows[rows.length - 1].ts) + 1 : from,
    to, ids, reactions: await loadReactions(ids, req.userId),
  };
}

// ── Helper: shape a message row for the client ────────────────────────────────
const shapeMessage = (row, reactionsMap, includeUserId = false) => ({
  id:        Number(row.id),
  ...(includeUserId ? { userId: Number(row.user_id) } : {}),
  author:    row.chapter_id ? row.author : (row.chat_alias_name || row.author),
  // Global chat: a member with an alias name never shows his real photo — alias photo or initials only
  avatarUrl: row.chapter_id
    ? (row.avatar_url || null)
    : (row.chat_alias_name
        ? (row.chat_alias_avatar_url || null)
        : (row.chat_alias_avatar_url || row.avatar_url || null)),
  ts:        Number(row.ts),
  text:      row.text,
  chapterId: row.chapter_id ? Number(row.chapter_id) : null,
  media:     row.media_url ? {
    dataUrl:  row.media_url,
    type:     row.media_type,
    bytes:    row.media_bytes,
    publicId: row.media_public_id,
    isVideo:  (row.media_type || "").startsWith("video/"),
    width:    row.media_width  || null,
    height:   row.media_height || null,
  } : null,
  mediaExtra: row.media_extra ? JSON.parse(row.media_extra) : [],
  isSystem:  row.is_system,
  reactions: reactionsMap[Number(row.id)] || {},
});

// ═════════════════════════════════════════════════════════════════════════════
// AUTH ROUTES
// ═════════════════════════════════════════════════════════════════════════════

app.post("/api/auth/register", authLimiter, async (req, res) => {
  try {
    const { firstName, lastName, email, password, turnstileToken } = req.body;
    if (!firstName?.trim() || !lastName?.trim() || !email?.trim() || !password)
      return res.status(400).json({ error: "All fields are required." });
    if (password.length < 8)
      return res.status(400).json({ error: "Password must be at least 8 characters." });

    // Verify Turnstile token
    if (!turnstileToken)
      return res.status(400).json({ error: "Please complete the CAPTCHA." });
    if (process.env.TURNSTILE_SECRET_KEY) {
      const tsRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: process.env.TURNSTILE_SECRET_KEY,
          response: turnstileToken,
        }),
      });
      const tsData = await tsRes.json();
      if (!tsData.success)
        return res.status(400).json({ error: "CAPTCHA verification failed. Please try again." });
    }

    const existing = await db.query("SELECT id FROM users WHERE LOWER(email) = LOWER($1)", [email.trim()]);
    if (existing.rows.length)
      return res.status(409).json({ error: "An account with that email already exists." });

    const hash = await bcrypt.hash(password, 12);
    // New accounts start as 'new_user' — a lesser status that hides community
    // pages and their data until an admin/arch-admin approves them.
    const { rows } = await db.query(
      "INSERT INTO users (first_name, last_name, email, password, email_verified, role) VALUES ($1,$2,$3,$4,false,'new_user') RETURNING *",
      [firstName.trim(), lastName.trim(), email.trim().toLowerCase(), hash]
    );
    const user = rows[0];

    // Generate verification token, expires in 24 hours
    const token     = require("crypto").randomBytes(32).toString("hex");
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    await db.query("DELETE FROM email_verifications WHERE user_id = $1", [user.id]);
    await db.query(
      "INSERT INTO email_verifications (user_id, token, expires_at) VALUES ($1, $2, $3)",
      [user.id, token, expiresAt]
    );

    const appUrl    = process.env.APP_URL || "https://bros-of-st-hyacinth.vercel.app";
    const verifyUrl = `${appUrl}?verify=${token}`;

    if (process.env.RESEND_API_KEY) {
      try {
        await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
            "Content-Type":  "application/json",
          },
          body: JSON.stringify({
            from:    process.env.RESEND_FROM || "Bros of St. Hyacinth <onboarding@resend.dev>",
            to:      [email.trim()],
            subject: "Verify your email — Bros of St. Hyacinth",
            text:    `Welcome to Bros of St. Hyacinth, ${firstName.trim()}!\n\nPlease verify your email address by clicking the link below (expires in 24 hours):\n\n${verifyUrl}\n\nIf you did not create this account, you can safely ignore this email.`,
            html:    `<p>Welcome to Bros of St. Hyacinth, ${escapeHtml(firstName.trim())}!</p>
                      <p>Please verify your email address by clicking the link below (expires in 24 hours):</p>
                      <p><a href="${verifyUrl}">${verifyUrl}</a></p>
                      <p>If you did not create this account, you can safely ignore this email.</p>`,
          }),
        });
      } catch (mailErr) {
        console.error("register: email send error:", mailErr.message);
      }
    } else {
      console.warn("register: RESEND_API_KEY not set — verify URL:", verifyUrl);
    }

    return res.status(201).json({ pending: true, email: email.trim().toLowerCase() });
  } catch (err) {
    console.error("register:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

app.get("/api/auth/verify-email", async (req, res) => {
  const { token } = req.query;
  if (!token) return res.status(400).json({ error: "Token is required." });
  try {
    const { rows } = await db.query(
      "SELECT user_id, expires_at FROM email_verifications WHERE token = $1", [token]
    );
    if (!rows.length) return res.status(400).json({ error: "Invalid or expired verification link." });
    if (Date.now() > rows[0].expires_at) {
      await db.query("DELETE FROM email_verifications WHERE token = $1", [token]);
      return res.status(400).json({ error: "This verification link has expired. Please register again." });
    }
    const userId = rows[0].user_id;
    await db.query("UPDATE users SET email_verified = true WHERE id = $1", [userId]);
    await db.query("DELETE FROM email_verifications WHERE token = $1", [token]);
    const { rows: userRows } = await db.query("SELECT * FROM users WHERE id = $1", [userId]);
    const user = userRows[0];
    const jwt  = signToken(user);

    // Tell the arch-admin that a new member is awaiting approval. The admin of the chapter
    // they pick as nearest is told when they pick it (see /api/near-chapter).
    if (user.role === 'new_user') {
      const { rows: admins } = await db.query(
        "SELECT id FROM users WHERE role = 'arch_admin'"
      );
      const newName = displayName(user);
      for (const a of admins) {
        sendPushToUser(a.id, {
          title: "New member awaiting approval",
          body:  `${newName} just joined and needs to be approved.`,
          tag:   `new-member-${user.id}`,
          url:   "/?go=profile/members",
          notifType: "new-member",
        });
      }
    }

    return res.json({ token: jwt, user: shapeUser(user) });
  } catch (err) {
    console.error("verify-email:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// ── A new user's nearest chapter ──────────────────────────────────────────────
// Asked once, after the email address is confirmed and before the account is approved.

// GET /api/near-chapter — the question, or the answer already given
app.get("/api/near-chapter", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT u.role, u.email_verified, u.near_answered, c.name FROM users u
      LEFT JOIN chapters c ON c.id = u.near_chapter_id WHERE u.id = $1`, [req.userId]);
    const me = rows[0];
    if (me?.role !== "new_user" || !me.email_verified) return res.status(403).json({ error: "Forbidden." });
    if (me.near_answered) return res.json({ answered: true, name: me.name || null });
    const { rows: chapters } = await db.query("SELECT id, name, description FROM chapters WHERE active = true ORDER BY name");
    res.json({ answered: false, chapters });
  } catch (err) {
    console.error("GET /api/near-chapter:", err);
    res.status(500).json({ error: "Server error." });
  }
});

// POST /api/near-chapter — { chapterId }, or null for "none near me"
app.post("/api/near-chapter", requireAuth, async (req, res) => {
  try {
    const { chapterId } = req.body || {};
    let chapter = null;
    if (chapterId !== null) {
      if (!Number.isInteger(chapterId) || chapterId < 1 || chapterId > 2147483647) return res.status(400).json({ error: "Please choose a chapter." });
      const { rows } = await db.query("SELECT id, name FROM chapters WHERE id = $1 AND active = true", [chapterId]);
      if (!rows[0]) return res.status(400).json({ error: "That chapter is no longer there. Please choose another." });
      chapter = rows[0];
    }
    const { rows: me } = await db.query(`
      UPDATE users SET near_chapter_id = $2, near_answered = true
      WHERE id = $1 AND role = 'new_user' AND email_verified AND NOT near_answered RETURNING *`, [req.userId, chapter?.id ?? null]);
    if (!me[0]) return res.status(400).json({ error: "This has already been answered. Please refresh the page." });
    if (chapter) {
      const { rows: admins } = await db.query(`
        SELECT cm.user_id FROM chapter_memberships cm JOIN users u ON u.id = cm.user_id
        WHERE cm.chapter_id = $1 AND cm.role = 'admin' AND cm.status = 'approved' AND u.role = 'admin'`, [chapter.id]);
      for (const a of admins) sendPushToUser(a.user_id, {
        title: "New member awaiting approval",
        body:  `${displayName(me[0])} picked ${chapter.name} as the nearest chapter and needs to be approved.`,
        tag:   `new-member-${req.userId}`,
        url:   "/?go=profile/members",
        notifType: "new-member",
      });
    }
    res.json({ answered: true, name: chapter?.name || null });
  } catch (err) {
    console.error("POST /api/near-chapter:", err);
    res.status(500).json({ error: "Server error." });
  }
});

app.post("/api/auth/resend-verification", resendLimiter, async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Email is required." });
  try {
    const { rows } = await db.query(
      "SELECT id, first_name, email_verified FROM users WHERE LOWER(email) = LOWER($1)", [email]
    );
    if (!rows.length || rows[0].email_verified) return res.json({ ok: true }); // silent
    const userId = rows[0].id;
    // A link was sent less than a minute ago: don't send another (stops inbox flooding)
    const { rows: recent } = await db.query(
      "SELECT 1 FROM email_verifications WHERE user_id = $1 AND expires_at > $2",
      [userId, Date.now() + 24 * 60 * 60 * 1000 - RESEND_COOLDOWN_MS]
    );
    if (recent.length) return res.json({ ok: true });
    const token     = require("crypto").randomBytes(32).toString("hex");
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
    await db.query("DELETE FROM email_verifications WHERE user_id = $1", [userId]);
    await db.query("INSERT INTO email_verifications (user_id, token, expires_at) VALUES ($1,$2,$3)", [userId, token, expiresAt]);
    const appUrl    = process.env.APP_URL || "https://bros-of-st-hyacinth.vercel.app";
    const verifyUrl = `${appUrl}?verify=${token}`;
    if (process.env.RESEND_API_KEY) {
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Authorization": `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from:    process.env.RESEND_FROM || "Bros of St. Hyacinth <onboarding@resend.dev>",
          to:      [email],
          subject: "Verify your email — Bros of St. Hyacinth",
          text:    `Here is your new verification link (expires in 24 hours):\n\n${verifyUrl}`,
          html:    `<p>Here is your new verification link (expires in 24 hours):</p><p><a href="${verifyUrl}">${verifyUrl}</a></p>`,
        }),
      });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error("resend-verification:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

app.post("/api/auth/login", authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ error: "Email and password are required." });

    const { rows } = await db.query(
      "SELECT * FROM users WHERE LOWER(email) = LOWER($1)", [email.trim()]
    );
    const user = rows[0];
    if (!user) return res.status(401).json({ error: "Incorrect email or password." });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ error: "Incorrect email or password." });

    if (!user.email_verified)
      return res.status(403).json({ error: "Please verify your email before logging in.", unverified: true, email: user.email });

    const token = signToken(user);
    return res.json({
      token,
      user: shapeUser(user),
    });
  } catch (err) {
    console.error("login:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

app.get("/api/auth/me", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM users WHERE id = $1", [req.userId]);
    const user = rows[0];
    if (!user) return res.status(404).json({ error: "User not found." });
    return res.json({
      user: shapeUser(user),
    });
  } catch (err) {
    console.error("me:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

app.delete("/api/auth/account", requireAuth, async (req, res) => {
  try {
    const { password, passwordConfirm } = req.body;
    if (!password || password !== passwordConfirm)
      return res.status(400).json({ error: "Passwords do not match." });

    const { rows } = await db.query("SELECT * FROM users WHERE id = $1", [req.userId]);
    const user = rows[0];
    if (!user) return res.status(404).json({ error: "User not found." });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ error: "Incorrect password." });

    await db.query("DELETE FROM users WHERE id = $1", [req.userId]);
    await privateChats.afterAccountDeleted();
    return res.json({ ok: true });
  } catch (err) {
    console.error("deleteAccount:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// POST /api/auth/forgot-password — send a reset link via Resend API (no SMTP needed)
// Required env var: RESEND_API_KEY (from resend.com)
app.post("/api/auth/forgot-password", authLimiter, async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Email is required." });
  try {
    const { rows } = await db.query("SELECT id FROM users WHERE LOWER(email) = LOWER($1)", [email]);
    // Always return 200 — don't reveal whether email exists
    if (!rows.length) return res.json({ ok: true });
    const userId = rows[0].id;

    // Generate a secure random token, expires in 1 hour
    const token     = require("crypto").randomBytes(32).toString("hex");
    const expiresAt = Date.now() + 60 * 60 * 1000;

    // Delete any existing reset token for this user, then insert fresh one
    await db.query("DELETE FROM password_resets WHERE user_id = $1", [userId]);
    await db.query(
      "INSERT INTO password_resets (user_id, token, expires_at) VALUES ($1, $2, $3)",
      [userId, token, expiresAt]
    );

    const appUrl   = process.env.APP_URL || "https://bros-of-st-hyacinth.vercel.app";
    const resetUrl = `${appUrl}?reset=${token}`;

    if (!process.env.RESEND_API_KEY) {
      console.warn("forgot-password: RESEND_API_KEY not set — reset URL:", resetUrl);
      return res.status(500).json({ error: "Email sending is not configured on this server." });
    }

    // Send via Resend REST API — no SMTP, no extra packages
    try {
      const mailRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type":  "application/json",
        },
        body: JSON.stringify({
          from:    process.env.RESEND_FROM || "Bros of St. Hyacinth <onboarding@resend.dev>",
          to:      [email],
          subject: "Password Reset — Bros of St. Hyacinth",
          text:    `You requested a password reset. Click the link below to set a new password (expires in 1 hour):\n\n${resetUrl}\n\nIf you did not request this, you can safely ignore this email.`,
          html:    `<p>You requested a password reset.</p>
                    <p>Click the link below to set a new password (expires in 1 hour):</p>
                    <p><a href="${resetUrl}">${resetUrl}</a></p>
                    <p>If you did not request this, you can safely ignore this email.</p>`,
        }),
      });
      if (!mailRes.ok) {
        const errBody = await mailRes.text();
        console.error("forgot-password Resend error:", mailRes.status, errBody);
        return res.status(500).json({ error: "Failed to send reset email." });
      }
    } catch (mailErr) {
      console.error("forgot-password mail error:", mailErr.message);
      return res.status(500).json({ error: "Failed to send reset email." });
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error("forgot-password:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// POST /api/auth/reset-password — validate token and update password
app.post("/api/auth/reset-password", async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password) return res.status(400).json({ error: "Token and password are required." });
  if (password.length < 8)  return res.status(400).json({ error: "Password must be at least 8 characters." });
  try {
    const { rows } = await db.query(
      "SELECT user_id, expires_at FROM password_resets WHERE token = $1",
      [token]
    );
    if (!rows.length)               return res.status(400).json({ error: "Invalid or expired reset link." });
    if (Date.now() > rows[0].expires_at) {
      await db.query("DELETE FROM password_resets WHERE token = $1", [token]);
      return res.status(400).json({ error: "Reset link has expired. Please request a new one." });
    }
    const hashed = await bcrypt.hash(password, 12);
    // Raising token_version signs this account out everywhere (a lost phone, a leaked sign-in)
    await db.query("UPDATE users SET password = $1, token_version = token_version + 1 WHERE id = $2", [hashed, rows[0].user_id]);
    await db.query("DELETE FROM password_resets WHERE token = $1", [token]);
    return res.json({ ok: true });
  } catch (err) {
    console.error("reset-password:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// WORKOUT ROUTES (new session-based system)
// ═════════════════════════════════════════════════════════════════════════════

const BODYWEIGHT_EXERCISES_SET = new Set(["Pull-up", "Push-up", "Dips"]);
const DURATION_EXERCISES_SET   = new Set(["Plank"]);

// Returns the PR value for one set, or null when it can't be computed
// (a body-weight-adjusted exercise for a user with no body weight on file).
function computePrValue(exercise, setType, weight, reps, durationSeconds, bodyWeight = null) {
  if (setType === "duration")   return durationSeconds;
  if (setType === "bodyweight") return reps;
  // weighted: Epley estimated 1RM
  const r = reps || 1;
  if (isBwExercise(exercise)) {
    if (bodyWeight == null) return null;
    // Run Epley on the TOTAL load (the body weight share + added weight), then
    // subtract the body weight share so the result stays "added weight 1RM".
    const bwLoad = BW_FRACTIONS[exercise] * bodyWeight;
    const total  = bwLoad + (Number(weight) || 0);
    const est    = r === 1 ? total : total * (1 + r / 30);
    return Math.round(est - bwLoad);
  }
  return r === 1 ? weight : Math.round(weight * (1 + r / 30));
}

// All of a user's weigh-ins, oldest first
async function getBodyWeightLogs(userId) {
  const { rows } = await db.query(
    "SELECT id, weight, logged_at FROM body_weight_logs WHERE user_id = $1 ORDER BY logged_at ASC, id ASC",
    [userId]
  );
  return rows.map(r => ({ id: Number(r.id), weight: Number(r.weight), loggedAt: Number(r.logged_at) }));
}

// The body weight that applies at timestamp `ts`: the most recent weigh-in on or
// before it. Sets that predate the user's first weigh-in use that first weigh-in.
function bodyWeightAt(logs, ts) {
  if (!logs.length) return null;
  let bw = logs[0].weight;
  for (const e of logs) {
    if (e.loggedAt <= ts) bw = e.weight; else break;
  }
  return bw;
}

// Rebuild the stored PRs of the body-weight-adjusted exercises from every set the
// user has ever logged (including imported legacy sets). Called whenever a weigh-in
// is added/removed or a set of one of these exercises is deleted.
async function recomputeBodyweightPrs(userId, onlyExercise = null) {
  const logs = await getBodyWeightLogs(userId);
  const exercises = onlyExercise ? [onlyExercise] : Object.keys(BW_FRACTIONS);
  for (const ex of exercises) {
    if (!isBwExercise(ex)) continue;
    const { rows } = await db.query(
      "SELECT set_type, weight, reps, created_at FROM session_sets WHERE user_id = $1 AND exercise = $2",
      [userId, ex]
    );
    let best = null;
    for (const s of rows) {
      const bw = bodyWeightAt(logs, Number(s.created_at));
      const v = computePrValue(ex, s.set_type, Number(s.weight) || 0, Number(s.reps), null, bw);
      if (v != null && (best === null || v > best)) best = v;
    }
    if (best === null) {
      await db.query("DELETE FROM personal_records WHERE user_id = $1 AND exercise = $2", [userId, ex]);
    } else {
      await db.query(`
        INSERT INTO personal_records (user_id, exercise, value, updated_at)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (user_id, exercise) DO UPDATE SET value = $3, updated_at = $4
      `, [userId, ex, best, Date.now()]);
    }
  }
}

async function updatePrIfBetter(userId, exercise, prValue) {
  const { rows } = await db.query(
    "SELECT value FROM personal_records WHERE user_id = $1 AND exercise = $2",
    [userId, exercise]
  );
  const existing = rows[0] ? Number(rows[0].value) : null;
  if (existing === null || prValue > existing) {
    await db.query(`
      INSERT INTO personal_records (user_id, exercise, value, updated_at)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (user_id, exercise) DO UPDATE SET value = $3, updated_at = $4
    `, [userId, exercise, prValue, Date.now()]);
    return true; // new PR
  }
  return false;
}

// GET /api/workout/session/today — get or create today's session with all sets
app.get("/api/workout/session/today", requireAuth, async (req, res) => {
  try {
    // "Today" is computed in the caller's own time zone (sent as ?tz=America/New_York),
    // so the day turns over at his local midnight rather than at UTC midnight.
    // A missing or invalid tz falls back to the server clock.
    const tz = typeof req.query.tz === "string" && req.query.tz ? req.query.tz : undefined;
    // Dates include the year ("Nov 17, 2026") so sessions from different years never collide.
    let today;
    try {
      today = new Date().toLocaleDateString("en-US", { month:"short", day:"numeric", year:"numeric", timeZone: tz });
    } catch {
      today = new Date().toLocaleDateString("en-US", { month:"short", day:"numeric", year:"numeric" });
    }
    const { rows: sessRows } = await db.query(`
      INSERT INTO workout_sessions (user_id, date, created_at)
      VALUES ($1, $2, $3)
      ON CONFLICT (user_id, date) DO UPDATE SET date = EXCLUDED.date
      RETURNING *
    `, [req.userId, today, Date.now()]);
    const session = sessRows[0];
    const { rows: sets } = await db.query(
      "SELECT * FROM session_sets WHERE session_id = $1 AND user_id = $2 AND migrated = FALSE ORDER BY created_at ASC",
      [session.id, req.userId]
    );
    res.json({ session, sets: sets.map(shapeSet) });
  } catch (err) {
    console.error("GET /api/workout/session/today:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/workout/session/:sessionId/sets — add a set
app.post("/api/workout/session/:sessionId/sets", requireAuth, async (req, res) => {
  try {
    const { exercise, setType, weight, reps, durationSeconds } = req.body;
    if (!exercise || !setType) return res.status(400).json({ error: "exercise and setType required" });
    // The workout must be the caller's own
    const { rows: own } = await db.query(
      "SELECT id FROM workout_sessions WHERE id = $1 AND user_id = $2",
      [req.params.sessionId, req.userId]
    );
    if (!own[0]) return res.status(404).json({ error: "Workout not found" });
    const { rows } = await db.query(`
      INSERT INTO session_sets (session_id, user_id, exercise, set_type, weight, reps, duration_seconds, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *
    `, [
      req.params.sessionId, req.userId, exercise, setType,
      weight ?? null, reps ?? null, durationSeconds ?? null, Date.now(),
    ]);
    const set = shapeSet(rows[0]);
    // Check if this is a new PR (body-weight-adjusted exercises need a body weight on file)
    const bw = isBwExercise(exercise) ? bodyWeightAt(await getBodyWeightLogs(req.userId), Date.now()) : null;
    const prValue = computePrValue(exercise, setType, weight, reps, durationSeconds, bw);
    const isNewPr = prValue != null ? await updatePrIfBetter(req.userId, exercise, prValue) : false;
    res.json({ set, isNewPr, prValue });
  } catch (err) {
    console.error("POST /api/workout/session/:id/sets:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// Whose logged sets a person may look through and correct: their own; anyone's for the
// arch-admin; for a chapter admin, those of the chapter's approved members.
async function mayManageLogs(userId, ownerId) {
  if (Number(userId) === Number(ownerId)) return true;
  const { rows } = await db.query(`
    SELECT 1 FROM users WHERE id = $1 AND role = 'arch_admin'
    UNION ALL
    SELECT 1 FROM chapter_memberships a
    JOIN chapter_memberships m ON m.chapter_id = a.chapter_id AND m.user_id = $2 AND m.status = 'approved'
    WHERE a.user_id = $1 AND a.role = 'admin' AND a.status = 'approved'
  `, [userId, ownerId]);
  return rows.length > 0;
}

// Work out a person's record for one exercise again, from every set they have logged
async function recomputePr(userId, exercise) {
  if (isBwExercise(exercise)) return recomputeBodyweightPrs(userId, exercise); // needs the weigh-in timeline
  const { rows } = await db.query(
    "SELECT set_type, weight, reps, duration_seconds FROM session_sets WHERE user_id = $1 AND exercise = $2",
    [userId, exercise]
  );
  let best = 0;
  for (const s of rows) best = Math.max(best, computePrValue(exercise, s.set_type, Number(s.weight), Number(s.reps), Number(s.duration_seconds)) || 0);
  if (best <= 0) {
    await db.query("DELETE FROM personal_records WHERE user_id = $1 AND exercise = $2", [userId, exercise]);
  } else {
    await db.query(`
      INSERT INTO personal_records (user_id, exercise, value, updated_at)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (user_id, exercise) DO UPDATE SET value = $3, updated_at = $4
    `, [userId, exercise, best, Date.now()]);
  }
}

// The set, if the caller may change it
async function manageableSet(req) {
  const id = Number(req.params.setId);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) return null;
  const { rows } = await db.query("SELECT * FROM session_sets WHERE id = $1", [id]);
  return rows[0] && await mayManageLogs(req.userId, rows[0].user_id) ? rows[0] : null;
}

// PATCH /api/workout/sets/:setId — correct a set. With count > 1 it becomes that many equal
// sets on the same day (a whole day's push-ups logged as one set, put right).
app.patch("/api/workout/sets/:setId", requireAuth, async (req, res) => {
  try {
    const { exercise, setType, weight, reps, durationSeconds, count = 1 } = req.body;
    const whole = (v, max) => Number.isInteger(v) && v >= 1 && v <= max;
    if (typeof exercise !== "string" || !exercise.trim() || exercise.length > 60
      || !["weighted", "bodyweight", "duration"].includes(setType) || !whole(count, 50)
      || (setType === "duration" ? !whole(durationSeconds, 86400) : !whole(reps, 10000))
      || (setType === "weighted" && !(typeof weight === "number" && weight >= 0 && weight <= 5000)))
      return res.status(400).json({ error: "Please check the numbers." });
    const old = await manageableSet(req);
    if (!old) return res.status(404).json({ error: "Set not found" });

    const values = [exercise, setType, setType === "weighted" ? weight : null, setType === "duration" ? null : reps, setType === "duration" ? durationSeconds : null];
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rowCount } = await client.query(
        "UPDATE session_sets SET exercise = $1, set_type = $2, weight = $3, reps = $4, duration_seconds = $5 WHERE id = $6", [...values, old.id]);
      if (!rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ error: "Set not found" }); }
      if (count > 1) await client.query(`
        INSERT INTO session_sets (session_id, user_id, exercise, set_type, weight, reps, duration_seconds, migrated, created_at)
        SELECT session_id, user_id, exercise, set_type, weight, reps, duration_seconds, migrated, created_at + n
        FROM session_sets, generate_series(1, $2::int) AS n WHERE id = $1
      `, [old.id, count - 1]);
      await client.query("COMMIT");
    } catch (err) { await client.query("ROLLBACK").catch(() => {}); throw err; }
    finally { client.release(); }

    await recomputePr(old.user_id, exercise);
    if (old.exercise !== exercise) await recomputePr(old.user_id, old.exercise);
    res.json({ ok: true });
  } catch (err) {
    console.error("PATCH /api/workout/sets/:setId:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/workout/sets/:setId — delete a set and recompute the record
app.delete("/api/workout/sets/:setId", requireAuth, async (req, res) => {
  try {
    const set = await manageableSet(req);
    if (!set) return res.status(404).json({ error: "Set not found" });
    await db.query("DELETE FROM session_sets WHERE id = $1", [set.id]);
    await recomputePr(set.user_id, set.exercise);
    res.json({ ok: true, exercise: set.exercise });
  } catch (err) {
    console.error("DELETE /api/workout/sets/:setId:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// Every workout of a person, each with its sets, oldest first
async function workoutHistory(userId) {
  const { rows: sessions } = await db.query(
    "SELECT * FROM workout_sessions WHERE user_id = $1 ORDER BY created_at ASC", [userId]
  );
  const { rows: sets } = await db.query(
    "SELECT * FROM session_sets WHERE user_id = $1 ORDER BY created_at ASC, id ASC", [userId]
  );
  const setsBySession = {};
  for (const s of sets) (setsBySession[s.session_id] ||= []).push(shapeSet(s));
  return sessions.map(s => ({ ...s, sets: setsBySession[s.id] || [] }));
}

// GET /api/workout/history — past sessions with sets for progress charts
app.get("/api/workout/history", requireAuth, async (req, res) => {
  try {
    res.json(await workoutHistory(req.userId));
  } catch (err) {
    console.error("GET /api/workout/history:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/users/:id/workout-history — the same for someone whose logs the caller manages
app.get("/api/users/:id/workout-history", requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1 || id > 2147483647 || !await mayManageLogs(req.userId, id))
      return res.status(403).json({ error: "Forbidden." });
    res.json(await workoutHistory(id));
  } catch (err) {
    console.error("GET /api/users/:id/workout-history:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/workout/prs — current user's personal records
app.get("/api/workout/prs", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT exercise, value, updated_at FROM personal_records WHERE user_id = $1",
      [req.userId]
    );
    res.json(rows.map(r => ({ exercise: r.exercise, value: Number(r.value), updatedAt: Number(r.updated_at) })));
  } catch (err) {
    console.error("GET /api/workout/prs:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// ── Body weight tracking ──────────────────────────────────────────────────────
// Private to the user. Used to estimate 1RMs for body-weight-adjusted exercises.

// GET /api/bodyweight — the current user's weigh-ins, oldest first
app.get("/api/bodyweight", requireAuth, async (req, res) => {
  try {
    res.json({ entries: await getBodyWeightLogs(req.userId) });
  } catch (err) {
    console.error("GET /api/bodyweight:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/bodyweight — log a weigh-in (one per day; logging the same day replaces it)
app.post("/api/bodyweight", requireAuth, async (req, res) => {
  try {
    const weight   = Number(req.body.weight);
    const loggedAt = Number(req.body.loggedAt);
    if (!Number.isFinite(weight) || weight < 50 || weight > 700)
      return res.status(400).json({ error: "Enter a body weight between 50 and 700 lbs." });
    if (!Number.isFinite(loggedAt) || loggedAt <= 0 || loggedAt > Date.now() + 36 * 60 * 60 * 1000)
      return res.status(400).json({ error: "Invalid date." });
    await db.query(`
      INSERT INTO body_weight_logs (user_id, weight, logged_at, created_at)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (user_id, logged_at) DO UPDATE SET weight = EXCLUDED.weight
    `, [req.userId, Math.round(weight * 10) / 10, Math.floor(loggedAt), Date.now()]);
    await recomputeBodyweightPrs(req.userId);
    res.json({ entries: await getBodyWeightLogs(req.userId) });
  } catch (err) {
    console.error("POST /api/bodyweight:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/bodyweight/:id — remove a weigh-in and recompute affected PRs
app.delete("/api/bodyweight/:id", requireAuth, async (req, res) => {
  try {
    await db.query("DELETE FROM body_weight_logs WHERE id = $1 AND user_id = $2", [req.params.id, req.userId]);
    await recomputeBodyweightPrs(req.userId);
    res.json({ entries: await getBodyWeightLogs(req.userId) });
  } catch (err) {
    console.error("DELETE /api/bodyweight/:id:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// ── Body fat (U.S. Navy method inputs) ────────────────────────────────────────
async function getBodyFatLogs(userId) {
  const { rows } = await db.query(
    "SELECT id, height_in, neck_in, waist_in, age, logged_at FROM body_fat_logs WHERE user_id = $1 ORDER BY logged_at ASC, id ASC",
    [userId]
  );
  return rows.map(r => ({
    id: Number(r.id), heightIn: Number(r.height_in), neckIn: Number(r.neck_in),
    waistIn: Number(r.waist_in), age: Number(r.age), loggedAt: Number(r.logged_at),
  }));
}

// GET /api/bodyfat — the caller's body fat measurements, oldest first
app.get("/api/bodyfat", requireAuth, async (req, res) => {
  try {
    res.json({ entries: await getBodyFatLogs(req.userId) });
  } catch (err) {
    console.error("GET /api/bodyfat:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/bodyfat — log a measurement (one per day; logging the same day replaces it)
app.post("/api/bodyfat", requireAuth, async (req, res) => {
  try {
    const heightIn = Number(req.body.heightIn);
    const neckIn   = Number(req.body.neckIn);
    const waistIn  = Number(req.body.waistIn);
    const age      = Number(req.body.age);
    const loggedAt = Number(req.body.loggedAt);
    if (!Number.isFinite(heightIn) || heightIn < 48 || heightIn > 96)
      return res.status(400).json({ error: "Enter a height between 4 ft and 8 ft." });
    if (!Number.isFinite(neckIn) || neckIn < 8 || neckIn > 30)
      return res.status(400).json({ error: "Enter a neck measurement between 8 and 30 inches." });
    if (!Number.isFinite(waistIn) || waistIn < 18 || waistIn > 80)
      return res.status(400).json({ error: "Enter a waist measurement between 18 and 80 inches." });
    if (waistIn <= neckIn)
      return res.status(400).json({ error: "Waist must be larger than neck." });
    if (!Number.isInteger(age) || age < 13 || age > 100)
      return res.status(400).json({ error: "Enter an age between 13 and 100." });
    if (!Number.isFinite(loggedAt) || loggedAt <= 0 || loggedAt > Date.now() + 36 * 60 * 60 * 1000)
      return res.status(400).json({ error: "Invalid date." });
    const r2 = (v) => Math.round(v * 100) / 100;
    await db.query(`
      INSERT INTO body_fat_logs (user_id, height_in, neck_in, waist_in, age, logged_at, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (user_id, logged_at) DO UPDATE
        SET height_in = EXCLUDED.height_in, neck_in = EXCLUDED.neck_in,
            waist_in = EXCLUDED.waist_in, age = EXCLUDED.age
    `, [req.userId, r2(heightIn), r2(neckIn), r2(waistIn), age, Math.floor(loggedAt), Date.now()]);
    res.json({ entries: await getBodyFatLogs(req.userId) });
  } catch (err) {
    console.error("POST /api/bodyfat:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/bodyfat/:id — remove one of the caller's measurements
app.delete("/api/bodyfat/:id", requireAuth, async (req, res) => {
  try {
    await db.query("DELETE FROM body_fat_logs WHERE id = $1 AND user_id = $2", [req.params.id, req.userId]);
    res.json({ entries: await getBodyFatLogs(req.userId) });
  } catch (err) {
    console.error("DELETE /api/bodyfat/:id:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/community/prs — all users' PRs for top charts
app.get("/api/community/prs", requireAuth, async (req, res) => {
  try {
    const { rows: meRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (meRows[0]?.role === 'new_user')
      return res.status(403).json({ error: "Forbidden." });
    // One query for all members and their PRs (previously one query per member)
    const { rows: users } = await db.query(`
      SELECT u.id, u.first_name, u.last_name, u.avatar_url,
             COALESCE(json_object_agg(pr.exercise, pr.value) FILTER (WHERE pr.exercise IS NOT NULL), '{}'::json) AS prs
      FROM users u
      LEFT JOIN personal_records pr ON pr.user_id = u.id
      WHERE u.id != $1 AND u.role != 'new_user'
      GROUP BY u.id
      ORDER BY u.id
    `, [req.userId]);
    const result = users.map(u => {
      const prMap = {};
      for (const [exercise, value] of Object.entries(u.prs || {})) prMap[exercise] = Number(value);
      return { name: displayName(u), avatarUrl: u.avatar_url || null, prs: prMap };
    });
    res.json(result);
  } catch (err) {
    console.error("GET /api/community/prs:", err);
    res.status(500).json({ error: "Server error" });
  }
});

function shapeSet(row) {
  return {
    id:              Number(row.id),
    sessionId:       Number(row.session_id),
    exercise:        row.exercise,
    setType:         row.set_type,
    weight:          row.weight != null ? Number(row.weight) : null,
    reps:            row.reps != null ? Number(row.reps) : null,
    durationSeconds: row.duration_seconds != null ? Number(row.duration_seconds) : null,
    migrated:        row.migrated === true || row.migrated === 'true',
    createdAt:       Number(row.created_at),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// UPLOAD ROUTE — proxies file to Cloudinary, tracks public_id in pending_uploads
// ─── AVATAR ROUTES ────────────────────────────────────────────────────────────
// POST /api/profile/avatar — upload a profile picture
app.post("/api/profile/avatar", requireAuth, avatarUpload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file provided." });
    // Delete old avatar from Cloudinary if exists
    const { rows: userRows } = await db.query("SELECT avatar_public_id FROM users WHERE id = $1", [req.userId]);
    if (userRows[0]?.avatar_public_id) {
      await cloudinary.uploader.destroy(userRows[0].avatar_public_id).catch(() => {});
    }
    // Upload new avatar to Cloudinary
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: "avatars", resource_type: "image", transformation: [{ width: 600, height: 600, crop: "fill", gravity: "face" }] },
        (err, res) => err ? reject(err) : resolve(res)
      );
      stream.end(req.file.buffer);
    });
    await db.query(
      "UPDATE users SET avatar_url = $1, avatar_public_id = $2 WHERE id = $3",
      [result.secure_url, result.public_id, req.userId]
    );
    res.json({ avatarUrl: result.secure_url });
  } catch (err) {
    console.error("POST /api/profile/avatar:", err);
    res.status(500).json({ error: "Server error." });
  }
});

// DELETE /api/profile/avatar — remove profile picture
app.delete("/api/profile/avatar", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query("SELECT avatar_public_id FROM users WHERE id = $1", [req.userId]);
    if (rows[0]?.avatar_public_id) {
      await cloudinary.uploader.destroy(rows[0].avatar_public_id).catch(() => {});
    }
    await db.query("UPDATE users SET avatar_url = NULL, avatar_public_id = NULL WHERE id = $1", [req.userId]);
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/profile/avatar:", err);
    res.status(500).json({ error: "Server error." });
  }
});
// ─── CHAT ALIAS ──────────────────────────────────────────────────────────────

// GET /api/profile/chat-alias — get current user's chat alias
app.get("/api/profile/chat-alias", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT chat_alias_name, chat_alias_avatar_url FROM users WHERE id = $1",
      [req.userId]
    );
    res.json({
      chatAliasName:      rows[0]?.chat_alias_name || null,
      chatAliasAvatarUrl: rows[0]?.chat_alias_avatar_url || null,
    });
  } catch (err) {
    console.error("GET /api/profile/chat-alias:", err);
    res.status(500).json({ error: "Server error." });
  }
});

// PUT /api/profile/chat-alias — set or clear alias name
app.put("/api/profile/chat-alias", requireAuth, requireMember, requireAllPages, async (req, res) => {
  try {
    const name = req.body.name?.trim() || null;
    await db.query(
      "UPDATE users SET chat_alias_name = $1 WHERE id = $2",
      [name, req.userId]
    );
    res.json({ chatAliasName: name });
  } catch (err) {
    console.error("PUT /api/profile/chat-alias:", err);
    res.status(500).json({ error: "Server error." });
  }
});

// POST /api/profile/chat-alias/avatar — upload chat alias photo
app.post("/api/profile/chat-alias/avatar", requireAuth, requireMember, requireAllPages, avatarUpload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file provided." });
    const { rows } = await db.query("SELECT chat_alias_avatar_public_id FROM users WHERE id = $1", [req.userId]);
    if (rows[0]?.chat_alias_avatar_public_id) {
      await cloudinary.uploader.destroy(rows[0].chat_alias_avatar_public_id).catch(() => {});
    }
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: "chat-aliases", resource_type: "image", transformation: [{ width: 600, height: 600, crop: "fill", gravity: "face" }] },
        (err, res) => err ? reject(err) : resolve(res)
      );
      stream.end(req.file.buffer);
    });
    await db.query(
      "UPDATE users SET chat_alias_avatar_url = $1, chat_alias_avatar_public_id = $2 WHERE id = $3",
      [result.secure_url, result.public_id, req.userId]
    );
    res.json({ chatAliasAvatarUrl: result.secure_url });
  } catch (err) {
    console.error("POST /api/profile/chat-alias/avatar:", err);
    res.status(500).json({ error: "Server error." });
  }
});

// DELETE /api/profile/chat-alias/avatar — remove alias photo
app.delete("/api/profile/chat-alias/avatar", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query("SELECT chat_alias_avatar_public_id FROM users WHERE id = $1", [req.userId]);
    if (rows[0]?.chat_alias_avatar_public_id) {
      await cloudinary.uploader.destroy(rows[0].chat_alias_avatar_public_id).catch(() => {});
    }
    await db.query(
      "UPDATE users SET chat_alias_avatar_url = NULL, chat_alias_avatar_public_id = NULL WHERE id = $1",
      [req.userId]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/profile/chat-alias/avatar:", err);
    res.status(500).json({ error: "Server error." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────

app.post("/api/upload", requireAuth, requireMember, requireAllPages, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file provided." });

    const mime          = req.file.mimetype;
    const isVideoOrAudio = mime.startsWith("video/") || mime.startsWith("audio/");
    const resourceType  = isVideoOrAudio ? "video" : "image"; // Cloudinary uses "video" for audio too

    const result = await streamUploadToCloudinary(req.file.buffer, {
      resource_type: resourceType,
      folder:        "bros-of-st-hyacinth",
    });

    // Record as pending — will be removed when the message is actually sent
    await db.query(
      "INSERT INTO pending_uploads (public_id, resource_type, user_id) VALUES ($1,$2,$3) ON CONFLICT (public_id) DO NOTHING",
      [result.public_id, resourceType, req.userId]
    );

    return res.json({
      url:      result.secure_url,
      publicId: result.public_id,
      bytes:    result.bytes ?? 0,
    });
  } catch (err) {
    console.error("upload:", err);
    return res.status(500).json({ error: "Upload failed: " + err.message });
  }
});

// ── Push notification helper ───────────────────────────────────────────────────
// Increment unread count for a user by type and return the new total for that type
async function incrementUnread(userId, type = "global-chat") {
  const { rows } = await db.query(`
    INSERT INTO unread_counts (user_id, type, count) VALUES ($1, $2, 1)
    ON CONFLICT (user_id, type) DO UPDATE SET count = unread_counts.count + 1
    RETURNING count
  `, [userId, type]);
  return rows[0]?.count ?? 1;
}

// Browsers' push services are always public https addresses. Anything else is refused,
// both when a device signs up and (through the agent's lookup) when connecting.
function isPushEndpoint(endpoint) {
  if (typeof endpoint !== "string" || endpoint.length > 2048) return false;
  let u;
  try { u = new URL(endpoint); } catch { return false; }
  const host = u.hostname.replace(/^\[|\]$/g, "");
  return u.protocol === "https:" && !(net.isIP(host) && isBlockedAddress(host));
}
const pushAgent = new https.Agent({ lookup: safeLookup });

// payload.url names the place pressing it opens, "/?go=…" (see src/lib/go.js)
async function sendPushToUser(userId, payload) {
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return;
  try {
    const type = payload.notifType || "global-chat";
    const badge = await incrementUnread(userId, type);
    if (payload.quiet) return; // counted as unread, without a buzz (easterEgg.js)
    const fullPayload = { ...payload, badge };

    const { rows } = await db.query(
      "SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1",
      [userId]
    );
    for (const sub of rows) {
      if (!isPushEndpoint(sub.endpoint)) continue;
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          JSON.stringify(fullPayload),
          { agent: pushAgent, timeout: 15000 }
        );
      } catch (err) {
        if (err.statusCode >= 400) {
          await db.query("DELETE FROM push_subscriptions WHERE endpoint = $1", [sub.endpoint]);
        } else {
          console.warn(`Push failed for user ${userId}:`, err.message);
        }
      }
    }
  } catch (err) {
    console.error("sendPushToUser error:", err.message);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// LINK PREVIEW ROUTE
// ═════════════════════════════════════════════════════════════════════════════

// ── Safe page fetching for link previews ─────────────────────────────────────
// Refuses private, loopback, link-local and other non-public addresses (checked at
// the moment of connecting, so DNS tricks can't slip past), follows at most 3
// redirects (each checked the same way), reads only HTML, and stops after maxBytes.

// True for any address that is not a normal public internet address.
function isBlockedAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||   // carrier-grade NAT
      (a === 169 && b === 254) ||             // link-local / cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224;                               // multicast & reserved
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    const dotted = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);            // IPv4-mapped, dotted
    if (dotted) return isBlockedAddress(dotted[1]);
    const hex = x.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);    // IPv4-mapped, hex
    if (hex) {
      const hi = parseInt(hex[1], 16), lo = parseInt(hex[2], 16);
      return isBlockedAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    return x.startsWith("::") ||          // unspecified, loopback, IPv4-compatible
      /^f[cd]/.test(x) ||                 // unique local (fc00::/7)
      /^fe[89ab]/.test(x) ||              // link-local (fe80::/10)
      x.startsWith("ff") ||               // multicast
      x.startsWith("64:ff9b:");           // NAT64 (could map to private IPv4)
  }
  return true; // not an IP at all
}

// DNS lookup used for every connection: fails if any resolved address is blocked.
function safeLookup(hostname, options, callback) {
  if (typeof options === "function") { callback = options; options = {}; }
  dns.lookup(hostname, options, (err, address, family) => {
    if (err) return callback(err);
    const list = Array.isArray(address) ? address : [{ address, family }];
    if (list.length === 0 || list.some(a => isBlockedAddress(a.address))) {
      return callback(Object.assign(new Error("Address not allowed"), { code: "EBLOCKED" }));
    }
    callback(null, address, family);
  });
}

// Fetches a page's HTML (first maxBytes only). Resolves "" for non-HTML responses.
function fetchPreviewHtml(startUrl, headers, { maxBytes = 262144, maxRedirects = 3, timeoutMs = 7000, blocked = isBlockedAddress, lookup = safeLookup } = {}) {
  const deadline = Date.now() + timeoutMs;
  const attempt = (urlStr, redirectsLeft) => new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch { return reject(new Error("Invalid URL")); }
    if (u.protocol !== "http:" && u.protocol !== "https:") return reject(new Error("Unsupported protocol"));
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (net.isIP(host) && blocked(host)) return reject(new Error("Address not allowed"));
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new Error("Timed out"));

    let settled = false;
    const done = (fn, val) => { if (settled) return; settled = true; clearTimeout(timer); fn(val); };
    const chunks = []; let size = 0;
    const finish = () => done(resolve, Buffer.concat(chunks).subarray(0, maxBytes).toString("utf8"));
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.get(u, {
      headers: { ...headers, "Accept-Encoding": "gzip, deflate, br" },
      lookup,
    }, (resp) => {
      const status = resp.statusCode || 0;
      if (status >= 300 && status < 400 && resp.headers.location) {
        resp.resume();
        if (redirectsLeft <= 0) return done(reject, new Error("Too many redirects"));
        let next;
        try { next = new URL(resp.headers.location, u).toString(); } catch { return done(reject, new Error("Bad redirect")); }
        settled = true; clearTimeout(timer);
        return attempt(next, redirectsLeft - 1).then(resolve, reject);
      }
      const type = String(resp.headers["content-type"] || "").toLowerCase();
      if (type && !/text\/html|application\/xhtml\+xml/.test(type)) { resp.destroy(); return done(resolve, ""); }

      const enc = String(resp.headers["content-encoding"] || "").toLowerCase();
      let body = resp;
      if (enc.includes("gzip"))         body = resp.pipe(zlib.createGunzip());
      else if (enc.includes("deflate")) body = resp.pipe(zlib.createInflate());
      else if (enc.includes("br"))      body = resp.pipe(zlib.createBrotliDecompress());

      body.on("data", (chunk) => {
        chunks.push(chunk); size += chunk.length;
        if (size >= maxBytes) { finish(); resp.destroy(); if (body !== resp) body.destroy(); }
      });
      body.on("end", finish);
      body.on("error", (e) => (size > 0 ? finish() : done(reject, e)));
      resp.on("error", (e) => (size > 0 ? finish() : done(reject, e)));
    });
    // On timeout, keep whatever HTML already arrived (the <head> usually comes first)
    const timer = setTimeout(() => { if (size > 0) finish(); req.destroy(new Error("Timed out")); }, remaining);
    req.on("error", (e) => done(reject, e));
  });
  return attempt(startUrl, maxRedirects);
}

// Both readers below go through the page once, whatever it contains, so a page built to
// be slow to read cannot tie up the server.

// Every <meta ...> tag, as raw text (tags may span several lines).
function findMetaTags(html) {
  const tags = [];
  const open = /<meta/gi;
  let m;
  while ((m = open.exec(html)) !== null) {
    const end = html.indexOf(">", open.lastIndex);
    if (end === -1) break;
    tags.push(html.slice(m.index, end + 1));
    open.lastIndex = end + 1;
  }
  return tags;
}

// The text of the first <title> that holds 1 to 300 characters, or null.
function findTitle(html) {
  const open = /<title/gi;
  let end = -1;
  while (open.exec(html) !== null) {
    if (end >= open.lastIndex) continue; // same tag as the last try, which had no usable title
    end = html.indexOf(">", open.lastIndex);
    if (end === -1) return null;
    const close = /<\/title>/gi;
    close.lastIndex = 1; // at least one character
    const text = html.slice(end + 1, end + 1 + 300 + "</title>".length);
    const c = close.exec(text);
    if (c) return text.slice(0, c.index);
  }
  return null;
}

// GET /api/link-preview?url=... — fetches rich preview data for any URL.
// Strategy:
//   1. Try oEmbed (YouTube, Vimeo, Twitter/X support it natively — returns title+thumbnail)
//   2. Fall back to scraping Open Graph / Twitter Card meta tags from the HTML
app.get("/api/link-preview", requireAuth, requireMember, requireAllPages, async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: "url is required" });
  let parsed;
  try { parsed = new URL(url); } catch { return res.status(400).json({ error: "Invalid URL" }); }

  const domain = parsed.hostname.replace(/^www\./, "");
  const signal = AbortSignal.timeout(7000);
  const browserUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

  // ── Step 1: oEmbed ─────────────────────────────────────────────────────────
  // These providers expose a JSON endpoint with title, author, thumbnail — no scraping needed.
  const oEmbedEndpoint = (() => {
    const enc = encodeURIComponent(url);
    if (/youtube\.com|youtu\.be/.test(parsed.hostname))
      return `https://www.youtube.com/oembed?url=${enc}&format=json`;
    if (/vimeo\.com/.test(parsed.hostname))
      return `https://vimeo.com/api/oembed.json?url=${enc}`;
    if (/twitter\.com|x\.com/.test(parsed.hostname))
      return `https://publish.twitter.com/oembed?url=${enc}&omit_script=true`;
    if (/reddit\.com/.test(parsed.hostname))
      return `https://www.reddit.com/oembed?url=${enc}`;
    return null;
  })();

  if (oEmbedEndpoint) {
    try {
      const r = await fetch(oEmbedEndpoint, {
        headers: { "User-Agent": browserUA },
        signal,
        redirect: "follow",
      });
      if (r.ok) {
        const d = await r.json();
        // oEmbed gives us: title, author_name, thumbnail_url, provider_name
        if (d.title) {
          return res.json({
            title:       d.title,
            description: d.author_name ? `By ${d.author_name}` : null,
            image:       d.thumbnail_url || null,
            siteName:    d.provider_name || null,
            domain,
            url,
          });
        }
      }
    } catch (_) { /* fall through to OG scrape */ }
  }

  // ── Step 2: OG / Twitter Card scrape ──────────────────────────────────────
  // Extract every <meta> tag as a raw string so multi-line tags work (YouTube,
  // Instagram etc. put property= and content= on separate lines).
  try {
    const html = await fetchPreviewHtml(url, {
      "User-Agent": browserUA,
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.5",
    });

    const attrRe = (attr) => new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]*?)"|'([^']*?)'|([^\\s/>]+))`, "i");
    const PROPERTY = attrRe("property"), NAME = attrRe("name"), CONTENT = attrRe("content");
    const getAttr = (tag, rx) => {
      const x = rx.exec(tag);
      return x ? (x[1] ?? x[2] ?? x[3] ?? "").trim() : null;
    };
    // Each name's first non-empty value
    const metaValues = new Map();
    for (const tag of findMetaTags(html)) {
      const prop = (getAttr(tag, PROPERTY) || getAttr(tag, NAME) || "").toLowerCase();
      if (!prop || metaValues.has(prop)) continue;
      const v = getAttr(tag, CONTENT);
      if (v) metaValues.set(prop, v);
    }
    const getMeta = (...names) => {
      for (const name of names) if (metaValues.has(name)) return metaValues.get(name);
      return null;
    };

    const titleText = findTitle(html);
    const rawTitle  = titleText !== null ? titleText.replace(/\s+/g, " ").trim() : null;

    const title       = getMeta("og:title", "twitter:title") || rawTitle;
    const description = getMeta("og:description", "twitter:description", "description");
    const image       = getMeta("og:image", "og:image:url", "twitter:image", "twitter:image:src");
    const siteName    = getMeta("og:site_name");

    if (!title && !description && !image)
      return res.status(422).json({ error: "No preview data found" });
    return res.json({ title: title || domain, description, image, siteName, domain, url });
  } catch (err) {
    return res.status(502).json({ error: "Could not fetch preview: " + err.message });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// PUSH SUBSCRIPTION ROUTES
// ═════════════════════════════════════════════════════════════════════════════

// GET /api/push/vapid-public-key — returns the public VAPID key for the client
app.get("/api/push/vapid-public-key", (req, res) => {
  if (!process.env.VAPID_PUBLIC_KEY)
    return res.status(503).json({ error: "Push notifications not configured." });
  res.json({ key: process.env.VAPID_PUBLIC_KEY });
});

// POST /api/push/subscribe — save a push subscription for the authenticated user
app.post("/api/push/subscribe", requireAuth, async (req, res) => {
  try {
    const { endpoint, keys } = req.body;
    if (!isPushEndpoint(endpoint) || !keys?.p256dh || !keys?.auth)
      return res.status(400).json({ error: "Invalid subscription object." });
    await db.query(`
      INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (endpoint) DO UPDATE SET user_id=$1, p256dh=$3, auth=$4
    `, [req.userId, endpoint, keys.p256dh, keys.auth]);
    return res.json({ ok: true });
  } catch (err) {
    console.error("push/subscribe:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// DELETE /api/push/subscribe — remove push subscription for the authenticated user
app.delete("/api/push/subscribe", requireAuth, async (req, res) => {
  try {
    const { endpoint } = req.body;
    if (endpoint) {
      await db.query("DELETE FROM push_subscriptions WHERE user_id=$1 AND endpoint=$2",
        [req.userId, endpoint]);
    } else {
      await db.query("DELETE FROM push_subscriptions WHERE user_id=$1", [req.userId]);
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error("push/unsubscribe:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// POST /api/badge/clear — reset unread counts for one or more notification types
app.post("/api/badge/clear", requireAuth, async (req, res) => {
  try {
    const types = Array.isArray(req.body.types) ? req.body.types : ["global-chat"];
    for (const type of types) {
      await db.query(
        "INSERT INTO unread_counts (user_id, type, count) VALUES ($1, $2, 0) ON CONFLICT (user_id, type) DO UPDATE SET count = 0",
        [req.userId, type]
      );
    }
    // Clear the app icon badge only if all known types are now zero
    const { rows } = await db.query(
      "SELECT COALESCE(SUM(count), 0) AS total FROM unread_counts WHERE user_id = $1",
      [req.userId]
    );
    return res.json({ ok: true, totalRemaining: Number(rows[0]?.total ?? 0) });
  } catch (err) {
    console.error("badge/clear:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// BOARD ROUTES
// ═════════════════════════════════════════════════════════════════════════════

app.get("/api/board/messages", requireAuth, requireAllPages, async (req, res) => {
  try {
    const { rows: meRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (meRows[0]?.role === 'new_user')
      return res.status(403).json({ error: "Forbidden." });
    const since  = req.query.since  ? Number(req.query.since)  : null;
    const before = req.query.before ? Number(req.query.before) : null;
    const limit  = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
    let rows;
    if (since) {
      // Polling: everything newer than the client's latest message (oldest first)
      ({ rows } = await db.query(`SELECT m.*, u.avatar_url, u.chat_alias_avatar_url, u.chat_alias_name FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.chapter_id IS NULL AND m.ts > $1 AND (u.role IS NULL OR u.role != 'new_user') ORDER BY m.ts ASC`, [since]));
    } else if (before) {
      // Scrolling up: the page of messages immediately older than the cursor
      ({ rows } = await db.query(`SELECT m.*, u.avatar_url, u.chat_alias_avatar_url, u.chat_alias_name FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.chapter_id IS NULL AND m.ts < $1 AND (u.role IS NULL OR u.role != 'new_user') ORDER BY m.ts DESC LIMIT $2`, [before, limit]));
      rows.reverse(); // return oldest-first, same as every other response
    } else {
      // Initial load: only the newest page
      ({ rows } = await db.query(`SELECT m.*, u.avatar_url, u.chat_alias_avatar_url, u.chat_alias_name FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.chapter_id IS NULL AND (u.role IS NULL OR u.role != 'new_user') ORDER BY m.ts DESC LIMIT $1`, [limit]));
      rows.reverse();
    }
    const ids = rows.map(r => Number(r.id));
    const reactionsMap = ids.length > 0 ? await loadReactions(ids, req.userId) : {};
    const isArchAdmin = req.userRole === "arch_admin";
    return res.json(rows.map(r => shapeMessage(r, reactionsMap, isArchAdmin)));
  } catch (err) {
    console.error("getMessages:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

app.get("/api/board/messages/state", requireAuth, requireAllPages, async (req, res) => {
  try {
    const { rows: meRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (!meRows[0] || meRows[0].role === 'new_user')
      return res.status(403).json({ error: "Forbidden." });
    const state = await messageState(null, req);
    return state ? res.json(state) : res.status(400).json({ error: "from and to are required." });
  } catch (err) {
    console.error("messageState:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

app.post("/api/board/messages", requireAuth, requireAllPages, async (req, res) => {
  try {
    const { rows: userRows } = await db.query("SELECT * FROM users WHERE id = $1", [req.userId]);
    const user = userRows[0];
    if (!user) return res.status(404).json({ error: "User not found." });
    if (user.role === 'new_user') return res.status(403).json({ error: "Forbidden." });

    const { text, mediaExtra } = req.body;
    if (badText(text)) return res.status(400).json({ error: badText(text) });
    if (!text?.trim() && !req.body.media)
      return res.status(400).json({ error: "Message cannot be empty." });

    const { media, extraItems } = await cleanMessageMedia(
      req.userId, req.body.media, Array.isArray(mediaExtra) && mediaExtra.length > 0 ? mediaExtra : null);
    const ts = Date.now();
    // Global chat uses alias name if set; chapter chat always uses real name
    const authorName = (!req.body.chapterId && user.chat_alias_name) ? user.chat_alias_name : displayName(user);
    const { rows } = await db.query(`
      INSERT INTO messages
        (user_id, author, ts, text, media_url, media_type, media_bytes, media_public_id, media_extra, media_width, media_height)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [req.userId, authorName, ts, text?.trim() || "",
       media?.dataUrl || null, media?.type || null,
       media?.bytes || 0, media?.publicId || null,
       extraItems ? JSON.stringify(extraItems) : null,
       mediaSize(media?.width), mediaSize(media?.height)]
    );

    // Remove from pending — it's now a real message
    if (media?.publicId) {
      await db.query("DELETE FROM pending_uploads WHERE public_id = $1", [media.publicId]);
    }
    if (extraItems) {
      for (const m of extraItems) {
        if (m.publicId) await db.query("DELETE FROM pending_uploads WHERE public_id = $1", [m.publicId]);
      }
    }

    // Re-fetch with JOIN to include alias avatar in immediate response
    const { rows: msgRows } = await db.query(
      `SELECT m.*, u.avatar_url, u.chat_alias_avatar_url, u.chat_alias_name FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.id = $1`,
      [rows[0].id]
    );
    const newMsg = shapeMessage(msgRows[0], {}, req.userRole === "arch_admin");
    // Push notification — notify all OTHER users that a new message arrived
    const { rows: allUsers } = await db.query(
      "SELECT DISTINCT ps.user_id FROM push_subscriptions ps JOIN users u ON u.id = ps.user_id WHERE ps.user_id != $1 AND u.role != 'new_user' AND NOT u.limited",
      [req.userId]
    );
    const senderName = user.chat_alias_name || displayName(user); // the name shown in global chat
    const pushBody = text?.trim()
      ? `${senderName}: ${text.trim().slice(0, 80)}`
      : `${senderName} sent a file`;
    const quiet = easterEgg.quiet(req.userId, "global", text);
    for (const u of allUsers) {
      sendPushToUser(u.user_id, {
        quiet,
        title: "Bros of St. Hyacinth",
        body:  pushBody,
        tag:   "bsh-message",
        url:   "/?go=chat/global",
        notifType: "global-chat",
      });
    }

    return res.status(201).json(newMsg);
  } catch (err) {
    console.error("postMessage:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// DELETE /api/board/messages/:id — arch_admin always; chapter admin for chapter messages
app.delete("/api/board/messages/:id", requireAuth, requireAllPages, async (req, res) => {
  try {
    const { rows: userRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    const role = userRows[0]?.role;
    if (!role) return res.status(403).json({ error: "Forbidden" });
    const { id } = req.params;
    const { rows } = await db.query("SELECT media_public_id, media_type, media_extra, chapter_id FROM messages WHERE id = $1", [id]);
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    const msg = rows[0];
    // Arch-admin can delete anything
    if (role !== "arch_admin") {
      // Chapter admin can only delete messages in their own chapter
      if (!msg.chapter_id) return res.status(403).json({ error: "Forbidden" });
      const { rows: cmRows } = await db.query(
        "SELECT id FROM chapter_memberships WHERE user_id = $1 AND chapter_id = $2 AND role = 'admin' AND status = 'approved'",
        [req.userId, msg.chapter_id]
      );
      if (!cmRows[0]) return res.status(403).json({ error: "Forbidden" });
    }
    await deleteMessageMedia(msg);
    await db.query("DELETE FROM messages WHERE id = $1", [id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error("deleteMessage:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// A reaction must be an emoji (every one in the app's picker qualifies), not free text
const isEmoji = (v) => typeof v === "string" && v.length <= 40 &&
  /^[\p{Emoji}\p{Emoji_Component}]+$/u.test(v) &&
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3]/u.test(v);

app.post("/api/board/reactions", requireAuth, requireMember, requireAllPages, async (req, res) => {
  try {
    const { rows: userRows } = await db.query("SELECT * FROM users WHERE id = $1", [req.userId]);
    const user = userRows[0];
    if (!user) return res.status(404).json({ error: "User not found." });

    const { messageId, emoji } = req.body;
    if (!messageId) return res.status(400).json({ error: "messageId is required." });

    if (emoji !== null && emoji !== undefined && !isEmoji(emoji))
      return res.status(400).json({ error: "Reactions must be an emoji." });

    const { rows: targetRows } = await db.query("SELECT chapter_id FROM messages WHERE id = $1", [messageId]);
    if (!targetRows[0]) return res.status(404).json({ error: "Message not found." });
    const chapterId = targetRows[0].chapter_id;
    // Chapter messages: that chapter's approved members (and the arch-admin) only
    if (chapterId && user.role !== "arch_admin") {
      const { rows: cmRows } = await db.query(
        "SELECT id FROM chapter_memberships WHERE chapter_id = $1 AND user_id = $2 AND status = 'approved'",
        [chapterId, req.userId]
      );
      if (!cmRows[0]) return res.status(403).json({ error: "Forbidden." });
    }

    const realName = displayName(user);
    // The name others see: his alias in global chat, his real name in chapter chat
    const name = (!chapterId && user.chat_alias_name) ? user.chat_alias_name : realName;
    await db.query(
      "DELETE FROM reactions WHERE message_id = $1 AND (user_id = $2 OR (user_id IS NULL AND username = $3))",
      [messageId, req.userId, realName]
    );
    if (emoji !== null && emoji !== undefined) {
      await db.query(
        "INSERT INTO reactions (message_id, emoji, username, user_id, alias) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",
        [messageId, emoji, realName, req.userId, user.chat_alias_name || null]
      );
    }
    const reactionsMap = await loadReactions([Number(messageId)], req.userId);

    // Push notification — notify the message author if someone else reacted
    if (emoji !== null && emoji !== undefined) {
      const { rows: msgRows } = await db.query(
        "SELECT user_id FROM messages WHERE id = $1", [messageId]
      );
      const authorUserId = msgRows[0]?.user_id;
      if (authorUserId && authorUserId !== req.userId) {
        sendPushToUser(authorUserId, {
          title: "Bros of St. Hyacinth",
          body:  `${name} reacted ${emoji} to your message`,
          tag:   "bsh-reaction",
          url:   `/?go=chat/${chapterId ? "chapter" : "global"}`,
          notifType: "reaction",
        });
      }
    }

    return res.json({ reactions: reactionsMap[Number(messageId)] || {} });
  } catch (err) {
    console.error("postReaction:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// ADMIN ROUTES
// ═════════════════════════════════════════════════════════════════════════════

// GET /api/users — all users (any approved member, for meeting invites etc.)
app.get("/api/users", requireAuth, requireMember, async (req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT id, first_name, last_name, avatar_url FROM users WHERE role != 'new_user' ORDER BY first_name ASC",
      []
    );
    res.json(rows.map(u => ({
      id:          Number(u.id),
      displayName: `${u.first_name} ${u.last_name}`,
      avatarUrl:   u.avatar_url || null,
    })));
  } catch (err) {
    console.error("GET /api/users:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/admin/users — list all users (arch_admin and admin only)
app.get("/api/admin/users", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT u.*, c.name AS near_chapter
      FROM users u LEFT JOIN chapters c ON c.id = u.near_chapter_id
      WHERE ${WITHIN_REACH} ORDER BY u.created_at ASC`, [req.onlyChapter]);
    return res.json(rows.map(shapeUserForAdmin));
  } catch (err) {
    console.error("adminGetUsers:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// DELETE /api/admin/users/:id — delete a user (arch_admin can delete anyone non-arch_admin; admin can delete non-admin/non-arch_admin)
app.delete("/api/admin/users/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const target = await userWithinReach(req);
    if (!target) return res.status(404).json({ error: "User not found." });

    // Cannot delete yourself
    if (Number(req.params.id) === req.userId)
      return res.status(400).json({ error: "You cannot delete your own account from the admin panel." });

    // arch_admin can delete anyone except other arch_admins
    if (target.role === 'arch_admin')
      return res.status(403).json({ error: "Cannot delete an arch-admin." });

    // admin can only delete regular users
    if (req.userRole === 'admin' && target.role === 'admin')
      return res.status(403).json({ error: "Admins cannot delete other admins." });

    await db.query("DELETE FROM users WHERE id = $1", [req.params.id]);
    await privateChats.afterAccountDeleted();
    return res.json({ ok: true });
  } catch (err) {
    console.error("adminDeleteUser:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// POST /api/admin/users/:id/approve — grant a pending new user full access, or with
// { semi: true } everything but Chat and the Rule. A semi-approved member can be given
// full access here at any time later.
// Unlike role changes, both admin and arch_admin may approve.
app.post("/api/admin/users/:id/approve", requireAuth, requireAdmin, async (req, res) => {
  try {
    const target = await userWithinReach(req);
    if (!target) return res.status(404).json({ error: "User not found." });
    const semi = req.body.semi === true;
    if (semi && (await db.query("SELECT 1 FROM chapter_memberships WHERE user_id = $1 AND role = 'admin'", [target.id])).rowCount)
      return res.status(400).json({ error: "This user is a chapter admin, so they need full approval." });
    const { rows: updated } = await db.query(
      `UPDATE users SET limited = $2,
         role = CASE WHEN EXISTS (SELECT 1 FROM chapter_memberships WHERE user_id = $1 AND role = 'admin' AND status = 'approved') THEN 'admin' ELSE 'user' END
       WHERE id = $1 AND (role = 'new_user' OR (role = 'user' AND limited AND NOT $2)) RETURNING *`,
      [target.id, semi]
    );
    if (!updated[0]) return res.status(400).json({ error: "User is not pending approval." });
    return res.json({ user: shapeUserForAdmin(updated[0]) });
  } catch (err) {
    console.error("adminApproveUser:", err);
    return res.status(500).json({ error: "Server error." });
  }
});

// Catch-all: serve React app for any non-API route

// ═════════════════════════════════════════════════════════════════════════════
// RULE ROUTES
// ═════════════════════════════════════════════════════════════════════════════

// GET /api/rule — returns all section content
app.get("/api/rule", requireAuth, requireAllPages, async (req, res) => {
  try {
    const { rows: meRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (meRows[0]?.role === 'new_user')
      return res.status(403).json({ error: "Forbidden." });
    const { rows } = await db.query("SELECT id, content FROM rule_sections ORDER BY id");
    const data = {};
    rows.forEach(r => { data[r.id] = r.content; });
    return res.json(data);
  } catch (err) {
    console.error("rule GET:", err);
    return res.status(500).json({ error: "Server error" });
  }
});

// PUT /api/rule/:section — arch_admin only, saves HTML content for a section
app.put("/api/rule/:section", requireAuth, async (req, res) => {
  try {
    const { rows: userRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (!userRows[0] || userRows[0].role !== "arch_admin")
      return res.status(403).json({ error: "Forbidden" });
    const { section } = req.params;
    const { content } = req.body;
    if (typeof content !== "string") return res.status(400).json({ error: "content required" });
    await db.query(
      "INSERT INTO rule_sections (id, content) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET content = $2",
      [section, content]
    );
    return res.json({ ok: true });
  } catch (err) {
    console.error("rule PUT:", err);
    return res.status(500).json({ error: "Server error" });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// CHAPTER ROUTES
// ═════════════════════════════════════════════════════════════════════════════

// Helper: get chapter membership for a user
async function getUserMembership(userId) {
  const { rows } = await db.query(`
    SELECT cm.*, c.name AS chapter_name, c.description, c.active
    FROM chapter_memberships cm
    JOIN chapters c ON c.id = cm.chapter_id
    WHERE cm.user_id = $1
  `, [userId]);
  return rows[0] || null;
}

// Helper: check if user is chapter admin for a given chapter
async function isChapterAdmin(userId, chapterId) {
  const { rows } = await db.query(
    "SELECT id FROM chapter_memberships WHERE user_id = $1 AND chapter_id = $2 AND role = 'admin' AND status = 'approved'",
    [userId, chapterId]
  );
  return rows.length > 0;
}

// GET /api/chapters — list all active chapters with member count and admin name
app.get("/api/chapters", requireAuth, requireMember, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT
        c.id, c.name, c.description, c.created_at, c.active,
        COUNT(cm.id) FILTER (WHERE cm.status = 'approved') AS member_count,
        MAX(u.first_name || ' ' || u.last_name) FILTER (WHERE cm.role = 'admin' AND cm.status = 'approved') AS admin_name
      FROM chapters c
      LEFT JOIN chapter_memberships cm ON cm.chapter_id = c.id
      LEFT JOIN users u ON u.id = cm.user_id
      WHERE c.active = true
      GROUP BY c.id
      ORDER BY c.name ASC
    `);
    res.json(rows);
  } catch (err) {
    console.error("GET /api/chapters:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/chapters — create a chapter (arch-admin only)
app.post("/api/chapters", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { rows: roleRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (roleRows[0]?.role !== "arch_admin") return res.status(403).json({ error: "Arch-admin only." });
    const { name, description } = req.body;
    if (!name?.trim()) return res.status(400).json({ error: "Chapter name is required." });
    const { rows } = await db.query(
      "INSERT INTO chapters (name, description) VALUES ($1, $2) RETURNING *",
      [name.trim(), description?.trim() || ""]
    );
    res.json(rows[0]);
  } catch (err) {
    if (err.code === "23505") return res.status(400).json({ error: "A chapter with that name already exists." });
    console.error("POST /api/chapters:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/chapters/:id — edit chapter name/description (arch-admin only)
app.patch("/api/chapters/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { rows: roleRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (roleRows[0]?.role !== "arch_admin") return res.status(403).json({ error: "Arch-admin only." });
    const { name, description } = req.body;
    if (name !== undefined && !name.trim()) return res.status(400).json({ error: "Chapter name cannot be empty." });
    const { rows } = await db.query(
      `UPDATE chapters SET
        name        = CASE WHEN $1::text IS NOT NULL THEN $1 ELSE name END,
        description = CASE WHEN $2::text IS NOT NULL THEN $2 ELSE description END
       WHERE id = $3 RETURNING *`,
      [name?.trim() ?? null, description?.trim() ?? null, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: "Chapter not found." });
    res.json(rows[0]);
  } catch (err) {
    if (err.code === "23505") return res.status(400).json({ error: "A chapter with that name already exists." });
    console.error("PATCH /api/chapters/:id:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/chapters/:id — permanently delete a chapter (arch-admin only)
app.delete("/api/chapters/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { rows: roleRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (roleRows[0]?.role !== "arch_admin") return res.status(403).json({ error: "Arch-admin only." });
    // Hard delete — memberships cascade. In the same step its admin goes back to being an
    // ordinary member, and its chat is erased (reactions cascade). One row comes back per message.
    const { rows: gone } = await db.query(`
      WITH was AS (UPDATE users SET role = 'user' WHERE role = 'admin' AND id IN
        (SELECT user_id FROM chapter_memberships WHERE chapter_id = $1 AND role = 'admin')),
      gone AS (DELETE FROM chapters WHERE id = $1 RETURNING id),
      chat AS (DELETE FROM messages WHERE chapter_id IN (SELECT id FROM gone)
        RETURNING media_public_id, media_type, media_extra)
      SELECT gone.id, chat.* FROM gone LEFT JOIN chat ON true`, [req.params.id]);
    if (!gone[0]) return res.status(404).json({ error: "Chapter not found." });
    res.json({ ok: true });
    // Then the chat's files. Any that fail are picked up by the regular orphan cleanup.
    for (const m of gone) await deleteMessageMedia(m).catch(e => console.warn("Chapter chat file:", e.message));
  } catch (err) {
    console.error("DELETE /api/chapters/:id:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/chapters/:id/admin — change a chapter's admin. The arch-admin may choose anyone;
// a chapter's own admin may hand it over to one of its full members.
app.post("/api/chapters/:id/admin", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: "userId required." });
    const chapterId = Number(req.params.id);
    const handover = req.userRole !== "arch_admin";
    if (handover && req.onlyChapter !== chapterId) return res.status(403).json({ error: "Forbidden." });
    if (handover && Number(userId) === req.userId) return res.status(400).json({ error: "You are already this chapter's admin." });
    if (handover) {
      const { rowCount: theirs } = await db.query(
        "SELECT 1 FROM chapter_memberships WHERE user_id = $1 AND chapter_id = $2 AND status = 'approved'", [Number(userId), chapterId]);
      if (!theirs) return res.status(404).json({ error: "That person is not a member of your chapter." });
    }
    const { rows: chosen } = await db.query("SELECT role, limited FROM users WHERE id = $1", [Number(userId)]);
    if (!chosen[0]) return res.status(404).json({ error: "User not found." });
    if (chosen[0].role === "new_user") return res.status(400).json({ error: "Approve this user's account first." });
    if (chosen[0].limited)
      return res.status(400).json({ error: "This member is semi-approved. Make them a full member first." });
    const client = await pool.connect();
    try {
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM chapters WHERE id = $1 FOR UPDATE", [chapterId]); // one change at a time
    if (handover) {
      // Both must still be so now that no other change can come between
      const { rows: pair } = await client.query(
        "SELECT user_id, role FROM chapter_memberships WHERE chapter_id = $1 AND status = 'approved' AND user_id = ANY($2) FOR UPDATE",
        [chapterId, [req.userId, Number(userId)]]);
      if (pair.length !== 2 || pair.find(p => Number(p.user_id) === req.userId).role !== "admin") {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "This has changed in the meantime. Please refresh the page." });
      }
    }
    // Any existing admin of this chapter becomes an ordinary member of it, and of the site
    const { rows: before } = await client.query(
      "UPDATE chapter_memberships SET role = 'member' WHERE chapter_id = $1 AND role = 'admin' RETURNING user_id",
      [chapterId]
    );
    await client.query("UPDATE users SET role = 'user' WHERE role = 'admin' AND id = ANY($1)", [before.map(r => r.user_id)]);
    // Upsert the new admin as approved member with admin role; chapter admins are site admins too
    await client.query("UPDATE users SET role = 'admin' WHERE role = 'user' AND id = $1", [Number(userId)]);
    await client.query(`
      INSERT INTO chapter_memberships (chapter_id, user_id, role, status, resolved_at)
      VALUES ($1, $2, 'admin', 'approved', $3)
      ON CONFLICT (user_id) DO UPDATE SET chapter_id = $1, role = 'admin', status = 'approved', resolved_at = $3
    `, [chapterId, userId, Date.now()]);
    await client.query("DELETE FROM chapter_proposals WHERE user_id = $1", [userId]); // they have a chapter now
    await client.query("COMMIT");
    } catch (err) { await client.query("ROLLBACK").catch(() => {}); throw err; }
    finally { client.release(); }
    // Notify the new admin
    sendPushToUser(Number(userId), {
      title: "Chapter Admin",
      body: "You have been appointed as a chapter admin.",
      url: "/?go=profile/chapter",
      notifType: "chapter-membership",
    });
    if (handover) {
      const { rows: n } = await db.query(`SELECT c.name, a.first_name AS af, a.last_name AS al, b.first_name AS bf, b.last_name AS bl
        FROM chapters c, users a, users b WHERE c.id = $1 AND a.id = $2 AND b.id = $3`, [chapterId, req.userId, Number(userId)]);
      const { rows: archAdmins } = await db.query("SELECT id FROM users WHERE role = 'arch_admin' AND id != $1", [Number(userId)]);
      if (n[0]) for (const a of archAdmins) sendPushToUser(a.id, {
        title: "New Chapter Admin",
        body: `${n[0].af} ${n[0].al} has made ${n[0].bf} ${n[0].bl} the admin of ${n[0].name}.`,
        url: "/?go=profile/proposals",
        notifType: "chapter-membership",
      });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("POST /api/chapters/:id/admin:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/chapters/my — get current user's membership
app.get("/api/chapters/my", requireAuth, async (req, res) => {
  try {
    const membership = await getUserMembership(req.userId);
    if (!membership) return res.json(null);
    // Also return chapter members if approved
    let members = [];
    if (membership.status === "approved") {
      const { rows } = await db.query(`
        SELECT u.id, u.first_name, u.last_name, u.role = 'new_user' OR u.limited AS not_full, u.role = 'user' AND u.limited AS semi, cm.role, cm.requested_at
        FROM chapter_memberships cm
        JOIN users u ON u.id = cm.user_id
        WHERE cm.chapter_id = $1 AND cm.status = 'approved'
        ORDER BY cm.role DESC, u.first_name ASC
      `, [membership.chapter_id]);
      members = rows.map(r => ({
        id: Number(r.id),
        displayName: `${r.first_name} ${r.last_name}`,
        role: r.role,
        // Only the chapter's admin is told who is semi-approved and whom it can be handed to
        ...(membership.role === "admin" ? { mayLead: r.role !== "admin" && !r.not_full, semi: r.semi } : {}),
      }));
    }
    res.json({ ...membership, members });
  } catch (err) {
    console.error("GET /api/chapters/my:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/chapters/:id/join — request to join a chapter
app.post("/api/chapters/:id/join", requireAuth, async (req, res) => {
  try {
    const { rows: meRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (meRows[0]?.role === 'new_user')
      return res.status(403).json({ error: "Your account is awaiting admin approval before you can join a chapter." });
    const chapterId = Number(req.params.id);
    // Check chapter exists and is active
    const { rows: cRows } = await db.query("SELECT * FROM chapters WHERE id = $1 AND active = true", [chapterId]);
    if (!cRows[0]) return res.status(404).json({ error: "Chapter not found." });
    // Check user doesn't already have a membership
    const existing = await getUserMembership(req.userId);
    if (existing && existing.status !== "rejected") return res.status(400).json({ error: "You already belong to or have a pending request for a chapter." });
    const { rowCount: proposing } = await db.query("SELECT 1 FROM chapter_proposals WHERE user_id = $1 AND status = 'pending'", [req.userId]);
    if (proposing) return res.status(400).json({ error: "You have asked to start a chapter. Cancel that request first." });
    // A request that was declined makes way for the new one
    const { rowCount: asked } = await db.query(`
      INSERT INTO chapter_memberships (chapter_id, user_id) VALUES ($1, $2)
      ON CONFLICT (user_id) DO UPDATE SET chapter_id = $1, role = 'member', status = 'pending', requested_at = $3, resolved_at = NULL
        WHERE chapter_memberships.status = 'rejected'
    `, [chapterId, req.userId, Date.now()]);
    if (!asked) return res.status(400).json({ error: "You already belong to or have a pending request for a chapter." });
    await db.query("DELETE FROM chapter_proposals WHERE user_id = $1", [req.userId]);
    // Notify chapter admin
    const { rows: adminRows } = await db.query(`
      SELECT cm.user_id FROM chapter_memberships cm
      WHERE cm.chapter_id = $1 AND cm.role = 'admin' AND cm.status = 'approved'
    `, [chapterId]);
    const { rows: userRows } = await db.query("SELECT first_name, last_name FROM users WHERE id = $1", [req.userId]);
    const name = userRows[0] ? `${userRows[0].first_name} ${userRows[0].last_name}` : "A user";
    for (const a of adminRows) {
      sendPushToUser(a.user_id, {
        title: "New Join Request",
        body: `${name} has requested to join your chapter.`,
        url: "/?go=profile/requests",
        notifType: "chapter-membership",
      });
    }
    // Also notify arch-admin if no chapter admin exists
    if (adminRows.length === 0) {
      const { rows: aaRows } = await db.query("SELECT id FROM users WHERE role = 'arch_admin'");
      for (const aa of aaRows) {
        sendPushToUser(aa.id, {
          title: "New Join Request",
          body: `${name} requested to join ${cRows[0].name} (no admin assigned).`,
          url: "/?go=profile/proposals",
          notifType: "chapter-membership",
        });
      }
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("POST /api/chapters/:id/join:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// ── Requests to start a chapter ───────────────────────────────────────────────
const requireArchAdmin = (req, res, next) => requireAdmin(req, res, () =>
  req.userRole === "arch_admin" ? next() : res.status(403).json({ error: "Arch-admin only." }));

// The name and description asked for, tidied; or what is wrong with them
async function checkChapterName(body) {
  const { name, description = "" } = body || {};
  if (typeof name !== "string" || !name.trim()) return { error: "Chapter name is required." };
  if (typeof description !== "string") return { error: "Please check the description." };
  if (name.trim().length > 60) return { error: "The name can be up to 60 characters." };
  if (description.trim().length > 200) return { error: "The description can be up to 200 characters." };
  const { rowCount } = await db.query("SELECT 1 FROM chapters WHERE LOWER(name) = LOWER($1)", [name.trim()]);
  if (rowCount) return { error: "A chapter with that name already exists." };
  return { name: name.trim(), description: description.trim() };
}

// GET /api/chapter-proposals/mine — the caller's own request, if any
app.get("/api/chapter-proposals/mine", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query("SELECT name, description, status FROM chapter_proposals WHERE user_id = $1", [req.userId]);
    res.json(rows[0] || null);
  } catch (err) {
    console.error("GET /api/chapter-proposals/mine:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/chapter-proposals — ask to start a chapter
app.post("/api/chapter-proposals", requireAuth, requireMember, requireAllPages, async (req, res) => {
  try {
    const membership = await getUserMembership(req.userId);
    if (membership && membership.status !== "rejected")
      return res.status(400).json({ error: "You already belong to or have a pending request for a chapter." });
    const asked = await checkChapterName(req.body);
    if (asked.error) return res.status(400).json(asked);
    const { rowCount } = await db.query(`
      INSERT INTO chapter_proposals (user_id, name, description, requested_at) VALUES ($1, $2, $3, $4)
      ON CONFLICT (user_id) DO UPDATE SET name = $2, description = $3, status = 'pending', requested_at = $4
        WHERE chapter_proposals.status = 'declined'
    `, [req.userId, asked.name, asked.description, Date.now()]);
    if (!rowCount) return res.status(400).json({ error: "You already have a request waiting." });
    const { rows: me } = await db.query("SELECT first_name, last_name FROM users WHERE id = $1", [req.userId]);
    const { rows: archAdmins } = await db.query("SELECT id FROM users WHERE role = 'arch_admin'");
    for (const a of archAdmins) sendPushToUser(a.id, {
      title: "New Chapter Request",
      body: `${me[0].first_name} ${me[0].last_name} has asked to start ${asked.name}.`,
      url: "/?go=profile/proposals",
      notifType: "chapter-membership",
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("POST /api/chapter-proposals:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/chapter-proposals/mine — take the request back
app.delete("/api/chapter-proposals/mine", requireAuth, async (req, res) => {
  try {
    await db.query("DELETE FROM chapter_proposals WHERE user_id = $1", [req.userId]);
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/chapter-proposals/mine:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/chapter-proposals — every request waiting (arch-admin only)
app.get("/api/chapter-proposals", requireAuth, requireArchAdmin, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT p.user_id, p.name, p.description, p.requested_at, u.first_name, u.last_name, u.email
      FROM chapter_proposals p JOIN users u ON u.id = p.user_id
      WHERE p.status = 'pending' ORDER BY p.requested_at ASC
    `);
    res.json(rows.map(r => ({
      userId: Number(r.user_id), name: r.name, description: r.description, requestedAt: Number(r.requested_at),
      displayName: `${r.first_name} ${r.last_name}`, email: r.email,
    })));
  } catch (err) {
    console.error("GET /api/chapter-proposals:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/chapter-proposals/:userId — { action: "approve", name, description } or { action: "decline" }
// (arch-admin only). Approving creates the chapter with the brother who asked as its admin.
app.patch("/api/chapter-proposals/:userId", requireAuth, requireArchAdmin, async (req, res) => {
  try {
    const userId = Number(req.params.userId);
    const { action } = req.body || {};
    if (!["approve", "decline"].includes(action)) return res.status(400).json({ error: "action must be approve or decline." });
    if (!Number.isInteger(userId) || userId < 1 || userId > 2147483647) return res.status(404).json({ error: "Request not found." });
    const gone = () => res.status(404).json({ error: "This request is no longer there." });
    let name;
    if (action === "decline") {
      const { rows } = await db.query(
        "UPDATE chapter_proposals SET status = 'declined' WHERE user_id = $1 AND status = 'pending' RETURNING name", [userId]);
      if (!rows[0]) return gone();
      name = rows[0].name;
    } else {
      const chapter = await checkChapterName(req.body);
      if (chapter.error) return res.status(400).json(chapter);
      name = chapter.name;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rowCount: there } = await client.query("DELETE FROM chapter_proposals WHERE user_id = $1 AND status = 'pending'", [userId]);
        if (!there) { await client.query("ROLLBACK"); return gone(); }
        const { rows } = await client.query("INSERT INTO chapters (name, description) VALUES ($1, $2) RETURNING id", [name, chapter.description]);
        const { rowCount: placed } = await client.query(`
          INSERT INTO chapter_memberships (chapter_id, user_id, role, status, resolved_at) VALUES ($1, $2, 'admin', 'approved', $3)
          ON CONFLICT (user_id) DO UPDATE SET chapter_id = $1, role = 'admin', status = 'approved', resolved_at = $3
            WHERE chapter_memberships.status = 'rejected'
        `, [rows[0].id, userId, Date.now()]);
        if (!placed) { await client.query("ROLLBACK"); return res.status(400).json({ error: "This brother already belongs to a chapter." }); }
        await client.query("UPDATE users SET role = 'admin' WHERE role = 'user' AND id = $1", [userId]); // chapter admins are site admins too
        await client.query("COMMIT");
      } catch (err) { await client.query("ROLLBACK").catch(() => {}); throw err; }
      finally { client.release(); }
    }
    sendPushToUser(userId, {
      title: action === "approve" ? "Chapter Approved" : "Chapter Request Declined",
      body: action === "approve" ? `${name} has been created, and you are its admin.` : `Your request to start ${name} was not approved.`,
      url: "/?go=profile/chapter",
      notifType: "chapter-membership",
    });
    res.json({ ok: true });
  } catch (err) {
    if (err.code === "23505") return res.status(400).json({ error: "A chapter with that name already exists." });
    console.error("PATCH /api/chapter-proposals/:userId:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/chapters/:id/requests — list pending requests (chapter admin or arch-admin)
app.get("/api/chapters/:id/requests", requireAuth, async (req, res) => {
  try {
    const chapterId = Number(req.params.id);
    const { rows: roleRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    const isArchAdmin = roleRows[0]?.role === "arch_admin";
    const isAdmin = isArchAdmin || await isChapterAdmin(req.userId, chapterId);
    if (!isAdmin) return res.status(403).json({ error: "Forbidden." });
    const { rows } = await db.query(`
      SELECT cm.id, cm.user_id, cm.requested_at, u.first_name, u.last_name, u.email
      FROM chapter_memberships cm
      JOIN users u ON u.id = cm.user_id
      WHERE cm.chapter_id = $1 AND cm.status = 'pending'
      ORDER BY cm.requested_at ASC
    `, [chapterId]);
    res.json(rows.map(r => ({
      id: Number(r.id),
      userId: Number(r.user_id),
      displayName: `${r.first_name} ${r.last_name}`,
      email: r.email,
      requestedAt: Number(r.requested_at),
    })));
  } catch (err) {
    console.error("GET /api/chapters/:id/requests:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/chapters/:id/requests/:userId — approve or reject (chapter admin or arch-admin)
app.patch("/api/chapters/:id/requests/:userId", requireAuth, async (req, res) => {
  try {
    const chapterId = Number(req.params.id);
    const targetUserId = Number(req.params.userId);
    const { action } = req.body; // 'approve' or 'reject'
    if (!["approve", "reject"].includes(action)) return res.status(400).json({ error: "action must be approve or reject." });
    const { rows: roleRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    const isArchAdmin = roleRows[0]?.role === "arch_admin";
    const isAdmin = isArchAdmin || await isChapterAdmin(req.userId, chapterId);
    if (!isAdmin) return res.status(403).json({ error: "Forbidden." });
    const status = action === "approve" ? "approved" : "rejected";
    const { rows } = await db.query(`
      UPDATE chapter_memberships SET status = $1, resolved_at = $2
      WHERE chapter_id = $3 AND user_id = $4 AND status = 'pending'
      RETURNING *
    `, [status, Date.now(), chapterId, targetUserId]);
    if (!rows[0]) return res.status(404).json({ error: "Request not found." });
    // Notify the user
    const { rows: cRows } = await db.query("SELECT name FROM chapters WHERE id = $1", [chapterId]);
    sendPushToUser(targetUserId, {
      title: action === "approve" ? "Request Approved" : "Request Rejected",
      body: action === "approve"
        ? `You have been approved to join ${cRows[0]?.name}.`
        : `Your request to join ${cRows[0]?.name} was not approved.`,
      url: "/?go=profile/chapter",
      notifType: "chapter-membership",
    });
    res.json({ ok: true });
  } catch (err) {
    console.error("PATCH /api/chapters/:id/requests/:userId:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/chapters/:id/members/:userId — remove a member (chapter admin or arch-admin)
app.delete("/api/chapters/:id/members/:userId", requireAuth, async (req, res) => {
  try {
    const chapterId = Number(req.params.id);
    const targetUserId = Number(req.params.userId);
    const { rows: roleRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    const isArchAdmin = roleRows[0]?.role === "arch_admin";
    const isAdmin = isArchAdmin || await isChapterAdmin(req.userId, chapterId);
    if (!isAdmin) return res.status(403).json({ error: "Forbidden." });
    if (await isChapterAdmin(targetUserId, chapterId))
      return res.status(400).json({ error: "The chapter's admin cannot be removed. The arch-admin must give it another admin first." });
    await db.query(
      "DELETE FROM chapter_memberships WHERE chapter_id = $1 AND user_id = $2",
      [chapterId, targetUserId]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/chapters/:id/members/:userId:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/chapters/:id/join — take back a request to join that is still waiting
app.delete("/api/chapters/:id/join", requireAuth, async (req, res) => {
  try {
    const { rowCount } = await db.query(
      "DELETE FROM chapter_memberships WHERE chapter_id = $1 AND user_id = $2 AND status = 'pending'",
      [Number(req.params.id), req.userId]
    );
    if (!rowCount) return res.status(404).json({ error: "That request is no longer waiting." });
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/chapters/:id/join:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/chapters/:id/leave — leave a chapter
app.delete("/api/chapters/:id/leave", requireAuth, async (req, res) => {
  try {
    const chapterId = Number(req.params.id);
    // Don't allow chapter admin to leave without succession
    const { rows: cmRows } = await db.query(
      "SELECT role FROM chapter_memberships WHERE chapter_id = $1 AND user_id = $2",
      [chapterId, req.userId]
    );
    if (cmRows[0]?.role === "admin") {
      return res.status(400).json({ error: "Chapter admins cannot leave without first transferring admin to another member. Contact the arch-admin." });
    }
    await db.query(
      "DELETE FROM chapter_memberships WHERE chapter_id = $1 AND user_id = $2",
      [chapterId, req.userId]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/chapters/:id/leave:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/chapters/:id/community-users — lift logs for chapter members (same shape as /api/community/users)
app.get("/api/chapters/:id/community-users", requireAuth, async (req, res) => {
  try {
    const chapterId = Number(req.params.id);
    // Must be approved member or arch-admin
    const { rows: roleRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    const isArchAdmin = roleRows[0]?.role === "arch_admin";
    if (!isArchAdmin) {
      const { rows: cmRows } = await db.query(
        "SELECT id FROM chapter_memberships WHERE chapter_id = $1 AND user_id = $2 AND status = 'approved'",
        [chapterId, req.userId]
      );
      if (!cmRows[0]) return res.status(403).json({ error: "Forbidden." });
    }
    // One query for all chapter members and their PRs (previously one query per member)
    const { rows: users } = await db.query(`
      SELECT u.id, u.first_name, u.last_name, u.avatar_url,
             COALESCE(json_object_agg(pr.exercise, pr.value) FILTER (WHERE pr.exercise IS NOT NULL), '{}'::json) AS prs
      FROM users u
      JOIN chapter_memberships cm ON cm.user_id = u.id
      LEFT JOIN personal_records pr ON pr.user_id = u.id
      WHERE cm.chapter_id = $1 AND cm.status = 'approved' AND u.id != $2 AND u.role != 'new_user'
      GROUP BY u.id
      ORDER BY u.id
    `, [chapterId, req.userId]);
    const result = users.map(u => {
      const prMap = {};
      for (const [exercise, value] of Object.entries(u.prs || {})) prMap[exercise] = Number(value);
      return { id: Number(u.id), name: displayName(u), avatarUrl: u.avatar_url || null, prs: prMap };
    });
    return res.json(result);
  } catch (err) {
    console.error("GET /api/chapters/:id/community-users:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/chapters/:id/stats — workout leaderboard for chapter members
app.get("/api/chapters/:id/stats", requireAuth, async (req, res) => {
  try {
    const chapterId = Number(req.params.id);
    // Must be approved member or arch-admin
    const { rows: roleRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    const isArchAdmin = roleRows[0]?.role === "arch_admin";
    if (!isArchAdmin) {
      const { rows: cmRows } = await db.query(
        "SELECT id FROM chapter_memberships WHERE chapter_id = $1 AND user_id = $2 AND status = 'approved'",
        [chapterId, req.userId]
      );
      if (!cmRows[0]) return res.status(403).json({ error: "Forbidden." });
    }
    const { rows } = await db.query(`
      SELECT
        u.id, u.first_name, u.last_name,
        COUNT(ll.id) AS total_lifts,
        MAX(ll.weight) AS max_weight,
        COUNT(DISTINCT ll.session_id) AS days_logged
      FROM chapter_memberships cm
      JOIN users u ON u.id = cm.user_id
      LEFT JOIN session_sets ll ON ll.user_id = u.id
      WHERE cm.chapter_id = $1 AND cm.status = 'approved' AND u.role != 'new_user'
      GROUP BY u.id
      ORDER BY total_lifts DESC, days_logged DESC
    `, [chapterId]);
    res.json(rows.map(r => ({
      id: Number(r.id),
      displayName: `${r.first_name} ${r.last_name}`,
      totalLifts: Number(r.total_lifts),
      maxWeight: Number(r.max_weight) || 0,
      daysLogged: Number(r.days_logged),
    })));
  } catch (err) {
    console.error("GET /api/chapters/:id/stats:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/chapters/:id/messages — chapter-scoped chat messages
app.get("/api/chapters/:id/messages", requireAuth, requireAllPages, async (req, res) => {
  try {
    const chapterId = Number(req.params.id);
    // Must be approved member or arch-admin
    const { rows: roleRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    const isArchAdmin = roleRows[0]?.role === "arch_admin";
    if (!isArchAdmin) {
      const { rows: cmRows } = await db.query(
        "SELECT id FROM chapter_memberships WHERE chapter_id = $1 AND user_id = $2 AND status = 'approved'",
        [chapterId, req.userId]
      );
      if (!cmRows[0]) return res.status(403).json({ error: "Forbidden." });
    }
    const since  = req.query.since  ? Number(req.query.since)  : null;
    const before = req.query.before ? Number(req.query.before) : null;
    const limit  = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
    let rows;
    if (since) {
      // Polling: everything newer than the client's latest message (newest first)
      ({ rows } = await db.query(`SELECT m.*, u.avatar_url FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.chapter_id = $1 AND m.ts > $2 AND (u.role IS NULL OR u.role != 'new_user') ORDER BY m.ts DESC`, [chapterId, since]));
    } else if (before) {
      // Scrolling up: the page of messages immediately older than the cursor (newest first)
      ({ rows } = await db.query(`SELECT m.*, u.avatar_url FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.chapter_id = $1 AND m.ts < $2 AND (u.role IS NULL OR u.role != 'new_user') ORDER BY m.ts DESC LIMIT $3`, [chapterId, before, limit]));
    } else {
      // Initial load: only the newest page
      ({ rows } = await db.query(`SELECT m.*, u.avatar_url FROM messages m LEFT JOIN users u ON u.id = m.user_id WHERE m.chapter_id = $1 AND (u.role IS NULL OR u.role != 'new_user') ORDER BY m.ts DESC LIMIT $2`, [chapterId, limit]));
    }
    const reactionsMap = await loadReactions(rows.map(r => r.id), req.userId);
    res.json(rows.map(r => shapeMessage(r, reactionsMap)));
  } catch (err) {
    console.error("GET /api/chapters/:id/messages:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/chapters/:id/messages/state — which of these messages still exist, and their reactions
app.get("/api/chapters/:id/messages/state", requireAuth, requireAllPages, async (req, res) => {
  try {
    const chapterId = Number(req.params.id);
    if (!Number.isInteger(chapterId)) return res.status(400).json({ error: "Bad chapter." });
    const { rows: roleRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (roleRows[0]?.role !== "arch_admin") {
      const { rows: cmRows } = await db.query(
        "SELECT id FROM chapter_memberships WHERE chapter_id = $1 AND user_id = $2 AND status = 'approved'",
        [chapterId, req.userId]
      );
      if (!cmRows[0]) return res.status(403).json({ error: "Forbidden." });
    }
    const state = await messageState(chapterId, req);
    return state ? res.json(state) : res.status(400).json({ error: "from and to are required." });
  } catch (err) {
    console.error("GET /api/chapters/:id/messages/state:", err);
    return res.status(500).json({ error: "Server error" });
  }
});

// POST /api/chapters/:id/messages — post to chapter chat
app.post("/api/chapters/:id/messages", requireAuth, requireAllPages, async (req, res) => {
  try {
    const chapterId = Number(req.params.id);
    // Must be approved member or arch-admin
    const { rows: userRows } = await db.query("SELECT * FROM users WHERE id = $1", [req.userId]);
    const user = userRows[0];
    if (!user) return res.status(401).json({ error: "User not found." });
    const isArchAdmin = user.role === "arch_admin";
    if (!isArchAdmin) {
      const { rows: cmRows } = await db.query(
        "SELECT id FROM chapter_memberships WHERE chapter_id = $1 AND user_id = $2 AND status = 'approved'",
        [chapterId, req.userId]
      );
      if (!cmRows[0]) return res.status(403).json({ error: "Forbidden." });
    }
    const { text, mediaExtra } = req.body;
    if (badText(text)) return res.status(400).json({ error: badText(text) });
    if (!text?.trim() && !req.body.media) return res.status(400).json({ error: "Message cannot be empty." });
    const { media, extraItems } = await cleanMessageMedia(
      req.userId, req.body.media, Array.isArray(mediaExtra) && mediaExtra.length > 0 ? mediaExtra : null);
    const ts = Date.now();
    const { rows } = await db.query(`
      INSERT INTO messages
        (user_id, author, ts, text, media_url, media_type, media_bytes, media_public_id, media_extra, chapter_id, media_width, media_height)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [req.userId, displayName(user), ts, text?.trim() || "",
       media?.dataUrl || null, media?.type || null,
       media?.bytes || 0, media?.publicId || null,
       extraItems ? JSON.stringify(extraItems) : null, chapterId,
       mediaSize(media?.width), mediaSize(media?.height)]
    );
    if (media?.publicId) await db.query("DELETE FROM pending_uploads WHERE public_id = $1", [media.publicId]);
    if (extraItems) {
      for (const m of extraItems) {
        if (m.publicId) await db.query("DELETE FROM pending_uploads WHERE public_id = $1", [m.publicId]);
      }
    }
    const newMsg = shapeMessage(rows[0], {});
    // Notify chapter members
    const { rows: members } = await db.query(
      "SELECT cm.user_id FROM chapter_memberships cm JOIN users u ON u.id = cm.user_id WHERE cm.chapter_id = $1 AND cm.status = 'approved' AND cm.user_id != $2 AND NOT u.limited",
      [chapterId, req.userId]
    );
    const quiet = easterEgg.quiet(req.userId, `chapter-${chapterId}`, text);
    for (const m of members) {
      sendPushToUser(m.user_id, {
        quiet,
        title: displayName(user),
        body: text?.trim() || "Sent an attachment",
        tag: `chapter-${chapterId}`,
        url: "/?go=chat/chapter",
        notifType: "chapter-chat",
      });
    }
    res.json(newMsg);
  } catch (err) {
    console.error("POST /api/chapters/:id/messages:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// PRIVATE CHATS (privateChats.js)
// ═════════════════════════════════════════════════════════════════════════════
const easterEgg = require("./easterEgg")({ app, db, guards: [requireAuth, requireMember, requireAllPages] });
const privateChats = require("./privateChats")({
  app, db, sendPushToUser, isEmoji, quiet: easterEgg.quiet,
  guards: [requireAuth, requireMember, requireAllPages], archOnly: requireArchAdmin,
});

// ═════════════════════════════════════════════════════════════════════════════
// MEET ROUTES
// ═════════════════════════════════════════════════════════════════════════════

const DAILY_API = "https://api.daily.co/v1";

async function dailyRequest(method, path, body) {
  const res = await fetch(`${DAILY_API}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${process.env.DAILY_API_KEY}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Daily API error: ${res.status} ${await res.text()}`);
  return res.json();
}

// How long after its start time a call stays listed and open to anyone joining or coming back
const CALL_OPEN_MS = 4 * 60 * 60 * 1000;
const callExpiry = (scheduledAt) => Math.floor((Number(scheduledAt) + CALL_OPEN_MS) / 1000);

// An alert ending in a time. Each phone writes the time in its own time zone (service-worker.js);
// `body` is for one still running the old service worker: the sender's time, with the zone named.
function timedAlert(before, at, timeZone) {
  const fmt = (tz) => new Date(at).toLocaleString("en-US", {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz, timeZoneName: "short",
  });
  let when;
  try { when = fmt(timeZone || "UTC"); } catch { when = fmt("UTC"); }
  return { body: before + when, before, at };
}

// POST /api/meetings — create a meeting
app.post("/api/meetings", requireAuth, async (req, res) => {
  try {
    const { rows: meRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (meRows[0]?.role === 'new_user')
      return res.status(403).json({ error: "Forbidden." });
    const { title, scheduledAt, inviteeIds, timeZone, startNow } = req.body;
    if (!title || !scheduledAt || !Array.isArray(inviteeIds)) {
      return res.status(400).json({ error: "title, scheduledAt, and inviteeIds required" });
    }
    // Create Daily room — falls back to placeholder if key not configured
    let roomName, roomUrl;
    if (process.env.DAILY_API_KEY) {
      const room = await dailyRequest("POST", "/rooms", {
        privacy: "private", // only people holding an invitee's pass can enter (a room-level field, not a property)
        properties: {
          exp:               callExpiry(scheduledAt),
          enable_prejoin_ui: false,
          start_video_off:   true,
          start_audio_off:   false,
          enable_chat:       false,
        },
      });
      roomName = room.name;
      roomUrl  = room.url;
    } else {
      // Fallback: generate a unique room name without Daily
      roomName = `bshm-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
      roomUrl  = `https://meet.daily.co/${roomName}`;
    }
    // Insert meeting
    const { rows } = await db.query(`
      INSERT INTO meetings (title, created_by, scheduled_at, daily_room_name, daily_room_url)
      VALUES ($1, $2, $3, $4, $5) RETURNING *
    `, [title, req.userId, scheduledAt, roomName, roomUrl]);
    const meeting = rows[0];
    // Insert invitees (deduplicated, exclude creator, exclude pending new users)
    const dedupedIds = [...new Set(inviteeIds.filter(id => id !== req.userId))];
    const { rows: validInvitees } = dedupedIds.length
      ? await db.query(`SELECT id FROM users WHERE id = ANY($1) AND role != 'new_user'`, [dedupedIds])
      : { rows: [] };
    const ids = validInvitees.map(r => Number(r.id));
    for (const uid of ids) {
      await db.query(
        "INSERT INTO meeting_invitees (meeting_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [meeting.id, uid]
      );
    }
    // Also add creator as participant (status = accepted)
    await db.query(
      "INSERT INTO meeting_invitees (meeting_id, user_id, status) VALUES ($1, $2, 'accepted') ON CONFLICT DO NOTHING",
      [meeting.id, req.userId]
    );
    // Send push notifications to invitees
    const { rows: creator } = await db.query("SELECT * FROM users WHERE id = $1", [req.userId]);
    const creatorName = displayName(creator[0]);
    for (const uid of ids) {
      sendPushToUser(uid, {
        title: startNow ? "Call Starting Now" : "Meeting Invitation",
        ...(startNow ? { body: `${creatorName} started "${title}"` }
          : timedAlert(`${creatorName} invited you to "${title}" on `, scheduledAt, timeZone)),
        tag:   `meeting-invite-${meeting.id}`,
        url:   `/?go=meet/${meeting.id}`,
        notifType: "meeting",
      });
    }
    res.json({ meeting: shapeMeeting(meeting) });
  } catch (err) {
    console.error("POST /api/meetings:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// GET /api/meetings — all meetings user is involved in
app.get("/api/meetings", requireAuth, async (req, res) => {
  try {
    const { rows: meRows } = await db.query("SELECT role FROM users WHERE id = $1", [req.userId]);
    if (meRows[0]?.role === 'new_user')
      return res.status(403).json({ error: "Forbidden." });
    const { rows } = await db.query(`
      SELECT m.*, u.first_name, u.last_name,
        (SELECT json_agg(json_build_object(
          'userId', mi2.user_id, 'status', mi2.status,
          'name', u2.first_name || ' ' || u2.last_name,
          'avatarUrl', u2.avatar_url
        ))
        FROM meeting_invitees mi2
        JOIN users u2 ON u2.id = mi2.user_id
        WHERE mi2.meeting_id = m.id
        ) AS invitees,
        mi.status AS my_status
      FROM meetings m
      JOIN users u ON u.id = m.created_by
      JOIN meeting_invitees mi ON mi.meeting_id = m.id AND mi.user_id = $1
      WHERE m.scheduled_at > $2
      ORDER BY m.scheduled_at ASC
    `, [req.userId, Date.now() - CALL_OPEN_MS]); // include calls still open to join
    res.json(rows.map(r => shapeMeeting(r)));
  } catch (err) {
    console.error("GET /api/meetings:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// Who is in each call at this moment, according to Daily (at most about 15 seconds behind).
// One answer serves everyone for 20 seconds, however many brothers have the site open.
const presence = { at: 0, rooms: {}, asking: null };
function whoIsThere() {
  if (Date.now() - presence.at < 20000) return Promise.resolve(presence.rooms);
  presence.asking ??= Promise.race([
    dailyRequest("GET", "/presence"),
    new Promise((_, fail) => setTimeout(() => fail(new Error("Daily took too long")), 5000)),
  ]).catch(e => { console.warn("Could not ask who is on a call:", e.message); return {}; })
    .then(rooms => { Object.assign(presence, { at: Date.now(), rooms: rooms || {}, asking: null }); return presence.rooms; });
  return presence.asking;
}

// GET /api/meetings/live — how many brothers are on a call this person is invited to.
// Our own count drops at once when someone presses Leave, but not when they just close the
// page; Daily notices that. The smaller of the two is right in both cases. Daily is only
// asked while our own count says someone is on a call.
app.get("/api/meetings/live", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT m.daily_room_name AS room, m.active_participants AS here
      FROM meeting_invitees mi
      JOIN meetings m ON m.id = mi.meeting_id
      JOIN users u ON u.id = mi.user_id
      WHERE mi.user_id = $1 AND u.role != 'new_user' AND mi.status != 'declined'
        AND m.active_participants > 0 AND m.scheduled_at > $2
    `, [req.userId, Date.now() - CALL_OPEN_MS]);
    if (!rows.length || !process.env.DAILY_API_KEY) return res.json({ count: 0 });
    const rooms = await whoIsThere();
    res.json({ count: rows.reduce((n, r) => n + Math.min(Number(r.here), rooms[r.room]?.length || 0), 0) });
  } catch (err) {
    console.error("GET /api/meetings/live:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/meetings/:id — change the title, time or people (creator only)
app.patch("/api/meetings/:id", requireAuth, async (req, res) => {
  try {
    const { title, scheduledAt, inviteeIds, timeZone } = req.body;
    if (typeof title !== "string" || !title.trim() || !Number.isFinite(scheduledAt) || scheduledAt <= 0 || !Array.isArray(inviteeIds))
      return res.status(400).json({ error: "title, scheduledAt, and inviteeIds required" });
    const { rows } = await db.query("SELECT * FROM meetings WHERE id = $1 AND created_by = $2", [req.params.id, req.userId]);
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    const old = rows[0], name = title.trim(), moved = Number(old.scheduled_at) !== scheduledAt;

    // The room first: a call must not move to a time its room would be closed
    if (moved && process.env.DAILY_API_KEY && !old.daily_room_name.startsWith("bshm-"))
      await dailyRequest("POST", `/rooms/${encodeURIComponent(old.daily_room_name)}`, { properties: { exp: callExpiry(scheduledAt) } });

    const wanted = [...new Set(inviteeIds.map(Number).filter(id => Number.isInteger(id) && id !== req.userId))];
    const { rows: valid } = await db.query("SELECT id FROM users WHERE id = ANY($1) AND role != 'new_user'", [wanted]);
    const ids = valid.map(r => Number(r.id));

    const client = await pool.connect();
    let added, removed;
    try {
      await client.query("BEGIN");
      await client.query("UPDATE meetings SET title = $1, scheduled_at = $2 WHERE id = $3", [name, scheduledAt, old.id]);
      // Someone who is in the call right now stays on it
      ({ rows: removed } = await client.query(
        "DELETE FROM meeting_invitees WHERE meeting_id = $1 AND user_id != $2 AND NOT (user_id = ANY($3)) AND in_call = FALSE RETURNING user_id, status",
        [old.id, req.userId, ids]));
      ({ rows: added } = await client.query(
        "INSERT INTO meeting_invitees (meeting_id, user_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING RETURNING user_id",
        [old.id, ids]));
      // A new time: remind everyone again, and ask those who could not make the old one
      if (moved) await client.query(
        "UPDATE meeting_invitees SET notified_reminder = FALSE, status = CASE WHEN status = 'declined' THEN 'invited' ELSE status END WHERE meeting_id = $1",
        [old.id]);
      await client.query("COMMIT");
    } catch (err) { await client.query("ROLLBACK"); throw err; }
    finally { client.release(); }

    const { rows: me } = await db.query("SELECT * FROM users WHERE id = $1", [req.userId]);
    const isNew = new Set(added.map(r => Number(r.user_id)));
    const push = (uid, title, text) => sendPushToUser(uid, { title, ...text, tag: `meeting-invite-${old.id}`, url: `/?go=meet/${old.id}`, notifType: "meeting" });
    for (const uid of ids) {
      if (isNew.has(uid)) push(uid, "Meeting Invitation", timedAlert(`${displayName(me[0])} invited you to "${name}" on `, scheduledAt, timeZone));
      else if (moved)     push(uid, "Meeting Moved", timedAlert(`"${name}" is now on `, scheduledAt, timeZone));
    }
    for (const r of removed) if (r.status !== "declined") push(Number(r.user_id), "Meeting Cancelled", { body: `You are no longer invited to "${old.title}"` });
    res.json({ ok: true });
  } catch (err) {
    console.error("PATCH /api/meetings/:id:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// PATCH /api/meetings/:id/rsvp — accept or decline
app.patch("/api/meetings/:id/rsvp", requireAuth, async (req, res) => {
  try {
    const { status } = req.body;
    if (!["accepted", "declined"].includes(status)) return res.status(400).json({ error: "Invalid status" });
    await db.query(
      "UPDATE meeting_invitees SET status = $1 WHERE meeting_id = $2 AND user_id = $3",
      [status, req.params.id, req.userId]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("PATCH /api/meetings/:id/rsvp:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// DELETE /api/meetings/:id — cancel (creator only)
app.delete("/api/meetings/:id", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query("SELECT * FROM meetings WHERE id = $1 AND created_by = $2", [req.params.id, req.userId]);
    if (!rows[0]) return res.status(403).json({ error: "Not found or not authorized" });
    const meeting = rows[0];
    // Delete Daily room
    dailyRequest("DELETE", `/rooms/${meeting.daily_room_name}`).catch(() => {});
    // Notify invitees
    const { rows: invitees } = await db.query(
      "SELECT user_id FROM meeting_invitees WHERE meeting_id = $1 AND user_id != $2",
      [req.params.id, req.userId]
    );
    for (const inv of invitees) {
      sendPushToUser(inv.user_id, {
        title: "Meeting Cancelled",
        body:  `"${meeting.title}" has been cancelled`,
        tag:   `meeting-cancel-${meeting.id}`,
        url:   "/?go=meet",
        notifType: "meeting",
      });
    }
    await db.query("DELETE FROM meetings WHERE id = $1", [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/meetings/:id:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/meetings/:id/leave — called when a user leaves the call
// Decrements active_participants and deletes meeting if conditions 3a-3c are met
app.post("/api/meetings/:id/leave", requireAuth, async (req, res) => {
  try {
    // Only an invitee who is in the call counts as leaving, and only once
    const { rows } = await db.query(`
      WITH me AS (
        UPDATE meeting_invitees SET in_call = FALSE
        WHERE meeting_id = $1 AND user_id = $2 AND in_call = TRUE
        RETURNING 1
      )
      UPDATE meetings
      SET active_participants = GREATEST(0, active_participants - (SELECT COUNT(*) FROM me))
      WHERE id = $1 AND EXISTS (SELECT 1 FROM me)
      RETURNING *`,
      [req.params.id, req.userId]
    );
    if (!rows[0]) return res.json({ ok: true, deleted: false });
    const m = rows[0];
    const pastScheduled  = Date.now() >= Number(m.scheduled_at);
    const multipleJoined = Number(m.join_count) > 1;
    const allLeft        = Number(m.active_participants) === 0;
    if (pastScheduled && multipleJoined && allLeft) {
      dailyRequest("DELETE", `/rooms/${m.daily_room_name}`).catch(() => {});
      await db.query("DELETE FROM meetings WHERE id = $1", [m.id]);
      return res.json({ ok: true, deleted: true });
    }
    res.json({ ok: true, deleted: false });
  } catch (err) {
    console.error("POST /api/meetings/:id/leave:", err);
    res.status(500).json({ error: "Server error" });
  }
});

// POST /api/meetings/:id/token — get a Daily meeting token for the current user
app.post("/api/meetings/:id/token", requireAuth, async (req, res) => {
  try {
    const { rows } = await db.query(
      "SELECT m.* FROM meetings m JOIN meeting_invitees mi ON mi.meeting_id = m.id WHERE m.id = $1 AND mi.user_id = $2",
      [req.params.id, req.userId]
    );
    if (!rows[0]) return res.status(403).json({ error: "Not invited" });
    const meeting = rows[0];
    const { rows: userRows } = await db.query("SELECT * FROM users WHERE id = $1", [req.userId]);
    const user = userRows[0];

    // If Daily not configured, return null token — client shows helpful message
    if (!process.env.DAILY_API_KEY) {
      return res.json({ token: null, roomUrl: meeting.daily_room_url, roomName: meeting.daily_room_name });
    }

    // If this meeting was created before Daily was configured, the room doesn't
    // exist on Daily yet — create it now on the fly
    let roomName = meeting.daily_room_name;
    if (roomName.startsWith("bshm-") && roomName.length > 20) {
      // This is a fallback name — create a real Daily room with this name
      try {
        await dailyRequest("POST", "/rooms", {
          name: roomName,
          privacy: "private",
          properties: {
            exp:               callExpiry(meeting.scheduled_at),
            enable_prejoin_ui: false,
            start_video_off:   true,
            start_audio_off:   false,
            enable_chat:       false,
          },
        });
      } catch (e) {
        // Room may already exist — that's fine
        if (!e.message.includes("already")) console.warn("Room creation on join:", e.message);
      }
    }

    // Rooms created before rooms were made private, or while calls closed after an hour: bring them
    // up to date (passes keep working)
    await dailyRequest("POST", `/rooms/${encodeURIComponent(roomName)}`, { privacy: "private", properties: { exp: callExpiry(meeting.scheduled_at) } })
      .catch(e => console.warn("Could not update room:", e.message));

    const result = await dailyRequest("POST", "/meeting-tokens", {
      properties: {
        room_name:  roomName,
        user_name:  displayName(user),
        user_id:    String(req.userId),
        exp:        callExpiry(meeting.scheduled_at),
      },
    });
    res.json({ token: result.token, roomUrl: meeting.daily_room_url, roomName });
    // Track join stats. A person counts once among those present, however often they rejoin.
    await db.query(`
      WITH me AS (
        UPDATE meeting_invitees SET in_call = TRUE
        WHERE meeting_id = $1 AND user_id = $2 AND in_call = FALSE
        RETURNING 1
      )
      UPDATE meetings
      SET join_count = join_count + 1,
          active_participants = active_participants + (SELECT COUNT(*) FROM me)
      WHERE id = $1`,
      [req.params.id, req.userId]
    );
  } catch (err) {
    console.error("POST /api/meetings/:id/token:", err.message, err.stack);
    res.status(500).json({ error: err.message || "Server error" });
  }
});

function shapeMeeting(row) {
  return {
    id:           Number(row.id),
    title:        row.title,
    createdBy:    Number(row.created_by),
    creatorName:  row.first_name && row.last_name ? `${row.first_name} ${row.last_name}` : null,
    scheduledAt:  Number(row.scheduled_at),
    roomName:     row.daily_room_name,
    roomUrl:      row.daily_room_url,
    invitees:     row.invitees || [],
    myStatus:     row.my_status || "invited",
  };
}

// ─── Reminder + cleanup job — runs every 60 seconds ─────────────────────────
setInterval(async () => {
  try {
    // Send 15-minute reminders
    const now = Date.now();
    const windowStart = now + 14 * 60 * 1000;
    const windowEnd   = now + 16 * 60 * 1000;
    const { rows: upcoming } = await db.query(`
      SELECT m.title, m.scheduled_at, mi.user_id, mi.meeting_id
      FROM meetings m
      JOIN meeting_invitees mi ON mi.meeting_id = m.id
      WHERE m.scheduled_at BETWEEN $1 AND $2
        AND mi.notified_reminder = FALSE
        AND mi.status != 'declined'
    `, [windowStart, windowEnd]);
    for (const row of upcoming) {
      sendPushToUser(row.user_id, {
        title: "Meeting Starting Soon",
        body:  `"${row.title}" starts in 15 minutes`,
        tag:   `meeting-reminder-${row.meeting_id}`,
        url:   `/?go=meet/${row.meeting_id}`,
        notifType: "meeting",
      });
      await db.query(
        "UPDATE meeting_invitees SET notified_reminder = TRUE WHERE meeting_id = $1 AND user_id = $2",
        [row.meeting_id, row.user_id]
      );
    }
    // Clean up expired meetings (their room has closed)
    const expiryCutoff = now - CALL_OPEN_MS;
    const { rows: expired } = await db.query(
      "SELECT id, daily_room_name FROM meetings WHERE scheduled_at < $1 AND join_count > 1",
      [expiryCutoff]
    );
    for (const m of expired) {
      dailyRequest("DELETE", `/rooms/${m.daily_room_name}`).catch(() => {});
      await db.query("DELETE FROM meetings WHERE id = $1", [m.id]);
    }
  } catch (err) {
    console.error("Reminder job error:", err.message);
  }
}, 60000);

// ═════════════════════════════════════════════════════════════════════════════
app.get("*", (req, res) => {
  const index = path.join(__dirname, "build", "index.html");
  if (fs.existsSync(index)) {
    res.sendFile(index);
  } else {
    res.status(404).send("App not built yet. Run npm run build.");
  }
});

// ── Start ──────────────────────────────────────────────────────────────────────
initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`✅ Server running on port ${PORT}`);
    });
    // Run cleanup on boot, then every 6 hours
    const cleanUp = () => purgeOrphanCloudinaryAssets().then(() => trimChats()).then(() => runStorageCleanup()).then(() => privateChats.upkeep());
    cleanUp();
    setInterval(() => {
      cleanUp();
    }, 6 * 60 * 60 * 1000);

    // Purge abandoned uploads every 15 minutes
    purgeStaleUploads();
    setInterval(purgeStaleUploads, 15 * 60 * 1000);
  })
  .catch(err => {
    console.error("❌ Failed to initialise database:", err);
    process.exit(1);
  });
