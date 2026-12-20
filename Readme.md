# OpenRowMap

Row on an FTMS rowing machine (JOROTO MR380) and travel through a stylised 3D world of a real river: the Danube from Linz upstream to Ottensheim. Runs in Chrome on an Android tablet via Web Bluetooth.

The plan lives in the OpenSpec change [`add-danube-rowing-mvp`](openspec/changes/add-danube-rowing-mvp/).

## Development

### Prerequisites

- Node.js (developed with v26) and npm
- For testing on the tablet: Android platform-tools (`adb`), here at `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe`
- Chrome on the Android tablet (Web Bluetooth only works in Chrome/Edge)

### npm scripts

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Dev server on `http://localhost:5173` (fixed port) |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm run preview` | Serve the built `dist/` locally |
| `npm test` | Run unit tests once (Vitest) |
| `npm run test:watch` | Run unit tests in watch mode |

### Running on the Android tablet (USB + `adb reverse`)

Web Bluetooth needs a secure context. The tablet opens the PC's dev server as `localhost`, which counts as secure, so no certificates are needed.

1. On the tablet: enable *Developer options* and *USB debugging*, then connect it to the PC by USB and allow debugging when it asks.
2. On the PC:
   ```powershell
   & "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" devices        # tablet should be listed as "device"
   & "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" reverse tcp:5173 tcp:5173
   npm run dev
   ```
3. On the tablet, open Chrome at `http://localhost:5173`.
4. Debugging: on the PC, open `chrome://inspect` in Chrome to see the tablet's tab, its console and its frame rate.

`adb reverse` is lost when the cable is unplugged. Run it again after reconnecting.

### Simulated rower

Append `?sim=1` to the URL to drive the app with a simulated rower instead of Bluetooth, for example `http://localhost:5173/?sim=1`. `&speed=10` runs the simulation ten times faster to check a whole route quickly (maximum 100).

The simulator rows at about 24 strokes/min and a pace of about 2:10 /500m with small variations, pauses for 20 s every 4 minutes, and glides to a stop in the pauses like a water rower. It sends real FTMS Rower Data packets through the same parser as the Bluetooth connection will.

### Nextcloud sync

This folder is inside a Nextcloud sync folder. [.sync-exclude.lst](.sync-exclude.lst) keeps `node_modules/`, `dist/` and other generated folders from being uploaded. Keep it in step with [.gitignore](.gitignore).

## Installed AI Tools & Skills

### OpenSpec (spec-driven development)

- **Source:** [Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec), npm package `@fission-ai/openspec`
- **CLI install (global):** `npm install -g @fission-ai/openspec@latest` (v2.4.1)
- **Project init:** `openspec init --tools claude --scope project`
- **Created:**
  - `openspec/`: `config.yaml` (schema: spec-driven), `specs/`, `changes/`, `changes/archive/`
  - Skills in `.claude/skills/` (mirrored in `.agents/skills/`):
    `openspec`, `openspec-propose`, `openspec-explore`, `openspec-apply-change`,
    `openspec-update-change`, `openspec-verify-change`, `openspec-sync-specs`,
    `openspec-archive-change`, `openspec-onboard`
- **Usage:** start a change with `/openspec-propose "your idea"`. More workflows (new, continue, ff, bulk-archive) can be enabled with `openspec config profile`.

### Install log

| Date       | Action    | Item                          |
|------------|-----------|-------------------------------|
| 2026-12-20 | Installed | OpenSpec CLI v2.4.1 + 9 skills |
