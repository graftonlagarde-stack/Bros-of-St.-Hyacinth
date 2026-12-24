// Each page is its own download. The one you open comes first and the rest follow
// quietly in the background, so switching pages never waits.
import { createElement, memo } from "react";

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
const loaded = {}, waiting = {}, failed = {};
const load = (name) => (waiting[name] ??= loaders[name]().then((m) => {
  sessionStorage.removeItem(RELOAD_KEY);
  loaded[name] = memo(m[name]);
}));

// A page whose code is already here appears in the same instant it is asked for;
// otherwise React waits for the download (the Suspense in App.jsx).
const page = (name) => memo(function Page(props) {
  if (loaded[name]) return createElement(loaded[name], props);
  if (failed[name]) { const e = failed[name]; delete failed[name]; throw e; }
  throw load(name).catch((e) => {
    if (sessionStorage.getItem(RELOAD_KEY)) { delete waiting[name]; failed[name] = e; return; }
    sessionStorage.setItem(RELOAD_KEY, "1");
    window.location.reload();
    return new Promise(() => {});
  });
});

export const AuthScreen = page("AuthScreen");
export const WorkoutPage = page("WorkoutPage");
export const TopChartsPage = page("TopChartsPage");
export const BoardPage = page("BoardPage");
export const MeetPage = page("MeetPage");
export const AudioPage = page("AudioPage");
export const RulePage = page("RulePage");
export const ProfilePage = page("ProfilePage");

export const warm = (name) => load(name).catch(() => { delete waiting[name]; });
export const warmAll = () => Object.keys(loaders).filter((n) => n !== "AuthScreen").reduce((p, n) => p.then(() => warm(n)), Promise.resolve());
