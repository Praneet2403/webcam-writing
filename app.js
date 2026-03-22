/* ========================================
   AirDraw — Application Logic
   ======================================== */

// ---- DOM References ----
const videoEl = document.getElementById('video');
const canvasEl = document.getElementById('canvas');
const ctx = canvasEl.getContext('2d');
const loader = document.getElementById('loader');
const trackingStatus = document.getElementById('trackingStatus');
const drawingStatus = document.getElementById('drawingStatus');
const strokeCountEl = document.getElementById('strokeCount');
const brushSizeInput = document.getElementById('brushSize');
const brushSizeLabel = document.getElementById('brushSizeLabel');
const glowIntensityInput = document.getElementById('glowIntensity');
const glowLabel = document.getElementById('glowLabel');
const undoBtn = document.getElementById('undoBtn');
const clearBtn = document.getElementById('clearBtn');
const saveBtn = document.getElementById('saveBtn');
const dismissBtn = document.getElementById('dismissInstructions');
const instructionsPanel = document.getElementById('instructions');
const colorSwatches = document.querySelectorAll('.color-swatch');

// ---- State ----
const state = {
  strokes: [],         // Array of stroke objects { points: [], color, width, glow }
  currentStroke: null,
  isDrawing: false,
  isPinching: false,   // True when thumb + index finger are touching
  smoothX: null,
  smoothY: null,
  color: '#00E5FF',
  brushSize: 5,
  glowIntensity: 18,
  pinchThreshold: 0.06, // Normalized distance threshold for pinch detection
  handDetected: false,
  initialized: false,
  // Fist detection
  isFist: false,
  fistStartTime: null,  // When the fist was first detected
  fistHoldDuration: 1000, // Hold for 1 second to clear
  fistCooldown: false,  // Prevent rapid re-triggering
};

// ---- Utility: Detect Fist Gesture ----
// A fist = all four fingertips (8,12,16,20) are curled below their PIP joints (6,10,14,18)
function isFistGesture(landmarks) {
  const fingerTips = [8, 12, 16, 20];
  const fingerPIPs = [6, 10, 14, 18];

  for (let i = 0; i < fingerTips.length; i++) {
    if (landmarks[fingerTips[i]].y < landmarks[fingerPIPs[i]].y) {
      return false; // This finger is extended, not a fist
    }
  }

  // Also check thumb: tip (4) should be below IP joint (3)
  if (landmarks[4].y < landmarks[3].y) {
    return false;
  }

  return true;
}

// ---- Utility: Toast Notification ----
function showToast(message) {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('visible'), 2000);
}

// ---- Utility: Update Stroke Counter ----
function updateStrokeCount() {
  strokeCountEl.textContent = state.strokes.length;
}

// ---- Color Palette ----
colorSwatches.forEach((swatch) => {
  swatch.addEventListener('click', () => {
    colorSwatches.forEach((s) => s.classList.remove('active'));
    swatch.classList.add('active');
    state.color = swatch.dataset.color;
  });
});

// ---- Brush Size Slider ----
brushSizeInput.addEventListener('input', () => {
  state.brushSize = parseInt(brushSizeInput.value, 10);
  brushSizeLabel.textContent = state.brushSize + 'px';
});

// ---- Glow Intensity Slider ----
glowIntensityInput.addEventListener('input', () => {
  state.glowIntensity = parseInt(glowIntensityInput.value, 10);
  glowLabel.textContent = state.glowIntensity;
});

// ---- Undo ----
function undo() {
  if (state.strokes.length === 0) return;
  state.strokes.pop();
  updateStrokeCount();
  showToast('Stroke undone');
}

// ---- Clear ----
function clearCanvas() {
  state.strokes = [];
  updateStrokeCount();
  showToast('Canvas cleared');
}

// ---- Save ----
function saveCanvas() {
  // Create a clean export canvas (without the hand skeleton)
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = canvasEl.width;
  exportCanvas.height = canvasEl.height;
  const exportCtx = exportCanvas.getContext('2d');

  // Dark background
  exportCtx.fillStyle = '#0a0a12';
  exportCtx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

  // Draw all strokes
  renderStrokes(exportCtx, state.strokes);

  // Download
  const link = document.createElement('a');
  link.download = 'airdraw-' + Date.now() + '.png';
  link.href = exportCanvas.toDataURL('image/png');
  link.click();
  showToast('Image saved!');
}

