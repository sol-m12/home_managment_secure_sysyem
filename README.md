# HomeAuto: MQTT + Auth + Dashboard

This project provides:
- Role-based auth (Admin / Family / Guest)
- Real-time control dashboard via Socket.IO
- MQTT publishing/subscribing via HiveMQ Cloud
- Admin page for assigning which controls each user can use
- Camera page for USB camera stream + authorization status square

## Run Project

Local development uses **`npm run dev`** (custom server with Socket.IO + MQTT). Do not use `npm run build` just to run the app locally; building is only for production bundles.

1) Install dependencies:
```bash
npm install
```

2) Configure `.env.local`:
```env
MONGODB_URI=mongodb://127.0.0.1:27017/home_automation
JWT_SECRET=your_secret
JWT_EXPIRES_IN=7d

MQTT_HOST=your-cluster.s1.eu.hivemq.cloud
MQTT_PORT=8883
MQTT_PROTOCOL=mqtts
MQTT_USERNAME=your_username
MQTT_PASSWORD=your_password

NEXT_PUBLIC_SOCKET_URL=http://localhost:3000
SOCKET_IO_CORS_ORIGIN=http://localhost:3000
NEXT_PUBLIC_CAMERA_STREAM_URL=http://localhost:8080/video
```

3) Start app:
```bash
npm run dev
```

4) Open:
- `http://localhost:3000` (home)
- `http://localhost:3000/auth/login`
- `http://localhost:3000/dashboard` (controls, protected)
- `http://localhost:3000/admin/users` (admin access management)
- `http://localhost:3000/camera` (camera + auth status square)

## Access Control Rules

- `/dashboard`, `/admin/*`, `/camera` require login.
- Admin can control all devices.
- Family/Guest can control only items granted by Admin:
  - `LIGHT_1`, `LIGHT_2`, `LIGHT_3`, `DOOR`, `WINDOW`, `FAN`

## MQTT Topic Contract

### Control topics (published from dashboard)
- `sensor/light/1` => `ON` | `OFF`
- `sensor/light/2` => `ON` | `OFF`
- `sensor/light/3` => `ON` | `OFF`
- `sensor/light/all` => `ON` | `OFF`
- `sensor/door` => `OPEN` | `CLOSE`
- `sensor/window` => `OPEN` | `CLOSE`
- `sensor/fan` => `ON` | `OFF`

### Status topics (published by ESP32 / device side)
- `sensor/alert/led` => `ON` | `OFF` (automatic unauthorized alert)
- `sensor/alert/buzzer` => `ON` | `OFF` (automatic unauthorized alert)
- `sensor/authorization/status` => `AUTHORIZED` | `UNAUTHORIZED` | `UNKNOWN`

## Subscribe to MQTT (HiveMQ)

Use MQTTX / MQTT Explorer:
- Host: `MQTT_HOST`
- Port: `8883`
- TLS: enabled
- Username/Password: from env
- Subscribe topic filter:
```text
sensor/#
```

Then click dashboard controls and observe incoming messages.

## ESP32 Subscribe Example

ESP32 should subscribe to:
```text
sensor/#
```

and process:
- lights/door/window/fan control topics for actions
- publish LED/Buzzer/Authorization status back to status topics

## Notes

- Camera page is display-only (no ML included yet).
- LED and buzzer are shown as status only (not manually controlled in UI).
