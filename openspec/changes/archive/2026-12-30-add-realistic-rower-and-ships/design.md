# Design

## Context

The camera follows 14 m behind the boat and looks at the rower's face, because rowers sit facing the stern.

## Goals / Non-Goals

**Goals:** a rower and ships that look right from the chase camera and still hold up from 3 m, at no measurable cost.

**Non-Goals:** facial expression, moving cloth, a choice of rowers or boats.

## Decisions

### B1: MakeHuman body instead of a ready-made model
The bundled assets of MakeHuman (base mesh, body shapes, skeleton, weights) are CC0, so they may be changed and shipped freely. The build is pinned to one commit. Looked at and not used:
- **Racing single:** no free model found, only wooden rowing boats and an ocean rowing boat (CC BY).
- **Ships:** Poly Haven has only old sailing ships; the Kenney Watercraft Kit (CC0) looks like toys.
- **Game characters** (Quaternius, KayKit, CC0): stylised proportions.

### B2: What the build does
It mixes a tall, muscular body of about 1.9 m, colours the skin as clothes and moves it out by their thickness, closes the fists around a handle, thins the mesh to 6,000 points and merges 163 bones into 21.

### B3: Pose from the oars
The hands are fixed to the handles and the ankles to the shoes. Seat and back follow the sweep, knees and elbows are solved as two-bone limbs, and the forearm twists between elbow and hand. The seat arrives at 80 % of the oars' way, so the legs push first. Seat travel, foot position and lean are tuned so that the arms are almost straight until the last third of the drive.

### B4: Ships
Hulls are lofted from a few numbers (stern, bow, flare, sheer). Each ship stays one draw call, with 1,200 to 2,000 triangles.

## Risks / Trade-offs

- **Clothes:** their edges follow the mesh and look slightly ragged from close up.
- **Flag:** the barge and the excursion ship fly the Austrian flag in London too, as before.

## Open Questions

None.
