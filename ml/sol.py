#!/usr/bin/env python3
import base64
import json
import os
import socketserver
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from typing import List, Optional, Tuple

import cv2
import face_recognition
import numpy as np

try:
    from pymongo import MongoClient  # type: ignore
except ImportError:
    MongoClient = None  # type: ignore

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
IMAGE_DIR = os.environ.get("AUTHORIZED_IMAGE_DIR", os.path.join(ROOT_DIR, "src", "Image")).strip()
USE_MONGO_UPLOADS = os.environ.get("USE_MONGO_UPLOADS", "true").strip().lower() == "true"
MONGODB_URI = os.environ.get("MONGODB_URI", "").strip()
MONGODB_DB = os.environ.get("MONGODB_DB_NAME", "home_automation").strip()

HOST = os.environ.get("CAMERA_BACKEND_HOST", "127.0.0.1").strip()
PORT = int(os.environ.get("CAMERA_BACKEND_PORT", "8080"))
CAMERA_INDEX = int(os.environ.get("CAMERA_INDEX", "0"))
MAX_CAMERA_INDEX = int(os.environ.get("MAX_CAMERA_INDEX", "5"))
CAMERA_WIDTH = int(os.environ.get("CAMERA_WIDTH", "1280"))
CAMERA_HEIGHT = int(os.environ.get("CAMERA_HEIGHT", "720"))
CAMERA_FPS = int(os.environ.get("CAMERA_FPS", "24"))
JPEG_QUALITY = int(os.environ.get("CAMERA_JPEG_QUALITY", "92"))
FACE_TOLERANCE = float(os.environ.get("FACE_TOLERANCE", "0.60"))
KNOWN_FACES_REFRESH_SECONDS = float(os.environ.get("KNOWN_FACES_REFRESH_SECONDS", "20"))
RECOGNITION_EVERY_N_FRAMES = int(os.environ.get("RECOGNITION_EVERY_N_FRAMES", "2"))
DETECTION_SCALE = float(os.environ.get("DETECTION_SCALE", "0.50"))
STREAM_FPS = int(os.environ.get("STREAM_FPS", str(CAMERA_FPS)))
RECOGNITION_FPS = float(os.environ.get("RECOGNITION_FPS", "6"))
ENCODE_DOWNSCALE = float(os.environ.get("ENCODE_DOWNSCALE", "1.0"))

_frame_lock = threading.Lock()
_latest_jpeg: bytes = b""
_raw_lock = threading.Lock()
_latest_frame_bgr: Optional[np.ndarray] = None
_status_lock = threading.Lock()
_latest_status = {
    "authorized": None,
    "name": "No face",
    "timestamp": "",
    "detections": [],
    "camera": "DISCONNECTED",
    "knownFaces": 0,
}
_known_lock = threading.Lock()
_known_encodings: List[np.ndarray] = []
_known_names: List[str] = []


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _replace_known(encodings: List[np.ndarray], names: List[str]):
    with _known_lock:
        _known_encodings.clear()
        _known_encodings.extend(encodings)
        _known_names.clear()
        _known_names.extend(names)
    with _status_lock:
        _latest_status["knownFaces"] = len(names)


def _snapshot_known() -> Tuple[List[np.ndarray], List[str]]:
    with _known_lock:
        return list(_known_encodings), list(_known_names)


def _update_status(authorized: Optional[bool], name: str, detections: Optional[list] = None, camera: Optional[str] = None):
    with _status_lock:
        _latest_status["authorized"] = authorized
        _latest_status["name"] = name
        _latest_status["timestamp"] = _utc_now_iso()
        _latest_status["detections"] = detections or []
        if camera is not None:
            _latest_status["camera"] = camera


