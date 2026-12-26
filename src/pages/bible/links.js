import { api } from "../../lib/api";

// Temporary addresses for the Bible recordings. The server hands them only to approved
// members. They are fetched once after sign-in, so pressing play never has to wait, and
// again well before they run out.
let links = {};
let goodUntil = 0;
let pending = null;

export const linkFor = (file) => (Date.now() < goodUntil ? links[file] : undefined);

export const loadLinks = () => {
  pending ??= api.get("/api/bible/links")
    .then(r => { links = r.links; goodUntil = Date.now() + r.seconds * 500; })
    .finally(() => { pending = null; });
  return pending;
};

export const refreshLinks = () => (Date.now() < goodUntil - 6 * 60 * 60 * 1000 ? Promise.resolve() : loadLinks());

export const clearLinks = () => { links = {}; goodUntil = 0; };
