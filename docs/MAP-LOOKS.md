# Dressing a map: what we have learned

Read this before giving a map its high look, or changing one that has it. How each is built is in [ARCHITECTURE.md](ARCHITECTURE.md) under Graphics levels; this is what worked, what was sent back, and why. All eight maps have both looks.

## Checklist

Every line here was found by a blind playtest or a review, on a map we thought was done. Go through it before calling the next one done, and add to it after each. A look changes nothing about play: no layout, collision, movement, weapons, bots, spawns or rounds.

**Pilots**
- [ ] At 10 m a pilot is found at a glance, in shadow too. At 20 m in shadow, found by looking, without zooming. In the light, easy at any range. (LATTICE)
- [ ] The surface behind a pilot is calm where it is in shadow. Rivets, ribs and hatches of a pilot's size and brightness hide them better than darkness does. (LATTICE)
- [ ] A shaded suit is not the same hue as the shaded surface. (LATTICE)
- [ ] The same spot at 10, 20 and 40 m on low and on high: contrast within about a third. A black surface on low makes a beacon of a suit that is right on high. (LATTICE)
- [ ] A sunlit suit keeps its detail and is not flat white. (LATTICE)
- [ ] A lit pilot is brighter only where the wall by them is lit too: look at one far from the lamp, where light grazes the walls. (CORNER)
- [ ] A lit pilot on lit plate is 2.5 at every range the map has, and one in a keep's gap is looked at through the scope at the screen's own pixels, on both looks. (LANE)
- [ ] A pilot in the colour of the gate they stand before, at 20, 40 and 80 m: 2 or more lit, 1.4 in shadow, on both looks. A gate is the brightest thing there is, and what moves on it is clutter. Its pane is dark on every map (`fieldMaterial`); a new map's gate gets the same. (AIRLOCK)
- [ ] A pilot walked slowly from one light into the next, through the middle of every tunnel: nothing about them jumps. (AIRLOCK)

**The place**
- [ ] A stranger dropped anywhere can say which end they are at and which part of the map: areas differ at a glance, by more than their neon. (LATTICE)
- [ ] There are plain stretches. The same few modules on every face read as wallpaper. (LATTICE)
- [ ] No face you can land on reads as a hole against the sky. (LATTICE)
- [ ] Low has the same sky, sun, planet and base colours as high, only cheaper. (LATTICE)
- [ ] The HUD's faint text can be read over the palest surface. (LATTICE)
- [ ] The crosshair, blocked as well, and the clock can be read over the brightest thing in the room, square on, and over bare metal. (BIG STAR, AIRLOCK)
- [ ] Every patch of light has a shape that says what threw it. A soft one reads as cloud, a glint as a stain. (BIG STAR)
- [ ] Lit and unlit plate differ in hue, not only in level, and the metal itself has none. (BIG STAR)
- [ ] With your back to a wall, the camera's cheek against it, there is something crisp on it. (BIG STAR)
- [ ] A sign's colour still reads under the map's own light: amber paint went olive under green tubes. (CORNER)
- [ ] Where it is dark, plate within 3 m of the camera has its detail, and is calm from 10 m on. (CORNER)
- [ ] Low and high shot from the same cameras: the dark's median and its near-black share alike, recesses too. (CORNER)
- [ ] From any pool of light you can see the lamp it comes from, and that lamp is the pool's colour. (CORNER)
- [ ] What tells you which way to go is read in shadow too, and every arrow, on both looks, is followed in code to what it names. (CORNER)
- [ ] The darkest stretch has something to steer by at its start, its middle and its end. (CORNER)
- [ ] Nothing see-through shows an edge, or stands before you as a sheet when you are in it. (CORNER)
- [ ] Look at the floor through the sniper's scope. (CORNER)
- [ ] No fitting or number lies across a rib, a vent, a seam's weld or a grating: checked in code, on several seeds. (BIG STAR)
- [ ] The light is the same to both teams, asked in code of walls and of pilots at a few thousand places turned as the map is; and so is what stands behind each side's best places to shoot from. (LANE)
- [ ] The wall behind where snipers stand is calm: light broken up by what stands before it is dazzle paint. (LANE)
- [ ] An opening is looked at from the side as well: what is out there must not be plain black. (LANE)
- [ ] Out of the light, two things one behind the other are told apart in a still: by hue and tone of what they are made of, and by an edge. (LANE)
- [ ] The map's shade is laid beside every other map's on one sheet, and is not the same hue as any. (LANE)
- [ ] Look the whole length of the map at 8x, slowly panning: nothing sparkles, no thin line breaks. (LANE)
- [ ] Every number is looked at from close by for bits of its neighbour on the sheet, and has nothing within 24 px of it there. (LANE)
- [ ] A wall is looked at through the scope at 5, 20 and 100 m, and at a slant with your cheek to it, on low too: crisp at each, and no streaks. (LANE, AIRLOCK)
- [ ] A surface lit in a strong colour is clean: mottled, green light is moss. Look at it at 2 m, and at 5 m through the scope. (AIRLOCK)
- [ ] What two ends share as a landmark says which end it is seen from. (AIRLOCK)
- [ ] Paint is looked at in the dark and in the light: under a violet dark amber paint is red, and hatching on pale yellow is amber. (AIRLOCK)
- [ ] Neon let into a trench is looked at square on and close by for bloom, and at a slant, where a deep one hides its lamp. (AIRLOCK)
- [ ] A lit wall beside the lamp and one far from it: which is which can be told from a still. (AIRLOCK)
- [ ] Every strip and fillet is looked at where it ends: mitred, capped, or hidden. (AIRLOCK)
- [ ] No straight edge in the light but what something throws. (AIRLOCK)

