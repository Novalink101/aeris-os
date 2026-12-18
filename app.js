/* ===================== CONFIG ===================== */
const MODEL_PATH   = "./model.onnx";   // put your exported YOLO ONNX file here
const MODEL_SIZE   = 640;              // must match the imgsz used at export time
const IOU_NMS      = 0.45;
const CLASSES      = {2:"Car", 3:"Motorcycle", 5:"Bus", 7:"Truck"}; // COCO ids
const HISTORY_LEN  = 25;
const MIN_TRACK_FRAMES   = 5;
const MAX_PLAUSIBLE_KPH  = 290;
const MIN_PLAUSIBLE_KPH  = 2;
const SPEED_GREEN  = 60;
const SPEED_YELLOW = 100;
const TRACK_IOU_MATCH   = 0.3;
const TRACK_MAX_MISSED  = 10;
const INFER_INTERVAL_MS = 150; // throttle inference; canvas redraw still runs every frame

/* ===================== STATE ===================== */
const video  = document.getElementById("video");
const canvas = document.getElementById("canvas");
const ctx    = canvas.getContext("2d");
const statusEl = document.getElementById("status");
const btnStart = document.getElementById("btnStart");
const btnCalib = document.getElementById("btnCalib");
const btnReset = document.getElementById("btnReset");
const roadWIn  = document.getElementById("roadW");
const roadLIn  = document.getElementById("roadL");
const confIn   = document.getElementById("confIn");

const offCanvas = document.createElement("canvas");
offCanvas.width = MODEL_SIZE; offCanvas.height = MODEL_SIZE;
const offCtx = offCanvas.getContext("2d");

let session = null;
let tracks = new Map();   // id -> track
let nextId = 1;
let calibrating = false;
let calibPoints = [];     // image-space points being tapped
let homography = null;    // 3x3 array, image -> BEV
let bevScale = 10;        // px per metre in BEV space, derived at calibration time
let lastInferT = 0;
let latestDets = [];      // detections drawn on every frame between inferences

/* ===================== CAMERA ===================== */
btnStart.addEventListener("click", startCamera);

async function startCamera(){
  try{
    statusEl.textContent = "Requesting camera…";
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });
    video.srcObject = stream;
    await video.play();
    canvas.width  = video.videoWidth;
    canvas.height = video.videoHeight;
    btnStart.disabled = true;
    btnCalib.disabled = false;
    btnReset.disabled = false;
    await loadModel();
    requestAnimationFrame(loop);
  }catch(err){
    statusEl.textContent = "Camera error: " + err.message;
  }
}

async function loadModel(){
  statusEl.textContent = "Loading model…";
  try{
    session = await ort.InferenceSession.create(MODEL_PATH, { executionProviders: ["wasm"] });
    statusEl.textContent = "Model loaded. Tap \"Calibrate road\" and mark 4 points on a flat road section (far-left, far-right, near-right, near-left), in that order.";
  }catch(err){
    statusEl.textContent = "Could not load " + MODEL_PATH + " — export a YOLO model to ONNX and place it next to index.html. (" + err.message + ")";
  }
}

/* ===================== CALIBRATION ===================== */
btnCalib.addEventListener("click", () => {
  calibrating = true;
  calibPoints = [];
  homography = null;
  statusEl.textContent = "Calibration: tap far-left, far-right, near-right, near-left of a flat road section.";
});
btnReset.addEventListener("click", () => {
  homography = null; calibPoints = []; calibrating = false;
  statusEl.textContent = "Calibration cleared.";
});

canvas.addEventListener("pointerdown", (e) => {
  if (!calibrating) return;
  const rect = canvas.getBoundingClientRect();
  const sx = canvas.width / rect.width, sy = canvas.height / rect.height;
  const x = (e.clientX - rect.left) * sx;
  const y = (e.clientY - rect.top) * sy;
  calibPoints.push([x, y]);
  if (calibPoints.length === 4){
    const w = parseFloat(roadWIn.value) || 7;
    const l = parseFloat(roadLIn.value) || 30;
    bevScale = 12; // px per metre in the synthetic bird's-eye plane
    const dst = [[0,0],[w*bevScale,0],[w*bevScale,l*bevScale],[0,l*bevScale]];
    homography = solveHomography(calibPoints, dst);
    calibrating = false;
    statusEl.textContent = "Calibrated for " + w + "m wide / " + l + "m visible road section.";
  }
});

