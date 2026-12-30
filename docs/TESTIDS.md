# Test ids

Every control in the menus and the HUD is a real `<button type="button">`, `<input>` or `<a>` with a `data-testid`, found by `page.getByTestId(...)`. No two elements in the page share one. Choices (game, map, side, class, vote, gyro, scores, ADS, the weapon held) are `aria-pressed`, always in step with what is lit, whoever changed them. A guest, who may not change the game or the map, has those buttons `disabled`.

The room's own rows (code, invite, game, map, pilots, AI pilots) are the same elements on the setup screen and in the pause menu, so they have the same ids in both. `tools/a11y-check.mjs` checks this table against the page. `<key>` is a map key (`blocks bigstar corner lane deep torus airlock lattice`), a class key (`assault marksman breacher`), a game (`dm team`) or a setting's key; `<id>` is a pilot's id in the room.

| testid | what | where |
|---|---|---|
| `callsign-input` | callsign field | landing |
| `create-room` | CREATE ROOM | landing |
| `room-code-input` | room code field | landing |
| `join-room` | JOIN | landing |
| `controls-open`, `about-open` | the two dialogs | landing, setup |
| `feedback-open` | feedback (live host only) | landing, setup |
| `touch-settings-open` | touch settings (touch only) | landing, setup |
| `callsign-first-input`, `callsign-first-join` | callsign and JOIN ROOM | first time through an invite link |
| `room-code`, `room-count` | the room's code, and its game and head count (text) | setup, pause |
| `invite-link` | the invite link (read-only field) | setup, pause |
| `copy-invite` | COPY INVITE | setup, pause |
| `mode-<key>` | game: `mode-dm`, `mode-team` | setup, pause |
| `map-<key>` | map: `map-blocks`, `map-bigstar`, `map-corner`, `map-lane`, `map-deep`, `map-torus`, `map-airlock`, `map-lattice` | setup, pause |
| `pilots` | the pilot list (text) | setup, pause |
| `pilot-<id>` | a pilot; a button that moves them to the other side where you may (team room: yourself, and the host's AI pilots), `data-team` says which side | setup, pause |
| `ai-pilots-dec`, `ai-pilots-inc` | fewer and more AI pilots (host) | setup, pause |
| `ai-pilots-count` | how many (text) | setup, pause |
| `start-match` | START, ENTER THE FIGHT, BACK TO THE FIGHT, or WAITING FOR THE HOST (disabled) | setup |
| `leave-room` | leave room | setup |
| `loadout-side-cyan`, `loadout-side-amber` | side | loadout (team room) |
| `loadout-<key>` | class: `loadout-assault`, `loadout-marksman`, `loadout-breacher` (keys 1, 2, 3) | loadout |
| `loadout-back` | back | loadout |
| `pause-resume` | RESUME | pause |
| `pause-switch-now`, `pause-next-round`, `pause-end-round` | the host's round buttons | pause |
| `pause-room-code-input`, `pause-join-room` | switch to another room | pause |
| `pause-new-room` | CREATE NEW ROOM | pause |
| `pause-leave-room` | LEAVE ROOM | pause |
| `pause-controls-open`, `pause-about-open`, `pause-feedback-open`, `pause-touch-settings-open` | the same four links | pause |
| `vote-map-<key>` | a map card in the vote, `data-votes` is its count | end of round |
| `vote-skip` | START NOW (host) | end of round |
| `vote-menu` | MENU | end of round |
| `dropin-play` | the whole-screen prompt that takes the pointer back | start of a round, after ESC |
| `controls-close`, `about-close` | CLOSE | the dialogs |
| `about-link-soldier-model`, `about-link-jungle-jim`, `about-link-cc-by-pilot`, `about-link-ar-181`, `about-link-rl0n-25`, `about-link-absolute-357`, `about-link-frostoise`, `about-link-shotgun-model`, `about-link-lesikstory`, `about-link-cc-by-guns`, `about-link-freesound`, `about-link-kenney`, `about-link-tektur`, `about-link-chakra-petch`, `about-link-three-js`, `about-link-clish`, `about-link-turnstile-privacy` | credits | about |
| `weapon-slot-1`, `weapon-slot-2` | the guns; pressed is the one held. Taps on touch, a readout with a mouse | HUD |
| `down-class-<key>` | class for the next life. Taps on touch, C with a keyboard | the death screen |
| `touch-fire`, `touch-jump`, `touch-swap` | the buttons on the right | touch HUD |
| `touch-ads` | zoom, pressed while on | touch HUD |
| `touch-roll-left`, `touch-roll-right` | roll (if switched on in settings) | touch HUD |
| `touch-gyro`, `touch-scores` | pressed while on | touch HUD |
| `touch-settings`, `touch-tune`, `touch-menu` | the bar's TOUCH, TUNE (`?tune`) and MENU | touch HUD |
| `touch-move-zone`, `touch-look-zone` | the stick and look areas: not buttons, `aria-hidden` | touch HUD |
| `touch-rotate-dismiss` | closes the rotate notice | touch, portrait |
| `touch-settings-<key>` | a setting: `touch-sens`, `touch-accel`, `ads-touch-mult`, `gyro-sens`, `stick-deadzone`, `button-scale` (sliders), `gyro-invert`, `roll-buttons` (checkboxes); with `touch-settings-reset` and `touch-settings-done` | touch settings |
| `touch-tune-close` | × | the tuning panel, touch |
| `tune-<key>` | a slider | the tuning panel (`?tune`, local) |
