# More rowing machines over Bluetooth

## Why

The app spoke only FTMS. Many rowing machines use another protocol, and it is not known yet which one the module of the JOROTO MR380 speaks. When a connection failed, nothing showed at which step.

## What Changes

- **Protocols:** besides FTMS Rower Data also Concept2 PM5, iConsole+, FitShow / FitPlus, SmartRow, FTMS machines that report as a bike, and power meters.
- **Choice:** the app finds the protocol from the services and the name of the device; the start screen can also fix one.
- **Honest labels:** a protocol that nobody has tried with a real machine in this app carries the word "ungetestet". Today that is all of them.
- **Silent FTMS machines** get the start command over the control point.
- **Missing distance or pace** is worked out from the other values.
- **Diagnosis:** with `?debug=1` a panel shows every step of the connection, raw packets and the point of failure.

Not done:

- SmartRow firmware V3: it gives its data only after a key exchange with its own app. The app recognises it and says so.
- Setting the resistance and other control of the machine.

## Capabilities

### Modified Capabilities

- `ftms-connection`: more protocols, their labels, the diagnosis.

## Impact

- New: `src/rower/protocols/`, `gattLink.ts`, `connectionLog.ts`, `connectError.ts`, `metricsCompleter.ts`, `packetReader.ts`, `src/hud/connectionPanel.ts`.
- Changed: `bleRower.ts`, `ftmsParser.ts`, start screen, `app.ts`.
