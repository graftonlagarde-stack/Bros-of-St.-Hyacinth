// Each page is its own download. The one you open comes first and the rest follow
// quietly in the background, so switching pages never waits.
import { createElement, memo, useEffect, useReducer } from "react";
import { flushSync } from "react-dom";

const loaders = {
  AuthScreen: () => import("./auth/AuthScreen"),
  WorkoutPage: () => import("./workout/WorkoutPage"),
  TopChartsPage: () => import("./charts/TopChartsPage"),
  BoardPage: () => import("./chat/BoardPage"),
  MeetPage: () => import("./meet/MeetPage"),
  AudioPage: () => import("./bible/AudioPage"),
  RulePage: () => import("./rule/RulePage"),
  ProfilePage: () => import("./profile/ProfilePage"),
};

// After an update goes live, a tab left open may ask for a page file that no longer
// exists. Reload once to pick up the new version.
const RELOAD_KEY = "bsh-page-reload";
const loaded = {}, waiting = {};
const load = (name) => (waiting[name] ??= loaders[name]().then((m) => {
  sessionStorage.removeItem(RELOAD_KEY);
  loaded[name] = memo(m[name]);
}).catch((e) => { delete waiting[name]; throw e; }));

// A page whose code is already here appears in the same instant it is asked for.
// Otherwise it is drawn the moment its code lands: React's own waiting (Suspense)
// treats that as unimportant work, and on a busy computer it could take seconds.
const page = (name) => memo(function Page(props) {
  const [, redraw] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    if (loaded[name]) return;
    let gone = false;
    load(name).then(() => { if (!gone) flushSync(redraw); }).catch((e) => {
      if (gone) return;
      console.warn("Page load:", e);
      if (sessionStorage.getItem(RELOAD_KEY)) return;
      sessionStorage.setItem(RELOAD_KEY, "1");
      window.location.reload();
    });
    return () => { gone = true; };
  }, []);
  return loaded[name] ? createElement(loaded[name], props) : null;
});

export const AuthScreen = page("AuthScreen");
export const WorkoutPage = page("WorkoutPage");
export const TopChartsPage = page("TopChartsPage");
export const BoardPage = page("BoardPage");
export const MeetPage = page("MeetPage");
export const AudioPage = page("AudioPage");
export const RulePage = page("RulePage");
export const ProfilePage = page("ProfilePage");

export const warm = (name) => load(name).catch(() => {});
export const warmAll = () => Object.keys(loaders).filter((n) => n !== "AuthScreen").reduce((p, n) => p.then(() => warm(n)), Promise.resolve());

// Which page each background figure belongs to; the figure waits until its page has arrived
const PAGE_OF = { workout: "WorkoutPage", topcharts: "TopChartsPage", boards: "BoardPage", meet: "MeetPage", audio: "AudioPage", rule: "RulePage" };
export const pageArrived = (figure) => (PAGE_OF[figure] ? warm(PAGE_OF[figure]) : Promise.resolve());
