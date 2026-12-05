// Pure game identifiers shared between the client and the Cloudflare Worker
// (server/worker.js) without pulling Three.js or DOM globals into the Worker.

export const CLASS_KEYS = ['assault', 'marksman', 'breacher']
export const MODE_KEYS = ['dm', 'team']
export const MAP_KEYS = ['blocks', 'bigstar', 'corner', 'lane', 'deep', 'torus', 'airlock', 'lattice']
