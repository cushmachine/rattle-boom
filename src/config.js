// Every number here is meant to be argued with. Press T in game to slide them live.
export const CFG = {
  // --- movement ---
  jumpSpeed: 14,          // m/s along the aim line. Flight time = gap / this.
                          // Was 34; 25, then 28, then 18 with the Tactical rules
                          // that became the game on 2026-10-08 (see README, Rules).
                          // 14 on 2026-11-24 (slow-pace): a far mover crosses
                          // fewer pixels a frame in a scope at browser frame rates
  lungeBoost: 1.25,       // Breacher's launch multiplier on jumpSpeed (LUNGE); thrust scales by its square
  crawlSpeed: 3,          // m/s across a surface. Was 4; 3 with jumpSpeed's 14
  playerRadius: 0.9,      // how far the body's centre floats off a surface

  // --- looking ---
  mouseSens: 0.0022,
  rollSpeed: 2.4,         // rad/s for Q/E while flying
  flightTurnGain: 1.0,    // multiplier on mouse rotation while flying

  // --- settling ---
  surfaceSmooth: 2.5,       // THE edge-jolt dial. A face normal changes in one
                          // step at an edge; this is how fast the body rolls
                          // onto the new one, and what stops the camera snapping.
  landSettle: 0.3,        // s. A landing's roll onto the face, on a clock
                          // instead of surfaceSmooth (player.js _settleLanding).
                          // Kept apart because a landing starts ~90 deg off,
                          // and the edge dial took 1.6 s to finish one. 0 = cut.
  seamFillet: 0.9,        // m. The arc a crawl takes round a room's concave
                          // seam (World._seatInRoom). Rims and stars roll on a
                          // playerRadius arc; this matches it, so all three
                          // edges turn the body over the same ~1.4 m.
  poseSmooth: 11,         // stance blending
  stance: 0.35,           // how low you ride while attached. 0 upright, 1 flat
                          // on your belly. Full prone puts your own boot soles
                          // in the middle of the screen.
  turnRate: 4.5,          // rad/s the body turns itself while auto-crawling

  // --- the flight tuck ---
  // Degrees, at full tuck. This is the shield posture: knees up, soles toward
  // wherever you are pointed, because leg armor is the only health pool. The
  // rig has no fall clip to play, so these are laid on the bones by hand —
  // see _tuck in player.js.
  tuckHip: 128,           // thigh up in front of you. The whole read.
  tuckKnee: 35,           // shin folded back under the thigh
  tuckCurl: 42,           // spine rolled forward over the knees, split up the chain
  tuckSplay: 20,          // knees opened out sideways, applied before the lift so
                          // they clear the torso — from directly behind, a leg
                          // tucked straight up is a leg you cannot see. Was 34,
                          // which read as a frog: soles 1.24 m apart on a 1.7 m
                          // figure. The splay also STEALS from the tuck, because
                          // it turns the thigh sideways before the hip flexes, so
                          // narrowing it bought 54% more knee-ahead (0.115 m to
                          // 0.177) and more lift with it. Below about 14 the legs
                          // vanish behind the back from the chase camera, which is
                          // the whole reason there is a splay at all
  tuckAnkle: 45,          // toes pulled up, so the SOLES face the threat and not
                          // the shins. This is the part that is literally armor

  // --- shouldering the rifle ---
  // Degrees, at full weight. The Idle clip is a LOW-READY rifle stance: the
  // barrel sits 85 degrees off the aim, pointing nearly at the ground. These
  // lift the arms into a shouldered shape; what finally puts the barrel on the
  // aim is measured off the bones, not dialled here. See _shoulder in player.js.
  aimElbow: 88,           // firing forearm brought up level. The barrel runs down
                          // the forearm on this rig, so this is most of the shot
  aimFlare: 40,           // firing elbow opened out to the side — from directly
                          // behind, it is the only part of this you can see
  aimShoulder: 14,        // firing arm carried forward, grip up onto the chest
  aimBrace: 85,           // support elbow folded onto the foregrip
  aimSupport: 26,         // support arm reaching forward. Small on purpose: the
                          // elbow belongs UNDER the rifle, and every degree here
                          // lifts it, so too much and he is shielding his face
  aimCross: 28,           // support arm drawn across to the centre line — the gun
                          // is in the right hand, so the left has to come to it
  aimReach: 70,           // and yawed across after that, which is what actually
                          // lands the support hand under the barrel
  aimHead: 0,             // chin down behind the sights (_look's headWeld does it now). Small: the chest turn
                          // below carries the head most of the way on its own,
                          // and stacked on top of it he buries his own face
  // --- the rifleman's stance ---
  // Standing still on a surface, laid over the Idle clip's straight legs
  // (_stance in pose.js). 2026-12-08: "locked knees, no forward lean".
  stanceKnee: 25,         // deg each knee bends, on average. The hips drop to
                          // whatever height gives it with both soles on the floor
  stanceStep: 0.2,        // m the support (left) foot stands ahead of the other
  stanceLean: 16,         // deg the body hinges forward at the hips. _brace sets
                          // the chest's own line on the gun after, so this moves
                          // the chest out over the front foot without rounding
                          // the back or dropping the head
  stanceBack: 0.03,       // m the hips sit back to keep the weight between the feet
  stanceGather: 15,       // deg more knee through the gather before a jump
  stanceTime: 0.2,        // s the stance takes to come and go as you stop and start
  standTall: 6,           // deg the spine is drawn back up out of the Idle clip's
                          // forward lean before the gun goes on the aim. The
                          // barrel is re-measured after, so it costs the aim nothing
  headLook: 1,            // 0..1: how much of the head's pitch is taken off the
                          // aim (_gaze in player.js) rather than left where the
                          // chest turn dropped it. 1 = eyes down the line of fire
  headWeld: 6,            // deg of chin-down on top of looking down the aim: the
                          // cheek on the stock. Was aimHead's job, stacked on a
                          // head that was already looking at the floor
  aimTurn: 90,            // deg a shouldered barrel may point off the way the
                          // body faces. The body turns to face the aim and the
                          // look stops at 88, so in play the gun lands on it
  aimRise: 16,            // 1/s while the trigger is down. Fast — this is a snap
  aimFall: 3.2,           // 1/s settling back. Slow, and the asymmetry is the feel
  supportReach: 25,       // deg the support shoulder rolls forward before the left
                          // hand reaches for the foregrip. See _support.
  pistolReach: 0.3,       // m the pistol hand is pushed out along the aim from the
                          // cheek, into a two-handed stance at arm's length. The
                          // arm stops at full reach whatever this says. See _pistol.
  braceBlade: 32,         // deg the chest is turned off a gun held in the shoulder,
                          // firing shoulder back. More brings the left hand nearer
                          // the pump; 0 is square to it. See _brace.
  braceCant: 10,          // deg the head is canted over onto that gun's stock
  aimHold: 0.45,          // s the rifle stays up after the last shot, so a burst
                          // can't pump the shoulder between rounds

  // --- launching ---
  crouchTime: 0.16,       // gather before every jump. Weight, at the cost of latency.
  approachSpeed: 1.7,     // crawl multiplier while walking itself to an edge
  approachTimeout: 5,     // give up rather than crawl at an unreachable target.
                          // A star's: a wall's runs while it makes progress
                          // (player.js _approach)

  // --- camera ---
  camDist: 6.0,
  camHeight: 1.5,
  camShoulder: 0,         // push the body off-centre. Your own suit blocks a
                          // lot of sky when threats can come from any angle —
                          // this is the cheapest lever on that. 0 = centred.
  camLookGive: 1.6,       // radians. Aim up out of a surface and the boom has
                          // to swing up out of it too; the view keeps only the
                          // part of that swing PAST this. 1.6 is past the most
                          // the boom ever swings, so the view always looks
                          // exactly down the aim. It was 0.14 (8 deg) while the
                          // crosshair floated: with it pinned to the centre the
                          // view's tilt became a ceiling — the crosshair stalled
                          // at 23-28 deg above your rock however high you aimed
                          // (measured 2026-10-07). The price is the body dropping
                          // low in frame, or out of it, when you look steeply up.
                          // See src/camera.js.
  camPosSmooth: 12,       // higher = tighter follow
  camRotSmooth: 7,        // how fast the horizon rolls once the body has
  fov: 72,
  fovFlightBoost: 16,     // extra degrees at full speed, sells the speed

  // --- shooting ---
  fireInterval: 0.1,      // seconds between AR rounds, held down
  beamLife: 0.09,         // how long a bolt hangs in the air
  range: 2000,

  // --- optional rigged model (assets/player.glb) ---
  modelScale: 0.91,       // the staged rig measures 1.87 units; this puts it at 1.7
  modelYaw: 0,            // this rig already faces -Z. One that faces +Z wants Math.PI —
                          // check the toes, not the silhouette: from behind, a back
                          // and a chest read the same at chase-cam distance
  modelLift: -0.9,        // the rig's origin sits between its feet and the body centre
                          // floats playerRadius off the face, so this cancels it
  modelFade: 0.18,        // crossfade between clips, seconds

  // --- world ---
  starCount: 26,
  fieldRadius: 95,
  roomHalf: 132,          // m, half the side of a cube room
  rockMin: 5,             // m, smallest star's half-side (every star is a cube)
  rockMax: 18,            // m, largest
  rockGap: 11,            // m of clear space kept between two stars
  rockTilt: false,        // turn each cube to a random orientation (false: lined
                          // up with the walls, as Blocks has them)
  // The room's shape: 'cube' (±roomHalf) or 'corner', a junction cube of
  // ±junctionHalf with three square arms of half-width armHalf and armLen long
  // running out along +X, +Y and +Z (world.js roomCells).
  room: 'cube',
  junctionHalf: 0,
  armHalf: 0,
  armLen: 0,
  // Big stars (Big Star): one of half-side bigCentre at the origin, between
  // the gates, then bigCountMin..Max more of bigMin..bigMax. 0 is none.
  bigCentre: 0,
  bigMin: 0,
  bigMax: 0,
  bigCountMin: 0,
  bigCountMax: 0,
  // Sniper stones (2026-11-22, the LANE map): hand-placed slabs whose floor
  // tilts up to a wall with gaps in it. A list of specs (World.addStone); none
  // on any map yet but a dev one (?stone, world.js devStones).
  stones: [],
  // Hand-placed cubes, [x, y, z, halfSide] each, placed before (and with no
  // field after, on LANE) the seeded ones.
  cubes: [],
  // LANE's room (room: 'lane'): a box laneHalfW across and laneHalfL long
  // with gates on its end walls, and a rib round the four long walls at each
  // z in laneRibs, laneRibDepth proud and 2 m thick (world.js roomCells).
  laneHalfW: 0,
  laneHalfL: 0,
  laneRibs: [],
  laneRibDepth: 3,
  // DEEP's open space (room: 'deep'): no walls at all. The rocks fill an egg
  // of semi-axes deepField [x, y, z], denser in the core, with a home rock of
  // half-side deepHome at each end before its gate; past the egg grown by
  // deepMargin you are lost (World.inside, main.js lose). A loss inside
  // lostCredit s of being hit is a kill for whoever hit you.
  deepField: [0, 0, 0],
  deepMargin: 0,
  deepHome: 0,
  lostCredit: 5,
  // TORUS's wheel (room: 'torus'): a ring of square tube round the y axis,
  // wheelPanels flat panels round, its middle wheelRadius out, wheelWidth
  // across (radially) and wheelHeight along the axis; and two spokes along x
  // and z, crossing at the middle, wheelSpokeH tall and one inner panel wide.
  // Gates on the tread at wheelGate (cyan, radians) and half a turn on.
  wheelRadius: 0,
  wheelWidth: 0,
  wheelHeight: 0,
  wheelPanels: 0,
  wheelSpokeH: 0,
  wheelGate: 0,
  // AIRLOCK's two bays (room: 'airlock'): two square bays of half-width
  // airHalfW and depth airBayL separated by a bulkhead 2*airBulk thick at z=0,
  // pierced by a central bore (±airCore) and four corner flank ducts (±airVent
  // around (±airVentAt, ±airVentAt)).
  airHalfW: 0,
  airBayL: 0,
  airBulk: 0,
  airCore: 0,
  airVent: 0,
  airVentAt: 0,
  // LATTICE's orbital girder web (room: 'lattice'): an open-space 3x3x3 frame
  // of square girders (half-width latBeam) spaced latStep apart, with floating
  // gates at ±latGateZ and open-space drift bounds latField [x, y, z].
  latStep: 0,
  latBeam: 0,
  latGateZ: 0,
  latField: [0, 0, 0],
  // (Every map in src/maps.js overwrites these, and a
  // key a map leaves out keeps the value here, which for the newer keys means
  // "off". The numbers above are the 264 m Classic cube, retired 2026-10-23.)

  // --- your health ---
  // Normal regenerating health, reversed onto this 2026-09-28 (BACKLOG.md):
  // hit anywhere and you take damage; stop taking damage for a beat and it
  // winds back up. Nothing here knows which body part was hit, on purpose.
  hpMax: 100,
  hpRegenDelay: 2.2,      // s after the LAST hit before it starts coming back.
                          // Long enough that you have to break contact, short
                          // enough that one stray bolt in a crossing isn't a
                          // whole trip back to cover.
  hpRegen: 22,            // hp/s once it starts. Near-dead to full in ~4.5 s.
  hpRespawn: 2,           // s down before you come back on another rock

  // --- rolling the view while you are gripping ---
  // Q/E twist the camera's carried up about the aim axis when attached (see
  // camera.js). rollSpeed above is the rate, shared with the flight roll.
  rollLevel: 1.6,         // rad/s, 92 deg/s: how fast the horizon settles back
                          // level with the surface once nobody is holding Q/E.
                          // The same dial undoes a cant a landing left you with,
                          // because in the camera those are one quantity. Beyond
                          // roughly 100 deg/s involuntary camera is where people
                          // start to complain, so it sits under that. 0 turns the
                          // settle off, and a roll then rides through landings.
  // --- right-click zoom ---
  // Hold RMB and the camera drops into your eye at this magnification: a
  // rifle's own optic, not a scope overlay. Magnification in the optics sense —
  // the half-angle's tangent divides by it — so 8x is 8x whatever fov is set to.
  adsZoomAR: 1.75,       // halved from 3.5 / 8 after the first playtest:
  adsZoomSniper: 4,       // "way too high", same ratio
  adsTime: 0.12,          // s from hip to eye, and back
  adsSens: 1,             // 1 = the mouse turns the view the same distance on
                          // screen zoomed as not (sensitivity divided by the
                          // zoom); lower is slower
  adsEye: 0.55,           // m from body centre to the eye, along the view's up
  // A sniper stone's wall (World.addStone). The gap's bottom edge is cut so
  // that a body pressed against the wall has its zoomed eye this far over
  // it: the head shows, the shoulders do not. wallBody is how close the
  // body's centre gets to a wall piece, crawling or landing.
  stoneEyeClear: 0.15,
  wallBody: 0.45,


  // --- sound (src/audio.js) ---
  // All of it synthesised at runtime; there are no audio assets. The mix is
  // deliberately restrained: a 264 m metal room, not an arcade cabinet.
  sfxVolume: 0.7,         // master. 0 is silence and costs nothing else
  arPitch: 0.55,          // playback rate of the AR's recorded shot. Higher is
                          // a smaller, snappier, shorter gun; 1 is the original,
                          // and 0.55 (by ear) is a big, slow, heavy rifle
  sniperPitch: 2,         // same for the sniper
  arLaserPitch: 0.3,      // the laser layered under the AR shot, pitched DOWN
  sniperLaserPitch: 0.2,  // and under the sniper
  arLaserMix: 0.2,        // how loud each laser layer is. 0 is the bullet alone
  sniperLaserMix: 0.2,    // (all four set by ear, 2026-10-01)
  arBass: 1,              // the AR's punch: a recorded M4 round's body and a
                          // short kick under every shot, untouched by arPitch
  sniperBass: 1,          // the sniper's boom: a low explosion and a sub thump
                          // under the shot, untouched by sniperPitch. 0 is off
  hupMix: 0.5,            // your pilot's "hup!" on a jump; 0 silences it. Set by
                          // ear: 0.75 was still a touch loud against the guns
  hupPitch: 0.8,          // playback rate: under 1 is deeper and older (the
                          // recording read as "too youthful" at 1)
  hupVerb: 0.35,          // how much of it goes into the room's reverb (by ear)
  sfxSamples: 1,          // 1 plays the recorded samples (assets/sfx), 0 the
                          // pure synth. A slider so the two can be A/B'd live
  sfxRoom: 0.5,           // the low bed under everything, so silence never
                          // reads as a bug. Meant to be felt, not heard
  sfxReverb: 0.45,        // wet level on the shared procedural impulse. Past
                          // about 0.7 the tail smears a shot's DIRECTION,
                          // which is the one thing sound is here for
  sfxVoices: 64,          // cap on simultaneous one-shots in YOUR browser (each
                          // client mixes only what it hears). 26 was sized for
                          // one player; a full room is your AR (~10) + everyone
                          // else's, throttled to 30/s (~21) + impacts and hits.
                          // The top quarter is reserved for your own gun, hit
                          // ticks and kills (see _busy). Taking damage ignores
                          // it on purpose

  // --- running (the default; hold shift to walk) ---
  runSpeed: 1.5,          // multiplier on crawlSpeed, not a second speed: however
                          // the pace gets retuned, a sprint stays the same
                          // fraction faster than a crawl. Kept modest because the
                          // legs have to carry it — see strideMax

  // --- the shouldered carry ---
  // The rifle comes up because you are MOVING, not only because you are
  // shooting. Same pose as the firing one (see _shoulder), worn at part weight;
  // the two are combined by taking the louder, so firing on the move has no seam.
  readyAim: 1,            // the pose at REST, trigger up and standing still.
                          // 1 is shouldered, sights down the barrel, always —
                          // a soldier holding a rifle at his hip while he
                          // drops sniper rounds into people at 200 m read as
                          // a puppet. 0 brings back low ready. (2026-10-01)
  carryAim: 0.5,          // how much of the firing pose a moving soldier wears
                          // with the trigger up. Full sights down the barrel;
                          // half of it is a high ready. 0 restores the old
                          // behaviour, rifle down until you pull the trigger
  carrySmooth: 6,         // 1/s, both ways. Its own rate rather than poseSmooth:
                          // the stance weights have to keep up with a launch, and
                          // a rifle that comes up that fast is a twitch

  // --- footfall ---
  // The ground speed each locomotion clip was AUTHORED for, MEASURED off this rig
  // (scratchpad/clipspeed.mjs: how fast the clip drags a planted foot backwards
  // in body space). The clip plays at groundSpeed / this, which is what keeps a
  // planted foot planted; at a flat 1x against a 6 m/s crawl the feet skated
  // 3.3 m every step. Re-measure if the .glb or modelScale changes.
  walkClipSpeed: 0.95,    // m/s. Measured planted-foot speed of Walk clip
  runClipSpeed: 3.9,      // m/s. Run clip when present; one-clip rigs stay on walkClipSpeed
                          // handover is the geometric mean of these two, because
                          // twice too fast and half too slow are equally wrong
  strideMin: 0.45,        // floor on the timescale, so a step short of the one you
                          // asked for isn't a slideshow
  strideMax: 2.2,         // ceiling, and THE one that matters: 6 m/s is already a
                          // sprint and running is half again as fast, so somewhere
                          // the legs stop keeping up. Set where run mode still
                          // just reaches; lower it and the skate comes back, but
                          // past about 2.5 the legs are a windmill whatever the
                          // speedometer says

  // --- your own body in the way ---
  // A rock in the boom cuts it to about a metre and the figure then fills a
  // third of the screen, all of it on one side — in a room where the threat can
  // be at any angle that is a whole quadrant you cannot see. So the body thins
  // out as the boom shortens, which is what every third-person game does.
  //
  // It fades TO bodyFadeMin, never to nothing, and that floor is the point:
  // which way your own body points is information the game means you to have —
  // you present your legs on purpose and the soles are the armour — so a
  // character that disappears trades one blind spot for a worse one. A ghost
  // still reads as a pose. See fadeBody in main.js.
  bodyFadeAt: 3.6,        // m of boom. Above this the figure is solid; below it
                          // it thins, reaching the floor where the sweep bottoms
                          // out at 1.1 m. Set from the geometry, not taste: the
                          // body subtends the whole frame height from about 2.4 m
                          // in, so by then it has to be see-through already
  bodyFadeMin: 0.3,       // opacity at the bottom. 0.3 leaves the silhouette,
                          // the tuck and which way the boots point all legible
                          // while you can read the rock straight through him.
                          // 0 is allowed and is the thing this is arguing
                          // against; 1 turns the whole fade off

  // --- the wrist thruster (WASD in flight) ---
  // WEAK IS THE SPECIFICATION. A jump commits you to a straight line, and that
  // commit is the only thing that makes aiming one a skill; this is a nudge
  // against a jump you misjudged, not a way to fly.
  //
  // (History, while there was a fuel budget:) the number that governed was
  // thrust x thrustBudget — the total delta-v — and
  // NOT the acceleration, because past a second of flight the drift is delta-v
  // times time. That is also the trap: the reach GROWS with the crossing, so the
  // dial has to be set by the longest jump in the room and not by a comfortable
  // one. 0.315 m/s against a 34 m/s launch is 0.53 deg of bend: 0.5 m across an
  // 80 m gap, 1.0 m across 130 m, 1.3 m across 165 m — a body is 1.8 m wide and
  // the rocks are 5-18 m in radius, so it picks a different FACET and never a
  // different rock. Measured (scratchpad/thrust2.mjs): aimed one body width wide
  // of a rock at 70/100/130/165 m and a full burn straight at it still missed
  // every time, by 1.6/1.5/1.3/0.7 m. At twice this it HIT at 130 and 165. That
  // is the line, and this sits deliberately under it. See POLISH.md, the
  // wrist thruster entry under Done, and item 19 for why range sets the dial.
  //
  // Raised 2026-10-01 to 0.8, ~4x, on purpose and over that line: in the hand
  // 0.21 read as nothing at all.
  //
  // 2026-10-07: the fuel budget is GONE and this is 2.5. Playtest: "so subtle
  // i'm not even sure it's working ... just let them thrust as long as they're
  // in midair". Everything above about the commit being the skill is now traded
  // away on purpose. With the burn unlimited, the steer is ½·thrust·t²: about
  // 7 m across an 80 m crossing (2.4 s) and 30 m across 165 m (4.9 s) — enough
  // to change your mind about which rock, still slower than the jump itself.
  // Then raised to 4.5 the same day: "feeling good at like 4 or 5" in the hand.
  // 2026-11-24 (slow-pace): 2.7, scaled with jumpSpeed 18 -> 14. A slower jump
  // is a longer flight, and the steer is ½·thrust·t², so 4.5 would have reached
  // 1.65x as far sideways and drifted 1.3x as fast. thrust x (14/18)² keeps the
  // reach per crossing what it was, and the drift slows with the jump.
  thrust: 2.7,            // m/s^2, along the SCREEN's axes (see _thrust). 0 turns
                          // the thruster off and gives the pure commit back
  thrustWS: 1,            // W/S thrust up/down the screen in flight, as A/D do across
                          // it. Off 2026-10-08 to 2026-11-24: W was held out of habit
                          // at the jump and pushed people off target. Tried again on
                          // DEEP with a key held at the launch ignored (_thrust), and
                          // Charles: "completely fixes the problem". On every map now

  // --- two weapons, and the reason they are two ----------------------------
  // They differ in KIND, not in a damage number: the sniper is hitscan and the
  // AR is a projectile with travel time. That is the whole of the split, and it
  // is what makes carrying both a choice — a fast gun and a slow gun with the
  // same instant ray is one gun with two sliders.
  //
  // arBoltSpeed is the load-bearing number, and it was set from the room rather
  // than from taste, against the drones the game had then: a crossing target
  // at 12 m/s and 2.4 m across, so an UNLED shot stops landing at the range
  // where the required lead exceeds the radius:
  //     d* = arBoltSpeed * radius / speed = 375 * 2.4 / 12 = 75 m
  // That put the crossover in the middle of the engagement band: point-blank
  // you ignore it, past ~75 m you have to lead. At 150 m the
  // flight is 0.40 s and the lead is 4.8 m, which is 1.8 deg of mouse — a real
  // correction you can actually make. Slower and it becomes a mortar: at 200 m/s
  // a 150 m shot needs 9 m of lead and 0.75 s, long enough for the target to
  // bounce off a wall mid-flight. Faster and it stops being a projectile: at 800
  // m/s the 150 m lead is 2.25 m, inside the target, so leading never matters and
  // you have paid for hitscan with extra steps.
  arBoltSpeed: 490,       // m/s. THE dial. See the crossover maths above (worked
                          // at the old 375; +30% on 2026-10-08, per playtest)
  arTrail: 9,             // m of trail behind the head. It is the trail, not the
                          // head, that makes 375 m/s read as a moving THING: one
                          // 0.3 m dot at 8 rounds a second is a flickering pixel
  arBoltRange: 500,       // m before a round expires. A closed 264 m room means
                          // every round hits something first; this is the net
  // The AR fires at fireInterval above — it is the rate the old single gun had,
  // and that gun was already an AR in everything but name.
  sniperInterval: 0.85,   // s between rounds. Slow enough that missing costs you
                          // the engagement, which is what makes stillness pay
  sniperLinger: 0.30,     // s the thin thread hangs on after the bright core has
                          // gone (beamLife). Two stages, because an instant ray
                          // has no travel to watch — what sells it is that the
                          // line was THERE and is going

  // --- overheat, not a cooldown -------------------------------------------
  // Heat per round, shed per second, and you are locked out at 1 until it falls
  // back to heatReset. A flat interval only caps your rate and contains no
  // decision; heat lets you empty the thing into something that matters and
  // makes holding the trigger for its own sake cost you the next second or two.
  //
  // Each weapon carries its OWN heat, so swapping is a way out of a lockout.
  // That is deliberate: it is the mechanical reason to carry two.
  //
  // Retuned 2026-09-30 towards a Halo-style overheat: nothing sheds while the
  // trigger is live (coolDelay after the last round), then it vents fast, and a
  // LOCKED gun vents faster still (ventBoost). The old curve cooled the whole
  // time you fired, so rounds-to-lock was a race between two rates and a held
  // trigger felt mushy — you could not feel where the ceiling was. Now it is
  // plain arithmetic: 1/arHeat rounds held, 22 rounds / 2.2 s on the AR, and
  // letting go for a third of a second is what buys the heat back.
  //
  // Lockout on the AR: coolDelay + (1 - heatReset)/(arCool * ventBoost)
  //   = 0.3 + 0.7/0.99 = 1.0 s. Long enough to hurt, short enough that a swap
  // and a swap back is not faster than waiting.
  arHeat: 0.045,          // per round, of a pool of 1. 22 rounds held to lock
  arCool: 0.55,           // /s shed once coolDelay has passed
  arCoolDelay: 0.3,       // s after the last AR round before it starts shedding
  sniperHeat: 0.34,
  sniperCool: 0.30,
  sniperCoolDelay: 0.5,
  ventBoost: 1.8,         // cooling multiplier while locked out — the vent
  heatReset: 0.3,         // heat you must fall BACK to before the lockout ends.
                          // Hysteresis, not a threshold: without it, topping out
                          // gives you one round per frame at the ceiling

  // --- player vs player ---------------------------------------------------
  // Per-weapon damage against another PLAYER (hpMax 100). The AR is a 15-round kill, 1.4 s held
  // at 10/s — long enough to turn round and fight back, which is the whole of
  // what makes a duel a duel. The sniper is two bodies, or one and a burst.
  arPlayerDamage: 20,
  tagReveal: 2,           // s an enemy's tag and glow show after it fires; 0 = always
  spotReveal: 4,          // s an enemy an Assault hit shows its tag and glow, to that side (SPOTTER)
  sniperPlayerDamage: 60,
  // The pistol (2026-10-23): both classes' backup on 2. A projectile on the
  // AR's own path (arBoltSpeed), so it needs no flight code of its own; the
  // round it draws is its own (pistolTrail, combat.js roundLooks).
  // Slower and heavier per shot than the AR: a sidearm, not a third main.
  pistolInterval: 0.22,   // s between rounds, held. 4.5/s: you hear each one
  pistolPlayerDamage: 25, // 4 body rounds, 0.66 s held; 2 headshots
  pistolHeat: 0.125,      // 8 rounds held to lock. The plan said 0.12, which is 9
  pistolCool: 0.6,        // /s shed once pistolCoolDelay has passed
  pistolCoolDelay: 0.3,   // lockout = 0.3 + 0.7 / (0.6 * ventBoost) = 0.95 s
  adsZoomPistol: 1.4,     // a sidearm's sight: less than the AR's 1.75
  pistolTrail: 3.5,       // m of trail behind the pistol's round. Short and fat
                          // against the AR's 9 m needle: what tells them apart
  // The shotgun (2026-11-24), the Breacher's main: the anti-sniper. Ten hitscan
  // pellets in a fixed pattern (combat.js _blast), so the one-hit kill is a
  // distance you learn and not a dice roll. A pellet is upper body (the chest
  // or the head) or a limb, and falls off linearly from shotgunNear to nothing
  // at shotgunFar. Every pellet that meets one body is summed into ONE hit.
  // 2026-11-25, after the first playtest: spread down 30%, range and damage doubled.
  shotgunInterval: 0.9,   // s between blasts, one a pull (one made in the
                          // cooldown fires when it ends IF the button is still down; a tap let go
                          // before then is lost). Slow: a miss is a lost second
  shotgunPelletDamage: 28, // per pellet, before zone and range. Ten is 280
  shotgunLimb: 0.30,      // of a pellet's damage when it meets an arm or a leg. Ten limb
                          // pellets are 84, so a blast with nothing on the upper body never
                          // kills (the 1.1 m hit sphere is mostly air). One chest pellet
                          // and nine limb ones is 104, and does: a point-blank clip counts
  shotgunUpperRadius: 0.46, // m round the chest that counts as upper body, with
                          // the head sphere (headRadius). Wider is a bigger torso
  shotgunSpread: 1.75,    // deg, half-angle of the outer ring of the pattern (the reticle's circle too)
  shotgunNear: 12,        // m. Full damage out to here, then it falls off. 2026-11-25, playtest 2:
                          // past 20 m it was a bit op, so 22 and 64 became 12 and 46
  shotgunFar: 46,         // m. Damage is nothing here and a pellet goes no further
  shotgunHeat: 0.3,       // per blast, of a pool of 1. Five in a row, as fast as it fires, lock it
  shotgunCool: 0.3,       // /s shed once shotgunCoolDelay has passed
  shotgunCoolDelay: 0.6,  // s after the last blast before it starts shedding
  adsZoomShotgun: 1.2,    // barely a sight: it is a gun for being close
  shotgunRing: 1,         // the circle's size against the true cone: 1 is exact, more is wider
  shotgunPitch: 1,        // the sound's playback rate, as arPitch is the AR's
  shotgunBass: 1,         // the sound's low end, as sniperBass is the sniper's
  playerHitRadius: 1.1,   // m. A sphere round the body centre
  // Headshots (2026-10-08), purely a damage thing: no sound or icon of their
  // own. Without them the sniper is always a two-hit kill. A round whose line
  // passes within headRadius of the head bone does headshotMult times the
  // damage: the sniper's 60 becomes 120, a one-shot kill; the AR's 7 becomes 14.
  headshotMult: 2,
  headRadius: 0.3,        // m, round the head bone (or where a head would be)

  // --- the limp corpse (fx.js LIMP) ---
  limpStiff: 7,           // rad/s each joint springs toward the afloat posture at;
                          // the stiff ones (spine, collarbones) faster
  limpDamp: 0.5,          // of critical: below 1 it swings past and back once
  limpKick: 12,           // rad/s the killing shot throws a loose limb at
  limpSpin: 0.2,          // how hard the tumble flings the limbs outward, of the real pull

  // --- AI pilots ---------------------------------------------------------------
  // How far off a bot's aim sits, in radians, as a wandering error it settles
  // into rather than a per-shot roll. botAim is gripping a rock and shooting at
  // someone gripping a rock: 0.012 is 0.6 m off at 50 m, a hit-or-graze. Each
  // party in FLIGHT adds botFlightAim times that again: a tumbling bot aiming
  // at a tumbling target is guessing, the way you are.
  botAim: 0.05,           // 0.012 until 2026-10-08, when 3 bots killed a player
                          // standing still 4.5 times a minute on Classic; then
                          // 0.035; then 0.05 once the five-round AR made every
                          // hit count
  botFlightAim: 2,

}

