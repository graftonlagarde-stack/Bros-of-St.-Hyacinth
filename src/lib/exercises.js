// ─── EXERCISE DEFINITIONS ─────────────────────────────────────────────────────
export const EXERCISES = [
  // Chest
  { name:"Bench Press",       group:"Chest",     type:"weighted"   },
  { name:"Incline Bench Press",group:"Chest",    type:"weighted"   },
  { name:"Dumbbell Press",    group:"Chest",     type:"weighted"   },
  { name:"Push-up",           group:"Chest",     type:"bodyweight" },
  // Back
  { name:"Pull-up",           group:"Back",      type:"bodyweight" },
  { name:"Weighted Pull-up",  group:"Back",      type:"weighted"   },
  { name:"Lat Pulldown",      group:"Back",      type:"weighted"   },
  { name:"Cable Row",         group:"Back",      type:"weighted"   },
  // Shoulders
  { name:"Overhead Press",    group:"Shoulders", type:"weighted"   },
  { name:"Lateral Raise",     group:"Shoulders", type:"weighted"   },
  // Arms
  { name:"Curl",              group:"Arms",      type:"weighted"   },
  { name:"Dips",              group:"Arms",      type:"bodyweight" },
  { name:"Weighted Dips",     group:"Arms",      type:"weighted"   },
  { name:"Chin-up",           group:"Arms",      type:"bodyweight" },
  { name:"Chin-up",           group:"Back",      type:"bodyweight" },
  // Legs
  { name:"Squat",             group:"Legs",      type:"weighted"   },
  { name:"Deadlift",          group:"Legs",      type:"weighted"   },
  { name:"Hex-Bar Deadlift",  group:"Legs",      type:"weighted"   },
  { name:"Leg Press",         group:"Legs",      type:"weighted"   },
  { name:"Leg Curl",          group:"Legs",      type:"weighted"   },
  { name:"Leg Extension",     group:"Legs",      type:"weighted"   },
  { name:"Bulgarian Split Squat", group:"Legs",  type:"weighted"   },
  // Core
  { name:"Plank",             group:"Core",      type:"duration"   },
  { name:"Reverse Hyper-extension",  group:"Core", type:"bodyweight" },
  { name:"Back Extension",           group:"Core", type:"bodyweight" },
  { name:"Weighted Back Extension",  group:"Core", type:"weighted"   },
];
export const EXERCISE_GROUPS = ["Chest","Back","Shoulders","Arms","Legs","Core"];
export const EXERCISE_MAP    = Object.fromEntries(EXERCISES.map(e => [e.name, e]));
export const EXERCISE_LIST   = EXERCISES.map(e => e.name); // backward compat

// ── Body-weight-adjusted exercises ────────────────────────────────────────────
// For these weighted exercises part of the lifter's own body weight is moved along
// with the added weight, so 1RM estimates must include it. The value is the
// fraction of body weight that counts as load (approximate): pull-ups and dips
// move essentially all of it. A back extension moves only the head/arms/trunk above
// the hips (~60-68% of body mass), but that mass sits closer to the hip than a plate
// held at the chest, so in plate-equivalent terms (torque about the hip) it counts
// as ~0.45. Keep in sync with BW_FRACTIONS in server.js.
export const BW_FRACTIONS = {
  "Weighted Pull-up":        1.0,
  "Weighted Dips":           1.0,
  "Weighted Back Extension": 0.45,
};
// Set by Top Charts' "add body weight" button; the Workout page scrolls to the body weight panel on load
export const bodyWeightScroll = { pending: false }; // set by Top Charts, read once by Workout
export const isBwExercise = (name) => Object.prototype.hasOwnProperty.call(BW_FRACTIONS, name);

// Estimated 1RM expressed as added weight (same formula as the server's computePrValue).
// Epley is run on the total load, then the body weight share is subtracted back out.
export function estAddedWeight1RM(exercise, weight, reps, bodyWeight) {
  const r = reps || 1;
  const bwLoad = BW_FRACTIONS[exercise] * bodyWeight;
  const total  = bwLoad + (Number(weight) || 0);
  const est    = r === 1 ? total : total * (1 + r / 30);
  return Math.round(est - bwLoad);
}

// Body weight that applies at timestamp `ts`: the most recent weigh-in on or before
// it; sets that predate the first weigh-in use the first weigh-in.
// `entries` is [{ weight, loggedAt }] sorted oldest first.
export function bodyWeightAt(entries, ts) {
  if (!entries || entries.length === 0) return null;
  let bw = entries[0].weight;
  for (const e of entries) {
    if (e.loggedAt <= ts) bw = e.weight; else break;
  }
  return bw;
}
