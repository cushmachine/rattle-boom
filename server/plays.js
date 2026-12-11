// Play stats: one data point when a player joins a room and one when they leave.
// No IP, no name. Column layout (SQL queries depend on it, so do not reorder):
//   index1  = room code
//   blob1   = play ('join' | 'leave')
//   blob2   = map
//   blob3   = mode
//   blob4   = class
//   blob5   = country (2 letters, 'XX' when unknown)
//   double1 = humans in the room after the event (join counts the joiner, leave excludes the leaver)
//   double2 = bots in the room after the event
//   double3 = seconds since joined (0 on join)
//   double4 = 1 if the player ever sent `in`, else 0 (always 0 on join)

export function playRow(ev) {
  return {
    indexes: [ev.room],
    blobs: [ev.play, ev.map, ev.mode, ev.cls, ev.country],
    doubles: [ev.humans, ev.bots, ev.seconds, ev.played],
  }
}

// Logs one line everywhere, and writes a data point where the PLAYS binding
// exists. Never throws and never awaits, so it cannot slow a join.
export function record(env, ev) {
  try {
    console.log(JSON.stringify({
      play: ev.play, room: ev.room, map: ev.map, mode: ev.mode, cls: ev.cls, country: ev.country,
      humans: ev.humans, bots: ev.bots, seconds: ev.seconds, played: ev.played,
    }))
    env?.PLAYS?.writeDataPoint(playRow(ev))
  } catch {}
}
