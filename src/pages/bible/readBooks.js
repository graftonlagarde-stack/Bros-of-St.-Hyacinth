import { CHAPTERS } from "./chapters";

// Read-along files: /read/<Book>.json holds the words of one book and when each is spoken
// (hundredths of a second: the first word's time, then the step to each next word).
// A book listed in chapters.js has one; only those show the "Read along" button.
const nameOf = (track) => track?.src?.replace(".mp3", "");
export const canRead = (track) => !!CHAPTERS[nameOf(track)];
// Where each chapter begins, in seconds
export const chaptersOf = (track) => (CHAPTERS[nameOf(track)] || []).map((at, i) => ({ c: i + 1, at }));

const got = new Map();
export const loadBook = (track) => {
  const name = nameOf(track);
  if (!got.has(name)) {
    got.set(name, fetch(`/read/${name}.json`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(b => { for (const it of b) for (let i = 1; i < it.w.length; i++) it.w[i] += it.w[i - 1]; return b; }) // stored as steps, which are shorter
      .catch(e => { got.delete(name); throw e; }));
  }
  return got.get(name);
};
