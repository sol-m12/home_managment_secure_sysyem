#!/usr/bin/env python3
"""
USB-first face detection backend for HomeAuto.

Endpoints:
  GET /video   -> MJPEG stream with detection boxes/labels
  GET /status  -> JSON {"authorized": bool|null, "name": str, "timestamp": str}

Windows camera selection:
  - Enumerates camera names with pygrabber when available.
  - Prioritizes external/USB-like names (e.g. Miicam, USB, Webcam, MC-X11).
  - Falls back to CAMERA_INDEX, then probe indices 0..MAX_CAMERA_INDEX.
  - Camera index is selected once at startup (no switching loops).
"""

from __future__ import annotations

import json
import os
import socketserver
import threading
import time
import base64
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from typing import Any, List, Optional, Tuple
from urllib.parse import urlparse, unquote

import cv2
import face_recognition
import numpy as np

try:
    import paho.mqtt.client as mqtt
except ImportError:
    mqtt = None  # type: ignore

try:
    from pymongo import MongoClient  # type: ignore
except ImportError:
    MongoClient = None  # type: ignore

# NOTE: pygrabber-based name enumeration can hang on some Windows drivers.
# We keep camera startup deterministic by probing indices directly.


# Website uploads stored in MongoDB are the primary source for authorized faces.
# Optional local folder loading can be enabled for bootstrap/fallback only.
AUTHORIZED_DIR = os.environ.get("AUTHORIZED_FACES_DIR", "").strip()
USE_LOCAL_AUTH_FACES = os.environ.get("USE_LOCAL_AUTH_FACES", "false").strip().lower() == "true"
KNOWN_FACES_REFRESH_SECONDS = float(os.environ.get("KNOWN_FACES_REFRESH_SECONDS", "30"))
HOST = os.environ.get("CAMERA_BACKEND_HOST", "127.0.0.1").strip()
PORT = int(os.environ.get("CAMERA_BACKEND_PORT", "8080"))
FACE_TOLERANCE = float(os.environ.get("FACE_TOLERANCE", "0.55"))
MAX_CAMERA_INDEX = int(os.environ.get("MAX_CAMERA_INDEX", "5"))
DEBOUNCE_SECONDS = float(os.environ.get("STATUS_DEBOUNCE_SECONDS", "2.5"))
CAMERA_WIDTH = int(os.environ.get("CAMERA_WIDTH", "1280"))
CAMERA_HEIGHT = int(os.environ.get("CAMERA_HEIGHT", "720"))
CAMERA_FPS = int(os.environ.get("CAMERA_FPS", "24"))
JPEG_QUALITY = int(os.environ.get("CAMERA_JPEG_QUALITY", "92"))
MONGODB_URI = os.environ.get("MONGODB_URI", "").strip()
MONGODB_DB = os.environ.get("MONGODB_DB_NAME", "home_automation").strip()

TOPIC_AUTH = "sensor/authorization/status"
TOPIC_LED = "sensor/alert/led"
TOPIC_BUZZER = "sensor/alert/buzzer"
TOPIC_CAMERA = "sensor/camera"

USB_HINTS = ("usb", "external", "miicam", "webcam", "mc-x11")
INTERNAL_HINTS = ("integrated", "built-in", "laptop")

_frame_lock = threading.Lock()
_latest_jpeg: bytes = b""
_status_lock = threading.Lock()
_latest_status = {
    "authorized": None,
    "name": "No face",
    "timestamp": "",
    "detections": [],
    "camera": "DISCONNECTED",
}
_known_lock = threading.Lock()
_known_encodings: List[np.ndarray] = []
_known_names: List[str] = []


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _load_authorized(folder: str) -> Tuple[List[np.ndarray], List[str]]:
    encodings: List[np.ndarray] = []
    names: List[str] = []
    if not os.path.isdir(folder):
        print(f"Authorized folder not found: {folder}")
        return encodings, names

    for filename in os.listdir(folder):
        if not filename.lower().endswith((".jpg", ".jpeg", ".png")):
            continue
        full = os.path.join(folder, filename)
        try:
            img_bgr = cv2.imread(full, cv2.IMREAD_COLOR)
            if img_bgr is None:
                continue
            img = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
            img = np.ascontiguousarray(img, dtype=np.uint8)
            face_vectors = face_recognition.face_encodings(img)
            if not face_vectors:
                continue
            encodings.append(face_vectors[0])
            names.append(os.path.splitext(filename)[0].strip() or "unknown")
        except Exception as exc:
            print(f"Skipping {filename}: {exc}")

    print(f"Loaded {len(names)} authorized face(s) from: {folder}")
    return encodings, names