// ---- Button Handlers ----
undoBtn.addEventListener('click', undo);
clearBtn.addEventListener('click', clearCanvas);
saveBtn.addEventListener('click', saveCanvas);
dismissBtn.addEventListener('click', () => {
  instructionsPanel.classList.add('hidden');
});

// ---- Keyboard Shortcuts ----
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); clearCanvas(); }
  if (e.key === 'z' || e.key === 'Z') undo();
  if (e.key === 's' || e.key === 'S') { e.preventDefault(); saveCanvas(); }
  if (e.key === 'h' || e.key === 'H') {
    instructionsPanel.classList.toggle('hidden');
  }
});

// ---- Rendering: Strokes ----
function renderStrokes(context, strokes) {
  for (const stroke of strokes) {
    if (stroke.points.length < 2) continue;

    context.save();
    context.shadowColor = stroke.color;
    context.shadowBlur = stroke.glow;
    context.strokeStyle = stroke.color;
    context.lineWidth = stroke.width;
    context.lineCap = 'round';
    context.lineJoin = 'round';

    context.beginPath();
    context.moveTo(stroke.points[0].x, stroke.points[0].y);

    // Use quadratic curves for smoother strokes
    for (let i = 1; i < stroke.points.length - 1; i++) {
      const xc = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
      const yc = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
      context.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, xc, yc);
    }

    // Draw the last segment
    const last = stroke.points[stroke.points.length - 1];
    context.lineTo(last.x, last.y);
    context.stroke();
    context.restore();
  }
}

