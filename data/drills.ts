import { MORE_DRILLS } from '@/data/moreDrills';
import type { BaseDrill, CategoryId, Drill } from '@/lib/types';

/**
 * The original drills; data/moreDrills.ts has the rest. Diagram coordinates use a 100 x 60 viewBox
 * (x to the right, y downward). "marker" objects are makeshift cones.
 */
const BASE_DRILLS: BaseDrill[] = [
  // ───────────────────────── FIRST TOUCH & CONTROL ─────────────────────────
  {
    id: 'sock-juggle-ladder',
    name: 'Sock Juggling Ladder',
    category: 'touch',
    difficulty: 'Beginner',
    summary: 'Build soft feet by juggling a rolled-up pair of socks through a laces → thigh → laces ladder.',
    minSpace: 'hallway',
    needs: { ball: true, markers: false, wall: false },
    needsSoftBall: true,
    substitutionTip:
      'Roll two pairs of socks into one tight ball. It drops slowly, which buys you reaction time and won’t break anything.',
    cues: [
      'Drop the socks from your hands onto your laces, ankle locked and toe pointed slightly up.',
      'Pop it no higher than your waist and catch it. That is one rung.',
      'Rung 2: laces → laces → catch. Rung 3: laces → thigh → laces → catch.',
      'Stay on the balls of your feet and take tiny adjustment steps between touches.',
      'Alternate feet every rung once you can do 5 in a row.',
    ],
    mistakes: [
      'Toe-poking: a floppy ankle sends the ball backwards over your head.',
      'Kicking too high: control dies above the waist.',
      'Flat-footed stance: you can’t adjust to bad touches.',
    ],
    workSeconds: 45,
    restSeconds: 15,
    sets: 4,
    repLabel: 'touches',
    diagram: {
      objects: [
        { kind: 'zone', x: 30, y: 8, w: 40, h: 44, label: '2×2 m', note: 'All you need is a 2×2 m square of floor.' },
        { kind: 'player', x: 50, y: 40, label: 'You', note: 'Start upright, socks held at chest height.' },
        { kind: 'ball', x: 50, y: 22, note: 'Rolled socks: pop to waist height, never higher.' },
      ],
      paths: [
        { kind: 'ball', points: [[50, 38], [47, 22], [50, 30], [53, 20], [50, 36]], label: 'Laces → thigh → laces', air: true },
        { kind: 'run', points: [[50, 40], [46, 42], [54, 42], [50, 40]], label: 'Tiny adjustment steps' },
      ],
    },
  },
  {
    id: 'toe-taps-sole-rolls',
    name: 'Toe Taps & Sole Rolls',
    category: 'touch',
    difficulty: 'Beginner',
    summary: 'High-frequency touch work that fits between your bed and the wardrobe.',
    minSpace: 'hallway',
    needs: { ball: true, markers: false, wall: false },
    substitutionTip:
      'A tennis ball makes this twice as hard (smaller target), and a balled-up T-shirt makes it silent for upstairs neighbours.',
    cues: [
      'Alternate light sole taps on top of the ball, arms pumping like you are running.',
      'Every 10 taps, switch to sole rolls: drag the ball across your body with the sole, then back with the other foot.',
      'Keep your eyes up and pick a spot on the wall to look at.',
      'Speed comes last. Rhythm first, then raise the tempo.',
    ],
    mistakes: [
      'Stamping: you should barely move the ball.',
      'Leaning back, which puts your weight on your heels.',
      'Staring at the ball the whole time.',
    ],
    workSeconds: 30,
    restSeconds: 15,
    sets: 5,
    repLabel: 'taps',
    diagram: {
      objects: [
        { kind: 'zone', x: 32, y: 12, w: 36, h: 36, label: 'Bedroom floor' },
        { kind: 'ball', x: 50, y: 30, note: 'Ball stays almost still. Only your feet move.' },
        { kind: 'player', x: 50, y: 42, label: 'You' },
      ],
      paths: [
        { kind: 'ball', points: [[40, 30], [60, 30], [40, 30]], label: 'Sole roll side to side' },
        { kind: 'run', points: [[47, 40], [53, 40], [47, 40]], label: 'Alternate feet' },
      ],
    },
  },
  {
    id: 'wall-rebound-first-touch',
    name: 'Wall Rebound First Touch',
    category: 'touch',
    difficulty: 'Intermediate',
    summary: 'Pass into a wall, then take your first touch away from an imaginary defender through a shoe gate.',
    minSpace: 'living',
    needs: { ball: true, markers: true, wall: true },
    substitutionTip:
      'Use two shoes 1 yard (≈1 m) apart, angled 45° from where you stand, as the “escape gate” for your first touch.',
    cues: [
      'Pass firmly into the wall with the inside of your foot.',
      'Before the ball comes back, check over your shoulder and call the side out loud.',
      'Open your hips and receive on the back foot, so the first touch goes through the gate.',
      'Second touch: pass back into the wall from the new angle. Then repeat to the other gate.',
    ],
    mistakes: [
      'Stopping the ball dead instead of touching it into space.',
      'Receiving on the front foot with closed hips.',
      'Skipping the shoulder check, which is the habit this drill builds.',
    ],
    workSeconds: 45,
    restSeconds: 20,
    sets: 4,
    repLabel: 'touches',
    diagram: {
      objects: [
        { kind: 'wall', x: 10, y: 4, w: 80, h: 4, label: 'Wall', note: 'Any solid wall, garage door or curb.' },
        { kind: 'player', x: 50, y: 40, label: 'You' },
        { kind: 'marker', x: 28, y: 50, label: 'Shoe', note: 'Left gate: two shoes ~1 m apart.' },
        { kind: 'marker', x: 36, y: 54, label: 'Shoe' },
        { kind: 'marker', x: 64, y: 54, label: 'Shoe', note: 'Right gate: mirror the left one.' },
        { kind: 'marker', x: 72, y: 50, label: 'Shoe' },
        { kind: 'ball', x: 50, y: 36 },
      ],
      paths: [
        { kind: 'ball', points: [[50, 36], [50, 9], [50, 38], [32, 52]], label: 'Pass → rebound → touch through gate' },
        { kind: 'run', points: [[50, 40], [38, 48]], label: 'Follow the ball' },
      ],
    },
  },
  {
    id: 'drop-and-kill',
    name: 'Drop & Kill Aerial Control',
    category: 'touch',
    difficulty: 'Intermediate',
    summary: 'Toss the ball up and kill it dead with laces, thigh and chest: the cushion skill for long balls.',
    minSpace: 'hallway',
    needs: { ball: true, markers: false, wall: false },
    indoorNeedsSoftBall: true,
    substitutionTip:
      'Indoors, use balled-up paper wrapped in tape: it falls slowly and won’t bounce off the ceiling light.',
    cues: [
      'Toss the ball 1–2 m above your head.',
      'Meet it early with the surface (laces, thigh or chest), then withdraw it on contact like catching an egg.',
      'The ball should drop within one step of you. That is a “kill”.',
      'Rotate surfaces: 3 laces, 3 thigh, 3 chest, then weak foot.',
    ],
    mistakes: [
      'Stabbing at the ball instead of cushioning.',
      'Waiting for it to hit the floor first.',
      'Stiff knees. Stay springy.',
    ],
    workSeconds: 40,
    restSeconds: 20,
    sets: 4,
    repLabel: 'kills',
    diagram: {
      objects: [
        { kind: 'zone', x: 30, y: 6, w: 40, h: 48, label: 'Kill zone', note: 'The ball must die inside this box.' },
        { kind: 'player', x: 50, y: 44, label: 'You' },
        { kind: 'ball', x: 50, y: 10, note: 'Toss it 1–2 m up.' },
      ],
      paths: [{ kind: 'ball', points: [[50, 40], [50, 10], [50, 36], [52, 42]], label: 'Toss → cushion → dead', air: true }],
    },
  },

  // ───────────────────────── DRIBBLING & TIGHT SPACES ─────────────────────────
  {
    id: 'bottle-slalom',
    name: 'Bottle Slalom',
    category: 'dribbling',
    difficulty: 'Beginner',
    summary: 'Weave through a line of water bottles using both feet and small, frequent touches.',
    minSpace: 'living',
    needs: { ball: true, markers: true, wall: false },
    substitutionTip:
      'Line up 5 water bottles (half full so they don’t topple) about two foot-lengths apart. Shoes or cereal boxes work too.',
    cues: [
      'Use the outside of your right foot going right, inside of your left coming back.',
      'Touch the ball every step and keep it within one stride.',
      'Head up after every bottle and glance at the next gap.',
      'At the end, sole-drag turn and weave back.',
    ],
    mistakes: [
      'Big touches that knock bottles over.',
      'Using only your strong foot.',
      'Running upright. Bend your knees and lower your hips.',
    ],
    workSeconds: 40,
    restSeconds: 20,
    sets: 4,
    repLabel: 'laps',
    diagram: {
      objects: [
        { kind: 'marker', x: 22, y: 30, label: 'Bottle', note: 'Half-full bottles: stable but forgiving.' },
        { kind: 'marker', x: 36, y: 30, label: 'Bottle' },
        { kind: 'marker', x: 50, y: 30, label: 'Bottle' },
        { kind: 'marker', x: 64, y: 30, label: 'Bottle' },
        { kind: 'marker', x: 78, y: 30, label: 'Bottle' },
        { kind: 'player', x: 8, y: 30, label: 'You' },
        { kind: 'ball', x: 13, y: 30 },
      ],
      paths: [
        { kind: 'ball', points: [[13, 30], [22, 22], [36, 38], [50, 22], [64, 38], [78, 22], [90, 30]], label: 'Weave' },
        { kind: 'run', points: [[8, 30], [20, 24], [34, 36], [48, 24], [62, 36], [76, 24], [88, 32]], label: 'Stay close' },
      ],
    },
  },
  {
    id: 'hallway-v-pulls',
    name: 'Hallway V-Pulls & L-Turns',
    category: 'dribbling',
    difficulty: 'Intermediate',
    summary: 'Two signature street moves that need just a hallway: the V-pull and the L-behind turn.',
    minSpace: 'hallway',
    needs: { ball: true, markers: false, wall: false },
    substitutionTip:
      'Use a tennis ball on hard floors. It forces precise sole contact and won’t thump through the house.',
    cues: [
      'V-pull: sole drags the ball back toward you, then the inside of the same foot pushes it forward at 45°.',
      'L-turn: sole drags the ball back, then the inside of the same foot pushes it behind your standing leg.',
      '5 V-pulls each foot, then 5 L-turns each foot.',
      'Drop your shoulder before every pull to sell the fake.',
    ],
    mistakes: [
      'Pulling the ball too far, so it escapes behind you.',
      'Standing leg too close, which blocks the L-turn.',
      'Rushing. Clean beats fast.',
    ],
    workSeconds: 45,
    restSeconds: 15,
    sets: 4,
    repLabel: 'moves',
    diagram: {
      objects: [
        { kind: 'zone', x: 10, y: 20, w: 80, h: 20, label: 'Hallway', note: 'A 1 m wide corridor is enough.' },
        { kind: 'player', x: 50, y: 34, label: 'You' },
        { kind: 'ball', x: 50, y: 26 },
      ],
      paths: [
        { kind: 'ball', points: [[50, 26], [50, 32], [62, 24]], label: 'V-pull: back, then 45° forward', step: 0 },
        { kind: 'ball', points: [[50, 26], [50, 32], [40, 36]], label: 'L-turn: back, then behind leg', step: 1 },
      ],
    },
  },
  {
    id: 'backpack-box-escape',
    name: 'Backpack Box Escape',
    category: 'dribbling',
    difficulty: 'Advanced',
    summary: 'Keep the ball alive inside a tiny box, then explode out through a random gate on a cue.',
    minSpace: 'driveway',
    needs: { ball: true, markers: true, wall: false },
    substitutionTip:
      'Four backpacks (or shoes, bottles, jackets) make a 3×3 m box. Each side is an escape gate.',
    cues: [
      'Dribble inside the box with sole rolls, inside-outside touches and drag-backs, never still.',
      'On the work interval’s rep tap (or every 10 seconds), pick a random side and burst out through it in 2 touches.',
      'Accelerate for 3 big steps past the gate, then turn and come back in.',
      'Use a different move to escape each time: scissors, body feint, Cruyff turn.',
    ],
    mistakes: [
      'Drifting to the edges. Own the middle of the box.',
      'Slow exit. The first two steps decide everything.',
      'Escaping with the same move every rep.',
    ],
    workSeconds: 50,
    restSeconds: 25,
    sets: 4,
    repLabel: 'escapes',
    diagram: {
      objects: [
        { kind: 'marker', x: 35, y: 15, label: 'Bag', note: 'Backpacks are great markers: they won’t roll away.' },
        { kind: 'marker', x: 65, y: 15, label: 'Bag' },
        { kind: 'marker', x: 35, y: 45, label: 'Bag' },
        { kind: 'marker', x: 65, y: 45, label: 'Bag' },
        { kind: 'player', x: 46, y: 34, label: 'You' },
        { kind: 'ball', x: 50, y: 30 },
      ],
      paths: [
        { kind: 'ball', points: [[50, 30], [44, 24], [56, 26], [52, 34], [50, 30], [88, 30]], label: 'Keep alive → escape' },
        { kind: 'run', points: [[46, 34], [42, 28], [54, 30], [50, 34], [84, 32]], label: 'Burst out' },
      ],
    },
  },
  {
    id: 'figure-8-shoes',
    name: 'Figure-8 Shoe Weave',
    category: 'dribbling',
    difficulty: 'Beginner',
    summary: 'Trace a figure-8 around two shoes using only small touches, the classic tight-control loop.',
    minSpace: 'hallway',
    needs: { ball: true, markers: true, wall: false },
    substitutionTip: 'Two shoes placed 1 m apart are your posts. In a bedroom, use rolled socks and slippers.',
    cues: [
      'Use inside-of-foot touches around the first shoe, outside-of-foot touches around the second.',
      'Keep the ball between your feet and the shoe as you turn.',
      'Every lap, reverse direction.',
      'Last 10 seconds: sole-only figure-8.',
    ],
    mistakes: [
      'Looping wide around the shoes.',
      'Touching the ball with one foot only.',
      'Losing rhythm on the turns.',
    ],
    workSeconds: 40,
    restSeconds: 15,
    sets: 4,
    repLabel: 'laps',
    diagram: {
      objects: [
        { kind: 'marker', x: 38, y: 30, label: 'Shoe' },
        { kind: 'marker', x: 62, y: 30, label: 'Shoe', note: 'Shoes ~1 m apart.' },
        { kind: 'player', x: 50, y: 44, label: 'You' },
        { kind: 'ball', x: 50, y: 38 },
      ],
      paths: [
        {
          kind: 'ball',
          points: [[50, 38], [38, 42], [28, 30], [38, 18], [50, 22], [62, 38], [72, 30], [62, 18], [50, 22], [50, 38]],
          label: 'Figure-8',
        },
      ],
    },
  },

  // ───────────────────────── PASSING & WALL WORK ─────────────────────────
  {
    id: 'wall-two-touch',
    name: 'Wall Pass Two-Touch Rhythm',
    category: 'passing',
    difficulty: 'Beginner',
    summary: 'The foundation of passing: control, pass, repeat, alternating feet, against any wall.',
    minSpace: 'living',
    needs: { ball: true, markers: false, wall: true },
    substitutionTip:
      'No smooth wall? A curb, a flipped-over table or a garage door all work. Indoors, use socks against a couch base.',
    cues: [
      'Stand 2–4 m from the wall. Touch 1 controls the ball across your body, touch 2 passes with the inside of the other foot.',
      'Lock your ankle and strike through the middle of the ball.',
      'Plant foot points at the target.',
      'Count clean passes. Reset the count if the ball stops.',
    ],
    mistakes: [
      'Using the toe.',
      'Controlling the ball under your body instead of out in front.',
      'Only using your strong foot to pass.',
    ],
    workSeconds: 45,
    restSeconds: 15,
    sets: 4,
    repLabel: 'passes',
    diagram: {
      objects: [
        { kind: 'wall', x: 10, y: 4, w: 80, h: 4, label: 'Wall' },
        { kind: 'player', x: 50, y: 46, label: 'You', note: '2–4 m from the wall.' },
        { kind: 'ball', x: 50, y: 40 },
      ],
      paths: [
        { kind: 'ball', points: [[50, 40], [44, 9], [44, 40], [56, 40], [56, 9], [50, 40]], label: 'Control across → pass' },
      ],
    },
  },
  {
    id: 'shoe-gate-precision',
    name: 'Shoe Gate Precision Passing',
    category: 'passing',
    difficulty: 'Intermediate',
    summary: 'Pass through a narrow shoe gate into a wall so the rebound comes back through the gate.',
    minSpace: 'living',
    needs: { ball: true, markers: true, wall: true },
    substitutionTip: 'Use two shoes 1 yard apart as a passing gate halfway between you and the wall.',
    cues: [
      'Start with the gate 1 m wide. Shrink it by a shoe-width every set.',
      'Pass along the ground. The ball must not hop.',
      'One-touch the rebound when it comes cleanly back through the gate.',
      'Switch feet every 5 passes.',
    ],
    mistakes: [
      'Leaning back, which makes the ball bobble.',
      'Aiming at the gate instead of through it to a point on the wall.',
      'Too much power. Accuracy first.',
    ],
    workSeconds: 45,
    restSeconds: 20,
    sets: 4,
    repLabel: 'gates',
    diagram: {
      objects: [
        { kind: 'wall', x: 10, y: 4, w: 80, h: 4, label: 'Wall' },
        { kind: 'marker', x: 44, y: 26, label: 'Shoe', note: 'Gate starts 1 yard wide.' },
        { kind: 'marker', x: 56, y: 26, label: 'Shoe' },
        { kind: 'player', x: 50, y: 50, label: 'You' },
        { kind: 'ball', x: 50, y: 45 },
      ],
      paths: [{ kind: 'ball', points: [[50, 45], [50, 9], [50, 45]], label: 'Through the gate & back' }],
    },
  },
  {
    id: 'curb-one-touch-weak-foot',
    name: 'Curb One-Touch Weak Foot',
    category: 'passing',
    difficulty: 'Advanced',
    summary: 'One-touch passes off a low curb using only your weak foot, moving laterally between marker lines.',
    minSpace: 'driveway',
    needs: { ball: true, markers: false, wall: true },
    substitutionTip:
      'A curb returns the ball low and fast, which is perfect for one-touch. On a driveway, the bottom of a garage door works the same.',
    cues: [
      'Weak foot only. No exceptions.',
      'Shuffle sideways 2 steps after every pass so you strike from a new angle.',
      'Open your body to where you are moving next before the ball arrives.',
      'Last set: alternate inside foot / laces driven pass.',
    ],
    mistakes: [
      'Sneaking in a strong-foot touch.',
      'Standing still. Movement is the point.',
      'Swinging the leg instead of punching through.',
    ],
    workSeconds: 50,
    restSeconds: 20,
    sets: 4,
    repLabel: 'passes',
    diagram: {
      objects: [
        { kind: 'wall', x: 8, y: 6, w: 84, h: 3, label: 'Curb', note: 'Low rebound = faster, flatter returns.' },
        { kind: 'player', x: 30, y: 44, label: 'You' },
        { kind: 'ball', x: 32, y: 40 },
      ],
      paths: [
        { kind: 'ball', points: [[32, 40], [40, 9], [50, 40], [58, 9], [68, 40]], label: 'One-touch, moving' },
        { kind: 'run', points: [[30, 44], [48, 44], [66, 44]], label: 'Shuffle 2 steps' },
      ],
    },
  },

  // ───────────────────────── SHOOTING & FINISHING ─────────────────────────
  {
    id: 'bottle-knockdown',
    name: 'Bottle Knockdown Shooting',
    category: 'shooting',
    difficulty: 'Beginner',
    summary: 'Knock down a row of plastic bottles with controlled, low, placed shots.',
    minSpace: 'living',
    needs: { ball: true, markers: true, wall: false },
    indoorNeedsSoftBall: true,
    substitutionTip:
      'Empty plastic bottles are perfect targets. Indoors, shoot rolled socks at toilet-paper rolls instead.',
    cues: [
      'Set 3 bottles in a row 4–6 m away.',
      'Inside-foot placement: plant foot beside the ball, body over it, follow through at the target.',
      'Call your target bottle before every shot.',
      'Reset bottles during rest.',
    ],
    mistakes: [
      'Leaning back, which sends shots over.',
      'Toe-blasting. Place it.',
      'Not resetting your plant foot every shot.',
    ],
    workSeconds: 45,
    restSeconds: 25,
    sets: 4,
    repLabel: 'hits',
    diagram: {
      objects: [
        { kind: 'marker', x: 40, y: 10, label: 'Bottle' },
        { kind: 'marker', x: 50, y: 10, label: 'Bottle', note: 'Call your target before you strike.' },
        { kind: 'marker', x: 60, y: 10, label: 'Bottle' },
        { kind: 'player', x: 50, y: 52, label: 'You' },
        { kind: 'ball', x: 50, y: 46 },
      ],
      paths: [{ kind: 'ball', points: [[50, 46], [60, 11]], label: 'Low placed shot' }],
    },
  },
  {
    id: 'wall-target-volleys',
    name: 'Wall Target Volleys',
    category: 'shooting',
    difficulty: 'Advanced',
    summary: 'Self-fed volleys into chalk or tape targets on a wall: timing, technique, power.',
    minSpace: 'driveway',
    needs: { ball: true, markers: false, wall: true },
    indoorNeedsSoftBall: true,
    substitutionTip:
      'Mark targets with chalk, painter’s tape or a hanging towel. A tennis ball makes timing much harder: great for Academy Pros.',
    cues: [
      'Drop the ball from your hands and volley it before (or just after) it bounces.',
      'Laces, toe down, knee over the ball to keep it low.',
      'Aim for the bottom corners of the target.',
      'Alternate: 3 right foot, 3 left foot, 3 half-volleys.',
    ],
    mistakes: [
      'Leaning back, which skies the ball.',
      'Swinging too early. Watch it onto your foot.',
      'Shooting with tense shoulders.',
    ],
    workSeconds: 45,
    restSeconds: 30,
    sets: 4,
    repLabel: 'targets',
    diagram: {
      objects: [
        { kind: 'wall', x: 10, y: 4, w: 80, h: 5, label: 'Wall' },
        { kind: 'zone', x: 20, y: 10, w: 14, h: 8, label: 'T1', note: 'Tape/chalk target, low left.' },
        { kind: 'zone', x: 66, y: 10, w: 14, h: 8, label: 'T2', note: 'Tape/chalk target, low right.' },
        { kind: 'player', x: 50, y: 50, label: 'You' },
        { kind: 'ball', x: 50, y: 42 },
      ],
      paths: [
        { kind: 'ball', points: [[50, 42], [27, 12]], label: 'Volley low-left', step: 0, air: true },
        { kind: 'ball', points: [[50, 42], [73, 12]], label: 'Volley low-right', step: 1, air: true },
      ],
    },
  },
  {
    id: 'backpack-goal-finishing',
    name: 'Backpack Goal Finishing',
    category: 'shooting',
    difficulty: 'Intermediate',
    summary: 'Dribble at a backpack goal, beat a bottle “defender”, and finish in the corners.',
    minSpace: 'park',
    needs: { ball: true, markers: true, wall: false },
    substitutionTip:
      'Two backpacks 3 paces apart are your goal; a water bottle in front is the defender. Jumpers make great posts too.',
    cues: [
      'Start 15 m out. Dribble at speed toward the bottle defender.',
      'Cut left or right of it, then shoot within two touches.',
      'Aim across the goal into the far corner, low.',
      'Jog back to the start. Shoot with alternate feet each rep.',
    ],
    mistakes: [
      'Taking too many touches before the shot.',
      'Looking down at the moment of striking.',
      'Shooting at the middle of the goal.',
    ],
    workSeconds: 60,
    restSeconds: 30,
    sets: 4,
    repLabel: 'goals',
    diagram: {
      objects: [
        { kind: 'goal', x: 38, y: 4, w: 24, h: 4, label: 'Backpack goal', note: 'Two backpacks ~3 paces apart.' },
        { kind: 'marker', x: 50, y: 28, label: 'Defender', note: 'A bottle plays the last defender.' },
        { kind: 'player', x: 50, y: 54, label: 'You' },
        { kind: 'ball', x: 50, y: 49 },
      ],
      paths: [
        { kind: 'ball', points: [[50, 49], [50, 34], [62, 26], [41, 6]], label: 'Dribble → cut → far corner' },
        { kind: 'run', points: [[50, 54], [50, 38], [64, 28], [60, 18]], label: 'Attack the defender' },
      ],
    },
  },

  // ───────────────────────── SOLO FITNESS & FOOTWORK ─────────────────────────
  {
    id: 'invisible-ladder',
    name: 'Invisible Ladder Footwork',
    category: 'fitness',
    difficulty: 'Beginner',
    summary: 'Agility ladder patterns with no ladder: floor tiles, carpet lines or an imagined grid.',
    minSpace: 'hallway',
    needs: { ball: false, markers: false, wall: false },
    substitutionTip:
      'Use floorboards, tiles or a line of tape as rungs. In a park, lay a jumper down as a single “box”.',
    cues: [
      'Pattern 1: two feet in each box, fast and light.',
      'Pattern 2: in-in-out-out lateral steps.',
      'Pattern 3: icky shuffle (in-in-out, alternating sides).',
      'Arms drive the rhythm. Elbows at 90°.',
    ],
    mistakes: [
      'Landing heavy on your heels.',
      'Looking at your feet the whole time.',
      'Going fast before the pattern is clean.',
    ],
    workSeconds: 30,
    restSeconds: 15,
    sets: 5,
    repLabel: 'runs',
    diagram: {
      objects: [
        { kind: 'zone', x: 14, y: 24, w: 12, h: 12, label: '1' },
        { kind: 'zone', x: 26, y: 24, w: 12, h: 12, label: '2' },
        { kind: 'zone', x: 38, y: 24, w: 12, h: 12, label: '3' },
        { kind: 'zone', x: 50, y: 24, w: 12, h: 12, label: '4' },
        { kind: 'zone', x: 62, y: 24, w: 12, h: 12, label: '5', note: 'Each box = one floor tile or board.' },
        { kind: 'player', x: 8, y: 30, label: 'You' },
      ],
      paths: [
        { kind: 'run', points: [[8, 30], [20, 30], [20, 40], [32, 30], [32, 40], [44, 30], [44, 40], [56, 30], [68, 30], [82, 30]], label: 'In-in-out' },
      ],
    },
  },
  {
    id: 'shadow-defending',
    name: 'Shadow Defending Shuffles',
    category: 'fitness',
    difficulty: 'Intermediate',
    summary: 'Defensive stance, jockey steps and recovery turns against an imaginary attacker.',
    minSpace: 'living',
    needs: { ball: false, markers: false, wall: false },
    substitutionTip:
      'Put a shoe at each side of your space as the touchline. Touch it with your hand to finish each shuffle.',
    cues: [
      'Side-on stance, knees bent, weight on the balls of your feet.',
      'Jockey backward 3 steps, shuffle sideways 3 steps. Never cross your feet.',
      'On every 5th rep, drop step and turn to sprint 3 steps (a recovery run).',
      'Keep your chest up and eyes on the imaginary ball.',
    ],
    mistakes: [
      'Crossing your feet.',
      'Standing square on to the attacker.',
      'Popping up out of your stance between steps.',
    ],
    workSeconds: 30,
    restSeconds: 20,
    sets: 5,
    repLabel: 'reps',
    diagram: {
      objects: [
        { kind: 'marker', x: 14, y: 30, label: 'Line', note: 'Optional: shoe as touchline.' },
        { kind: 'marker', x: 86, y: 30, label: 'Line' },
        { kind: 'player', x: 50, y: 20, label: 'You' },
      ],
      paths: [{ kind: 'run', points: [[50, 20], [50, 34], [20, 34], [20, 24], [80, 24], [80, 40]], label: 'Jockey → shuffle → recover' }],
    },
  },
  {
    id: 'shoe-shuttle-sprints',
    name: 'Shoe-to-Shoe Shuttle Sprints',
    category: 'fitness',
    difficulty: 'Intermediate',
    summary: 'Change-of-direction sprints between makeshift markers to build match sharpness.',
    minSpace: 'driveway',
    needs: { ball: false, markers: true, wall: false },
    substitutionTip: 'Place shoes, bottles or backpacks at 3 m, 6 m and 9 m. Touch the ground beside each marker.',
    cues: [
      'Sprint to marker 1 and back, then marker 2 and back, then marker 3 and back.',
      'Low hips on the turn. Plant the outside foot.',
      'Touch the floor with your hand at each marker.',
      'Walk-back rest is part of the drill. Breathe through your nose.',
    ],
    mistakes: [
      'Rounding the turn instead of stopping and planting.',
      'Standing up tall when decelerating.',
      'Skipping the floor touch.',
    ],
    workSeconds: 30,
    restSeconds: 30,
    sets: 5,
    repLabel: 'shuttles',
    diagram: {
      objects: [
        { kind: 'marker', x: 10, y: 30, label: 'Start' },
        { kind: 'marker', x: 35, y: 30, label: '3 m' },
        { kind: 'marker', x: 60, y: 30, label: '6 m' },
        { kind: 'marker', x: 85, y: 30, label: '9 m', note: 'Backpack works best: it won’t slide.' },
        { kind: 'player', x: 10, y: 38, label: 'You' },
      ],
      paths: [
        { kind: 'run', points: [[10, 36], [35, 36], [10, 40], [60, 40], [10, 44], [85, 44], [10, 48]], label: '3 → 6 → 9 m shuttles' },
      ],
    },
  },
  {
    id: 'skater-hops',
    name: 'Skater Hops & Balance',
    category: 'fitness',
    difficulty: 'Beginner',
    summary: 'Single-leg power and balance for stronger strikes and fewer ankle rolls. Silent enough for a flat.',
    minSpace: 'hallway',
    needs: { ball: false, markers: false, wall: false },
    substitutionTip: 'No equipment at all. A towel on the floor can mark your two landing spots.',
    cues: [
      'Leap sideways from one foot, land softly on the other, and hold for 1 second.',
      'Swing the free leg behind you like a speed skater.',
      'Land with a bent knee over your toes, never caving inward.',
      'Every 5th hop, hold for 3 seconds with eyes closed.',
    ],
    mistakes: [
      'Knee collapsing inward on landing.',
      'Loud landings. Absorb through the hips.',
      'Rushing the hold.',
    ],
    workSeconds: 30,
    restSeconds: 15,
    sets: 4,
    repLabel: 'hops',
    diagram: {
      objects: [
        { kind: 'zone', x: 22, y: 22, w: 14, h: 16, label: 'L', note: 'Left landing spot.' },
        { kind: 'zone', x: 64, y: 22, w: 14, h: 16, label: 'R', note: 'Right landing spot.' },
        { kind: 'player', x: 29, y: 30, label: 'You' },
      ],
      paths: [{ kind: 'run', points: [[29, 30], [50, 18], [71, 30], [50, 18], [29, 30]], label: 'Hop & stick' }],
    },
  },
];