def _load_faces_from_folder(folder: str) -> Tuple[List[np.ndarray], List[str]]:
    encodings: List[np.ndarray] = []
    names: List[str] = []
    if not os.path.isdir(folder):
        print(f"[sol.py] Authorized folder not found: {folder}")
        return encodings, names

    for filename in os.listdir(folder):
        if not filename.lower().endswith((".jpg", ".jpeg", ".png")):
            continue
        path = os.path.join(folder, filename)
        try:
            img_bgr = cv2.imread(path, cv2.IMREAD_COLOR)
            if img_bgr is None:
                continue
            img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
            vectors = face_recognition.face_encodings(np.ascontiguousarray(img_rgb, dtype=np.uint8))
            if not vectors:
                continue
            encodings.append(vectors[0])
            names.append(os.path.splitext(filename)[0] or "unknown")
        except Exception as exc:
            print(f"[sol.py] skip {filename}: {exc}")
    print(f"[sol.py] Loaded {len(names)} authorized face(s) from {folder}")
    return encodings, names


def _data_url_to_bgr(image_url: str):
    if not image_url.startswith("data:image/"):
        return None
    try:
        _, b64 = image_url.split(",", 1)
        arr = np.frombuffer(base64.b64decode(b64), dtype=np.uint8)
        return cv2.imdecode(arr, cv2.IMREAD_COLOR)
    except Exception:
        return None


def _load_faces_from_mongo() -> Tuple[List[np.ndarray], List[str]]:
    if not USE_MONGO_UPLOADS or not MONGODB_URI or MongoClient is None:
        return [], []
    encodings: List[np.ndarray] = []
    names: List[str] = []
    client = None
    try:
        client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
        rows = list(client[MONGODB_DB]["faceauthorizations"].find({"active": True}, {"label": 1, "faceDescriptor": 1, "imageUrl": 1}))
        for row in rows:
            label = str(row.get("label") or "unknown").strip() or "unknown"
            descriptor = row.get("faceDescriptor")
            if isinstance(descriptor, list) and len(descriptor) == 128:
                try:
                    encodings.append(np.asarray(descriptor, dtype=np.float64))
                    names.append(label)
                    continue
                except Exception:
                    pass
            image_url = str(row.get("imageUrl") or "")
            if not image_url:
                continue
            img_bgr = _data_url_to_bgr(image_url)
            if img_bgr is None:
                continue
            img_rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
            vectors = face_recognition.face_encodings(np.ascontiguousarray(img_rgb, dtype=np.uint8))
            if vectors:
                encodings.append(vectors[0])
                names.append(label)
    except Exception as exc:
        print(f"[sol.py] Mongo face load failed: {exc}")
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass
    if encodings:
        print(f"[sol.py] Loaded {len(names)} face(s) from Mongo uploads")
    return encodings, names


def _camera_indices() -> List[int]:
    return [CAMERA_INDEX] + [i for i in range(MAX_CAMERA_INDEX + 1) if i != CAMERA_INDEX]


def _open_camera_once():
    backends = [cv2.CAP_DSHOW, None] if os.name == "nt" else [None]
    for idx in _camera_indices():
        for backend in backends:
            cap = cv2.VideoCapture(idx, backend) if backend is not None else cv2.VideoCapture(idx)
            if not cap.isOpened():
                cap.release()
                continue
            try:
                cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
                cap.set(cv2.CAP_PROP_FPS, CAMERA_FPS)
                cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                cap.set(cv2.CAP_PROP_FRAME_WIDTH, CAMERA_WIDTH)
                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, CAMERA_HEIGHT)
            except Exception:
                pass
            ok, frame = cap.read()
            if ok and frame is not None:
                print(f"[sol.py] Using camera index={idx} backend={backend if backend is not None else 'default'}")
                return cap
            cap.release()
    return None


def _refresh_known_faces():
    folder_enc, folder_names = _load_faces_from_folder(IMAGE_DIR)
    mongo_enc, mongo_names = _load_faces_from_mongo()
    _replace_known(folder_enc + mongo_enc, folder_names + mongo_names)


