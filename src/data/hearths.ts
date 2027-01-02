/* Going from one hearth to another: how near is at a fire, and how long it takes to leave. */

export const HEARTHS = {
  /** Metres from a fire within which someone has been at it. */
  near: 5,
  /** Metres above or below its floor that still count. Under the pier, or over it on an eagle, does not. */
  level: 1.5,
  /** Metres behind the log at a fire where they come to stand. */
  behind: 0.75,
  /** Turns round the fire from there, in radians, to try one after another until there is room. */
  sides: [0, 0.75, -0.75, 1.3, -1.3],
  /** Seconds from reaching for the fire to being gone. The screen goes dark in this time. */
  leaves: 0.9,
} as const;
