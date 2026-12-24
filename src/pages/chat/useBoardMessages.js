import { useCallback, useRef, useState } from "react";
import { usePolling } from "../../lib/hooks";
import { CHAT_PAGE_SIZE, api } from "../../lib/api";

export function useBoardMessages() {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading]   = useState(false);
  const [hasMore, setHasMore]   = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const latestTs = useRef(0);
  const loadingOlderRef = useRef(false);
  const messagesRef = useRef([]);
  messagesRef.current = messages;

  const fetchMessages = () => {
    setLoading(true);
    api.getMessages()
      .then(data => {
        setMessages(data);
        setHasMore(data.length >= CHAT_PAGE_SIZE);
        if (data.length > 0) latestTs.current = Math.max(...data.map(m => m.ts));
      })
      .catch(err => console.warn("useBoardMessages:", err))
      .finally(() => setLoading(false));
  };

  // Loads the next page of older messages (messages state is oldest-first)
  const loadOlder = useCallback(() => {
    if (loadingOlderRef.current) return;
    const oldest = messagesRef.current.length > 0 ? messagesRef.current[0].ts : 0;
    if (!oldest) return;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    api.getMessages(null, oldest)
      .then(older => {
        setHasMore(older.length >= CHAT_PAGE_SIZE);
        if (older.length === 0) return;
        setMessages(prev => {
          const ids = new Set(prev.map(m => m.id));
          const fresh = older.filter(m => !ids.has(m.id));
          return fresh.length > 0 ? [...fresh, ...prev] : prev;
        });
      })
      .catch(err => console.warn("loadOlder failed:", err))
      .finally(() => { loadingOlderRef.current = false; setLoadingOlder(false); });
  }, []);


  // Poll for new messages every 8 seconds using the since param
  usePolling(() => {
    if (latestTs.current === 0) return; // haven't loaded yet
    api.getMessages(latestTs.current)
      .then(newMsgs => {
        if (newMsgs.length === 0) return;
        setMessages(prev => {
          const ids = new Set(prev.map(m => m.id));
          const fresh = newMsgs.filter(m => !ids.has(m.id));
          if (fresh.length === 0) return prev;
          const updated = [...prev, ...fresh];
          latestTs.current = Math.max(...updated.map(m => m.ts));
          return updated;
        });
      })
      .catch(() => {});
  }, 8000);

  // Posts a new message to the backend; appends to state and updates latestTs
  const saveMessage = async (msg) => {
    try {
      const saved = await api.postMessage({
        text:       msg.text,
        media:      msg.media,
        mediaExtra: msg.mediaExtra ?? [],
      });
      setMessages(prev => [...prev, saved]);
      latestTs.current = Math.max(latestTs.current, saved.ts);
    } catch (err) {
      console.warn("saveMessage failed:", err);
    }
  };

  // Toggles a reaction; updates state from server response
  const saveReaction = async (messageId, emoji) => {
    try {
      const { reactions } = await api.postReaction({ messageId, emoji });
      setMessages(prev => prev.map(m =>
        m.id === messageId ? { ...m, reactions } : m
      ));
    } catch (err) {
      console.warn("saveReaction failed:", err);
    }
  };

  const deleteMessage = async (id) => {
    try {
      await api.deleteMessage(id);
      setMessages(prev => prev.filter(m => m.id !== id));
    } catch (err) {
      console.warn("deleteMessage failed:", err);
    }
  };

  return { messages, loading, fetchMessages, saveMessage, saveReaction, deleteMessage, hasMore, loadingOlder, loadOlder };
}
