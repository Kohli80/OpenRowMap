# Design

- **Traffic by the clock.** Each lane has one speed and repeats after a fixed length, so a vehicle's place follows from the time alone; nothing can collide. One instanced mesh per kind, at most eight draw calls. Not drawn in the water's mirror.
- **Ends of a bridge.** The map cuts bridges into pieces; pieces with the same name and width are joined. Vehicles grow out of the road over the first five metres.
- **HMS Belfast.** OpenStreetMap maps the ship as 33 boxes with exact places. The app leaves these out and draws its own model in the same places. The camouflage is a free rendering, not a copy of the real scheme.
- **Free models.** The free low-poly vehicle and ship packs looked at (Kenney, Quaternius) have a cartoon style that does not fit, so vehicles are our own.
