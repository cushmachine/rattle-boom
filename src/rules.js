import { CFG } from './config.js'

// Rulesets (2026-10-08). A ruleset is a set of CFG overrides that changes how
// a fight plays, independent of the arena: a room carries one the same way it
// carries its map and seed, so everyone in it plays by the same rules.
//
// ARENA is the game as it was: fast jumps, long fights, everyone labelled.
// TACTICAL came out of measuring the game against other shooters: the
// distances were normal on the smaller maps, but a jumping body crossed the
// view at ~47 deg/s (3-4x any running player elsewhere), the AR took 1.5 s to
// kill, and glowing tags announced everyone at any range — so nothing rewarded
// seeing first or staying hidden. Slower bodies, a quick kill, and you only
// show up on someone's screen for a moment after you fire.

export const RULES = {
  arena: { label: 'ARENA', set: {} },
  tactical: {
    label: 'TACTICAL',
    set: {
      jumpSpeed: 18,        // 28: a jumper crosses the view at ~30 deg/s, not ~47
      crawlSpeed: 4,        // 6: run (x runSpeed) is 6 m/s, a CS sprint
      arPlayerDamage: 20,   // 7: five rounds to kill, not fifteen
      tagReveal: 2,         // s a body's tag and glow show after it fires; 0 = always
    },
  },
}
export const DEFAULT_RULES = 'arena'

const KEY = 'rattleboom.rules'
const valid = r => Object.hasOwn(RULES, r)
// The values every ruleset may touch, as config.js shipped them, so switching
// back to ARENA restores them rather than inheriting the last ruleset's.
const BASE = {}
for (const r of Object.values(RULES)) for (const k of Object.keys(r.set)) BASE[k] ??= CFG[k]

/** Write a ruleset into CFG, before anything reads it. Returns its key. */
export function applyRules(name) {
  const key = valid(name) ? name : DEFAULT_RULES
  Object.assign(CFG, BASE, RULES[key].set)
  return key
}

export function rulesFromLocation() {
  const r = new URLSearchParams(location.search).get('rules')
  return valid(r) ? r : null
}

export function savedRules() {
  try { const r = localStorage.getItem(KEY); return valid(r) ? r : DEFAULT_RULES } catch { return DEFAULT_RULES }
}

export function saveRules(r) {
  try { if (valid(r)) localStorage.setItem(KEY, r) } catch {}
}

/** Should a body that last fired at `lastShot` (ms) be labelled at `now`? */
export function revealed(lastShot, now) {
  return !(CFG.tagReveal > 0) || now - (lastShot ?? -1e9) < CFG.tagReveal * 1000
}