// Direct Linear Transform for a 4-point homography (image pts -> dst pts)
function solveHomography(src, dst){
  const A = [], b = [];
  for (let i = 0; i < 4; i++){
    const [x, y] = src[i], [X, Y] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -x*X, -y*X]); b.push(X);
    A.push([0, 0, 0, x, y, 1, -x*Y, -y*Y]); b.push(Y);
  }
  const h = solveLinear(A, b); // 8 unknowns, h33 = 1
  return [[h[0],h[1],h[2]], [h[3],h[4],h[5]], [h[6],h[7],1]];
}
function solveLinear(A, b){
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++){
    let piv = col;
    for (let r = col+1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const pv = M[col][col] || 1e-12;
    for (let c = col; c <= n; c++) M[col][c] /= pv;
    for (let r = 0; r < n; r++){
      if (r === col) continue;
      const f = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map(row => row[n]);
}
function applyH(H, x, y){
  const X = H[0][0]*x + H[0][1]*y + H[0][2];
  const Y = H[1][0]*x + H[1][1]*y + H[1][2];
  const W = H[2][0]*x + H[2][1]*y + H[2][2];
  return [X / W, Y / W];
}

/* ===================== DETECTION ===================== */
async function runInference(){
  offCtx.drawImage(video, 0, 0, MODEL_SIZE, MODEL_SIZE); // direct resize, no letterbox
  const img = offCtx.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE).data;
  const chw = new Float32Array(3 * MODEL_SIZE * MODEL_SIZE);
  const plane = MODEL_SIZE * MODEL_SIZE;
  for (let i = 0; i < plane; i++){
    chw[i]           = img[i*4]   / 255;  // R
    chw[plane + i]   = img[i*4+1] / 255;  // G
    chw[2*plane + i] = img[i*4+2] / 255;  // B
  }
  const tensor = new ort.Tensor("float32", chw, [1, 3, MODEL_SIZE, MODEL_SIZE]);
  const inputName = session.inputNames[0];
  const outputs = await session.run({ [inputName]: tensor });
  const out = outputs[session.outputNames[0]];
  return decode(out);
}

// Handles the standard Ultralytics ONNX export shape [1, 84, N]
function decode(out){
  const data = out.data;
  const dims = out.dims; // [1, 84, N] expected
  const numAttr = dims[1], N = dims[2];
  const confThresh = parseFloat(confIn.value) || 0.4;
  const sx = canvas.width / MODEL_SIZE, sy = canvas.height / MODEL_SIZE;
  const byClass = {};
  for (let i = 0; i < N; i++){
    let bestScore = 0, bestCls = -1;
    for (const clsId of Object.keys(CLASSES)){
      const row = 4 + Number(clsId);
      if (row >= numAttr) continue;
      const score = data[row*N + i];
      if (score > bestScore){ bestScore = score; bestCls = Number(clsId); }
    }
    if (bestScore < confThresh || bestCls === -1) continue;
    const cx = data[0*N+i], cy = data[1*N+i], w = data[2*N+i], h = data[3*N+i];
    const x1 = (cx - w/2) * sx, y1 = (cy - h/2) * sy;
    const x2 = (cx + w/2) * sx, y2 = (cy + h/2) * sy;
    (byClass[bestCls] ||= []).push({ x1, y1, x2, y2, score: bestScore, cls: bestCls });
  }
  let dets = [];
  for (const cls in byClass) dets = dets.concat(nms(byClass[cls], IOU_NMS));
  return dets;
}

function iou(a, b){
  const x1 = Math.max(a.x1,b.x1), y1 = Math.max(a.y1,b.y1);
  const x2 = Math.min(a.x2,b.x2), y2 = Math.min(a.y2,b.y2);
  const inter = Math.max(0,x2-x1) * Math.max(0,y2-y1);
  const areaA = (a.x2-a.x1)*(a.y2-a.y1), areaB = (b.x2-b.x1)*(b.y2-b.y1);
  return inter / (areaA + areaB - inter + 1e-6);
}
function nms(boxes, thresh){
  boxes.sort((a,b) => b.score - a.score);
  const keep = [];
  while (boxes.length){
    const best = boxes.shift();
    keep.push(best);
    boxes = boxes.filter(b => iou(best, b) < thresh);
  }
  return keep;
}

/* ===================== TRACKING + SPEED ===================== */
function updateTracks(dets){
  const used = new Set();
  for (const [id, t] of tracks){
    let bestIou = 0, bestDet = -1;
    dets.forEach((d, i) => {
      if (used.has(i)) return;
      const v = iou(t.bbox, d);
      if (v > bestIou){ bestIou = v; bestDet = i; }
    });
    if (bestIou > TRACK_IOU_MATCH){
      used.add(bestDet);
      applyDetToTrack(t, dets[bestDet]);
      t.missed = 0;
    } else {
      t.missed++;
    }
  }
  dets.forEach((d, i) => {
    if (used.has(i)) return;
    const t = newTrack(d.cls);
    applyDetToTrack(t, d);
    tracks.set(nextId++, t);
  });
  for (const [id, t] of tracks) if (t.missed > TRACK_MAX_MISSED) tracks.delete(id);
}

function newTrack(cls){
  return { cls, bbox:null, bevHist:[], speedHist:[], framesTracked:0,
           kph:null, maxKph:0, missed:0 };
}

function applyDetToTrack(t, d){
  t.bbox = d; t.cls = d.cls; t.framesTracked++;
  if (homography){
    const cx = (d.x1 + d.x2) / 2, by = d.y2; // bottom-center, where tires meet road
    const [bx, by2] = applyH(homography, cx, by);
    const now = performance.now();
    t.bevHist.push([bx, by2, now]);
    if (t.bevHist.length > HISTORY_LEN + 1) t.bevHist.shift();
    if (t.bevHist.length >= 2){
      const [bx0,by0,t0] = t.bevHist[0];
      const [bx1,by1,t1] = t.bevHist[t.bevHist.length-1];
      const elapsedS = (t1 - t0) / 1000;
      if (elapsedS > 0){
        const distM = Math.hypot(bx1-bx0, by1-by0) / bevScale;
        const rawKph = (distM / elapsedS) * 3.6;
        if (rawKph > MIN_PLAUSIBLE_KPH && rawKph < MAX_PLAUSIBLE_KPH){
          t.speedHist.push(rawKph);
          if (t.speedHist.length > HISTORY_LEN) t.speedHist.shift();
          t.kph = t.speedHist.reduce((a,b)=>a+b,0) / t.speedHist.length;
          t.maxKph = Math.max(t.maxKph, t.kph);
        }
      }
    }
  }
}

function speedColor(kph){
  if (kph < SPEED_GREEN) return "#36d865";
  if (kph < SPEED_YELLOW) return "#f2c13d";
  return "#ef4b4b";
}

/* ===================== RENDER LOOP ===================== */
async function loop(ts){
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  if (session && !calibrating && ts - lastInferT > INFER_INTERVAL_MS){
    lastInferT = ts;
    try{
      latestDets = await runInference();
      updateTracks(latestDets);
    }catch(err){
      statusEl.textContent = "Inference error: " + err.message;
    }
  }

  for (const [id, t] of tracks){
    if (!t.bbox || t.missed > 0) continue;
    const showSpeed = t.kph !== null && t.framesTracked >= MIN_TRACK_FRAMES;
    const color = showSpeed ? speedColor(t.kph) : "#b4b4b4";
    const { x1, y1, x2, y2 } = t.bbox;
    ctx.strokeStyle = color; ctx.lineWidth = 2;
    ctx.strokeRect(x1, y1, x2-x1, y2-y1);
    const label = showSpeed ? `${CLASSES[t.cls]} (${t.kph.toFixed(0)} km/h)` : CLASSES[t.cls];
    ctx.font = "13px ui-monospace, monospace";
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = "rgba(10,14,11,0.85)";
    ctx.fillRect(x1, y1-20, tw+8, 18);
    ctx.fillStyle = color;
    ctx.fillText(label, x1+4, y1-6);
  }

  if (calibPoints.length){
    ctx.fillStyle = "#4fe08a";
    calibPoints.forEach(([x,y]) => { ctx.beginPath(); ctx.arc(x,y,5,0,7); ctx.fill(); });
    if (calibPoints.length > 1){
      ctx.strokeStyle = "#4fe08a"; ctx.beginPath();
      calibPoints.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
      ctx.stroke();
    }
  }

  requestAnimationFrame(loop);
}
