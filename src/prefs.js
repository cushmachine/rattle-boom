// A remembered choice from a fixed table: the map, the class, and (next) the
// mode. Each one is the same three questions — what does the URL say, what
// did this browser pick last time, and keep this one — and maps.js answered
// them by hand before there was a second choice to ask them about.
//
// `aliases` maps a retired key onto the one that replaced it, so an old link
// or an old saved value still lands somewhere real.
//
// Only a deliberate pick saves (the lobby's picker on click). Reading the
// current choice never writes it, or a change of default would never reach
// anyone who had opened the game once.

export function choice(storageKey, table, fallback, aliases = {}) {
  const valid = k => {
    const key = Object.hasOwn(aliases, k) ? aliases[k] : k
    return typeof key === 'string' && Object.hasOwn(table, key) ? key : null
  }
  return {
    /** A key from anywhere (the server, a message): itself if real, else the fallback. */
    resolve: k => valid(k) ?? fallback,
    /** `?param=` if it names a real entry, else null: the URL only speaks when spoken. */
    fromLocation: param => valid(new URLSearchParams(location.search).get(param)),
    saved: () => { try { return valid(localStorage.getItem(storageKey)) ?? fallback } catch { return fallback } },
    save: k => { try { if (valid(k)) localStorage.setItem(storageKey, valid(k)) } catch {} },
  }
}