def _data_url_to_bgr(image_url: str):
    if not image_url.startswith("data:image/"):
        return None
    try:
        _, b64 = image_url.split(",", 1)
        raw = base64.b64decode(b64)
        arr = np.frombuffer(raw, dtype=np.uint8)
        return cv2.imdecode(arr, cv2.IMREAD_COLOR)
    except Exception:
        return None


def _load_authorized_from_mongodb() -> Tuple[List[np.ndarray], List[str]]:
    if not MONGODB_URI or MongoClient is None:
        return [], []
    try:
        client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=5000)
        col = client[MONGODB_DB]["faceauthorizations"]
        rows = list(col.find({"active": True}, {"label": 1, "imageUrl": 1, "faceDescriptor": 1}))
    except Exception as exc:
        print(f"Mongo face load failed: {exc}")
        return [], []

    encodings: List[np.ndarray] = []
    names: List[str] = []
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
        img = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
        img = np.ascontiguousarray(img, dtype=np.uint8)
        vectors = face_recognition.face_encodings(img)
        if vectors:
            encodings.append(vectors[0])
            names.append(label)

    try:
        client.close()
    except Exception:
        pass
    print(f"Loaded {len(names)} authorized face(s) from MongoDB")
    return encodings, names


def _camera_indices_in_priority() -> List[int]:
    forced = os.environ.get("CAMERA_INDEX")
    if forced is not None and forced.strip().isdigit():
        idx = int(forced.strip())
        return [idx] + [i for i in range(MAX_CAMERA_INDEX + 1) if i != idx]

    # Match the user's known-working setup first: VideoCapture(0).
    # Then probe remaining indices for fallback.
    return [0] + [i for i in range(1, MAX_CAMERA_INDEX + 1)]


def _open_camera_once() -> Optional[Any]:
    order = _camera_indices_in_priority()
    # On Windows, DirectShow often works better for USB webcams like Miicam.
    backends: List[Optional[int]]
    if os.name == "nt":
        backends = [cv2.CAP_DSHOW, None]
    else:
        backends = [None]

    for idx in order:
        for backend in backends:
            cap = cv2.VideoCapture(idx, backend) if backend is not None else cv2.VideoCapture(idx)
            if not cap.isOpened():
                cap.release()
                continue
            # Stabilize USB stream settings on Windows webcams (Miicam/etc.).
            try:
                cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
                cap.set(cv2.CAP_PROP_FPS, CAMERA_FPS)
                cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                cap.set(cv2.CAP_PROP_FRAME_WIDTH, CAMERA_WIDTH)
                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, CAMERA_HEIGHT)
            except Exception:
                pass
            # Small read smoke test; if this fails quickly, try next option.
            ok, frame = cap.read()
            if not ok or frame is None:
                cap.release()
                continue
            print(f"Using camera index={idx} backend={backend if backend is not None else 'default'}")
            return cap
    return None


def _mqtt_connect():
    if mqtt is None:
        return None
    url = os.environ.get("MQTT_URL", "").strip()
    host = os.environ.get("MQTT_HOST", "").strip()
    protocol = (os.environ.get("MQTT_PROTOCOL") or "").strip().lower()
    port_txt = os.environ.get("MQTT_PORT", "").strip()
    user = os.environ.get("MQTT_USERNAME") or None
    password = os.environ.get("MQTT_PASSWORD") or None

    use_tls = False
    port = 1883
    if url:
        u = urlparse(url)
        host = u.hostname or host
        port = u.port or (8883 if u.scheme == "mqtts" else 1883)
        use_tls = u.scheme == "mqtts"
        if u.username:
            user = unquote(u.username)
        if u.password:
            password = unquote(u.password)
    elif host:
        port = int(port_txt or ("8883" if protocol == "mqtts" else "1883"))
        use_tls = protocol == "mqtts"
    else:
        return None

    if not host:
        return None

    try:
        client = mqtt.Client()
        if user:
            client.username_pw_set(user, password)
        if use_tls:
            client.tls_set()
        client.connect(host, int(port), 60)
        client.loop_start()
        print(f"MQTT connected: {host}:{port}")
        return client
    except Exception as exc:
        print(f"MQTT disabled ({exc})")
        return None