**The code**
- [ ] Shadow worked out in the shader: a piece does not shade itself (cut corners), and what hangs off a face does not take its answer with another normal (channel walls, ribs). Check the triangles, not a view. (LATTICE)
- [ ] `tools/nan-check.mjs` passes with a few thousand cameras: one NaN pixel is a black screen, through the bloom. A floor goes under every length you divide by, and under what goes into `exp`: past a sliver's edge (MSAA) a varying is anything at all. (CORNER)
- [ ] A dot product that goes into `pow(1.0 - x, n)` is clamped at both ends. (LATTICE)
- [ ] A shadow worked out in the shader is held against sampled rays over the real triangles, and against itself a hand's width on: no step in it. (BIG STAR)
- [ ] No two things at one height overlap, and rings side by side have the same number of sides. (BIG STAR)
- [ ] `normalize` of a sum of two directions has a floor under it. (BIG STAR)
- [ ] What is see-through and `DoubleSide` has `forceSinglePass`, or three draws it twice and makes its key again every frame. (BIG STAR)
- [ ] An integer packed into a float is under 2^23 if anything is added to it. (LATTICE)
- [ ] A number at a corner that means one thing below 0 and another above it can come out as the other past a sliver's edge: neither may divide by nothing. (LANE)
- [ ] `nan-check` is run through the scope too (its `scope` cameras), as shaders draw more there. (LANE)
- [ ] The far end is shot with the near plane at 0.1 and at 1, through the scope: what differs is fighting for its depth. (LANE, AIRLOCK)

**How it is tested:** `tools/playtest.mjs` and a tester who has read no code and no docs: a match against bots from each side, a second pilot staged at 10, 20 and 40 m, low as well as high, and a look at a finished map to compare. Open the frames they name before acting on what they say.

## The look

