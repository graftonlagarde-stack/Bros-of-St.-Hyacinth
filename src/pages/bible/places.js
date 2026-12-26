import { store } from "../../lib/api";

// Where the listener left off in each book.
// Books whose tape announcements were cut out are shorter than they used to be, so a
// place saved on the old recording is moved back by whatever was cut before it.
// `cuts` lists each cut as [seconds into the old recording, seconds removed].
const key = (track) =>
  track.take ? `progress:${track.id}:take${track.take}` : track.cuts ? `progress:${track.id}:trimmed` : `progress:${track.id}`;

export const movedPlace = (cuts, t) =>
  t - cuts.reduce((sum, [at, gone]) => sum + (t > at ? Math.min(gone, t - at) : 0), 0);

export const getPlace = async (track) => {
  const saved = await store.get(key(track));
  if (saved != null || !track.cuts) return parseFloat(saved) || 0;
  const old = parseFloat(await store.get(`progress:${track.id}`)) || 0;
  return old > 0 ? movedPlace(track.cuts, old) : 0;
};

export const setPlace = (track, seconds) => store.set(key(track), String(seconds));
