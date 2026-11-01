import { GestureTracker } from './gestures.js';
import { DrawingEngine } from './drawing.js';

const $ = (s) => document.querySelector(s);
const video = $('#video'), overlay = $('#overlay'), octx = overlay.getContext('2d');
const engine = new DrawingEngine($('#draw'));
const tracker = new GestureTracker();

const COLORS = ['#22d3ee', '#a3e635', '#facc15', '#fb923c', '#f43f5e', '#c084fc', '#ffffff', '#0f172a'];
const ERASER_SCALE = 3; // eraser is wider than the brush
// Pairs of landmark indices that form the hand skeleton.
const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
               [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];

const state = { mode: 'draw', color: COLORS[0], size: 6, skeleton: true, lostFrames: 0 };
let hands = null;

/* ---------------- UI ---------------- */
function showError(msg) {
  const box = $('#alertBox');
  box.textContent = msg; box.classList.remove('hidden');
}
function setStatus(text, color = '#cbd5e1') {
  const s = $('#status'); s.textContent = text; s.style.color = color;
}
function setMode(m) {
  state.mode = m;
  document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
}
function setColor(c) {
  state.color = c; $('#colorInput').value = c;
  document.querySelectorAll('.swatch').forEach((s) => s.classList.toggle('active', s.dataset.c === c));
  if (state.mode === 'erase') setMode('draw');
}

COLORS.forEach((c) => {
  const b = document.createElement('button');
  b.className = 'swatch'; b.style.background = c; b.dataset.c = c; b.setAttribute('aria-label', `Colour ${c}`);
  b.onclick = () => setColor(c);
  $('#swatches').appendChild(b);
});
setColor(COLORS[0]);

document.querySelectorAll('.mode-btn').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
$('#colorInput').oninput = (e) => setColor(e.target.value);
$('#sizeInput').oninput = (e) => { state.size = +e.target.value; $('#sizeLabel').textContent = `${state.size} px`; };
$('#smoothInput').oninput = (e) => { tracker.smoothing = e.target.value / 100; $('#smoothLabel').textContent = `${e.target.value}%`; };
$('#skeletonToggle').onchange = (e) => (state.skeleton = e.target.checked);
$('#undoBtn').onclick = () => engine.undo();
$('#clearBtn').onclick = () => engine.clear();
$('#saveBtn').onclick = () => engine.exportPNG();
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey) { if (e.key.toLowerCase() === 'z') { e.preventDefault(); engine.undo(); } return; }
  if (e.target.tagName === 'INPUT') return;
  ({ 1: 'draw', 2: 'move', 3: 'erase' })[e.key] && setMode(({ 1: 'draw', 2: 'move', 3: 'erase' })[e.key]);
});

/* ---------------- Camera + MediaPipe ---------------- */
function explainCameraError(err) {
  switch (err.name) {
    case 'NotAllowedError': return 'Camera access was blocked. Allow the camera in your browser’s address bar, then reload.';
    case 'NotFoundError': return 'No camera found. Connect a webcam and try again.';
    case 'NotReadableError': return 'The camera is in use by another app. Close it and try again.';
    default: return `Could not start the camera (${err.name}).`;
  }
}

async function start() {
  $('#startBtn').disabled = true;
  if (!navigator.mediaDevices?.getUserMedia) {
    showError('Camera access needs a secure page. Open this app via https:// or http://localhost.');
    $('#startBtn').disabled = false; return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false,
    });
    video.srcObject = stream;
    await video.play();
  } catch (err) {
    showError(explainCameraError(err)); $('#startBtn').disabled = false; return;
  }

  // Match all canvases to the real camera resolution so landmarks line up exactly.
  const w = video.videoWidth, h = video.videoHeight;
  overlay.width = w; overlay.height = h; engine.resize(w, h);
  $('#stage').style.setProperty('--ar', w / h);

  setStatus('Loading hand model…');
  try {
    hands = new Hands({ locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${f}` });
    hands.setOptions({ maxNumHands: 1, modelComplexity: 1, minDetectionConfidence: 0.7, minTrackingConfidence: 0.6 });
    hands.onResults(onResults);
    await hands.initialize();
  } catch (err) {
    showError('Could not load the hand-tracking model. Check your internet connection and reload.');
    return;
  }
  $('#startCard').classList.add('hidden');
  setStatus('Show your hand');
  loop();
}

async function loop() {
  if (video.readyState >= 2) await hands.send({ image: video });
  requestAnimationFrame(loop);
}

/* ---------------- Per-frame handling ---------------- */
function onResults(results) {
  const { width: W, height: H } = overlay;
  octx.clearRect(0, 0, W, H);
  const lm = results.multiHandLandmarks?.[0];

  if (!lm) {
    // Tolerate a few dropped frames before ending the stroke.
    if (++state.lostFrames > 6) { engine.endStroke(); tracker.reset(); setStatus('No hand detected'); }
    return;
  }
  state.lostFrames = 0;

  const g = tracker.update(lm, W, H);
  const drawing = g.pinching && state.mode !== 'move'; // Move mode never draws
  const tool = state.mode === 'erase' ? 'erase' : 'draw';
  const size = tool === 'erase' ? state.size * ERASER_SCALE : state.size;

  if (drawing) {
    engine.isStroking ? engine.extendStroke(g.x, g.y) : engine.beginStroke(g.x, g.y, { tool, color: state.color, size });
  } else {
    engine.endStroke();
  }

  drawOverlay(lm, g, size, tool, drawing);
  setStatus(drawing ? (tool === 'erase' ? 'Erasing' : 'Drawing') : g.pinching ? 'Pinch (move mode)' : g.openHand ? 'Open hand – hovering' : 'Hand detected',
            drawing ? '#22d3ee' : '#cbd5e1');
}

function drawOverlay(lm, g, size, tool, drawing) {
  const { width: W, height: H } = overlay;

  // Bounding box around the hand shows that tracking is active.
  const xs = lm.map((p) => p.x * W), ys = lm.map((p) => p.y * H), pad = 24;
  octx.setLineDash([8, 6]); octx.lineWidth = 2;
  octx.strokeStyle = drawing ? '#22d3ee' : 'rgba(255,255,255,0.5)';
  octx.strokeRect(Math.min(...xs) - pad, Math.min(...ys) - pad,
                  Math.max(...xs) - Math.min(...xs) + pad * 2, Math.max(...ys) - Math.min(...ys) + pad * 2);
  octx.setLineDash([]);

  if (state.skeleton) {
    octx.strokeStyle = 'rgba(255,255,255,0.6)'; octx.lineWidth = 2;
    BONES.forEach(([a, b]) => { octx.beginPath(); octx.moveTo(xs[a], ys[a]); octx.lineTo(xs[b], ys[b]); octx.stroke(); });
    octx.fillStyle = '#fff';
    lm.forEach((_, i) => { octx.beginPath(); octx.arc(xs[i], ys[i], 3, 0, Math.PI * 2); octx.fill(); });
  }

  // Floating cursor on the smoothed index fingertip; ring size matches the brush.
  const r = Math.max(size / 2, 6);
  octx.beginPath(); octx.arc(g.x, g.y, r, 0, Math.PI * 2);
  octx.fillStyle = tool === 'erase' ? 'rgba(255,255,255,0.25)' : state.color + (drawing ? 'ff' : '66');
  octx.fill();
  octx.lineWidth = 2; octx.strokeStyle = '#fff'; octx.stroke();
}

$('#startBtn').onclick = start;
