// Owns the drawing canvas: strokes, erasing, undo history and PNG export.

export class DrawingEngine {
  constructor(canvas, maxHistory = 20) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.maxHistory = maxHistory;
    this.history = [];     // ImageData snapshots taken BEFORE each stroke
    this.stroking = false;
    this.last = null;
  }

  // Changing canvas width/height clears it, so only call this when the camera starts.
  resize(w, h) {
    this.canvas.width = w; this.canvas.height = h;
    this.history = [];
  }

  get isStroking() { return this.stroking; }

  beginStroke(x, y, { tool, color, size }) {
    // Snapshot the canvas first so Undo can restore the state before this stroke.
    this.history.push(this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height));
    if (this.history.length > this.maxHistory) this.history.shift();

    const c = this.ctx;
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.lineWidth = size;
    c.strokeStyle = color;
    // destination-out makes new strokes delete existing pixels instead of painting.
    c.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over';

    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + 0.01, y); // zero-length line with round caps = a dot
    c.stroke();
    this.last = { x, y };
    this.stroking = true;
  }

  extendStroke(x, y) {
    if (!this.stroking) return;
    const c = this.ctx;
    c.beginPath();
    c.moveTo(this.last.x, this.last.y);
    c.lineTo(x, y);
    c.stroke();
    this.last = { x, y };
  }

  endStroke() {
    if (!this.stroking) return;
    this.stroking = false;
    this.ctx.globalCompositeOperation = 'source-over'; // always restore the default
  }

  undo() {
    this.endStroke();
    const snap = this.history.pop();
    if (snap) this.ctx.putImageData(snap, 0, 0);
  }

  clear() {
    this.endStroke();
    this.history.push(this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height));
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // Exports ONLY the drawing (transparent background, no webcam).
  // The display is mirrored via CSS, so flip horizontally to match what the user saw.
  exportPNG() {
    const { width: w, height: h } = this.canvas;
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const o = out.getContext('2d');
    o.translate(w, 0); o.scale(-1, 1);
    o.drawImage(this.canvas, 0, 0);

    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `airdraw-${Date.now()}.png`;
    a.click();
  }
}
