// Turns raw MediaPipe landmarks into: a smoothed cursor position + pinch / open-hand flags.
// Landmark indices: 0 wrist, 4 thumb tip, 8 index tip, 9 middle-finger knuckle (MCP).

export class GestureTracker {
  constructor({ smoothing = 0.65, pinchOn = 0.25, pinchOff = 0.35 } = {}) {
    this.smoothing = smoothing; // 0 = raw, 0.9 = very smooth
    this.pinchOn = pinchOn;     // ratio below which a pinch STARTS
    this.pinchOff = pinchOff;   // ratio above which a pinch ENDS (hysteresis)
    this.reset();
  }

  reset() {
    this.sx = null; this.sy = null; this.pinching = false;
  }

  update(lm, w, h) {
    // Convert normalised (0..1) landmarks to canvas pixels.
    const P = (i) => ({ x: lm[i].x * w, y: lm[i].y * h });
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

    /* PINCH: raw thumb-index distance changes with how far the hand is from the camera.
       Dividing by the hand size (wrist -> middle knuckle) makes it distance-independent. */
    const handSize = dist(P(0), P(9)) || 1;
    const ratio = dist(P(4), P(8)) / handSize;

    /* HYSTERESIS: use a tight threshold to start pinching and a looser one to stop,
       so the gesture doesn't flicker on/off near the boundary. */
    this.pinching = this.pinching ? ratio < this.pinchOff : ratio < this.pinchOn;

    /* OPEN HAND: a finger counts as extended when its tip is farther from the wrist
       than its middle joint (PIP). 3+ extended fingers and no pinch = open hand. */
    const extended = [[8, 6], [12, 10], [16, 14], [20, 18]]
      .filter(([tip, pip]) => dist(P(tip), P(0)) > dist(P(pip), P(0)) * 1.1).length;
    const openHand = !this.pinching && extended >= 3;

    /* EMA SMOOTHING: smoothed = prev * s + raw * (1 - s). Removes webcam jitter. */
    const raw = P(8);
    if (this.sx === null) { this.sx = raw.x; this.sy = raw.y; }
    else {
      this.sx = this.sx * this.smoothing + raw.x * (1 - this.smoothing);
      this.sy = this.sy * this.smoothing + raw.y * (1 - this.smoothing);
    }

    return { x: this.sx, y: this.sy, pinching: this.pinching, openHand, ratio };
  }
}