- **Cyberpunk anime, not realism.** TORUS is the yardstick: put a sheet of the new map beside one of TORUS and ask if they are the same game. DEEP's first pass was a faithful Jupiter, tan rock and a warm sun, and was sent back as "sepia realism". BLOCKS is the exception: a white industrial hall, chosen as a change from neon.
- **Dark and cold, and colour comes from lights.** Stone and metal are slate, graphite, blue-black. Colour is neon, gates, nebula, and what they throw on what is near. No warm fill anywhere: amber spread thin over blue rock is brown.
- **Fill light is what makes a picture look flat and too bright.** DEEP's shadows were grey because the planet and the ambient lit every face from behind the sun. Start with none, then add it back.
- **But not to black.** All-black shadow looked superb in a still and was "a wee bit too dark" to play: a jump target has to have a shape. DEEP landed on deep blue. The tone curve crushes the bottom end, so it took eight times the ambient to make a small change: judge it from a render, not from the number.
- **Check the view each team attacks into.** With one sun, one side looks at lit faces and the other at dark ones.
- **Neon is crisp, unbloomed and sparse:** a few strips let into things, never outlines. Only tracers, lasers and the sun pass the bloom threshold. Cyan and amber mean a gate or a side; `#ff3d6e` means a hit.
- **Amber is a side, even as paint.** TORUS's plating has ochre pipes and yellow tape in it. On LATTICE, where cyan and amber tell you which end you are at, they read as neon, so its shader takes them to bare metal.
- **Big is made by what is small.** LATTICE's girders felt like seven metres once a face had a hierarchy: joints, ribs, bays, then hatches a pilot's size. The same modules edge to edge read as wallpaper, and one striking module at every joint (a wheel) was the first thing you saw. Edge pieces have to be the plainest on the sheet.
- **Every bay has a reason:** which way it runs, which layer it is in, its name, or nothing on it. A painted dark band needs a pale edge, or it looks like a shadow to hide in.
- **One light, with a shape.** BIG STAR lit evenly by its core was one flat purple, however good the walls were. Letting its cracks be cast on the walls, three times their size, made light and dark places out of the same plates, and told you where the core was with your back to it. If a map looks flat, give its light a pattern before giving its walls more detail.
- **A light's colour is for what is lit.** Violet light looked grey with violet fill under it, and bluer fill was still one purple picture. BIG STAR came alive with grey metal, a steel-teal dark, a nearly white light, and its violet kept for the edge of the light and the source. As little haze as you can bear: haze is fill too. (BIG STAR)
- **Detail that fades in.** Seams, rivets and fine grain worked out in the shader within 12 m, and nothing past it: a wall that holds up close and is calm behind a pilot. Plates laid at twice their drawn size need the grain in metres, not in the picture's own scale. (BIG STAR)
- **Give a lamp cheeks.** A lamp that throws a slab makes its own drawing on every wall it touches, and half of a tunnel is truly dark with no other work. On CORNER that was right in the first picture, before any detail. A cone against flat walls draws arches. (CORNER)
- **Hold the light, not the picture.** Lit plate held down with a hard curve went flat and pale. Half the light and a gentle curve kept its grain. (CORNER)
- **Grime shows only in the light.** Streaks worked out for lit plate alone made concrete rich in the pools and left the dark calm, and saved the texture read. (CORNER)
- **A wall is known by its one great shape.** A ring, stripes, dots, a cross: told apart from across the room, past a 40 m cube, on a phone. Numbers and hatches do not do that.
- **A light can be a place to be fair.** Where one half of a map is the other turned about an axis, a far sun is fair only along that axis. A light on the axis and close by is fair too, and it fans out: bars rake the floor, and slant away from the middle on both sides. (LANE)
- **Work the light out first and look at nothing else.** On LANE plain plate under the right bars was the map, in the first picture. Every round after was taking away: haze, a pink nebula, slots that broke up the gates' walls, half the light. (LANE)
- **Colour on the light, and none on the metal, can be strong.** A pale acid light on grey plate was khaki; a saturated one on the same plate was the map. White suits stand out by hue as well as by level, so the plate may be brighter than elsewhere. (AIRLOCK)
- **A light that is as strong at the end as at its mouth is paint.** AIRLOCK's beams were one flat olive. Let one give out by how far it is from its point, six to one from the mouth to the far wall, and it reads as light with nothing else done. Pilots give out with it, by a sixth, or they would be lost against the walls near the lamp. (AIRLOCK)
- **Lit plate gets its range from the plates, not from patches on them:** one duller than the next, one more polished, edges worn bright, recesses dark. White in the light itself turns it to khaki, and so does a white highlight: keep the highlight three quarters the light's own colour. Less red is lime; more is olive. (AIRLOCK)
- **A dark of its own hue, and a second one.** Seven maps are navy in the shade. Plum was this one's, but plum all over was one colour: what faces the lit wall gets a little of it back and goes to gunmetal. (AIRLOCK)
- **Long is made by what repeats and shrinks:** the same bar, coil and rail five times over, and numbers that are true. (LANE)
- **Metal goes pale faster than rock.** Turning the sun up on plating lost the gunmetal before it bought any contrast. Set the fill low first, then as much sun as still looks like dark steel.