def _publish_status(client, authorized: bool):
    if client is None:
        return
    if authorized:
        client.publish(TOPIC_AUTH, "AUTHORIZED", qos=0)
        client.publish(TOPIC_LED, "OFF", qos=0)
        client.publish(TOPIC_BUZZER, "OFF", qos=0)
        client.publish("sensor/led", "OFF", qos=0)
        client.publish("sensor/buzzer", "OFF", qos=0)
    else:
        client.publish(TOPIC_AUTH, "UNAUTHORIZED", qos=0)
        client.publish(TOPIC_LED, "ON", qos=0)
        client.publish(TOPIC_BUZZER, "ON", qos=0)
        client.publish("sensor/led", "ON", qos=0)
        client.publish("sensor/buzzer", "ON", qos=0)


def _publish_camera_state(client, camera_state: str):
    if client is None:
        return
    try:
        client.publish(TOPIC_CAMERA, camera_state, qos=0)
    except Exception:
        pass


def _update_status(
    authorized: Optional[bool], name: str, detections: Optional[list] = None, camera: Optional[str] = None
):
    with _status_lock:
        _latest_status["authorized"] = authorized
        _latest_status["name"] = name
        _latest_status["timestamp"] = _utc_now_iso()
        _latest_status["detections"] = detections or []
        if camera is not None:
            _latest_status["camera"] = camera


def _replace_known_faces(encodings: List[np.ndarray], names: List[str]):
    with _known_lock:
        _known_encodings.clear()
        _known_encodings.extend(encodings)
        _known_names.clear()
        _known_names.extend(names)


def _snapshot_known_faces() -> Tuple[List[np.ndarray], List[str]]:
    with _known_lock:
        return list(_known_encodings), list(_known_names)


