// The easter egg: Shia LaBeouf's "Just do it", as a hologram in place of the page's figure.
// He comes for five quick presses on the figure (for that person alone), or for a chat message
// saying just that: everyone in the chat gets him the first time that message is on their
// screen, once per account. While he is here, each new such message cuts him off with another
// film. This file decides when and which; scene/shia.js draws him. No film is fetched before
// it is wanted.
import { api } from "./api";
import { needsCanvasForAlpha } from "./browser";

const FILMS = 6;
const LIVE_MS = 30000;               // messages younger than this are a run going on now
const RUN = 5;                       // the most films one catch-up plays
const CUT_MIN = 600, CUT_MAX = 1600; // how long a film gets before the next one cuts in
const REST_MS = 5 * 60000;           // sent away: how long he stays out of that chat

// Only the words themselves, however written: "JUST DO IT!!!", "just… do it 💪"
export const isEgg = (text) => !!text && text.length < 60 && /^\W*just\W+do\W+it\W*$/i.test(text);

let stage = null, inCall = false, onUp = null;
let film = null;          // one <video> for good, see bless()
let now = null;           // the item being shown: { film, ts, chat? }
let since = 0;            // when it began
let queue = [], timer = 0, busy = false, blocked = null;
let turn = 0;             // changes when everything in hand is called off
let known = null;         // { start, seen: { chat: ts }, ahead } from the server
const spots = new Map();  // "just do it" messages on the screen: key → { chat, id, ts }
const resting = new Map();

// ── Films ───────────────────────────────────────────────────────────────────
const fetched = new Map();
const address = (n) => `/shia/${n}.${needsCanvasForAlpha ? "mov" : "webm"}`;
// The next film of a run is fetched whole while the one before it still plays, so it can cut straight in
const whole = new Map();
const fetchFilm = (n) => {
  if (!fetched.has(n)) fetched.set(n, fetch(address(n))
    .then(r => { if (!r.ok) throw new Error(`film ${r.status}`); return r.blob(); })
    .then(b => { whole.set(n, URL.createObjectURL(b)); return whole.get(n); })
    .catch(e => { fetched.delete(n); throw e; }));
  return fetched.get(n);
};
const getFilm = () => {
  if (!film) {
    film = document.createElement("video");
    film.playsInline = true; film.preload = "auto";
    film.addEventListener("ended", () => { if (!queue.length && !busy) finish(); else next(); });
  }
  return film;
};

// Until so much of the film has come that, at the speed it is coming, the rest will be here
// in time (the browser's own "canplaythrough" is too hopeful on a slow line: he froze in
// mid-word). A phone may refuse to fetch ahead and sits idle: then it is played at once.
const enough = (v) => new Promise((done) => {
  const began = performance.now(); let idle = 0;
  const t = setInterval(() => {
    const waited = (performance.now() - began) / 1000, all = v.duration, have = v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0;
    idle = v.networkState === 1 ? idle + 1 : 0;
    if (v.error || idle > 4 || waited > 10 || (all && have > 0.4 && (all - have) * (waited / have) < all * 0.75)) { clearInterval(t); done(); }
  }, 60);
});

// Safari lets an element make sound by itself only once it has been touched by a press
const PRESSES = ["touchend", "click", "keydown"];
let blessed = !needsCanvasForAlpha;
const bless = () => {
  if (blessed || now || busy || navigator.userActivation?.isActive === false) return; // the end of a swipe is no press
  blessed = true; getFilm().load();
};

// ── Showing ─────────────────────────────────────────────────────────────────
function next() {
  if (busy || timer || !queue.length) return;
  const wait = now ? since + Math.min(CUT_MAX, Math.max(CUT_MIN, queue[0].ts - now.ts || 0)) - performance.now() : 0;
  if (wait > 0 && !film.ended) { fetchFilm(queue[0].film).catch(() => {}); timer = setTimeout(() => { timer = 0; next(); }, wait); return; }
  perform(queue.shift());
}

async function perform(item) {
  const mine = turn, v = getFilm();
  busy = true;
  try {
    if (!now) { stage?.shiaSoon(v); onUp?.(true); } // the ring lights up at once; the Bible falls silent first
    const ready = now ? await fetchFilm(item.film) : whole.get(item.film);
    if (mine !== turn) return;
    v.src = ready || address(item.film);
    if (!ready) { await enough(v); if (mine !== turn) return; }
    await v.play();
    if (mine !== turn) return;
    if (!stage?.shia(v, item.film, finish)) throw new Error("nowhere to stand");
    now = item; since = performance.now();
    if (item.chat) tellSeen(item.chat, item.upTo);
  } catch (e) {
    if (mine !== turn) return;
    if (e.name === "NotAllowedError") { waitForPress(item); return; }
    console.warn("egg:", e.message);
    finish();
    return;
  } finally { if (mine === turn) busy = false; }
  next();
}