## Pilots

- **A gate's pane is dark, its frame bright.** A bright pane that moved hid every pilot in its colour before it, lit or not (1.1 to 1.4 in shade on the six maps with shade, 1.3 to 3.2 lit). The same dark, still pane on all eight took them to 2 to 3 in shade and 5 to 7 lit, the other team's too, and the gate still reads from the far end by its frame and the rim of its pane. In a pale room a hair less dark, or it is a hole; out in the open, see-through. (all maps)
- **Light the pilot by the place they are in.** The suit's model is unlit, so left alone it glows, and on a dark map everybody is a lamp. On DEEP a pilot in the sun is bright and one in shadow is not (`src/shade.js`), and hiding became part of the game. Your own suit goes dark too, which tells you that you are hidden without a word of UI.
- **Aim for contrast, and measure it.** Luminance against what is behind, at 20 and 40 m: 3 or more in the light, 1.4 to 2 in shadow. Always clear under 8 m.
- **Both graphics levels must hide a pilot alike.** Otherwise `?gfx=low` is a cheat. Whatever changes how visible a player is ships on low and high together.
- **Dim everything they carry.** A suit in shadow with a shining gun is not hidden.
- **A room that is already lit has its light in it:** TORUS's walls had said for weeks where it was light, and the pilots only had to be told. Take the numbers and the lamps' places from the walls, and change no wall. (TORUS)
- **Light by many lamps: the mean way to them, and a share of the line.** Nearest-lamp flips; a bar in 24 lengths is brighter at each joint unless each gives what it takes up of the view. (TORUS)
- **How dark is dark depends on the plate:** the same hidden suit was 1.2 on high's plating and 1.7 on low's black. Set `dusk` for each look, and then look at your own suit close by. (TORUS)
- **Measure before deciding that a map has shade:** sum its lamps at a thousand places first. (BLOCKS)
- **Pale backdrops lose pilots.** The hardest spots were sunlit rock and bright bands of planet, so keep big surfaces well under a suit's white.
- **Calm the surface before touching the suit.** Clutter hides a pilot more than darkness does. Then a step of hue parts a shaded suit from plate without making it brighter. If a sunlit suit burns out, look at its reflection before its paint, and when low's surfaces get paler, look again at every lamp near them.
- **A lit pilot is easy, a dark one on a sunlit surface is not.** Their brightness is the same by design, so past 20 m that one stays near 1.3 on LATTICE. Up close it must not: `lift` in `src/shade.js` is there for a map with paler surfaces. Not too much of it, or your own suit no longer goes dark enough to tell you that you are hidden: `tools/suits-check.mjs` has the limit.
- **The sun that lights pilots is one sun, on both looks**, even where low draws another.
- **Where a suit is a mark to find, low must find it as high does.** BLOCKS's `SHINE` brightens a suit from 5 m to 22 m; a plain suit against low's walls, once they were as pale as high's, was 0.7 of high's contrast at 40 m. A `Shade` lit all over, with `far` (`PLAIN_SUN`), brought the same spots to within a third of high, most of them within a tenth. (BLOCKS)

## Building it