type DrillExtras = Pick<Drill, 'skills' | 'purpose' | 'easier' | 'harder'>;

/** Learning content: which skills each drill builds, why, and how to scale it. */
const EXTRAS: Record<string, DrillExtras> = {
  'sock-juggle-ladder': {
    skills: ['juggling', 'first-touch', 'weak-foot'],
    purpose: 'Juggling teaches your foot to meet the ball softly. That same feel controls long passes and dropping balls in a match.',
    easier: 'Let the socks bounce once on the floor between every touch.',
    harder: 'Switch to a tennis ball, or do the ladder with your weak foot only.',
  },
  'toe-taps-sole-rolls': {
    skills: ['close-control', 'speed', 'scanning'],
    purpose: 'Quick, light contacts build the foot speed you need to keep the ball when a defender closes in.',
    easier: 'Hold onto a chair or wall for balance and go at half speed.',
    harder: 'Call out a colour or number you see on the wall every 5 taps to force your eyes up.',
  },
  'wall-rebound-first-touch': {
    skills: ['first-touch', 'scanning', 'passing'],
    purpose: 'Good players decide where the first touch goes before the ball arrives. This drill makes the shoulder check automatic.',
    easier: 'Stand closer to the wall and pass softer so the rebound is slower.',
    harder: 'Use the outside of your foot for the first touch, or narrow the gates to a ball-width.',
  },
  'drop-and-kill': {
    skills: ['juggling', 'first-touch'],
    purpose: 'Killing a high ball dead wins you time. It is the difference between keeping a long pass and losing it.',
    easier: 'Toss lower (head height) and use only your thigh.',
    harder: 'Toss higher and kill it with your weak foot, then take a touch away immediately.',
  },
  'bottle-slalom': {
    skills: ['close-control', 'weak-foot', 'speed'],
    purpose: 'Weaving through tight gaps with both feet is the core of dribbling past real defenders.',
    easier: 'Move the bottles further apart and walk it first.',
    harder: 'Use only your weak foot, or only the outside of your foot. Time every lap.',
  },
  'hallway-v-pulls': {
    skills: ['turns', 'close-control'],
    purpose: 'The V-pull and L-turn are two of the simplest ways to shake a defender in a tight space.',
    easier: 'Do each move slowly with a pause between the pull and the push.',
    harder: 'Chain them: V-pull right into L-turn left with no stop.',
  },
  'backpack-box-escape': {
    skills: ['turns', 'close-control', 'speed'],
    purpose: 'Matches are won by the first two steps after a move. This drill links skill to an explosive exit.',
    easier: 'Make the box bigger and escape at jogging pace.',
    harder: 'Shrink the box to 2×2 m and escape with your weak foot only.',
  },
  'figure-8-shoes': {
    skills: ['close-control', 'weak-foot'],
    purpose: 'Constant turning with both feet builds the close control you need when you are under pressure.',
    easier: 'Place the shoes further apart for wider turns.',
    harder: 'Bring the shoes to 60 cm apart and use soles only.',
  },
  'wall-two-touch': {
    skills: ['passing', 'first-touch', 'weak-foot'],
    purpose: 'Control-and-pass is the rhythm of real football. Thousands of reps make it automatic.',
    easier: 'Take three touches instead of two and stand closer.',
    harder: 'Go one-touch, alternating feet, from 5 m.',
  },
  'shoe-gate-precision': {
    skills: ['passing', 'first-touch'],
    purpose: 'Passing through gaps is exactly what you do between defenders’ legs in a game.',
    easier: 'Widen the gate to 1.5 m.',
    harder: 'Shrink the gate to a ball-and-a-half and pass with your weak foot.',
  },
  'curb-one-touch-weak-foot': {
    skills: ['weak-foot', 'passing', 'scanning'],
    purpose: 'A reliable weak foot makes you impossible to show onto one side.',
    easier: 'Allow a control touch before each pass.',
    harder: 'Strike from further away and alternate inside foot and laces.',
  },
  'bottle-knockdown': {
    skills: ['shooting', 'passing'],
    purpose: 'Most goals are placed, not blasted. Hitting a small target trains accuracy under control.',
    easier: 'Move closer (3 m) and use a bigger target such as a box.',
    harder: 'Strike first-time from a rolling ball, or from 8 m with your weak foot.',
  },
  'wall-target-volleys': {
    skills: ['shooting', 'juggling', 'weak-foot'],
    purpose: 'Volleys need perfect timing. Training it solo makes match chances feel easy.',
    easier: 'Let the ball bounce once first (half-volley).',
    harder: 'Volley a tennis ball, or volley with your weak foot only.',
  },
  'backpack-goal-finishing': {
    skills: ['shooting', 'close-control', 'speed'],
    purpose: 'Real finishing is dribble, beat a player, shoot. This puts all three together at speed.',
    easier: 'Walk in and shoot from a standing ball.',
    harder: 'Shoot within one touch after the cut, and only count goals in the corners.',
  },
  'invisible-ladder': {
    skills: ['speed', 'balance'],
    purpose: 'Fast, precise footwork helps you adjust your body to every bad bounce and pass.',
    easier: 'Do each pattern walking, saying the rhythm out loud.',
    harder: 'Add a ball: finish each run with a touch past an imaginary defender.',
  },
  'shadow-defending': {
    skills: ['defending', 'speed'],
    purpose: 'Good defending is footwork and patience. This builds the body shape to stop attackers solo.',
    easier: 'Shorter shuffles and no recovery sprint.',
    harder: 'Mirror a video of a dribbling player, or have a friend call directions at random.',
  },
  'shoe-shuttle-sprints': {
    skills: ['speed'],
    purpose: 'Football speed is stopping and starting, not straight lines. Shuttles train exactly that.',
    easier: 'Use only the 3 m and 6 m markers.',
    harder: 'Dribble a ball through the shuttles.',
  },
  'skater-hops': {
    skills: ['balance', 'speed'],
    purpose: 'Single-leg strength gives you a stable standing leg for every pass and shot, and protects your ankles and knees.',
    easier: 'Hop a shorter distance and let the free foot touch down.',
    harder: 'Hop further, and stick each landing for 3 seconds with eyes closed.',
  },
};

const CORE_DRILLS: Drill[] = BASE_DRILLS.map((d) => {
  const extra = EXTRAS[d.id];
  if (!extra) throw new Error(`Missing learning content for drill ${d.id}`);
  return { ...d, ...extra };
});

export const DRILLS: Drill[] = [...CORE_DRILLS, ...MORE_DRILLS];

export const DRILL_MAP: Record<string, Drill> = Object.fromEntries(DRILLS.map((d) => [d.id, d]));

export function getDrill(id: string | undefined): Drill | undefined {
  return id ? DRILL_MAP[id] : undefined;
}

export function drillsByCategory(category: CategoryId): Drill[] {
  return DRILLS.filter((d) => d.category === category);
}