// Which of the above get sliders, and their ranges. Order matters — the dials
// most likely to decide whether this is playable go first.
export const TUNABLES = [
  ['surfaceSmooth',  1,   25,  0.5],
  ['landSettle',     0,   1.5, 0.02],
  ['camRotSmooth',   1,   25,  0.5],
  ['stance',         0,   1,   0.05],
  ['tuckHip',        0,   150, 1],
  ['tuckKnee',       0,   150, 1],
  ['tuckCurl',       0,   90,  1],
  ['tuckSplay',      0,   60,  1],
  ['tuckAnkle',      0,   90,  1],
  ['aimElbow',       0,   140, 1],
  ['aimFlare',       0,   90,  1],
  ['aimShoulder',  -30,   60,  1],
  ['aimBrace',       0,   140, 1],
  ['aimSupport',     0,   100, 1],
  ['aimCross',       0,   80,  1],
  ['aimReach',       0,   110, 1],
  ['aimHead',        0,   50,  1],
  ['aimTurn',        0,   180, 1],
  ['standTall',    -20,   30,  1],
  ['stanceKnee',     0,   45,  1],
  ['stanceStep',     0,   0.5, 0.01],
  ['stanceLean',   -10,   40,  1],
  ['stanceBack',  -0.1,   0.15, 0.005],
  ['stanceGather',   0,   45,  1],
  ['stanceTime',     0,   1,   0.02],
  ['headLook',       0,   1,   0.05],
  ['headWeld',     -20,   30,  1],
  ['aimRise',        2,   40,  0.5],
  ['aimFall',        0.5, 20,  0.5],
  ['pistolReach',    0,   0.6, 0.02],
  ['braceBlade',     0,   60,  1],
  ['braceCant',    -20,   30,  1],
  ['supportReach',   0,   45,  1],
  ['aimHold',        0,   2,   0.05],
  ['camPosSmooth',   2,   30,  0.5],
  ['jumpSpeed',      8,   90,  1],
  ['lungeBoost',     1,   2,   0.05],
  ['spotReveal',     0,   10,  0.5],
  ['crawlSpeed',     1,   20,  0.5],
  ['crouchTime',     0,   0.6, 0.02],
  ['fireInterval',   0.04, 0.5, 0.01],
  ['mouseSens',      0.0005, 0.006, 0.0001],
  ['rollSpeed',      0.5, 6,   0.1],
  ['camDist',        2,   16,  0.25],
  ['camHeight',     -2,   6,   0.25],
  ['camShoulder',   -3,   3,   0.1],
  ['camLookGive',    0,   1.6, 0.02],
  ['fov',            50,  100, 1],
  ['fovFlightBoost', 0,   40,  1],
  ['hpMax',          20,  300, 10],
  ['hpRegenDelay',   0,   8,   0.1],
  ['hpRegen',        0,   80,  1],
  ['hpRespawn',      0,   6,   0.25],
  ['rollLevel',      0,   6,   0.1],
  ['sfxVolume',      0,   1,   0.02],
  ['sfxSamples',     0,   1,   1],
  ['arPitch',        0.5, 3,   0.01],
  ['sniperPitch',    0.5, 3,   0.01],
  ['arLaserPitch',   0.1, 2,   0.01],
  ['sniperLaserPitch', 0.1, 2, 0.01],
  ['arLaserMix',     0,   2,   0.05],
  ['sniperLaserMix', 0,   2,   0.05],
  ['arBass',         0,   2,   0.05],
  ['sniperBass',     0,   2,   0.05],
  ['sfxRoom',        0,   1,   0.05],
  ['sfxReverb',      0,   1,   0.05],
  ['runSpeed',       1,   4,   0.05],
  ['readyAim',       0,   1,   0.05],
  ['carryAim',       0,   1,   0.05],
  ['carrySmooth',    1,   20,  0.5],
  ['walkClipSpeed',  0.4, 6,   0.02],
  ['runClipSpeed',   1,   10,  0.05],
  ['strideMin',      0.1, 1,   0.05],
  ['strideMax',      1,   4,   0.05],
  ['bodyFadeAt',     1,   8,   0.1],
  ['bodyFadeMin',    0,   1,   0.02],
  ['thrust',         0,   8,   0.1],
  ['arBoltSpeed',  120, 900, 5],
  ['arTrail',        1,  40, 0.5],
  ['pistolTrail',    0.5, 20, 0.5],
  ['arBoltRange',   50, 900, 10],
  ['sniperInterval', 0.1, 3, 0.05],
  ['sniperLinger',   0,   1, 0.02],
  ['arHeat',         0,  0.5, 0.005],
  ['arCool',         0,   2, 0.02],
  ['sniperHeat',     0,   1, 0.01],
  ['sniperCool',     0,   2, 0.02],
  ['heatReset',      0,  0.9, 0.05],
  ['arCoolDelay',    0,  1.5, 0.05],
  ['sniperCoolDelay', 0, 1.5, 0.05],
  ['ventBoost',      1,   4, 0.1],
  ['arPlayerDamage', 1,  50, 1],
  ['sniperPlayerDamage', 10, 150, 5],
  ['pistolInterval', 0.05, 1, 0.01],
  ['pistolPlayerDamage', 1, 100, 1],
  ['pistolHeat',      0,  1,   0.005],
  ['pistolCool',      0,  2,   0.02],
  ['pistolCoolDelay', 0,  1.5, 0.05],
  ['adsZoomPistol',   1,  8,   0.05],
  ['shotgunInterval', 0.2, 2,  0.05],
  ['shotgunPelletDamage', 1, 40, 0.5],
  ['shotgunLimb',     0,  1,   0.05],
  ['shotgunUpperRadius', 0.1, 0.8, 0.02],
  ['shotgunSpread',   0.2, 8,  0.05],
  ['shotgunNear',     1,  40,  0.5],
  ['shotgunFar',      5,  80,  1],
  ['shotgunHeat',     0,  1,   0.01],
  ['shotgunCool',     0,  2,   0.02],
  ['shotgunCoolDelay', 0, 1.5, 0.05],
  ['adsZoomShotgun',  1,  8,   0.05],
  ['shotgunRing',     0.5, 3,  0.05],
  ['shotgunPitch',    0.5, 3,  0.01],
  ['shotgunBass',     0,  2,   0.05],
  ['hupMix',         0,  2,   0.05],
  ['hupPitch',       0.5, 1.5, 0.01],
  ['hupVerb',        0,  1.5, 0.05],
  ['headshotMult',   1,  4,   0.25],
  ['headRadius',     0.1, 0.8, 0.02],
  ['limpStiff',      2,  20,  0.5],
  ['limpDamp',       0.1, 1.5, 0.05],
  ['limpKick',       0,  30,  0.5],
  ['limpSpin',       0,  1,   0.05],
  ['adsZoomAR',      1,  8,   0.25],
  ['adsZoomSniper',  1,  16,  0.5],
  ['adsTime',        0,  0.5, 0.01],
  ['adsSens',        0.2, 2,  0.05],
  ['botAim',         0, 0.08, 0.002],
  ['botFlightAim',   0,  8, 0.25],
]
