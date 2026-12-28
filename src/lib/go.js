// Pressing a notification opens the part of the app it is about. The server names the place in
// the notification's address ("/?go=meet/12"); public/service-worker.js passes it on in three
// ways, because no single one works on every phone: a message to the open app, the address
// itself when the app has to be started, and a note left in storage that is looked at whenever
// the app comes to the front. The first to arrive counts; the rest are the same press again.
//   chat/global  chat/chapter  chat/private-<id>  meet  meet/<id>
//   profile/members  profile/requests  profile/proposals  profile/reports  profile/chapter
const PLACE = /^(chat\/(global|chapter|private-\d{1,9})|meet(\/\d{1,9})?|profile\/[a-z]{1,12})$/;
const FRESH_MS = 60000; // a note older than this was for another day
let waiting = null, tell = null, done = 0;

function offer(place, at) {
  if (!PLACE.test(place) || !(at > done)) return;
  done = at;
  if (tell) tell(place); else waiting = place; // not signed in yet: kept until then
}

async function readNote() {
  try {
    const box = await caches.open("bsh-go"), note = await box.match("/go");
    if (!note) return;
    const { place, at } = await note.json();
    await box.delete("/go");
    if (Date.now() - at < FRESH_MS) offer(place, at);
  } catch { /* no storage here: the other two ways remain */ }
}

// fn(place) is called for every press from now on, and at once for one that has been waiting
export function onGo(fn) {
  tell = fn;
  const place = waiting;
  waiting = null;
  if (place) fn(place);
  return () => { if (tell === fn) tell = null; };
}

if (typeof window !== "undefined") {
  const q = new URLSearchParams(window.location.search);
  if (q.has("go")) {
    offer(q.get("go"), Number(q.get("at")) || Date.now());
    window.history.replaceState(null, "", "/"); // so that reloading later does not go there again
  }
  navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.go) offer(e.data.go, e.data.at); });
  navigator.serviceWorker?.startMessages?.();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) readNote(); });
  window.addEventListener("focus", readNote);
  readNote();
}

// Brings the first of these to be on the page into view, and keeps it there while the rest of
// the page is still loading in around it, unless the page is touched
export function bringIntoView(selectors, ms = 3000) {
  const until = performance.now() + ms;
  let timer = 0, stopped = false;
  const stop = () => { stopped = true; clearTimeout(timer); for (const t of TOUCHES) window.removeEventListener(t, stop, true); };
  const look = () => {
    if (stopped) return;
    const el = selectors.map(s => document.querySelector(s)).find(Boolean);
    el?.scrollIntoView({ block: "start" });
    if (performance.now() < until) timer = setTimeout(look, 120); else stop();
  };
  for (const t of TOUCHES) window.addEventListener(t, stop, true);
  look();
  return stop;
}
const TOUCHES = ["touchstart", "wheel", "keydown", "mousedown"];
