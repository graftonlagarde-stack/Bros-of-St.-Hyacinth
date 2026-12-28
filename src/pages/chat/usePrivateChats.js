import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePolling } from "../../lib/hooks";
import { privateApi, privateSource } from "./privateApi";
import { createDraft } from "./ChatInput";
import { useMessageList } from "./useMessageList";

// The member's private chats and the one that is open.
//   on: whether the Private page is the one being looked at. Nothing is asked for otherwise.
//   listSeen: whether the list itself is on screen (a phone hides it behind an open chat)
const SLIDE = 320; // ms, the time styles.css gives .pm-track

export function usePrivateChats({ on, isMobile, inView }) {
  const [chats, setChats] = useState(null);     // null until first loaded
  const [openId, setOpenId] = useState(null);
  const [sheet, setSheet] = useState(null);     // the page over the chat: "new" or "info"
  const [notice, setNotice] = useState("");
  const asked = useRef(0);
  const now = useRef(null);
  now.current = openId;

  // Only the latest question's answer counts, so an old list never undoes a newer one
  const refresh = useCallback(async () => {
    const no = ++asked.current;
    const list = await privateApi.chats();
    if (no !== asked.current) return;
    setChats(list);
    // Removed from the open chat, or it was deleted
    if (now.current && !list.some(c => c.id === now.current)) {
      setOpenId(null); setSheet(null); setNotice("You are no longer in that chat.");
    }
  }, []);
  const quietly = useCallback(() => { refresh().catch(() => {}); }, [refresh]);
  useEffect(() => { if (on) quietly(); }, [on, quietly]);
  usePolling(quietly, isMobile && openId ? 24000 : 8000, on);

  const source = useMemo(() => openId ? privateSource(openId) : null, [openId]);
  const list = useMessageList({ source, active: on && !!openId, inView });
  const { load } = list;
  useEffect(() => { if (on && openId) load(); }, [on, openId, load]);

  // Whatever has arrived in the open chat is read
  const newest = list.messages[0]?.id;
  useEffect(() => {
    if (on && openId && newest) privateApi.read(openId, newest)
      .then(r => { if (r.totalRemaining === 0) navigator.clearAppBadge?.().catch(() => {}); }).catch(() => {});
  }, [on, openId, newest]);

  // Each chat keeps what was being written in it
  const drafts = useRef(new Map());
  const draftOf = (id) => {
    if (!drafts.current.has(id)) drafts.current.set(id, createDraft());
    return drafts.current.get(id);
  };

  // On a phone, what is gone back from stays until it has slid out of sight
  const [closing, setClosing] = useState(false);
  const leaving = useRef(null); // { timer, done }
  const settle = useCallback(() => { // finishes at once whatever is still sliding out
    const l = leaving.current;
    if (!l) return;
    clearTimeout(l.timer); leaving.current = null; setClosing(false); l.done();
  }, []);
  useEffect(() => () => clearTimeout(leaving.current?.timer), []);
  const openSheet = useCallback((name) => { settle(); setSheet(name); }, [settle]);
  const slideThen = (done) => {
    if (!isMobile || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { done(); return; }
    if (leaving.current) return; // already on its way
    document.activeElement?.blur?.(); // the keyboard goes with it
    setClosing(true);
    leaving.current = { done, timer: setTimeout(settle, SLIDE) };
  };

  // Everyone who can be written to, at hand before "New Chat" is pressed
  const [people, setPeople] = useState(null);
  const loadPeople = useCallback(() => privateApi.people().then(setPeople), []);
  useEffect(() => { if (on) loadPeople().catch(() => {}); }, [on, loadPeople]);

  const show = useCallback((id) => { settle(); setOpenId(id); setSheet(null); setNotice(""); }, [settle]);
  const send = async (text) => {
    const id = openId;
    const sent = await privateApi.send(id, text);
    if (now.current === id) list.add(sent);
    quietly();
  };

  const shown = useMemo(() => chats?.map(c => c.id === openId && on ? { ...c, unread: 0 } : c) ?? null, [chats, openId, on]);
  return {
    chats: shown, open: shown?.find(c => c.id === openId) ?? null, openId, show, sheet, setSheet: openSheet, notice, setNotice, closing, people, loadPeople,
    list, refresh, draft: openId ? draftOf(openId) : null, send,
    // One step back: the sheet, then the chat. False when there was nothing to go back from.
    back: () => {
      if (sheet) { slideThen(() => setSheet(null)); return true; }
      if (openId) { slideThen(() => { setOpenId(null); quietly(); }); return true; }
      return false;
    },
  };
}
