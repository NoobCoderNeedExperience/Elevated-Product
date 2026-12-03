# Elevated — Smart Aquarium IoT

Project workspace for a smart aquarium system that monitors water temperature and pH, and controls fish feeding through a website. The ESP32 sends sensor readings to the backend and receives authenticated feed commands. See [system contracts](docs/contracts.md) for the agreed data formats, API behavior, timing, and safety rules.

## Repository layout

```text
Elevated/
├── README.md
├── .gitignore
├── docs/                 # Architecture diagram and interface contracts
├── firmware/             # ESP32 firmware (PlatformIO)
│   ├── platformio.ini
│   ├── src/
│   └── include/
├── frontend/             # Website application
├── hardware/             # Bill of materials and hardware notes
├── data/synthetic/       # Generated data for development and demos
├── tests/                # Unit and integration tests
└── firebase.rules.json   # Firebase Realtime Database rules
```

## Current setup

- Firmware target: ESP32 DevKit (`esp32dev`) using Arduino framework.
- Sensor telemetry interval: 15 seconds.
- Website data refresh interval: 15 seconds.
- Feed-command polling interval: 2 seconds over HTTPS.
- The repo includes starter structure and configuration files. Application code, tests, synthetic datasets, and the latest architecture diagram can be added in their respective folders.

## Getting started

1. Read [docs/contracts.md](docs/contracts.md) before implementing or integrating components.
2. Add the ESP32 application in `firmware/src/` and shared headers in `firmware/include/`.
3. Add the website in `frontend/`.
4. Track confirmed components and requirements in `hardware/bom.csv`.
5. Keep credentials out of source control; use environment-specific configuration and deployment secrets.

## Firebase security

`firebase.rules.json` denies writes from all Firebase clients. Only authenticated members of a tank can read its `latest`, `readings`, `feed_commands`, and `feeding_schedule` nodes; other paths are closed. The backend owns all writes through the Firebase Admin SDK, including membership at `tank_members/{tank_id}/{uid}: true`. It must verify user authorization for every `/api/v1` request before reading or writing data, since Admin SDK operations bypass database rules. The website and ESP32 use the backend API as described in `docs/contracts.md`; they do not need direct RTDB access. These read rules also protect data if a Firebase client is used later. Provision membership only on the trusted backend, and never place service account credentials in the frontend or firmware.
