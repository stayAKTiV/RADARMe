# RADARRoom — Reference Analysis & Adaptation

**Status:** implemented on `feat/world-runtime-and-radarroom`
**Reference:** owner-supplied render, `msg_picture_1a2732a939f45a4f8ab6a19c8cbb4701_0.jpg`
**Target:** a realistic, warm retro music lounge inside the existing RADARMe Three.js architecture.

---

## 1. What the reference shows

A single interior view of a warm, dimly lit retro lounge. The camera sits at
roughly standing eye height (≈1.6 m), looking slightly down and across the room
toward a corner where two walls meet. The framing is wide — a 50–60° field of
view — with the floor and the lower third of the walls visible, which is what
gives the room its sense of depth.

### Architecture
- Two walls meeting in a corner, finished in **warm ochre stucco** with visible
  trowel mottling.
- A **dark skirting board** running along the base of both walls.
- A **deep oxblood shag rug** covering the centre of the floor.
- A low ceiling, out of frame at the top, implied by the falloff of the light.

### Furniture & objects
| Object | Position | Notes |
|---|---|---|
| **CRT television** | centre-back, on a **three-tier woodgrain stand** | Curved glass, dial panel on the right, rabbit-ear antenna. The screen is the room's brightest cold light. |
| **Boombox** | left, on the floor / low surface | Chrome body, twin speakers with brass rings, cassette deck window, carry handle. |
| **Vinyl collection** | right, in a **wooden crate** plus records leaning against it | Sleeves in mixed colours; one record leaning at an angle. |
| **Rotary telephone** | right, on a side surface | Cream body, black rotary dial with finger holes, handset resting on top. |
| **Lava lamp** | on the TV stand, left of the set | Orange wax, brass cap, strong emissive glow. |
| **Fringed table lamp** | far left | Brass pole, warm conical shade with a **fringed skirt**. The room's key warm light. |
| **Framed music artwork** | on the back wall | Two pieces: a poster and a portrait, walnut frames. |
| **Seating** | foreground | A low mid-century sofa — walnut frame, oxblood cushions, brass legs. |

### Ticker wall
A **dark horizontal band** across the back wall, above the TV, carrying a
scrolling amber broadcast. It is integrated into the architecture — framed, not
floating — and it is the same "channel" the CRT shows.

### Lighting
- **Warm key** from the fringed lamp (≈2700 K), casting soft shadows.
- **Cold fill** from the CRT screen (≈6500 K), a small blue pool in front of the set.
- **Emissive accents**: the lava lamp (orange), the ticker band (amber), the lamp shade.
- Low ambient — the room reads as evening, lit by its own objects.

### Palette
| Role | Approx. hex |
|---|---|
| Stucco wall | `#b98d55` → `#9d7442` |
| Walnut | `#3a2416` |
| Oxblood shag / cushions | `#6f2a20` |
| Brass | `#b08d4f` |
| CRT cold light | `#bcd8ff` |
| Ticker amber | `#ffc766` |
| Lava orange | `#ff5e00` |

---

## 2. How it was adapted

The reference is a **render**, not a build. There was no supplied source
implementation to lift geometry from, so the room was rebuilt from the image
using the existing RADARMe Three.js architecture — **no new renderer, no
separate application**.

### File layout
```
src/components/rooms/
  RadarRoomGLStage.tsx        # the stage: scene, lifecycle, view controller wiring
  radarroom/
    textures.ts               # every surface, drawn procedurally to canvas
    props.ts                  # one builder per object, each returns { group, pickables }
    registry.ts               # prop → hotspot → destination, derived from rooms.ts
```

### Why procedural textures
Every surface is drawn to a `<canvas>` at runtime. There are **no binary texture
assets and no network fetches**, so the room is entirely self-contained: it
precaches cleanly, renders offline, and cannot 404. The stucco, walnut, shag,
brass and album sleeves are all generated in `textures.ts`.

### What was kept from the existing stage
- The **entry glide** — the camera steps in through the doorway.
- The **five interactive props** and their destinations (tv, vinyl, boombox,
  telephone, portrait), now read from the registry instead of a hardcoded table.
- The **error boundary** and the `sr-only` keyboard navigation.
- The **disposal discipline** — every geometry, material and texture is disposed
  on unmount.

### What was added
- The **three-tier TV stand**, **boombox with brass speaker rings**, **vinyl
  crate with leaning records**, **rotary phone with finger holes**, **lava lamp**,
  **fringed table lamp**, **two framed artworks**, **mid-century sofa**, and the
  **integrated ticker wall**.
- **Layered lighting** with a shadow-casting directional key, a cold CRT point
  light, and emissive accents — `PCFSoftShadowMap` when the GPU allows it.
- **Bump maps** on the stucco and shag so the key light catches the surface.
- The **ticker canvas is shared** between the wall band and the CRT screen, so
  the television and the wall show one broadcast.

---

## 3. Touch and view frame

The room's touch behaviour is owned by `src/lib/world/roomViewController.ts`,
not by the stage. The stage feeds it pointer coordinates and asks it what the
camera should do.

- **The whole screen is the interaction surface.** The canvas is full-bleed.
- **The camera is bounded** to a configurable envelope (`DEFAULT_ENVELOPE`:
  yaw ±1.05 rad, pitch −0.3…+0.45 rad). A drag can never leave it.
- **A drag can never activate a prop.** A gesture that moved more than 8 px, or
  lasted more than 400 ms, is not a tap.
- **Safe-area insets and interface controls are excluded** — a gesture starting
  in the notch, the home indicator, or on a registered control is ignored.
- **Pointer capture** keeps a drag alive past the canvas edge; `pointercancel`
  and `lostpointercapture` end the gesture cleanly and suppress selection.
- **The boundary constrains camera angles, never the canvas size** — the room
  stays full-bleed.

### Open question for the owner
The boundary can be drawn or invisible (`showBoundary`). It is currently
**invisible**. Whether it should be a visible frame is an owner decision — the
controller supports both without a code change.

---

## 4. What is not done

- The reference is a still image. There is no supplied interactive build, so
  camera behaviour and interactions were inferred from the composition, not
  copied from a working implementation.
- The room has not been visually verified on a hardware GPU — the sandbox
  renders with SwiftShader.
- The `RadarRoomLoungeStage.tsx` orphan (571 lines, imported by no route) is a
  competing duplicate of this room. It is documented in the reconciliation and
  should be deleted once this stage is confirmed in production.
