import { useCallback, useRef, useState } from "react";
import { usePolling } from "../../lib/hooks";
import { CHAT_PAGE_SIZE } from "../../lib/api";

// Each check for new messages looks this far back past the newest one known, so a message
// saved in the same moment as another is never passed over. Repeats are dropped by id.
const OVERLAP_MS = 15000;

const newestFirst = (a, b) => b.ts - a.ts || b.id - a.id;

// Adds messages that are not in the list yet, in their right place (newest first)
const merge = (list, more, gone) => {
  const ids = new Set([...gone, ...list.map(m => m.id)]);
  const fresh = more.filter(m => !ids.has(m.id));
  return fresh.length > 0 ? [...fresh, ...list].sort(newestFirst) : list;
};

// The messages of one chat, newest first. Global, chapter and private chat each have one.
//   source: { page(before), since(ts), state(from, to) } - how to fetch them; null = no chat
//   active: whether to keep checking for new ones
//   inView: gives the messages on or near the screen, whose reactions are kept up to date
export function useMessageList({ source, active, inView }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const list = useRef([]);
  const loaded = useRef(false);
  const loadNo = useRef(0);        // a newer load makes the answers to older questions void
  const changes = useRef(0);       // counts the user's own changes, see below
  const olderBusy = useRef(false);
  const from = useRef(null);       // whose messages are in the list
  const gone = useRef(new Set());  // deleted ones: a late answer must not bring them back

  const update = useCallback((fn) => {
    const next = fn(list.current);
    if (next === list.current) return;
    list.current = next;
    setMessages(next);
  }, []);

  const load = useCallback(() => {
    if (!source) return;
    if (from.current !== source) { from.current = source; gone.current = new Set(); update(() => []); setHasMore(false); } // another chat
    const no = ++loadNo.current;
    loaded.current = false;
    olderBusy.current = false;
    setLoadingOlder(false);
    setLoading(true);
    source.page()
      .then(page => {
        if (no !== loadNo.current) return;
        loaded.current = true;
        update(() => [...page].sort(newestFirst));
        setHasMore(page.length >= CHAT_PAGE_SIZE);
      })
      .catch(err => console.warn("chat load failed:", err))
      .finally(() => { if (no === loadNo.current) setLoading(false); });
  }, [source, update]);

  const loadOlder = useCallback(() => {
    const oldest = list.current[list.current.length - 1];
    if (!source || !loaded.current || olderBusy.current || !oldest) return;
    const no = loadNo.current;
    olderBusy.current = true;
    setLoadingOlder(true);
    source.page(oldest.ts)
      .then(page => {
        if (no !== loadNo.current) return;
        setHasMore(page.length >= CHAT_PAGE_SIZE);
        update(l => merge(l, page, gone.current));
      })
      .catch(err => console.warn("older messages failed:", err))
      .finally(() => { if (no === loadNo.current) { olderBusy.current = false; setLoadingOlder(false); } });
  }, [source, update]);

  const check = () => {
    if (!source) return;
    if (!loaded.current) { if (!loading) load(); return; } // the first load failed: try again
    const no = loadNo.current;
    const newest = list.current[0]?.ts ?? 0;
    source.since(Math.max(1, newest - OVERLAP_MS))
      .then(more => { if (no === loadNo.current) update(l => merge(l, more, gone.current)); })
      .catch(() => {});

    // Others' reactions and deletions, for the messages being looked at
    const seen = inView();
    if (seen.length === 0) return;
    const asked = new Set(seen.map(m => m.id));
    const mine = changes.current;
    source.state(Math.min(...seen.map(m => m.ts)), Math.max(...seen.map(m => m.ts)))
      .then(now => {
        // An answer that set out before the user's own latest change would undo it
        if (no !== loadNo.current || mine !== changes.current) return;
        if (!Array.isArray(now?.ids) || !now.reactions) return;
        const alive = new Set(now.ids);
        update(l => {
          let changed = false;
          const next = [];
          for (const m of l) {
            if (!asked.has(m.id) || m.ts < now.from) { next.push(m); continue; }
            if (!alive.has(m.id)) { gone.current.add(m.id); changed = true; continue; }
            const reactions = now.reactions[m.id] || {};
            if (JSON.stringify(reactions) === JSON.stringify(m.reactions)) { next.push(m); continue; }
            changed = true;
            next.push({ ...m, reactions });
          }
          return changed ? next : l;
        });
      })
      .catch(() => {});
  };
  usePolling(check, 8000, active);

  // The user's own changes. Each does nothing to a list the message is not in.
  const add = useCallback((m) => { update(l => merge(l, [m], gone.current)); }, [update]);
  const touch = useCallback(() => { changes.current++; }, []);
  const setReactions = useCallback((id, reactions) => {
    changes.current++;
    update(l => l.some(m => m.id === id) ? l.map(m => m.id === id ? { ...m, reactions } : m) : l);
  }, [update]);
  const remove = useCallback((id) => {
    changes.current++;
    gone.current.add(id);
    update(l => l.some(m => m.id === id) ? l.filter(m => m.id !== id) : l);
  }, [update]);

  return { messages, loading, hasMore, loadingOlder, load, loadOlder, check, add, touch, setReactions, remove, find: (id) => list.current.find(m => m.id === id) };
}
