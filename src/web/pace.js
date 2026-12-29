/** A picture that takes longer than this, in seconds, feels slow. */
const SLOW = 1 / 40;
/** Pictures that are looked at together, and how many of the latest among them are let off: something else may have kept the computer busy. */
const LOOK = 40, LET_OFF = 4;
/** Each step down keeps this much of the width and height, until it is below the least. */
const STEP = 0.8, LEAST = 0.45;
/** Fewer pixels helped if pictures take less than this part of their time; a device is slower than usual if they take more than that. */
const HELPED = 0.92, WORSE = 1.25;

/**
 * Picks the sharpness of the picture. On a slow device fewer pixels are better
 * than a stuttering game, but only if they make it faster: a browser that saves
 * power shows 30 pictures a second, however small they are.
 */
export class Pace {
  constructor() { Object.assign(this, { sharp: 1, limit: SLOW, times: [], trial: null }); }

  /** Takes the time since the last picture; says whether sharp is another now. */
  step(dt) {
    this.times.push(dt);
    if (this.times.length < LOOK) return false;
    const usual = this.times.sort((a, b) => a - b).slice(0, LOOK - LET_OFF).reduce((sum, t) => sum + t, 0) / (LOOK - LET_OFF), before = this.sharp;
    this.times = [];
    this.judge(usual);
    return this.sharp !== before;
  }
  judge(usual) {
    if (this.trial && usual < this.trial.usual * HELPED) this.trial = null;
    if (!this.trial && usual * WORSE * WORSE < this.limit) this.limit = SLOW;
    if (usual <= this.limit) { this.trial = null; return; }
    if (this.sharp > LEAST) { this.trial ||= { usual, sharp: this.sharp }; this.sharp *= STEP; return; }
    if (this.trial) { this.sharp = this.trial.sharp; this.trial = null; }
    this.limit = Math.max(SLOW, usual * WORSE);
  }
}
