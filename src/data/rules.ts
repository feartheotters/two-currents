/* ================================================================== */
/*  Tunable numbers. Balance and feel live here, not in the engine.    */
/* ================================================================== */

/** Character motor. Tuned for a responsive third-person feel. */
export const MOTOR = {
  walkSpeed: 1.65,
  runSpeed: 3.7,
  sprintSpeed: 6.1,
  /** Ground acceleration and braking, m/s². Top run speed in about 0.16 s. */
  accel: 24,
  decel: 21,
  airAccel: 7,
  /** How fast the body turns to face its heading, rad/s. */
  turnRate: 11.5,
  gravity: 21,
  jumpSpeed: 5.75,
  /** Releasing jump early caps upward speed, for short hops. */
  jumpCutSpeed: 2.6,
  coyoteTime: 0.12,
  jumpBuffer: 0.14,
  stepUp: 0.4,
  /** Steepest climbable rise per metre moved. */
  maxSlope: 1.15,
  radius: 0.35,
  wadeDepth: 0.95,
  wadeDrag: 0.6,
  swimSpeed: 1.7,
  swimSubmerge: 1.28,
  /** Paddling hard, with Run on. */
  canoeSpeed: 4.6,
  canoeCruise: 3.4,
  canoeDraft: 0.4,
  npcWalkSpeed: 1.45,
  npcHurrySpeed: 3.2,
} as const;

/**
 * A dugout is heavy. It gathers way over several strokes, runs on when the paddle rests, and turns only as fast as
 * strokes on one side can push it round. Metres, seconds and radians.
 */
export const BOAT = {
  /** How the water slows the hull going forward: a share of its speed, and a share of its square. */
  drag: 0.09,
  dragSquare: 0.05,
  /** How fast sliding sideways dies away. The keel is shallow, so a turning boat skids a little. */
  sideDrag: 1.5,
  spinDrag: 1.3,
  /** Push of steady strokes on one side, rad/s². Against `spinDrag`, about 0.7 rad/s at most. */
  spinPush: 0.95,
  /** How far a stroke on either side swings the bow while going straight. */
  sway: 0.1,
  backPush: 1.1,
  /** Seconds from one stroke to the next, at ease and at full effort. */
  stroke: [1.45, 0.92],
  /** Strokes on one side before changing over, going straight. */
  each: 2,
  /** The change of side, as a share of a stroke. */
  cross: 0.3,
  /** Off this far from the way asked for, in radians, every stroke goes on the outside of the turn. */
  sweepFrom: 0.16,
  /** How close along the side a bank, a deck or a ladder has to be to step out to. */
  reach: 0.95,
  /** How far off the paddler looks for somewhere to land. */
  shore: 14,
  /** Slow enough to stand up in. */
  still: 0.4,
} as const;

/** Lily pads. Metres, seconds and radians. The broad leaves of the giant lilies here hold a grown person. */
export const PAD = {
  /** Radii of the leaves, dealt out in turn. */
  radius: [0.7, 0.82, 0.94, 1.06, 1.18],
  /** Water needed under one before it floats. */
  floats: 0.12,
  /** The leaf rides this far above the water, and this far below it under someone's feet. Its rim keeps the water out. */
  rides: 0.045,
  sinks: 0.02,
  /** Rise for each metre across, with someone right at the edge. */
  tilts: 0.055,
  /** Someone falling faster than this, about two metres' drop, goes through. */
  breaks: 9,
  /** Swimmers keep this far from the edge, and are turned aside this fast. */
  clear: 0.5,
  turnsAside: 2.4,
  /** How near the edge has to be to take hold of it. */
  reach: 1.15,
  /** Climbing on takes this long, and ends this far in from the edge. */
  seconds: 3,
  stand: 0.85,
} as const;

export const CAMERA = {
  /** Further back on the eagle. */
  wings: 4.5,
  distance: 5.2,
  minDistance: 1.4,
  maxDistance: 11,
  height: 1.55,
  pitch: 0.28,
  minPitch: -0.35,
  maxPitch: 1.15,
  /** Position smoothing rate. Higher is tighter. */
  follow: 12,
  mouseSensitivity: 0.0026,
  touchSensitivity: 0.0052,
  indoorDistance: 2.6,
  /** The close-up on someone answering the player. Angles in radians, lengths in metres, times in seconds. */
  talk: { distance: 1.12, angle: 0.5, rise: 0.06, aim: -0.02, reach: 4, easeIn: 0.55, easeOut: 0.7 },
} as const;

export const CLOCK = {
  startHour: 6,
  /** Real seconds per in-game day at normal speed. */
  dayLengthSec: 600,
  /** Time multiplier while the player rests. */
  restSpeed: 24,
  sunrise: 5.75,
  sunset: 18.25,
} as const;

export const WATER = {
  startLevel: 0,
  /** Rise during the daylight hours of day 1, 2 and 3. */
  dailyRise: [1.1, 1.0, 0.9],
  riseStartHour: 6,
  riseEndHour: 18,
  /** The solstice flood crests at the end of this day. */
  peakDay: 3,
  /** The water stands at its height this long, then falls this fast, down to this level. */
  standHours: 12,
  fallPerHour: 0.04,
  restLevel: 1.2,
} as const;

export const RULES = {
  resonanceGoal: 6,
  trustGoal: 1,
  inventoryMax: 6,
  interactRange: 2.2,
  targetRange: 9,
  clueReadResonance: 2,
  clueMisreadLonging: 1,
  companionReadResonance: 2,
  nearMissResonance: 1,
  nearMissRange: 14,
  swimEnduranceSec: 7,
  /** Climbing rock tires as swimming does. Coming down takes this share of that, and holding still this share. */
  climbEnduranceSec: 7,
  climbDownShare: 0.5,
  climbHoldShare: 0.25,
  /** Climbers hear that their arms are tiring when they have this much left. */
  climbWarns: 1.5,
  sprintEnduranceSec: 60,
  restEndurancePerHour: 1.6,
  forageEndurance: 1,
  greetRange: 4.5,
  greetCooldownSec: 40,
  /** A person this near is greeted when tapped. They stop waiting once the player is this far off. */
  hailRange: 8,
  hailLeave: 12,
  /** Sent somewhere by a double click, the player walks if it is nearer than this, and runs if not. */
  strollMetres: 5,
  chatSeconds: 6,
} as const;

export const NEEDS = {
  /** Fraction lost per in-game hour. */
  restDecay: 0.055,
  hungerDecay: 0.085,
  socialDecay: 0.07,
  low: 0.28,
  restGain: 0.4,
  eatGain: 0.9,
  chatGain: 0.35,
} as const;

/** Fixed seed for the world layout, so the map is the same in every game. */
export const WORLD_SEED = 1300;
