# Swing Lab

A cricket ball swing simulator. Set the seam, the wear on each half of the ball, the weather and the pitch, and watch what the air does to the delivery.

## Run it

```
npm start
```

Then open http://localhost:5173. The static site includes Three.js 0.170.0 (MIT) in `vendor/three`, the player model in `assets/figure` and the turf maps in `assets/ground`. No install or build is needed. To update Three.js, bump `three` in `package.json`, run `npm install`, then `npm run vendor`.

Press Space to bowl. Choose **Challenge** to bring the players onto the field. **Match view** expands the scene and hides the trajectory guides. Press Escape to return to the controls. Drag to orbit and scroll to zoom. **Broadcast** follows the delivery and shot. **Bowler** tracks the run-up and delivery stride in Challenge mode, **Crease** frames the batter and wicket, and **Ball cam** follows the seam. For a repeatable example, [open a seeded session](http://localhost:5173/?seed=41&gfx=high), choose Challenge and bowl the first ball of “Eight off the last over” with the default settings.

On a wide screen the controls sit in the corners of the play screen: the ball and its seam bottom left, the delivery bottom right, weather and pitch top right. The close-up of the ball is itself a control: drag it (or focus it and use the arrow keys) to turn the seam. Sideways sets the seam angle, and rolling it sets the tilt. Below 1360 px wide the same panels move into the left column so they do not cover the pitch.

```
npm test
```

runs 108 checks covering physics, the batter and rules, player movement, ball spin and wicket impacts, model data, consent and the displayed version.

Add `?gfx=high`, `?gfx=medium` or `?gfx=low` to the address to pin the graphics quality, which otherwise starts high and steps down by itself on a machine that cannot keep up. `?debug` puts the scene on `window.swinglab` for looking around from the console. `window.game` (`src/hook.js`) lets a script drive the game: `scene`, `state`, `press('Space')` to bowl, the arrow codes to turn the seam, and `step(n)` to run n sixtieths of a second. `?manual=1` stops the loop so only `step` moves it, and `?seed=7` fixes the challenge's dice for a repeatable run.

The version is written in two places, `package.json` and the `#version` label in `index.html`. Change both together.

## How the physics works

`src/physics.js` is self-contained and has no browser dependencies.

**Air.** The model estimates the flow over 32 strips around the ball. It calculates separation on each strip, then integrates pressure to get drag and side force. The seam is represented by an effective transition to turbulent flow. This approximates the effects of vortices and reattachment. Natural transition depends on the roughness of the leather and the Reynolds number. A smooth new ball has a narrow transition window of 5% around a representative critical Reynolds number of 188,000. Wear lowers the threshold and broadens the window separately on each side. The broadening is an estimate. Conventional, reverse and contrast swing follow from the resulting pressure difference.

**Flight.** The solver advances the ball every 2 ms. Tilt rotates the seam about its line down the delivery, taking account of the launch elevation. Spin moves the seam through the airflow and Magnus lift uses Nathan’s fit. The side-force chart holds the release direction fixed, subtracts the wind from each trial velocity and averages over one rotation for a wobbling seam. The live dot uses the current orientation and velocity. An individual delivery can cross from reverse to conventional swing as it loses speed.

**Pitch.** Incremental-impulse bounce with Coulomb friction, so a fast ball slides through contact and a slow one can grip and roll. When the seam is on the ground, friction across it is higher than along it, which produces seam movement.

**Weather.** Density from the moist-air gas law, viscosity from Sutherland's law, pressure from altitude. Humidity alone changes almost nothing, which matches wind-tunnel work. Cloud cover reduces small-scale turbulence in the air (the James, MacDonald and Hart 2012 hypothesis); the effect is kept small because it is not a measured coefficient.

**Challenge mode.** One over against a batter of medium ability, in one of six match situations that fix the ball, pitch, weather and field. The batter (`src/batter.js`) reads the length, commits 0.22 s before contact, and expects the ball to carry on with part of the swing already seen and a plain bounce; the bat goes there, with a late adjustment that grows with the time the ball is in view after pitching, plus human error. The real ball then arrives where the physics puts it, and the gap decides middle, edge or miss. Bowled, caught and leg before wicket (Law 36) follow from the real trajectory. Runs off a clean hit and whether an edge is caught come from tables by stroke and field. Wides and no-balls use limited-overs interpretations. The bowler's own aim has scatter, in the angle of release, so a yorker is harder to land than a short ball.

**The players.** `src/pose.js` calculates each joint from the playhead time and the delivery. The bowler loads the back leg, plants the front foot and rotates the hips ahead of the shoulders. The ball rolls off the fingers at the simulated position and velocity. The batter picks up the bat in a continuous loop and plants the front foot later on a drive than on a block. See [movement references and checks](docs/kinematics.md) for the measurements and modelling assumptions. The non-striker backs up. Fielders step in, track the ball and either chase it or receive it in both hands. After a catch the ball follows the hands for another 0.44 seconds.

`src/figures.js` binds the MakeHuman model to the sixteen bones, with caps, helmets, gloves, pads and bats attached to the moving joints. `src/kit.js` fits the short sleeves and forearms, varies body and face shapes and adds club colours, crests and shirt numbers. The mesh and clothing sources are CC0. See the [model build notes](assets/figure/README.md) for details.

**Daylight.** A cloud layer over a Preetham sky supplies diffuse light and reflections. The sun casts shadows in four cascades, from the crease to the boundary. All settings estimate how much light bounces off the grass and clay onto each surface, based on its orientation, position and height. Cloud cover changes the light and humidity changes the haze.

**High graphics** adds ambient occlusion, shallow depth of field for close-ups and a screen-space approximation of one bounce of global illumination. It samples nearby surfaces using the current frame’s colour, depth and normals before tone mapping. Off-screen objects contribute only through the sky and ground estimates. This keeps playback and scrubbing interactive, with less accuracy than path tracing. Medium skips these effects and low also reduces shadow resolution and skips post-processing.

### Calibration targets

| Behaviour | Target | Source |
|---|---|---|
| Peak side-force coefficient, new ball, 20° seam | about 0.3 near 108 km/h | Bentley et al. 1982, Mehta 2005 |
| New ball switches to reverse swing | near 140 km/h in the default conditions, with the threshold depending on the ball and air | [Grimshaw, Briggs & Atkins 2024, §4.3](https://doi.org/10.1017/flo.2024.4) |
| Reverse weaker than conventional in coefficient terms | about 0.1 to 0.2 | Mehta 2005, Scobie et al. 2013 |
| Contrast swing changes direction | near 115 to 125 km/h | Mehta 2005 |
| Drag coefficient | about 0.5 subcritical, 0.25 to 0.3 after the drag crisis | Achenbach 1974, Mehta 2005 |

### What it leaves out

- No batter in free play. In challenge mode there is no running between the wickets (so no run-outs), and no byes or leg byes.
- Player movement is procedural. Fingers, facial expressions and loose cloth have no independent animation. The scoring model decides who fields the ball and how many runs are scored.
- Scoring off a clean hit, and catching, are probabilities, not simulation.
- No aerodynamic torque on the seam: the wobble you set is the wobble you get.
- No moisture on the ball itself.
- The pitch sliders map onto bounce and friction by reasoned estimate, not by measurement of a particular ground.
- The model is calibrated to published wind-tunnel results, not fitted to ball-tracking data.

## Visit counting

The site can count visits and a little usage with Google Analytics 4. It is off until `MEASUREMENT_ID` in `src/analytics.js` is set to the `G-...` id of a GA4 web data stream; while that is empty nothing is loaded and no notice is shown.

- Visitors in the EU, the wider EEA, the UK and Switzerland (judged by browser time zone) are asked first, and nothing is requested from Google until they agree.
- Visitors elsewhere are counted straight away, told once, and can turn it off.
- A browser sending Global Privacy Control is treated as a no.
- The choice is remembered and can be changed from the "Visit counting" link at the foot of the left-hand column.
- Advertising features are off in every case.

Four events are sent besides page views: `delivery_bowled` (with `speed_kmh` and `swing_type`), `preset_loaded` (with `preset_name`), `challenge_started` (with `challenge_name`) and `challenge_finished` (with `challenge_name`, `challenge_result` and `runs_conceded`). To see those details in GA4 reports, register them as event-scoped custom dimensions under Admin, Custom definitions.

## Files

- `src/physics.js` – atmosphere, strip aerodynamics, flight, bounce, aim solver
- `src/scene.js` – sky, shadows, ball, wickets, players and cameras (Three.js)
- `src/daylight.js` – bounced light, screen-space global illumination and lens effects
- `src/turf.js`, `src/stadium.js` – pitch, outfield, stands and crowd
- `src/ballTexture.js` – procedural leather, seam and wear
- `src/panels.js` – airflow diagram and side-force chart
- `src/main.js` – control panels, the draggable ball, presets, playback, challenge flow
- `src/batter.js` – the batter: reading the ball, choosing a stroke, what happens
- `src/challenge.js` – the scenarios, the over, the bowler's scatter
- `src/field.js` – fielders, and the ball's path after it reaches the batter
- `src/pose.js` – where every joint of a player is: the solver, footsteps, the strokes, the bowling action, the fielders
- `src/figures.js` – player models and equipment in the 3D view
- `src/kit.js` – clothing fit, face shapes, team crests and shirt numbers
- `assets/figure` – the player model: meshes, joints and textures (CC0, from MakeHuman)
- `assets/ground` – [Grass Ground](https://polyhaven.com/a/grass_ground) diffuse and normal maps by Charlotte Baglioni (CC0, Poly Haven)
- `tools/build_figure.py` – builds `assets/figure` from MakeHuman's files
- `tools/vendor.mjs` – copies the Three.js files the page loads into `vendor/three`
- `src/hook.js` – `window.game`, the hook scripted checks drive
- `src/analytics.js`, `src/consent.js` – visit counting and who is asked first
- `tests/` – physics, batter and rules, poses, motion, the player model, consent and version checks
- `serve.mjs` – static file server for local use
- `vendor/three` – the Three.js files the page loads