// ---- MediaPipe: Results Handler ----
function onResults(results) {
  // Hide loader on first frame
  if (!state.initialized) {
    state.initialized = true;
    loader.classList.add('hidden');
  }

  // Resize canvas
  canvasEl.width = window.innerWidth;
  canvasEl.height = window.innerHeight;

  // Draw camera feed with dark overlay
  ctx.drawImage(results.image, 0, 0, canvasEl.width, canvasEl.height);
  ctx.fillStyle = 'rgba(10, 10, 18, 0.15)';
  ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);

  // Render existing strokes
  renderStrokes(ctx, state.strokes);

  // Check for hand landmarks
  if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
    const landmarks = results.multiHandLandmarks[0];

    // Update tracking status
    if (!state.handDetected) {
      state.handDetected = true;
      trackingStatus.className = 'badge badge--active';
      trackingStatus.querySelector('.badge-dot').className = 'badge-dot';
      trackingStatus.childNodes[trackingStatus.childNodes.length - 1].textContent = ' Hand Detected';
    }

    // Draw hand skeleton
    drawConnectors(ctx, landmarks, HAND_CONNECTIONS, {
      color: 'rgba(255, 255, 255, 0.12)',
      lineWidth: 1.5,
    });
    drawLandmarks(ctx, landmarks, {
      color: 'rgba(255, 255, 255, 0.5)',
      lineWidth: 1,
      radius: 2,
    });

    // Track index fingertip (landmark 8) and thumb tip (landmark 4)
    const indexTip = landmarks[8];
    const thumbTip = landmarks[4];
    const rawX = indexTip.x * canvasEl.width;
    const rawY = indexTip.y * canvasEl.height;

    // Calculate pinch distance (normalized, 0-1 range)
    const dx = indexTip.x - thumbTip.x;
    const dy = indexTip.y - thumbTip.y;
    const pinchDist = Math.sqrt(dx * dx + dy * dy);
    state.isPinching = pinchDist < state.pinchThreshold;

    // Smooth position with interpolation
    if (state.smoothX === null) {
      state.smoothX = rawX;
      state.smoothY = rawY;
    } else {
      state.smoothX += (rawX - state.smoothX) * 0.45;
      state.smoothY += (rawY - state.smoothY) * 0.45;
    }

    // Draw pinch proximity indicator (arc that fills as fingers get closer)
    const proximityRatio = Math.max(0, 1 - (pinchDist / (state.pinchThreshold * 3)));
    if (proximityRatio > 0) {
      ctx.beginPath();
      ctx.arc(state.smoothX, state.smoothY, state.brushSize + 12, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * proximityRatio));
      ctx.strokeStyle = state.isPinching ? state.color : `rgba(255, 255, 255, ${0.15 + proximityRatio * 0.3})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Draw cursor
    ctx.beginPath();
    ctx.arc(state.smoothX, state.smoothY, state.brushSize + 2, 0, Math.PI * 2);

    if (state.isPinching) {
      // Drawing mode cursor
      ctx.fillStyle = state.color;
      ctx.shadowColor = state.color;
      ctx.shadowBlur = 20;
    } else {
      // Idle cursor
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
    }
    ctx.fill();
    ctx.shadowBlur = 0;

    // Draw a thin ring around cursor
    ctx.beginPath();
    ctx.arc(state.smoothX, state.smoothY, state.brushSize + 6, 0, Math.PI * 2);
    ctx.strokeStyle = state.isPinching ? state.color : 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Handle drawing based on pinch gesture
    if (state.isPinching) {
      if (!state.isDrawing) {
        // Start a new stroke
        state.isDrawing = true;
        state.currentStroke = {
          points: [],
          color: state.color,
          width: state.brushSize,
          glow: state.glowIntensity,
        };
        state.strokes.push(state.currentStroke);
        updateStrokeCount();
      }
      state.currentStroke.points.push({ x: state.smoothX, y: state.smoothY });

      // Update drawing badge
      drawingStatus.className = 'badge badge--visible';
    } else {
      if (state.isDrawing) {
        state.isDrawing = false;
        state.currentStroke = null;
        drawingStatus.className = 'badge badge--hidden';
      }
    }

    // ---- Fist Gesture Detection ----
    const fistDetected = isFistGesture(landmarks);

    if (fistDetected && !state.fistCooldown && state.strokes.length > 0) {
      if (!state.fistStartTime) {
        state.fistStartTime = Date.now();
      }

      const elapsed = Date.now() - state.fistStartTime;
      const progress = Math.min(elapsed / state.fistHoldDuration, 1);

      // Draw fist progress indicator at center of palm (landmark 9)
      const palmX = landmarks[9].x * canvasEl.width;
      const palmY = landmarks[9].y * canvasEl.height;
      const radius = 30;

      // Background circle
      ctx.beginPath();
      ctx.arc(palmX, palmY, radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 77, 106, 0.15)';
      ctx.fill();

      // Progress arc
      ctx.beginPath();
      ctx.arc(palmX, palmY, radius, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * progress));
      ctx.strokeStyle = `rgba(255, 77, 106, ${0.5 + progress * 0.5})`;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Countdown text
      ctx.fillStyle = `rgba(255, 77, 106, ${0.5 + progress * 0.5})`;
      ctx.font = '600 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(Math.ceil((1 - progress) * (state.fistHoldDuration / 1000)) + 's', palmX, palmY);

      // Trigger clear when progress reaches 1
      if (progress >= 1) {
        clearCanvas();
        state.fistStartTime = null;
        state.fistCooldown = true;
        setTimeout(() => { state.fistCooldown = false; }, 1500);
      }
    } else {
      state.fistStartTime = null;
    }
  } else {
    // No hand detected
    if (state.handDetected) {
      state.handDetected = false;
      trackingStatus.className = 'badge badge--inactive';
      trackingStatus.querySelector('.badge-dot').className = 'badge-dot';
      trackingStatus.childNodes[trackingStatus.childNodes.length - 1].textContent = ' No Hand Detected';
    }

    state.isDrawing = false;
    state.currentStroke = null;
    state.smoothX = null;
    state.smoothY = null;
    drawingStatus.className = 'badge badge--hidden';
  }
}

// ---- MediaPipe: Initialize Hands ----
const hands = new Hands({
  locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
});

hands.setOptions({
  maxNumHands: 1,
  modelComplexity: 1,
  minDetectionConfidence: 0.6,
  minTrackingConfidence: 0.5,
});

hands.onResults(onResults);

// ---- Camera: Start ----
const camera = new Camera(videoEl, {
  onFrame: async () => {
    await hands.send({ image: videoEl });
  },
  width: 1280,
  height: 720,
});

camera.start();
