import { useEffect, useState } from "react";
import { usePolling } from "./hooks";
import { api } from "./api";

// ─── BACKEND DATA HOOKS ───────────────────────────────────────────────────────
//
// These hooks are the single integration points for the backend.
// When the backend is ready, replace the TODO block inside each hook
// with a real fetch call — the rest of the app needs no changes.
//
// COMMUNITY LIFT DATA
// Expected shape from GET /api/community/users:
// [
//   {
//     name: "BrotherName",           // display name / username
//     logs: {
//       "Bench Press": { 1: [{weight:225,ts:1700000000000}, ...],
//                        5: [...], 10: [...], 15: [...] },
//       "Squat":       { ... },
//       "Deadlift":    { ... },
//       // ...one key per exercise in EXERCISE_LIST
//     }
//   },
//   ...
// ]
export function useCommunityPrs(currentUsername) {
  const [communityPrs, setCommunityPrs] = useState([]); // [{ name, prs: { exercise: value } }]
  const [myPrs, setMyPrs]               = useState({}); // { exercise: value }
  const [loading, setLoading]           = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([api.getCommunityPrs(), api.getMyPrs()])
      .then(([community, mine]) => {
        if (cancelled) return;
        setCommunityPrs(community);
        const myMap = {};
        for (const p of mine) myMap[p.exercise] = p.value;
        setMyPrs(myMap);
      })
      .catch(err => console.warn("useCommunityPrs:", err))
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [currentUsername]);

  usePolling(() => {
    Promise.all([api.getCommunityPrs(), api.getMyPrs()])
      .then(([community, mine]) => {
        setCommunityPrs(community);
        const myMap = {};
        for (const p of mine) myMap[p.exercise] = p.value;
        setMyPrs(myMap);
      }).catch(() => {});
  }, 45000);

  return { communityPrs, myPrs, loading };
}
