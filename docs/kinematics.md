# How the delivery and stroke move

The action in [pose.js](../src/pose.js) is procedural. The studies below informed the timing and selected joint angles. The curves between those events, wrist roll, slower-ball timing and recovery steps are animation choices. The model has sixteen bones and uses fixed limb lengths. It does not calculate muscle forces or ground reactions.

## Fast bowling

[Felton et al., comparison of elite fast bowlers](https://irep.ntu.ac.uk/id/eprint/37718/1/14880_a1700_Felton.pdf) report separate back-foot and front-foot phases. The reference action uses their male group means rounded to milliseconds. Individual actions varied substantially.

| Event or measure | Study mean | Reference animation |
| --- | ---: | ---: |
| Back foot to front foot | 191.9 ms | 192 ms |
| Front foot to release | 103.3 ms | 103 ms |
| Minimum front knee angle after landing | 154.9° | About 151° |
| Forward trunk rotation from front-foot contact to release | 31.0° | About 30° |

The animation measures knee angle from hip, knee and ankle, with 180° indicating a straight leg. Trunk rotation uses the change in pitch of the hip-to-chest line as a proxy for trunk flexion. The 1.82 m reference rig takes a 1.43 m delivery stride measured between ankle positions along the pitch. The hips open before the shoulders. The front knee yields briefly, then straightens while the front boot stays planted. The trailing leg swings through to catch the body.

Release occurs at time zero. The renderer passes the first simulated position and velocity into the pose solver in model units. The solver subtracts shoulder velocity, fits the arm arc to the tangential part of the remaining velocity and uses the fingertip roll for any radial component. The seam follows the hand and blends into the simulated spin. Lower speeds shorten the approach and lengthen the delivery stride in time. The flight solver and the outcome of the delivery are independent of the animation.

## Batting

[The high-speed camera study of off-side drives](https://pubmed.ncbi.nlm.nih.gov/15807374/) describes a looped bat path and late placement of the front foot inside the line. The animation carries handle and blade velocity across the top of the pickup. The hips start to turn before the shoulders and the hands pass outside the pads.

[Stretch et al.](https://pubmed.ncbi.nlm.nih.gov/10189076/) filmed fourteen provincial batters at 100 Hz. Their observed timing differences between drives and forward defence were statistically non-significant. We use them as cues for two distinct strokes. A drive plants the front foot 60 ms before impact and a block plants it 140 ms before impact. On a full stride the back foot draws forward about 10 cm and 5 cm respectively. A rising ball can meet the blade nearer the handle and a yorker nearer the toe.

## Verification

Run `node --test tests/kinematics.test.js tests/motion.test.js tests/pose.test.js` for joint, bat and release checks. The tests infer footfall times from ankle height and measure the incoming velocity of the ball at the fingertips against all three components of the flight velocity. They also sample the elbow and wrist through the follow-through and check high blocks, glances and leaves for sudden reversals.
