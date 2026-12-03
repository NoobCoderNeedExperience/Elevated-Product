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

`firebase.rules.json` denies all client reads and writes by default. Add narrowly scoped rules only when the Firebase data model and authentication flow are implemented and reviewed. Never deploy permissive rules for a live project.