def _process_loop():
    global _latest_jpeg
    _update_status(None, "Opening camera", camera="DISCONNECTED")
    cap = None
    last_refresh = 0.0
    frame_no = 0
    last_detections: List[dict] = []
    last_status_auth: Optional[bool] = None
    last_status_name = "No face"
    last_encode_at = 0.0

    while True:
        now = time.time()
        if now - last_refresh >= KNOWN_FACES_REFRESH_SECONDS:
            _refresh_known_faces()
            last_refresh = now

        if cap is None:
            cap = _open_camera_once()
            if cap is None:
                _update_status(None, "Camera not found", camera="DISCONNECTED")
                time.sleep(1.0)
                continue
            _update_status(None, "No face", camera="ACTIVE")

        ok, frame = cap.read()
        if not ok or frame is None:
            _update_status(None, "Camera read failed", camera="DISCONNECTED")
            try:
                cap.release()
            except Exception:
                pass
            cap = None
            time.sleep(0.05)
            continue

        with _raw_lock:
            _latest_frame_bgr = frame

        # Encode at a steady rate for smooth MJPEG.
        if STREAM_FPS > 0:
            min_dt = 1.0 / float(STREAM_FPS)
            if now - last_encode_at < min_dt:
                continue
            last_encode_at = now

        frame_no += 1
        # Keep native details for better landmark/encoding quality.

        if frame_no % max(RECOGNITION_EVERY_N_FRAMES, 1) == 0:
            small = cv2.resize(frame, (0, 0), fx=DETECTION_SCALE, fy=DETECTION_SCALE)
            rgb_small = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
            rgb_small = np.ascontiguousarray(rgb_small, dtype=np.uint8)

            try:
                face_locations = face_recognition.face_locations(
                    rgb_small, number_of_times_to_upsample=1, model="hog"
                )
                face_encodings = face_recognition.face_encodings(rgb_small, face_locations)
            except Exception:
                face_locations, face_encodings = [], []

            known_encodings, known_names = _snapshot_known()
            status_auth: Optional[bool] = None
            status_name = "No face"
            detections: List[dict] = []

            for enc, loc in zip(face_encodings, face_locations):
                matches = face_recognition.compare_faces(known_encodings, enc, tolerance=FACE_TOLERANCE)
                distances = face_recognition.face_distance(known_encodings, enc) if known_encodings else []
                authorized = False
                name = "UNKNOWN"
                if len(distances) > 0:
                    best = int(np.argmin(distances))
                    if matches[best]:
                        authorized = True
                        name = known_names[best]

                status_auth = authorized
                status_name = name
                top, right, bottom, left = loc
                top = int(top / DETECTION_SCALE)
                right = int(right / DETECTION_SCALE)
                bottom = int(bottom / DETECTION_SCALE)
                left = int(left / DETECTION_SCALE)

                detections.append(
                    {
                        "authorized": authorized,
                        "name": name if authorized else "Unknown",
                        "box": {"top": top, "left": left, "right": right, "bottom": bottom},
                    }
                )

            last_detections = detections
            last_status_auth = status_auth
            last_status_name = status_name
            _update_status(last_status_auth, last_status_name, last_detections, camera="ACTIVE")

        for det in last_detections:
            box = det.get("box", {})
            top = int(box.get("top", 0))
            left = int(box.get("left", 0))
            right = int(box.get("right", 0))
            bottom = int(box.get("bottom", 0))
            authorized = bool(det.get("authorized"))
            name = str(det.get("name") or "Unknown")
            color = (0, 255, 0) if authorized else (0, 0, 255)
            label = f"{'AUTHORIZED' if authorized else 'UNAUTHORIZED'}: {name}"

            overlay = frame.copy()
            cv2.rectangle(overlay, (left, top), (right, bottom), color, -1)
            frame = cv2.addWeighted(overlay, 0.15, frame, 0.85, 0)
            cv2.rectangle(frame, (left, top), (right, bottom), color, 3)
            label_size, _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.65, 2)
            cv2.rectangle(frame, (left, bottom - 34), (left + label_size[0] + 10, bottom), color, -1)
            cv2.putText(frame, label, (left + 5, bottom - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 2)

        if ENCODE_DOWNSCALE != 1.0:
            try:
                frame = cv2.resize(frame, (0, 0), fx=ENCODE_DOWNSCALE, fy=ENCODE_DOWNSCALE)
            except Exception:
                pass

        ok, jpg = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), JPEG_QUALITY])
        if ok:
            with _frame_lock:
                _latest_jpeg = jpg.tobytes()


