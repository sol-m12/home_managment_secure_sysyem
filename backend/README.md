# Backend USB Camera Service

This backend reads frames from a **USB webcam** (prioritized over integrated camera), performs face detection/authorization, and exposes:

- `GET /video` - MJPEG live stream
- `GET /status` - JSON status

## Run

USB camera backend (runs alongside the site — start the site with **`npm run dev`** in the repo root):

```bash
pip install -r backend/requirements.txt
python backend/usb_face_service.py
```

## Environment

- `AUTHORIZED_FACES_DIR` - folder of reference images (`name` comes from filename)
- `CAMERA_INDEX` - optional forced camera index
- `MAX_CAMERA_INDEX` - scan range for fallback probing (default `5`)
- `CAMERA_BACKEND_HOST` - default `127.0.0.1`
- `CAMERA_BACKEND_PORT` - default `8080`
- `FACE_TOLERANCE` - default `0.55`
- `MQTT_URL` / `MQTT_HOST` / `MQTT_PORT` / `MQTT_PROTOCOL` / credentials (optional)

## Notes

- On Windows, if `pygrabber` is installed, camera names are read and scored so external/USB devices (Miicam/USB/Webcam) are preferred.
- Camera is selected once at startup and held stable (no repeated switching).
