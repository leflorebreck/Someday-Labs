// ─────────────────────────────────────────────────────────────
// ENTRY PHRASES — the utterances that open first-person modes.
// One source of truth: Workspace.tsx consumes these for the world
// Be mode + the room walkthrough, and the Phase 9 gate asserts
// them directly. First-person entry is a VIEW transition — it
// never writes canonical state.
// ─────────────────────────────────────────────────────────────

/** a generated world — "let me enter", "walk in", "be in it" */
export const ENTER_WORLD_RE =
  /^(enter|enter the world|let me enter|walk in|walk into|walk inside|step in|step into|step inside|go inside|be in|be inside|let me in|take me in|take me inside)\b/i;

export const LEAVE_WORLD_RE =
  /^(leave|exit|back to build|fly out|step out)\b/i;

/** a built room — "walk in", "walk through", "step inside" */
export const ENTER_ROOM_RE =
  /\b(?:walk\s+through|walk\s+(?:around\s+)?inside|walk\s+in\b|walkthrough|step\s+inside|step\s+into|step\s+in\b|go\s+inside|be\s+inside|let me in\b|take me inside\b|enter(?:\s+(?:the\s+)?(?:room|space|place|inside|it))?)\b/i;

/** words that veto a room walkthrough — "walk in" is never an edit */
export const ENTER_ROOM_BLOCK_RE =
  /\b(?:door|window|opening|wall|edit|moved?|add|resize|widen|narrow|rehearse)\b/i;