def _recognition_loop():
    # Runs face recognition on the latest frame at a bounded rate.
    last_refresh = 0.0
    last_run = 0.0
    while True:
        now = time.time()
        if now - last_refresh >= KNOWN_FACES_REFRESH_SECONDS:
            _refresh_known_faces()
            last_refresh = now

        if RECOGNITION_FPS > 0:
            min_dt = 1.0 / float(RECOGNITION_FPS)
            if now - last_run < min_dt:
                time.sleep(0.005)
                continue
        last_run = now

        with _raw_lock:
            frame = None if _latest_frame_bgr is None else _latest_frame_bgr.copy()
        if frame is None:
            time.sleep(0.02)
            continue

        small = cv2.resize(frame, (0, 0), fx=DETECTION_SCALE, fy=DETECTION_SCALE)
        rgb_small = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
        rgb_small = np.ascontiguousarray(rgb_small, dtype=np.uint8)

        try:
            face_locations = face_recognition.face_locations(rgb_small, number_of_times_to_upsample=1, model="hog")
            face_encodings = face_recognition.face_encodings(rgb_small, face_locations)
        except Exception:
            face_locations, face_encodings = [], []

        known_encodings, known_names = _snapshot_known()
        status_auth: Optional[bool] = None
        status_name = "No face"
        detections: List[dict] = []

        for enc, loc in zip(face_encodings, face_locations):
            matches = face_recognition.compare_faces(known_encodings, enc, tolerance=FACE_TOLERANCE)
            distances = face_recognition.face_distance(known_encodings, enc) if known_encodings else []
            authorized = False
            name = "UNKNOWN"
            if len(distances) > 0:
                best = int(np.argmin(distances))
                if matches[best]:
                    authorized = True
                    name = known_names[best]

            status_auth = authorized
            status_name = name
            top, right, bottom, left = loc
            top = int(top / DETECTION_SCALE)
            right = int(right / DETECTION_SCALE)
            bottom = int(bottom / DETECTION_SCALE)
            left = int(left / DETECTION_SCALE)

            detections.append(
                {
                    "authorized": authorized,
                    "name": name if authorized else "Unknown",
                    "box": {"top": top, "left": left, "right": right, "bottom": bottom},
                }
            )

        _update_status(status_auth, status_name, detections, camera="ACTIVE")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, _fmt, *_args):
        return

    def handle(self):
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass

    def do_GET(self):
        if self.path in ("/video", "/video/"):
            self.send_response(200)
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
            self.end_headers()
            try:
                while True:
                    with _frame_lock:
                        jpg = _latest_jpeg
                    if jpg:
                        self.wfile.write(b"--frame\r\n")
                        self.wfile.write(b"Content-Type: image/jpeg\r\n\r\n")
                        self.wfile.write(jpg)
                        self.wfile.write(b"\r\n")
                    time.sleep(max(1.0 / max(CAMERA_FPS, 1), 1.0 / 25))
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            return

        if self.path in ("/status", "/status/"):
            with _status_lock:
                payload = dict(_latest_status)
            body = json.dumps(payload).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            return

        self.send_error(404, "Not found")


def main():
    _refresh_known_faces()
    _update_status(None, "Starting", camera="DISCONNECTED")
    # Capture/encode loop keeps stream smooth; recognition loop updates status/boxes independently.
    threading.Thread(target=_process_loop, daemon=True).start()
    threading.Thread(target=_recognition_loop, daemon=True).start()

    class Reuse(socketserver.ThreadingTCPServer):
        allow_reuse_address = True

    print(f"[sol.py] Face backend running on http://{HOST}:{PORT}")
    print("[sol.py] Endpoints: /video and /status")
    Reuse((HOST, PORT), Handler).serve_forever()


if __name__ == "__main__":
    main()