- Collision, netcode and seeds do not change. New randomness has a stream of its own, never `world.rng`. Compare the collision fingerprint before and after.
- The scene's light count is part of every program: work new light out in the shader or a light map drawn once, or on the CPU per body, and add no lamps.
- Nothing may compile mid-round. A new variant of the suit's or a gun's shader is warmed where the others are, and leaving the map puts back exactly what was there.
- **Test the second visit, not only the first.** three keeps one set of uniforms a material, the last it built a program with, so a suit came back to DEEP deaf to the shadow after a map that left it bare. `tools/suits-check.mjs` goes DEEP, another map, DEEP; add a new map's suit to it.
- Build work goes through the slices (`src/ahead.js`) and has to be ready inside the 3.5 s break.
- What is cut into a surface can be one flat quad with the eye's ray followed into it in the shader (BIG STAR's trenches and wells). It can go round a ring or on a slant, needs no hole in the plates, and shades itself exactly. Lay it a few cm up with a polygon offset, and never two at one height where they cross.
- What throws a pattern from a point is a cube map of its own faces, drawn as polygons on a canvas a few times a hair apart: crisp, and a few ms. (BIG STAR)
- When both looks and the pilots take their light from one file with no three in it (`src/core.js`), low against high comes out within a fifth without tuning.
- A low look can take its light from the high one's own shader text: DEEP's low hands the quarry's `LIGHT` and `skyLight` what high reads off its light map, worked out another way, and lit faces came out the same to a pixel at once. What was left to tune was the shade, and what high's texture puts in it. (DEEP)
- Shadow off boxes from a sun that stands still costs no texture on low either: `past()` (`room-mat.js`, `PAST`) against the few that could be in the way, found by rays from points on each face with a metre to spare, and the list held against the pilots' `Shade` at random points on 60 seeds: none missing. (DEEP)
- What varies slowly over a face (a gate's light, the open sky) can be worked out at its corners on the CPU, by the high light map's own sums. A shadow cannot: it needs an edge. (DEEP)
- World's rock textures come off `world.rng`. A low look that stops using them must still have them made, or every rock moves: compare the collision fingerprint. (DEEP)
- Read height off a texture painted from height alone. The rock's colour has grit and flecks a texel each: specks through a scope, where a texel is many pixels and no mip helps. (DEEP)
- A grain for close up is the same texture read again, a few times finer, where a texel of that is not under a pixel (`fwidth` of the UV): that is close by and through a scope alike, with no zoom to be told. (DEEP)
- Put pilots in the same places on both looks: pick them once, on high, clear of its neon, and keep them. Picked on each look, high's neon took some away and the rest of the stream went elsewhere. (DEEP)
- Match the shade behind the pilots, not only the shade of a face from a fixed camera: on DEEP's low the faces matched and the rock behind a hidden pilot was still a third darker, which is where high's broken edges and veins catch the sky. Contrast within a third took about a quarter more sky on low than the light's own numbers give (`ao` in quarry-low.js). (DEEP)
- A map whose meshes stop showing `world.envMap` stops freeing it: `disposeArena` finds textures on materials. Count textures over three visits, on low too. DEEP's low rock let go of it, the guns still wore it, and two textures were left a visit; its material now holds it, and its own textures, as plain properties.
- When everything that casts is a box and the sun stands still, work the shadow out in the shader and spend nothing on a map of it: `past()` in `src/yard-mat.js`.
- Light worked out over few lamps: tell each piece which reach it, and size the shader's loops to the most there are. Four slots for two lamps cost 1 ms at DPR 2. (CORNER)
- Where lamps are the same in both teams' halves, say one half and turn it: `tools/shade-check.mjs` then asks 4,000 places if both are lit alike. (CORNER)
- On low, paint the light on a chart and lay the shapes over it as flat pieces: painted shapes were blurred at any size a phone can hold. (CORNER)
- Placing said once for both looks (`signsOn`) cannot come out mirrored on one of them. (CORNER)
- A thing that moves in the light can throw its real shadow if the shader asks where the way to the lamp crosses it. Pilots get its mean. (CORNER)
- A frame's cost is measured from the game's own camera at some 40 places, in turns with another map: a few chosen views said the opposite, and single runs drift by 0.1 ms. (CORNER)
- A loop in a shader runs to a number the compiler knows, and breaks out of it. The same loop up to a number it is told cost 1.2 ms a frame at DPR 2 on the Mac it was measured on, if it read a texture. (LANE)
- `past()` was made for cubes: of a long box, whose middle may be behind you while an end is in the way, it says nothing is there. `long: true` to `roomFrag` puts that right. Boxes that run into one another are taken by the least and not multiplied. (LANE)
- Check the hull against the light too: rays shot at the triangles that are drawn found a sill in the light that the wall did not have. (LANE)
- Light through holes and past boxes, from a point onto something flat, is polygons: a canvas paints a low look's chart of it, and all of LANE's low is built in 0.3 s. Copying a big canvas is what costs, so draw small pieces on a small one. (LANE)
- A material is a tint for the dark and a tint for the sun, per piece, and not a paint: paint grey enough to part things in shade is too pale in the sun. (LANE)
- Set letters on a sheet by the box they cover (`measureText`) and clip them to their cell: `textBaseline: 'middle'` is another height in every font. A thin mark samples the middle of its colour. (LANE)
- Something 2 cm before something else is at the same depth from 240 m: near plane 0.1, 24 bits. A polygon offset puts it right, but not on what has other things standing before it. A fillet half a metre off its corner fights the wall along its edges too: it gets the offset of what lies on the plates, and the neon in it a little more. (LANE, AIRLOCK)
- A line thinner than a pixel is drawn a pixel and a half wide and fainter, in the vertex shader. (LANE)
- A beam from a point through a square hole is four planes: how far a look goes in it has an exact answer, with an edge and no sheets, for about half a millisecond at DPR 2. If its light goes as depth to the power -1.5, so does its air, and the sum along a look is 2 / (√ab (√a + √b)) a metre, from a depth a to a depth b: taken at the middle instead it was a quarter out. (AIRLOCK)
- A loop over eight cubes unpacked from two numbers cost 2 to 3 ms, and over four from one number next to nothing: count how many there ever are before giving it slots. (AIRLOCK)
- Whatever wall hides half the map is drawn first. (AIRLOCK)
- "The nearest lamp" flips, in a shader and on the CPU: it drew a ruled line across a wall, and made a pilot jump in a tunnel lit from both ends. Fade the way to it to nothing where the next takes over. (AIRLOCK)
- On low, draw joints in the shader off the wall's own metres: sharp through any scope, each bay cut its own way, and no tile to repeat. Marks for close up need an end to them, and fade out at a slant. (AIRLOCK)
- To say contrast has not dropped, put the same pilots in the same places on the old code and the new, forty to a kind of place: with fourteen the medians move by a tenth. (AIRLOCK)
- Fillets stand in the light as well: they cut the corners off what comes through a hole. (AIRLOCK)
- A dark pane is dark in the walls' reflections too: on TORUS and BLOCKS a few walls by a gate changed with it (under 1% of what is on screen by more than 4 of 255). Hide what you changed and shoot again to say nothing else did.
- Leave what a seed deals out of the reflection, or a suit is another shade on every seed. (AIRLOCK)
- A low look can be laid by high's own code: TORUS's `Laid` is a `Wheel` with its own `_finish`, so the same modules, numbers and fittings are in the same places with nothing written twice, and high's attributes carry its light's numbers. BLOCKS's `LaidHall` is a `Hall` the same way. (TORUS, BLOCKS)
- A subclass that leaves something out must still draw its numbers: BLOCKS's low draws the dust's and shows none, or every block's paint after it would be dealt another way. (BLOCKS)
- A light map high draws on the card can be drawn on low too, once, through the slices: a quarter of a wall at a time under a scissor, a fence before the next, and no second target for bumps low does not have (`Hall._map`, `slowly`). (BLOCKS)
- What high's reflections give a pale room is mostly an even fill of it, but a face turned to a gate takes the gate's colour, concrete as well as metal, and more at a slant: without that low's blocks were all one grey, where high's are warm at amber's end and cold at cyan's (`ROOM`, `GATES` in hall-low.js). (BLOCKS)
- What never moves goes into one mesh with whatever wears its material: BLOCKS's blocks went in with the walls, 42 meshes to none of their own, and the blocks are drawn before the walls behind them. (BLOCKS)
- A plate pattern worked out in the shader (packing, hashes, a dozen marks a plate) cost 1 ms a frame at DPR 2 on TORUS, more than all of AIRLOCK's low. High's own drawing on one 1024 px texture, its relief baked into the colour, read once a pixel, cost less than the old bare walls. Measure the walls alone (hide them) before guessing where the time goes. (TORUS)
- What high's polish gives back of a room lit by coloured neon is mostly a fill of that colour: without it low's plate was the right level and grey. More of it where the bars are all near (a spoke). (TORUS)
- When low's plate came to high's, low's `dusk` came to high's too (1.1 to 1.9 against 1.85): set the walls first and the pilots after. (TORUS)
- Polygons that share an edge go into a canvas as one path wound one way. (LANE)
- Look for holes. Rays shot at the collision hull from round about found channels open at the ends, which no planned view showed.
- The maps you did not touch stay pixel-identical on both levels, pilots included: shoot them before and after from the same fixed cameras. It needs a control, the old build against itself, and what moves held still: the pose, the clock, and the lamp you carry, on low too (`world.carry`).
- Look at full-size frames as well as the sheet, on three seeds.

## Not solved

- On DEEP and LATTICE a pilot in shadow can vanish against sunlit rock, nebula or planet (contrast near 1 in the worst spots), and one beside a neon tube is lit on high and dark on low.
- `player.glb` has no normals: no sunlit side and dark side on a suit, and no thin rim. The room's reflections on BLOCKS do nothing on a suit for the same reason. Adding normals would help every map.
- On BIG STAR a pilot in shadow against a wall full in the light is 1.7 to 1.9, darker than it (1.3 to 1.4 before its light was made whiter), but a lit one against a lit cube is only 1.7 to 1.9. One in a gap right in front of a lit band is about 1.4 at 10 m.
- On CORNER a pilot in the dark against a wall in the light is 1.2 to 1.4, the worst there is: raising the wall takes it from the lit ones.
- On LANE a pilot in shadow against plate in the light is 1.2 to 1.7, darker than it, and on low a lit pilot is about a tenth less bright than on high.
- On AIRLOCK a pilot in shadow against a lit wall or a lit corridor is 1.2 to 1.5 by brightness, told from it by hue: blue-grey on green. And its beams in the air run on through the shadows of the cargo, all but the block before each gate: there is no time left in the frame for more.
- DEEP on low: the rock is smooth through an 8x scope, with none of high's cracks, veins or strata; its nebula is the old one, rosier than high's violet (shared with TORUS, both looks, and LATTICE's low, and baked once); and the planet is a lit ball with banded paint, blurred close up through the scope. Where high's light map lets about a quarter of the sun into a cast shadow that a pilot's `Shade` calls dark, low is dark with the pilot.
- TORUS on low: no reflections, so none of the cyan streaks high's polished plate has along the bars; no glass in the windows; the stones are World's square cubes in World's grain, with none of high's broken edges or cracks; the paint is half high's size, soft at the cheek but for the joints and the numbers.
- BLOCKS on low: no reflections, so none of the cyan and amber glints high's steel catches along the blocks' edges, and the plate's brightest is not as bright as high's polish makes it; the paint is half high's size, soft at the cheek but for the joints and the numbers; the concrete's grain is World's, calmer than high's cast texture; the guns still wear World's painted room, dark with neon edges, for their reflection.
- A camera backed into a corner came out through the wall behind it, and showed black beyond (`src/camera.js`, fixed 2026-12-29: the boom is now swept along its own line too). What is left, by `tools/camera-check.mjs`: for a few frames (up to 0.3 s) after a landing or a fast swing beside a corner, the camera's position easing still carries it through a wall, in under 0.3% of frames near creases; standing still, none.

## To carry back

- **BLOCKS still treats a suit as a mark to find** (`SHINE` in `src/model.js`), and was left so on purpose. Its light map summed at 1,500 places a seed: nine in ten have within 2.3 to 6.3 of a median of 3.8, and none is dark. A pilot lit by it is 4 to 6 against the wall in the darkest seventh of the room, so nobody is hidden and far ones are a little harder to see. Made darker than the room they do hide (1.4 to 2), but nothing in the room says where. Its lamps are not mirrored either (31 floodlights in cyan's half, 21 in amber's), and low draws high's own light map, so it is as uneven, and no more: a pilot against what is behind them is 3.0 in cyan's half and 2.8 in amber's on low, 3.05 and 2.9 on high (median of 360 each, three seeds, both teams, 10 to 40 m).