// Everything over, however it ended
function finish() {
  const was = now || busy;
  turn++; clearTimeout(timer); timer = 0; queue = []; busy = false; now = null;
  if (film) { film.pause(); film.removeAttribute("src"); film.load(); }
  stage?.shiaGone();
  if (was) onUp?.(false);
}

// Browsers keep a page silent until it has been pressed (it may have opened from a
// notification). He waits for that press rather than come without his voice.
function waitForPress(item) {
  const last = queue.pop() || item;
  finish();
  blocked = last; blessed = !needsCanvasForAlpha;
  const go = () => {
    for (const t of PRESSES) document.removeEventListener(t, go, true);
    const it = blocked; blocked = null;
    if (it && !inCall && stage?.ready() && (!it.chat || onScreen(it.chat))) { queue = [it]; next(); }
    else if (it?.chat) taken.delete(it.chat);
  };
  for (const t of PRESSES) document.addEventListener(t, go, true);
}

function dismiss() {
  if (!now) return;
  if (now.chat) resting.set(now.chat, Date.now() + REST_MS);
  turn++; clearTimeout(timer); timer = 0; queue = []; busy = false;
  film.pause();
  stage?.shiaLeaves();
  const mine = turn;
  setTimeout(() => { if (mine === turn) finish(); }, 450);
}

// ── Chat messages ───────────────────────────────────────────────────────────
const taken = new Map(); // chat → the latest message dealt with here
const seenUpTo = (chat) => Math.max(known.start, known.seen[chat] ?? 0, taken.get(chat) ?? 0);
const onScreen = (chat) => [...spots.values()].some(s => s.chat === chat);
const tellSeen = (chat, ts) => { if (known) known.seen[chat] = Math.max(known.seen[chat] ?? 0, ts); api.post("/api/egg", { chat, ts }).catch(() => {}); };

let asked = 0;
async function learn() {
  const no = ++asked;
  try {
    const r = await api.get("/api/egg");
    if (no !== asked) return;
    known = { start: r.start, seen: r.seen, ahead: r.now - Date.now() };
    look();
  } catch { /* he can wait for the next time */ }
}

let looking = 0;
const look = () => { clearTimeout(looking); looking = setTimeout(decide, 80); }; // messages that come together count together
function decide() {
  if (!known || inCall || document.hidden || !stage?.ready() || blocked) return;
  const byChat = new Map();
  for (const s of spots.values()) if (s.ts > seenUpTo(s.chat)) byChat.set(s.chat, [...(byChat.get(s.chat) || []), s]);
  for (const [chat, list] of byChat) {
    list.sort((a, b) => a.ts - b.ts || a.id - b.id);
    const upTo = list[list.length - 1].ts;
    taken.set(chat, upTo);
    if ((resting.get(chat) ?? 0) > Date.now()) { tellSeen(chat, upTo); continue; }
    // A run going on now is played as it was sent; anything older is one visit, for the newest
    const live = list.filter(s => Date.now() + known.ahead - s.ts < LIVE_MS);
    const play = live.length > 1 ? live : list.slice(-1);
    queue = [...queue, ...play.map(s => ({ film: (s.id % FILMS) + 1, ts: s.ts, chat, upTo }))].slice(-RUN);
    next();
  }
}

// A "just do it" message is on the screen; call the returned function when it no longer is
export function eggOnScreen(chat, id, ts) {
  const key = `${chat} ${id}`;
  spots.set(key, { chat, id, ts });
  if (known) look(); else learn();
  return () => { spots.delete(key); };
}

// ── Wiring ──────────────────────────────────────────────────────────────────
export const setStage = (s) => { stage = s; if (s) setTimeout(look, 600); };
export function setEggCall(on) { inCall = on; if (on) { blocked = null; finish(); } else look(); }
export const setEggPlayer = (fn) => { onUp = fn; };
export function forgetEgg() { finish(); known = null; asked++; blocked = null; taken.clear(); resting.clear(); }

const PRESSABLE = "button,a,input,textarea,select,label,video,img,audio,[role=button],.msg-bubble,.sidebar,.player-bar,.modal-bg,.composer,.chat-mobile-input";
let presses = [];
if (typeof document !== "undefined") {
  for (const t of PRESSES) document.addEventListener(t, bless, true);
  document.addEventListener("click", (e) => {
    // (rows that open something show the pressing hand)
    if (!stage || e.target.closest?.(PRESSABLE) || getComputedStyle(e.target).cursor === "pointer" || !stage.onFigure(e.clientX, e.clientY)) return;
    if (now) return dismiss();
    presses = [...presses.filter(t => e.timeStamp - t < 1600), e.timeStamp];
    if (presses.length < 5 || inCall || busy || blocked) return;
    presses = [];
    queue = [{ film: 1 + Math.floor(Math.random() * FILMS), ts: 0 }];
    next();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") dismiss(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { if (now) finish(); }
    else if (spots.size) learn(); // it may have been seen on another device
  });
}
