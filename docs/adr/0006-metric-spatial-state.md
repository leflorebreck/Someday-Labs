# ADR 0006 — metric spatial state and legacy presentation migration

Status: accepted — approved by the user and implemented. `schemaVersion: 2`
migration is applied deterministically and idempotently at every load boundary
(saved projects, portable files, share payloads, and every history node);
legacy geometry without reliable authored dimensions is marked
`legacy-display`, never silently treated as metric.

## Problem and evidence

The new implementation request explicitly requires approval before altering
canonical state architecture.

Current state mixes metric component forms with presentation-space offsets and
attachments. `assemblyNodes` normalizes metric dimensions; `WorldView` plants
those normalized meshes onto terrain measured in meters. The same stored
four-meter component was reproduced as 0.9 rendered units. Legacy generic
objects may have no explicit dimensions at all.

Removing normalization alone is not a safe migration: it changes the meaning of
saved offsets, attachments, camera targets and simulation presentations. Keeping
normalization while introducing a separate placement model would violate the
single-state requirement.

## Proposed decision

Keep `ImaginationState`, existing object IDs, the intent reducer, engine,
history, projects and collaboration. Evolve the spatial contract on the same
objects, with an explicit schema migration:

1. Add a versioned, typed spatial record to existing objects for authored
   metric transforms and relationships. Use meters, Y-up and +Z-front;
   distinguish root/world transforms from parent-local transforms explicitly.
   Component form geometry remains the editable local geometry.
2. Support one positional owner per object: a root transform, parent-local
   transform, or support/containment constraint. Typed operations update this
   record through existing intents. Legacy offsets and attachment fields are
   compatibility inputs, not a second writable spatial authority.
3. Derive scene transforms, bounds, placement checks and inspection from one
   pure evaluation of that record. Frame with the camera; do not scale physical
   geometry to fit a stage.
4. Resolve generated terrain/settlement references by stable generated IDs and
   generator version. Persist an authored override only when edited, using the
   existing delta mechanism. Never make the render scene the authoritative
   source of object identity.
5. Migrate at all existing load boundaries (including history nodes). Objects
   with reliable meter forms can retain physical geometry; convert their saved
   presentation offsets using the recorded legacy derivation. Objects whose
   size was inferred only for display must retain legacy display behavior until
   explicitly dimensioned, with their dimensional uncertainty stated.
   Do not silently call a display-default size a measured dimension.
6. Keep simulation playback and live presence ephemeral. Tuning changes are
   canonical; presentation poses never overwrite design transforms. Existing
   simulation records retain their model/version and assumptions.

This does not add vehicle state or ship behavior packs. The shared execution
registry and Phase A spatial capability would build on this contract first.

## Reviewable acceptance requirements

- Old portable files and saved histories still load; conversion is deterministic,
  idempotent and preserves identities and materials.
- A four-meter component measures four meters in both studio and terrain views.
- A twenty-meter move changes the physical transform by twenty meters.
- Rotated/scaled parents carry attachments consistently through save and reload.
- Surface and containment constraints have one owner, reject cycles and verify
  actual bounds. A failed reference never creates a fallback placement.
- Undo/redo and collaboration use the same migrated intents and operations.
- Existing rocket and marble geometry/solver consistency tests still pass.

## Requested decision

Approve this in-place, versioned migration before implementation. No replacement
application or parallel world model is proposed.
