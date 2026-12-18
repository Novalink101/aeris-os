# Speed Camera (browser version)

Runs vehicle detection, tracking and speed estimation entirely in the browser using
your phone's camera — no server, so it works as a static GitHub Pages site.

## 1. Get a model

The Python script used a PyTorch weights file (`yolo26m.pt`); browsers can't run that
directly. Export a YOLO model to ONNX instead — a standard COCO-trained model works,
since car/motorcycle/bus/truck are already COCO classes:

```bash
pip install ultralytics
yolo export model=yolov8n.pt format=onnx imgsz=640 opset=12
```

This produces `yolov8n.onnx`. Rename it to `model.onnx` and place it in the same
folder as `index.html`. (A nano model is recommended — phones are far slower than a
desktop GPU; `imgsz=640` must match `MODEL_SIZE` at the top of `app.js`.)

## 2. Deploy to GitHub Pages

1. Create a repo and add `index.html`, `app.js`, and `model.onnx`.
2. Push to GitHub.
3. In the repo: **Settings → Pages → Source → Deploy from branch → main / root**.
4. Open the generated `https://<you>.github.io/<repo>/` URL **on your phone** —
   camera access requires HTTPS, which GitHub Pages provides automatically.

## 3. Using it

1. Tap **Start camera** and allow camera access (it requests the rear camera).
2. Tap **Calibrate road** and tap 4 points on a flat section of road, in order:
   far-left, far-right, near-right, near-left — the same idea as `SRC_ROAD_L` /
   `SRC_ROAD_R` in the original script.
3. Enter the real-world **width** and **visible length** (in metres) of that road
   section before/after tapping — these replace `LANE_WIDTH_M` / `VISIBLE_LENGTH_M`.
4. Detected vehicles get boxes colored green/yellow/red by speed, same thresholds
   as before (60 / 100 km/h).

## What's different from the Python version

- **Tracker**: ByteTrack is Python-only, so this uses a simpler greedy IOU tracker
  (good enough for a single camera angle, less robust through heavy occlusion).
- **Preprocessing**: frames are resized directly to the model's input size rather
  than letterboxed, which can slightly skew boxes if your model's aspect ratio
  differs a lot from your camera's.
- **Backend**: inference runs via `onnxruntime-web` on the WASM backend for broad
  phone compatibility. You can try switching `executionProviders` in `app.js` to
  `["webgl"]` for more speed if your phone's browser supports it well.
- **Performance**: inference is throttled (`INFER_INTERVAL_MS` in `app.js`, default
  150ms) since mobile CPUs can't match a desktop GPU running YOLO-medium at 1280px.
  Lower `MODEL_SIZE`/use `yolov8n` if it's too slow; raise both if your phone handles
  it fine and you want more accuracy.