def _process_loop():
    global _latest_jpeg

    _update_status(None, "Opening camera", camera="DISCONNECTED")
    cap = None

    mqtt_client = _mqtt_connect()
    last_publish = 0.0
    last_key = ""
    last_camera_state = ""
    last_known_refresh = 0.0

    read_failures = 0
    while True:
        now = time.time()
        if now - last_known_refresh >= KNOWN_FACES_REFRESH_SECONDS:
            mongo_encodings, mongo_names = _load_authorized_from_mongodb()
            merged_encodings = list(mongo_encodings)
            merged_names = list(mongo_names)
            if USE_LOCAL_AUTH_FACES and AUTHORIZED_DIR:
                folder_encodings, folder_names = _load_authorized(AUTHORIZED_DIR)
                merged_encodings.extend(folder_encodings)
                merged_names.extend(folder_names)
            _replace_known_faces(merged_encodings, merged_names)
            last_known_refresh = now

        if cap is None:
            cap = _open_camera_once()
            if cap is None:
                # Keep serving the last good JPEG while waiting for webcam reconnect.
                _update_status(None, "Camera not found", camera="DISCONNECTED")
                if last_camera_state != "DISCONNECTED":
                    _publish_camera_state(mqtt_client, "DISCONNECTED")
                    last_camera_state = "DISCONNECTED"
                time.sleep(1.0)
                continue
            _update_status(None, "No face", camera="ACTIVE")
            if last_camera_state != "ACTIVE":
                _publish_camera_state(mqtt_client, "ACTIVE")
                last_camera_state = "ACTIVE"
            read_failures = 0

        ok, frame = cap.read()
        if not ok:
            read_failures += 1
            _update_status(None, "Camera read failed", camera="DISCONNECTED")
            if last_camera_state != "DISCONNECTED":
                _publish_camera_state(mqtt_client, "DISCONNECTED")
                last_camera_state = "DISCONNECTED"
            # Recover if camera stream got stuck/disconnected.
            if read_failures >= 40:
                try:
                    cap.release()
                except Exception:
                    pass
                cap = None
            time.sleep(0.05)
            continue
        read_failures = 0

        # Normalize camera frame to 8-bit BGR to satisfy face_recognition expectations.
        if frame.dtype != np.uint8:
            frame = cv2.convertScaleAbs(frame)
        if len(frame.shape) == 2:
            frame = cv2.cvtColor(frame, cv2.COLOR_GRAY2BGR)
        elif len(frame.shape) == 3 and frame.shape[2] == 4:
            frame = cv2.cvtColor(frame, cv2.COLOR_BGRA2BGR)

        # Light denoise for smoother stream while preserving edges for recognition.
        frame = cv2.medianBlur(frame, 3)
        frame = cv2.fastNlMeansDenoisingColored(frame, None, 5, 5, 5, 15)

        small = cv2.resize(frame, (0, 0), fx=0.25, fy=0.25)
        rgb_small = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
        rgb_small = np.ascontiguousarray(rgb_small, dtype=np.uint8)
        try:
            face_locations = face_recognition.face_locations(rgb_small)
            face_encs = face_recognition.face_encodings(rgb_small, face_locations)
        except Exception:
            # Keep stream alive even if face_recognition cannot parse this frame format.
            face_locations = []
            face_encs = []

        status_auth: Optional[bool] = None
        status_name = "No face"
        detections: List[dict] = []
        known_encodings, known_names = _snapshot_known_faces()

        for enc, loc in zip(face_encs, face_locations):
            matches = face_recognition.compare_faces(known_encodings, enc, tolerance=FACE_TOLERANCE)
            distances = face_recognition.face_distance(known_encodings, enc) if known_encodings else []
            name = "UNKNOWN"
            authorized = False
            if len(distances) > 0:
                best_i = int(np.argmin(distances))
                if matches[best_i]:
                    authorized = True
                    name = known_names[best_i]

            status_auth = authorized
            status_name = name

            top, right, bottom, left = loc
            top *= 4
            right *= 4
            bottom *= 4
            left *= 4

            color = (0, 255, 0) if authorized else (0, 0, 255)
            tag = f"{'AUTHORIZED' if authorized else 'UNAUTHORIZED'}: {name}"
            cv2.rectangle(frame, (left, top), (right, bottom), color, 3)
            cv2.rectangle(frame, (left, max(0, bottom - 34)), (left + 260, bottom), color, -1)
            cv2.putText(frame, tag, (left + 6, max(18, bottom - 10)), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 2)
            detections.append(
                {
                    "authorized": authorized,
                    "name": name if authorized else "Unknown",
                    "box": {
                        "top": int(top),
                        "left": int(left),
                        "right": int(right),
                        "bottom": int(bottom),
                    },
                }
            )

        _update_status(status_auth, status_name, detections, camera="ACTIVE")

        if status_auth is not None:
            now = time.time()
            key = f"{status_auth}:{status_name}"
            if key != last_key or now - last_publish >= DEBOUNCE_SECONDS:
                _publish_status(mqtt_client, status_auth)
                last_key = key
                last_publish = now

        ok, jpg = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), JPEG_QUALITY])
        if ok:
            with _frame_lock:
                _latest_jpeg = jpg.tobytes()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, _fmt, *_args):
        return

    def handle(self):
        # Clients often drop MJPEG/stream connections abruptly; suppress thread tracebacks (WinError 10054).
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass

    def do_GET(self):
        if self.path in ("/frame", "/frame/"):
            with _frame_lock:
                jpg = _latest_jpeg
            if not jpg:
                self.send_response(503)
                self.send_header("Content-Type", "application/json")
                body = json.dumps({"message": "Frame not ready"}).encode("utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(jpg)))
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
            self.end_headers()
            try:
                self.wfile.write(jpg)
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            return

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
                    time.sleep(1 / 25)
            except (BrokenPipeError, ConnectionResetError):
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
    known_encodings, known_names = _load_authorized_from_mongodb()
    if USE_LOCAL_AUTH_FACES and AUTHORIZED_DIR:
        folder_encodings, folder_names = _load_authorized(AUTHORIZED_DIR)
        known_encodings.extend(folder_encodings)
        known_names.extend(folder_names)
    _replace_known_faces(known_encodings, known_names)
    _update_status(None, "Starting")

    t = threading.Thread(target=_process_loop, daemon=True)
    t.start()

    class Reuse(socketserver.ThreadingTCPServer):
        allow_reuse_address = True

    print(f"USB camera backend running on http://{HOST}:{PORT}")
    print("Endpoints: /video and /status")
    httpd = Reuse((HOST, PORT), Handler)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
