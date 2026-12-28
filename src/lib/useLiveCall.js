import { useEffect, useRef, useState } from "react";
import { api } from "./api";

// How many brothers are on a call this person is invited to. Asked once a minute while the
// page is being looked at, when it comes back into view, and around joining or leaving a call
// (once more a little later, because the call service is up to 15 seconds behind).
export function useLiveCall(allowed, inCall) {
  const [count, setCount] = useState(0), was = useRef(inCall);
  useEffect(() => {
    if (!allowed) { setCount(0); return; }
    let gone = false, last = 0;
    const ask = () => {
      if (document.hidden) return;
      last = Date.now();
      api.getLiveCall().then(r => { if (!gone) setCount(r.count || 0); }).catch(() => {});
    };
    const seen = () => { if (Date.now() - last > 10000) ask(); };
    const later = was.current !== inCall ? [setTimeout(ask, 4000), setTimeout(ask, 28000)] : [];
    was.current = inCall;
    ask();
    const every = setInterval(ask, 60000);
    document.addEventListener("visibilitychange", seen);
    return () => { gone = true; clearInterval(every); later.forEach(clearTimeout); document.removeEventListener("visibilitychange", seen); };
  }, [allowed, inCall]);
  return count;
}
