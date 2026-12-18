// ─────────────────────────────────────────────────────────────
// ENGINE — Imagine Core. Framework-agnostic orchestrator:
//
//   speech stream → interpret → world state → render → history
//
// UI subscribes to snapshots; all mutation goes through here.
// ─────────────────────────────────────────────────────────────

import type { WorldState, Mode, Intent, FailureKind, RenderOperation, RepresentationRecord, Simulation } from '../core/types';
import { interpret, styleWordsOf } from '../core/interpreter';
import { semanticInterpret, activeInterpreterId } from '../core/semantic';
import { applyIntents, emptyWorld, cloneWorld, restyleProductComponents } from '../core/world';
import { opIntents, diffWorlds, type Op } from '../core/ops';
import { evaluateExecution, planOperations, planSpatialCommand, type ExecutionPlan, type ExecutionResult } from '../core/execution';
import { extractSpec, groundingQuery, mergeGrounding, proposeComponents, readiness, resolveEntity, resolveGrounding, type Grounding } from '../core/grounding';
import { catalogGrounding, catalogQuery, statedDims } from '../core/catalog';
import { domainFor } from '../construct/domains';
import { templateFor, newIdea, TEMPLATES } from '../idea/templates';
import type { TemplateId, MaterialId, IdeaState } from '../idea/types';
import { MATERIALS } from '../idea/types';
import { createIdea, sayIdea, applyEdits, headOf, reinterpretIdea, operationOfEdit, forkDirections, docFromState, type IdeaDoc } from '../idea/apply';
import { ideaToWorld } from '../idea/compile';
import { ideaDragEdits, ideaDragLabel } from '../idea/gesture';
import { nextOpsForIdea, assumedForIdea } from '../idea/nextops';
import { placementIn, settingEditsFor } from '../idea/interpret';
import { ideaFromExtraction } from '../idea/twin';
import { validateTwin } from '../idea/twinSchema';
import { overlapOfIdea, gateVerdict, maskFromRGBA } from '../accuracy/idea-silhouette';
import { pickMeshProvider, proceduralFallbackProvider } from '../space/assets';
import { catalogConceptFor } from '../core/catalog';
import { refreshDNA, type SeedOpts } from '../core/dna';
import { selectDomains, getDomain } from '../domains/registry';
import { referencesOf, mergeReferences, avoidWords, type Reference } from '../core/references';
import { accuracyLabel, type AccuracyLabel } from '../core/accuracy';
import { nextOpsFor, assumedForWorld } from '../core/nextops';
import { applyWithReport, operationOf, operationOfBatch, type OperationKind, type RecordedOperation } from '../core/operations';
import { reinterpretDNA } from '../core/dna';
import { redirectSpace, SPACE_DIRECTION_NAMES, spaceDraftFromText } from '../core/spaceSpec';
import { applyWorldVariant } from '../core/variant';
import { describeBehavior } from '../core/play';
import * as Ideas from './ideas';
import { buildScene } from '../space/scene';
import * as H from '../core/history';
import type { VersionNode } from '../core/history';
import { compilePrompt, represent } from '../generation/prompt';
import type { VisualProvider, ProviderCapability } from '../generation/provider';
import { ProviderFailure } from '../generation/provider';
import { selectProvider, registry as visualRegistry } from '../generation';
import { paintWorld } from '../generation/procedural';
import { representationChannel, type Channel } from '../space/strategy';
import { ImageJobQueue, type ImageJob, type JobResult } from './jobs';
import { hybridEnabled, hybridSettleMs, sharedWorldApproved } from './flags';
import { productFirstCreation, productEvent } from './events';
import { appearanceHash } from '../core/hash';
import { createPlayback } from '../motion/playback';
import { poseFor, type Pose } from '../motion/pose';
import { hybridStateOf, type HybridVisualState } from './visual';
import { SpeechEngine } from '../speech/speech';
import * as Projects from '../state/projects';
import { analyzeDevelopment } from '../develop/analyze';
import { registry } from '../develop/registry';
import { CollabSession, ensureSpace, spaceUrl, spaceId, rename as renamePeer, collabSupported } from '../collab/session';
import type { PeerIdentity, PresenceInfo, SyncPayload } from '../collab/session';
import { OpLog, opKey, stampNs, touchedTargets, persistOpLog, loadOpLog, clearOpLog } from '../collab/replication';
import type { SharedOp, OpStamp } from '../collab/replication';
import { stateHash } from '../core/hash';
import { hashString } from '../core/prng';

export interface VersionView { id: string; label: string; index: number; saved: boolean; active: boolean; branch: string }
export interface BranchView { id: string; count: number; active: boolean; headId: string; label: string }
export interface ProjectView { id: string; name: string; mode: string; updatedAt: number; frame?: string }

export interface Snapshot {
  world: WorldState;
  frame: string | null;
  frameKind: 'sketch' | 'final' | null;
  materializing: boolean;
  renderError: string | null;
  caption: string | null;
  hint: string | null;
  /** intents the last utterance dropped, with reasons — never silent */
  rejected: { type: string; kind: OperationKind; reason: string }[];
  /** idea-path readback — what the typed edit did, with one-step undo */
  ideaReadback?: { text: string; alternate?: string; canUndo: boolean } | null;
  transcript: string;
  listening: boolean;
  orbState: 'idle' | 'listening' | 'interpreting' | 'imagining' | 'error';
  micSupported: boolean;
  versions: VersionView[];
  branches: BranchView[];
  alternates: VersionNode[] | null;   // freshly created branch options
  canUndo: boolean;
  canRedo: boolean;
  projects: ProjectView[];
  hasWorld: boolean;
  providerName: string;
  interpreterId: string;
  assumptions: string[];
  /** the defaults the build assumed — 'width 340 mm', 'brushed steel
      body', 'studio lighting' — visible, changeable by speaking */
  assumed: string[];
  /** deterministic next suggested operations — real utterances the
      interpreter honors, one click each; recomputed per applied op */
  nextOps: string[];
  /** honesty label — how this world's dimensions were produced */
  accuracyLabel: AccuracyLabel | null;
  /** typed references the person named ("inspired by my kettle", "no chrome") */
  references: Reference[];
  direction?: string;
  participants: { name: string; role: string }[];
  development?: import('../develop/types').DevelopmentState;
  devOpen: boolean;
  /** typed failure — a provider problem is never a product problem */
  failure: { kind: FailureKind; detail: string } | null;
  /** representation strategy — spatial (structural 3D) or image (photoreal) */
  channel: Channel;
  /** shared space — live when a session is attached */
  spaceId: string | null;
  collab: boolean;
  collabSupported: boolean;
  /** Phase 12 — whether a live shared space may exist (founder gate). */
  sharedGate: { open: boolean; reason: string | null };
  me: { id: string; name: string };
  presence: PresenceInfo[];          // who else is here right now
  /** live edit locks — a claimed selection or facet. `mine` marks
      the locks this client holds; others belong to a peer whose
      edits on that target are rejected honestly. */
  locks: { target: string; owner: string; mine: boolean }[];
  talk: TalkLine[];                  // the conversation, attached to the idea
  simulation: Simulation | null;     // latest scenario run
  simRuns: Simulation[];             // run history for the open panel
  simOpen: boolean;
  simDraft: { label: string; value: string }[]; // assumptions waiting to run
  /** generated-image captures — the ONLY place generated imagery
      lives. Never drawn in or over the viewport; `current` marks the
      capture whose stateHash is the working world's appearance hash */
  captures: Capture[];
  /** name of the clicked entity — selection never mutates the world */
  selected: string | null;
  /** the picked entity's canonical id — the adornment and gesture
      path key off identity, not display name */
  selectedId: string | null;
  /** shared simulation clock — the one sim time viewport, charts,
      readouts, and the event timeline all read. Null when no run
      is playing back. Derived state: never canonical, never hashed. */
  playback: { runId: string; t: number; duration: number; playing: boolean; speed: number } | null;
  /** deterministic pose of the vehicle at playback.t — entity ids to
      lift, hide (separated stages), and mark burning */
  pose: Pose | null;
  /** run comparison — ids of the two immutable records being compared.
      A is the playback run; B renders as a translucent ghost at the
      same clock t. View state only — the records are never rewritten. */
  compare: { aId: string; bId: string } | null;
  /** run B's pose at the same shared-clock t — same record, same clock */
  ghostPose: Pose | null;
  /** the latest optimization session — candidates live in simRuns;
      this is the search record: request, verdicts, stop reason */
  opt: import('../core/types').OptRun | null;
  /** the unified representation — spatial truth + validated appearance.
      `hero`/`heroUrl` are display projections of this state */
  hybrid: HybridVisualState | null;
}

export interface Capture {
  id: string;
  url: string | null;                    // null while pending or after failure
  revision: number;                      // the stateVersion the image depicts
  stateHash: string;                     // the appearance hash it was made from
  createdAt: number;
  status: 'pending' | 'ready' | 'ready_with_warning' | 'failed' | 'unavailable';
  current: boolean;                      // stateHash matches the working world
}

export interface TalkLine { who: string; text: string; at: number; local: boolean }

// One line in the observability log — what was said, inferred,
// applied, requested, rendered, or failed. Persisted so a session
// can be debugged after the fact.
export interface TraceEntry { t: number; kind: string; detail: string }

type Listener = (s: Snapshot) => void;

const WORLD = (w: WorldState) => JSON.stringify(w);
const CONTROL = new Set(['rewind', 'alternate', 'save', 'load', 'clear', 'undo', 'redo', 'explain', 'clarify', 'choose', 'combine', 'compare', 'develop-query', 'run-action', 'decide', 'rename-branch', 'delete-branch', 'reinterpret', 'play-list', 'world-variant']);

const FAILURE_TEXT: Record<string, string> = {
  provider_unauthorized: 'The image service denied the request — no authorized model is connected.',
  provider_rate_limited: 'The image service is limiting requests right now.',
  provider_unavailable: 'The image service isn’t reachable.',
  provider_unsupported: 'This provider can’t do that yet.',
  representation_failed: 'The view couldn’t be generated.',
  persistence_failed: 'This browser couldn’t keep the latest change.',
};

// semantic direction templates — each produces a genuinely different world
const DIRECTION_RECIPES: Array<[RegExp, (w: WorldState) => void]> = [
  [/conservative|classic|traditional|understated|quiet|timeless/i, (w) => {
    w.descriptors.push('classic', 'understated');
    w.lighting.push('warm'); w.style.push('traditional materials', 'muted palette');
    w.environment.atmosphere = [...(w.environment.atmosphere ?? []), 'calm'];
  }],
  [/modern|contemporary|minimal|sleek|clean|scandinavian/i, (w) => {
    w.descriptors.push('modern', 'minimal');
    w.lighting.push('bright'); w.style.push('contemporary design', 'clean lines');
    w.environment.atmosphere = [...(w.environment.atmosphere ?? []), 'airy'];
  }],
  [/unexpected|wild|bold|experimental|avant|surreal|dramatic/i, (w) => {
    w.descriptors.push('bold', 'unexpected');
    w.lighting.push('dramatic'); w.style.push('experimental design', 'striking contrasts');
    w.environment.atmosphere = [...(w.environment.atmosphere ?? []), 'electric'];
  }],
  [/rustic|warm|cozy|country|homely/i, (w) => {
    w.descriptors.push('rustic', 'warm'); w.style.push('natural wood', 'handcrafted details');
    w.lighting.push('warm');
  }],
  [/luxur|premium|upscale|elegant|refined|expensive/i, (w) => {
    w.descriptors.push('luxurious', 'refined'); w.style.push('premium materials', 'marble and brass');
    w.lighting.push('candlelit');
  }],
  [/industrial|raw|loft|warehouse/i, (w) => {
    w.descriptors.push('industrial'); w.style.push('exposed brick', 'raw concrete', 'steel fixtures');
  }],
  [/warm/i, (w) => { w.lighting.push('warm'); w.descriptors.push('warm'); }],
  [/mood|dark|dim/i, (w) => { w.lighting.push('dim'); w.descriptors.push('moody'); }],
  [/bright|light|airy/i, (w) => { w.lighting.push('bright'); w.descriptors.push('bright'); }],
  [/different|other|new|another/i, (w) => { w.style.push('reinterpreted'); }],
  [/opposite|inverse|reverse/i, (w) => {
    // invert the visual tone rather than just renaming
    w.descriptors.push('inverse');
    w.style.push('opposite approach');
    w.lighting = w.lighting.map((l) => /warm/.test(l) ? 'cool' : /cool/.test(l) ? 'warm' : l);
    if (w.environment.timeOfDay === 'night') w.environment.timeOfDay = 'midday';
    else if (w.environment.timeOfDay) w.environment.timeOfDay = 'night';
  }],
];

export function applyDirection(w: WorldState, name: string) {
  const recipe = DIRECTION_RECIPES.find(([re]) => re.test(name));
  if (recipe) recipe[1](w);
  else w.descriptors.push(name);
  restyleProductComponents(w, name);
  // a space direction is a real re-reading: the spec re-validates
  // from its stored draft under a lens + a direction-hashed seed —
  // four directions differ in layout, DNA and seed, not color (S2)
  if (w.space?.draft) w.space = redirectSpace(w.space, name, w.seed);
  // a world direction is the same ask re-drawn: the spec keeps the
  // stated setting, the generation seed takes the direction's hash —
  // four directions land as four real worlds, not four labels (S8)
  if (w.generation) w.generation.seed = (w.generation.seed ^ hashString(name)) >>> 0;
  w.direction = name;
  w.stateVersion = (w.stateVersion ?? 0) + 1;
}

export class ImagineEngine {
  private history: H.History = H.emptyHistory();
  private working: WorldState = emptyWorld();
  private listeners = new Set<Listener>();
  private speech = new SpeechEngine();
  private frame: string | null = null;
  private frameKind: 'sketch' | 'final' | null = null;
  private materializing = false;
  private renderError: string | null = null;
  private caption: string | null = null;
  private hint: string | null = null;
  private transcript = '';
  private listening = false;
  private renderAbort: AbortController | null = null;
  private renderSeq = 0;
  private lastPrompt = '';
  private commitTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingLabel: string | null = null;
  private pendingOperation?: RecordedOperation;   // attached to the next commit
  readonly opLog: RecordedOperation[] = [];       // every applied op, bounded 200
  lastRejected: { type: string; kind: OperationKind; reason: string }[] = [];
  private alternates: VersionNode[] | null = null;
  /** idea state at the working world's pointer — cached on the
      pointer key so snap() never reparses the store */
  private ideaCache: { key: string; state: IdeaState; unsupported?: { requested: string; nearest: string }[] } | null = null;
  private playbackSession: { runId: string; clock: ReturnType<typeof createPlayback> } | null = null;
  private playbackRaf = 0;
  private playbackLast = 0;
  private providerName = 'Sketch';
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private undoStack: WorldState[] = [];
  private redoStack: WorldState[] = [];
  private recent: string[] = [];
  private inputSeq = 0;
  private inputQueue: Promise<void> = Promise.resolve();
  private branchRenders = new Map<string, AbortController>();
  private frameKey = '';
  private interpreting = false;
  private previewing = false;
  private devOpen = false;
  private failure: { kind: FailureKind; detail: string } | null = null;
  private lastSubjectId: string | undefined;
  private repSeq = 0;
  private traceLog: TraceEntry[] = [];
  private session: CollabSession | null = null;
  private presence: PresenceInfo[] = [];
  private talk: TalkLine[] = [];
  // ── Phase 10 — the shared op log. Every canonical edit, local or
  // remote, is a stamped SharedOp folded in (seq, clientId) order.
  // Each entry carries its own rollback anchor (world before it). ──
  private collabLog = new OpLog();
  private myLocks = new Set<string>();
  private peerLocks = new Map<string, PeerIdentity>();
  private simOpen = false;
  private simViewId: string | null = null;   // which run the open panel shows — viewing never mutates the run
  private simCompare: { aId: string; bId: string } | null = null;   // compare pair — view state, never a mutation
  private lastHeadSent: string | null = null;
  // hybrid pipeline — image jobs shadow the spatial channel. The queue
  // owns settle/supersede/cache; the engine only hears job status and
  // ready results, and only reads them for display when flagged on.
  private jobs = new ImageJobQueue({
    settleMs: hybridSettleMs,
    onJob: (j) => this.onJobUpdate(j),
    onResult: (r) => this.onJobResult(r),
    // contract 2 — a result is only "latest" while the state it
    // depicts is the working state; older captures stay under their
    // own revision
    currentHash: (id) => (id === this.working.subjectId ? appearanceHash(this.working) : ''),
  });
  private latestJob: JobResult | null = null;   // newest ready image for the working subject
  private captures: Capture[] = [];             // the captures tray — bounded, device-memory only
  private selectedId: string | null = null;      // picked entity — UI state, not world state
  private ideaReadback: Snapshot['ideaReadback'] = null;
  /** perf log — edit_applied / view_updated per idea revision, bounded */
  timings: { event: string; ms: number; revision: number }[] = [];

  private readonly resolveProvider: (needs?: ProviderCapability[]) => Promise<VisualProvider>;

  constructor(resolveProvider: (needs?: ProviderCapability[]) => Promise<VisualProvider> = selectProvider) {
    this.resolveProvider = resolveProvider;
    const restored = H.restore();
    if (restored) {
      this.history = restored;
      this.working = cloneWorld(H.head(restored)?.world ?? emptyWorld());
      this.frame = H.head(restored)?.frame ?? null;
      this.frameKind = this.frame ? H.head(restored)?.frameKind ?? 'sketch' : null;
      this.frameKey = this.frame ? this.visualKey(this.working) : '';
      if (this.frameKind === 'final') { this.lastPrompt = this.frameKey; this.lastSubjectId = this.working.subjectId; }
    }
    this.trace('open', this.working.subject ? `resumed ${this.working.subject}` : 'new session');
    this.speech.on((e) => {
      if (e.type === 'start') { this.listening = true; this.notify(); }
      if (e.type === 'end') {
        this.listening = false; this.transcript = '';
        if (this.previewing) { this.previewing = false; void this.render(this.working); }
        this.notify();
      }
      if (e.type === 'interim') { this.transcript = e.text; this.onUtterance(e.text, true); }
      if (e.type === 'final') { this.transcript = ''; this.onUtterance(e.text, false); }
      if (e.type === 'error') this.flashHint(e.error === 'mic-denied' ? 'microphone blocked — press / to type' : e.error);
    });
    if (this.working.subject && !this.frame) this.renderPreview(this.working);
    this.materializing = false;
  }

  subscribe(l: Listener): () => void { this.listeners.add(l); l(this.snap()); return () => this.listeners.delete(l); }
  private notify() {
    const s = this.snap();
    if (s.hasWorld) productFirstCreation();
    this.listeners.forEach((l) => l(s));
    // presence says what you're looking at — keep it truthful
    const head = this.history.headId;
    if (this.session && head !== this.lastHeadSent) {
      this.lastHeadSent = head;
      const h = head ? this.history.nodes.get(head) : null;
      this.session.setViewing(h ? h.world.direction ?? h.label : undefined);
    }
  }

  /** the idea state the working world points at (revision-precise) —
      feeds snapshot projections: nextOps, assumed defaults */
  private ideaStateFor(): { state: IdeaState; unsupported?: { requested: string; nearest: string }[] } | null {
    const ptr = this.working.idea;
    if (!ptr) return null;
    const key = `${ptr.ideaId}:${ptr.branchId}:${ptr.revision}`;
    if (this.ideaCache?.key === key) return this.ideaCache;
    const doc = Ideas.loadIdea(ptr.ideaId);
    const rec = doc?.revisions.find((r) => r.branchId === ptr.branchId && r.revision === ptr.revision)
      ?? (doc ? headOf(doc, ptr.branchId) : undefined);
    if (!rec) { this.ideaCache = null; return null; }
    this.ideaCache = {
      key, state: rec.state,
      unsupported: doc?.revisions.find((r) => r.branchId === ptr.branchId && r.revision === 1)?.unsupported ?? doc?.revisions[0]?.unsupported,
    };
    return this.ideaCache;
  }

  private snap(): Snapshot {
    const tl = H.timeline(this.history);
    const headId = this.history.headId;
    const brs = H.branches(this.history);
    const headNode = H.head(this.history);
    const idea = this.ideaStateFor();
    return {
      world: this.working,
      frame: this.frame,
      frameKind: this.frameKind,
      materializing: this.materializing,
      renderError: this.renderError,
      caption: this.caption,
      hint: this.hint,
      rejected: [...this.lastRejected],
      ideaReadback: this.working.idea ? this.ideaReadback : null,
      transcript: this.transcript,
      listening: this.listening,
      orbState: this.renderError ? 'error'
        : this.listening ? 'listening'
        : this.transcript || this.interpreting ? 'interpreting'
        : this.materializing ? 'imagining'
        : 'idle',
      micSupported: SpeechEngine.supported(),
      versions: tl.map((n) => ({ id: n.id, label: n.label, index: n.index, saved: !!n.saved, active: n.id === headId, branch: n.branch })),
      branches: [...brs.entries()].map(([id, nodes]) => ({ id, count: nodes.length, active: nodes.some((n) => n.id === headId), headId: nodes[nodes.length - 1].id, label: nodes[nodes.length - 1].world.direction ?? (id === 'main' ? 'Original' : nodes[nodes.length - 1].label) })),
      alternates: this.alternates,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      projects: Projects.listProjects().map((p) => ({ id: p.id, name: p.name, mode: p.mode, updatedAt: p.updatedAt, frame: p.frame })),
      hasWorld: !!this.working.subject || this.working.objects.length > 0 || this.working.characters.length > 0 || !!this.working.scenario || !!this.working.generation,
      providerName: this.providerName,
      interpreterId: activeInterpreterId(),
      assumptions: this.working.scenario?.assumptions ?? [],
      assumed: idea ? assumedForIdea(idea.state, idea.unsupported) : assumedForWorld(this.working),
      nextOps: idea ? nextOpsForIdea(idea.state) : nextOpsFor(this.working),
      accuracyLabel: accuracyLabel(this.working),
      references: this.working.references ?? [],
      direction: headNode?.world.direction ?? this.working.direction,
      participants: this.working.participants.map((p) => ({ name: p.name, role: p.role })),
      development: this.devOpen ? this.working.development : undefined,
      devOpen: this.devOpen,
      failure: this.failure,
      channel: representationChannel(this.working),
      spaceId: this.session?.space ?? spaceId(),
      collab: !!this.session,
      collabSupported: collabSupported(),
      sharedGate: this.sharedGate(),
      me: this.session?.me ?? { id: 'you', name: 'You' },
      presence: this.presence,
      locks: [
        ...[...this.myLocks].map((t) => ({ target: t, owner: this.session?.me.name ?? 'You', mine: true })),
        ...[...this.peerLocks.entries()].map(([t, p]) => ({ target: t, owner: p.name, mine: false })),
      ],
      talk: this.talk.slice(-6),
      simulation: this.simOpen
        ? this.working.simulations?.find((s) => s.id === this.simViewId) ?? this.working.simulations?.at(-1) ?? null
        : null,
      simRuns: this.simOpen ? (this.working.simulations ?? []).slice(-6) : [],
      simOpen: this.simOpen,
      playback: this.playbackSession && this.playbackSim()
        ? { runId: this.playbackSession.runId, t: this.playbackSession.clock.time,
            duration: this.playbackSession.clock.duration,
            playing: this.playbackSession.clock.playing, speed: this.playbackSession.clock.speed }
        : null,
      pose: poseFor(this.working, this.playbackSim(), this.playbackSession?.clock.time ?? 0, this.compareAltitudeRef()),
      compare: this.simCompare,
      ghostPose: poseFor(this.working, this.ghostSim(), this.playbackSession?.clock.time ?? 0, this.compareAltitudeRef()),
      opt: this.simOpen ? this.working.optRuns?.at(-1) ?? null : null,
      simDraft: (this.working.simDraft ?? []).map((d) => ({ label: d.label, value: d.value })),
      captures: this.captures.map((c) => ({ ...c, current: c.stateHash === appearanceHash(this.working) })),
      selected: this.selectedName(),
      selectedId: this.selectedId,
      hybrid: hybridEnabled() ? hybridStateOf(this.working, this.latestJob, this.jobs.jobFor?.(this.working.subjectId ?? '') ?? null) : null,
    };
  }

  /** a requested capture enters the tray as pending and settles to
      ready / warned / failed — same job id upserts, newest last */
  private recordCapture(job: ImageJob, url: string | null, status: Capture['status']) {
    const entry: Capture = { id: job.id, url, revision: job.stateVersion, stateHash: job.stateHash, createdAt: job.createdAt, status, current: false };
    const i = this.captures.findIndex((c) => c.id === job.id);
    if (i >= 0) this.captures[i] = entry; else this.captures.push(entry);
    if (this.captures.length > 24) this.captures.splice(0, this.captures.length - 24);
  }

  private selectedName(): string | null {
    if (!this.selectedId) return null;
    if (this.selectedId === this.working.subjectId) return this.working.subject;
    return this.working.objects.find((o) => o.id === this.selectedId)?.name
      ?? this.working.characters.find((c) => c.id === this.selectedId)?.name
      ?? null;
  }

  // ── trajectory playback — one clock, three readers ─────────
  // The run is an immutable record: scrubbing reads it, never
  // writes. Pose and time are derived — no canonical field, no
  // hash input, no commit. A design edit during playback leaves
  // the recorded run untouched and keeps playing it.
  private playbackSim(): Simulation | null {
    const id = this.playbackSession?.runId;
    if (!id) return null;
    return this.working.simulations?.find((s) => s.id === id && (s.trajectory?.length ?? 0) > 0) ?? null;
  }

  /** the ghost run — compare's B side, replayed translucent at the
      same clock time as A. Reads the record, nothing else. */
  private ghostSim(): Simulation | null {
    const id = this.simCompare?.bId;
    if (!id) return null;
    return this.working.simulations?.find((s) => s.id === id && (s.trajectory?.length ?? 0) > 0) ?? null;
  }

  /** when comparing two rocket runs, both poses normalize against the
      larger apogee — a lower flight actually climbs lower in the
      viewport instead of each run stretching to its own max. Display
      scale only; still a compressed presentation mapping, never km-true. */
  private compareAltitudeRef(): number | undefined {
    const cmp = this.simCompare;
    if (!cmp) return undefined;
    const runs = this.working.simulations ?? [];
    const a = runs.find((s) => s.id === cmp.aId), b = runs.find((s) => s.id === cmp.bId);
    if (a?.model !== 'rocket' || b?.model !== 'rocket') return undefined;
    const ap = (s?: Simulation) => typeof s?.metrics?.apogee === 'number' ? s.metrics.apogee as number : 0;
    const m = Math.max(ap(a), ap(b));
    return m > 0 ? m : undefined;
  }

  /** compare two recorded runs — A drives the shared clock, B ghosts.
      Defaults to the last two trajectory runs. View state only. */
  compareRuns(aId?: string, bId?: string): boolean {
    const trajs = (this.working.simulations ?? []).filter((s) => (s.trajectory?.length ?? 0) > 0);
    const a = aId ? this.working.simulations?.find((s) => s.id === aId) : trajs.at(-2);
    const b = bId ? this.working.simulations?.find((s) => s.id === bId) : trajs.at(-1);
    if (!a || !b || a.id === b.id) return false;
    this.simCompare = { aId: a.id, bId: b.id };
    this.simOpen = true;
    this.notify();
    return true;
  }
  stopCompare() { this.simCompare = null; this.notify(); }

  /** "keep the second version" — restore a recorded run's design as a
      new commit on top. The same canonical path a spoken sim-restore
      takes: one commit, undoable, history never rewritten. */
  restoreRun(index: number) {
    // the same funnel every canonical edit takes — while a space is
    // live this stamps and shares the restore like any other gesture
    this.gesture([{ type: 'sim-restore', index }], 'kept that version');
  }

  playSim(runId?: string): boolean {
    const sim = runId
      ? this.working.simulations?.find((s) => s.id === runId)
      : this.working.simulations?.filter((s) => (s.trajectory?.length ?? 0) > 0).at(-1);
    if (!sim?.trajectory?.length) return false;
    if (!this.playbackSession || this.playbackSession.runId !== sim.id)
      this.playbackSession = { runId: sim.id, clock: createPlayback(sim.trajectory, sim.events ?? []) };
    this.playbackSession.clock.play();
    this.pumpPlayback();
    this.notify();
    return true;
  }
  pauseSim() { this.playbackSession?.clock.pause(); this.notify(); }
  seekSim(t: number) { this.playbackSession?.clock.seek(t); this.notify(); }
  seekSimEvent(kind: string, occurrence = 0) { if (this.playbackSession?.clock.seekEvent(kind, occurrence)) this.notify(); }
  setSimSpeed(x: number) { this.playbackSession?.clock.setSpeed(x); this.notify(); }
  stopSim() {
    this.playbackSession = null;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.playbackRaf);
    this.notify();
  }
  /** advance the shared clock — called by the rAF pump in the
      browser, directly in tests. Returns current sim time. */
  tickPlayback(wallMs: number): number {
    const t = this.playbackSession?.clock.tick(wallMs) ?? 0;
    this.notify();
    return t;
  }
  private pumpPlayback() {
    if (typeof requestAnimationFrame !== 'function') return;
    cancelAnimationFrame(this.playbackRaf);
    this.playbackLast = performance.now();
    const step = (now: number) => {
      const c = this.playbackSession?.clock;
      if (!c?.playing) return;
      c.tick(now - this.playbackLast);
      this.playbackLast = now;
      this.notify();
      this.playbackRaf = requestAnimationFrame(step);
    };
    this.playbackRaf = requestAnimationFrame(step);
  }

  /** click an entity — on the live canvas (raycast id) or on the
      photo (idMask pixel). Selection is display state, never a
      world mutation: no version bump, no hash change, no commit. */
  selectEntity(id: string | null) {
    const valid = id && (id === this.working.subjectId
      || this.working.objects.some((o) => o.id === id)
      || this.working.characters.some((c) => c.id === id)) ? id : null;
    if (valid === this.selectedId) return;
    this.selectedId = valid;
    this.trace('select', this.selectedName() ?? 'cleared');
    this.notify();
  }

  /** explicit user request — the only path that asks a provider for a
      generated image. One 'final' job for the current revision; the
      result lands in the captures tray, never in the viewport. */
  capture() {
    if (!hybridEnabled() || !this.working.subjectId) return;
    const job = this.jobs.enqueue(this.working, 'final');
    if (job) this.trace('capture', `${job.id} requested for rev ${job.stateVersion}`);
  }

  /** a released drag — the gesture's intents land through the same
      reducer, undo stack, commit coalescing and render path a
      spoken change takes. One drag → one commit. When a space is
      live the change is also a stamped SharedOp — minted under its
      own id namespace, replicated verbatim, folded everywhere. */
  gesture(intents: Intent[], label: string, opts: { share?: boolean; utterance?: string } = {}) {
    const share = (opts.share ?? true) && !!this.session;
    if (share) {
      const hit = this.lockConflict(intents);
      if (hit) {
        this.lastRejected = intents.map((i) => ({ type: i.type, kind: operationOf(i), reason: `${hit.name} is editing that` }));
        this.flashHint(`${hit.name} is editing that`, 3200);
        return;
      }
    }
    const stamp = share ? this.nextStamp() : null;
    const prev = this.working;
    const next = applyIntents(prev, intents, [], stamp ? stampNs(stamp) : undefined);
    // stateVersion only tracks canonical JSON — sim ops record runs
    // and narrative events, which are real changes the version omits
    if (WORLD(next) === WORLD(prev)) return;
    this.undoStack.push(prev);
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
    this.working = this.withDNA(next, label);
    const gk = operationOfBatch(intents);
    if (gk) this.opRecord(gk, 'gesture', next.stateVersion);
    // same surfacing the utterance path gives a recorded run
    const simGrew = (next.simulations?.length ?? 0) > (prev.simulations?.length ?? 0);
    if (simGrew) { this.simOpen = true; this.simViewId = next.simulations!.at(-1)!.id; }
    this.caption = label;
    this.pendingLabel = label;
    this.trace('gesture', label);
    if (stamp) this.publishOp({
      stamp, author: { id: this.session!.me.id, name: this.session!.me.name },
      label, utterance: opts.utterance, intents, seeded: false,
    }, prev);
    this.scheduleCommit(`gesture:${label}`);
    this.render(this.working);
    this.notify();
  }

  /** a released pointer drag on an idea part — resolves to the typed
      param edit it honestly is (scale handle → the part's size param;
      a wheel sliding along the ground → wheelbase), then lands through
      the same doc→world→undo→commit→render path an utterance takes.
      One drag, one commit, an honest readback — never a transform the
      next compile erases. */
  gestureIdeaDrag(end: { kind: string; id: string; delta: [number, number, number]; factor: number }) {
    const ptr = this.working.idea;
    if (!ptr) return;
    const doc = Ideas.loadIdea(ptr.ideaId);
    const idea = this.ideaStateFor();
    if (!doc || !idea) return;
    const g = ideaDragEdits(idea.state, end.id, {
      kind: end.kind === 'scale' ? 'scale' : 'move',
      delta: end.delta,
      factor: end.factor,
    });
    if (!g) return;
    if (!g.edits.length) {
      // honest refusal — nothing landed, so nothing is committed
      this.caption = g.label;
      this.ideaReadback = { text: g.label, canUndo: headOf(doc).revision > 1 };
      this.notify();
      return;
    }
    const res = applyEdits(doc, g.edits, `drag ${end.id}`);
    this.trace('gesture', `drag ${end.id} → ${res.readback}`);
    this.landIdea(doc, `drag ${end.id}`, res.readback);
  }

  /** live readout while a drag previews on an idea part — the mm value
      the release commits ("wheelbase 1470 → 1560 mm") */
  ideaDragLabel(id: string, kind: string, dx: number, dz: number, factor: number): string {
    const idea = this.ideaStateFor();
    if (!idea) return '';
    return ideaDragLabel(idea.state, id, kind === 'scale' ? 'scale' : 'move', dx, dz, factor);
  }

  // ── observability ───────────────────────────────────────
  /** Verified operations use the same gesture/history/render path as the hand.
   * Each dependency commits only after pure validation and state verification. */
  executePlan(plan: ExecutionPlan, replicate = true, utterance?: string): ExecutionResult {
    const before = this.working;
    const preview = evaluateExecution(before, plan);
    if (preview.result.changed) {
      // one plan = one history step: convert each op against the
      // evolving simulated state, then apply the batch in a single
      // gesture so undo restores the whole operation at once
      let sim = this.working;
      const intents: Intent[] = [];
      for (const op of preview.ops) {
        const its = opIntents(op, sim);
        intents.push(...its);
        sim = applyIntents(sim, its);
      }
      // the gesture lands + shares the RESOLVED intents as one
      // stamped op — peers fold them verbatim, no re-lowering
      if (intents.length) this.gesture(intents, plan.label, { share: replicate, utterance });
    }
    const actual = diffWorlds(before, this.working);
    const result = { ...preview.result, changed: actual.length > 0, diff: actual,
      changedObjects: [...new Set(actual.flatMap((d) => d.entity ? [d.entity] : []))] };
    if (JSON.stringify(actual) !== JSON.stringify(preview.result.diff)) {
      result.status = result.changed ? 'partially_succeeded' : 'failed';
      result.caption = 'The applied state differs from the execution plan.';
      result.validations.push({ step: 'commit', passed: false, detail: result.caption });
    } else result.validations.push({ step: 'commit', passed: true, detail: 'Observed committed state matches the verified plan.' });
    this.trace('execution', JSON.stringify(result));
    return result;
  }

  executeOps(ops: Op | Op[], label = ''): ExecutionResult {
    return this.executePlan(planOperations(Array.isArray(ops) ? ops : [ops], label));
  }

  executeCommand(text: string): ExecutionResult | null {
    const plan = planSpatialCommand(text, this.working);
    if (!plan) return null;
    const result = this.executePlan(plan);
    this.flashHint(result.caption, 6000);
    return result;
  }

  /**
   * Grounded creation (Section 8.8): resolve → retrieve → extract →
   * present → build, all through typed ops on the canonical world.
   * Returns true when the utterance was handled; false hands control
   * back to the normal interpreter (the honest Free-mode fallback).
   */
  private async beginGrounding(query: string, via?: string, utterance?: string): Promise<boolean> {
    this.interpreting = true;
    this.notify();
    let fresh: Grounding;
    try { fresh = extractSpec(await resolveGrounding(query)) }
    catch {
      fresh = extractSpec({ status: 'unavailable', query, candidates: [], sources: [] });
    }
    if (via && (fresh.status === 'ready' || fresh.status === 'needs_input'))
      fresh.notices = [...fresh.notices, `identity resolved via ${via}`];
    const prior = this.working.grounding;
    let g = fresh;
    if (prior?.mode === 'grounded' && (fresh.status === 'ready' || fresh.status === 'needs_input')) {
      try { g = mergeGrounding(prior, fresh) } catch { /* different entity — fresh spec wins */ }
    }
    if (g.status === 'not_found' || g.status === 'unavailable') {
      g.mode = 'free'; // never ground this session again silently
      this.executeOps([{ kind: 'set-grounding', grounding: g }], `grounding · ${query}`);
      this.interpreting = false;
      this.flashHint(g.notices.slice(0, 2).join(' — ') || 'Nothing published found — imagining freely.', 8000);
      return false;
    }
    // generic spec→geometry compiler: a resolved non-catalog entity gets
    // a model-proposed component graph, scale-anchored to its retrieved
    // envelope inside groundedObjects and gated by verifyGrounding.
    // Unavailable/degraded → the honest generic path labels itself.
    if (readiness(g) === 'ready' && !g.catalog && !g.components?.length && g.entity.kind !== 'block') {
      try {
        const comps = await proposeComponents(g);
        if (comps?.length)
          g = { ...g, components: comps, notices: [...g.notices, `construction: ${comps.length} model-proposed parts (assumed), scale-anchored to the spec`] };
      } catch { /* proposer offline — generic fallback labels itself */ }
    }
    const ops: Op[] = [{ kind: 'set-grounding', grounding: g }];
    if (readiness(g) === 'ready') ops.push({ kind: 'build-grounded' });
    const result = this.executeOps(ops, `grounded · ${g.entity.label}`);
    if (utterance) this.working = this.applyReferences(this.working, utterance);
    this.interpreting = false;
    const br = this.working.grounding?.buildResult;
    this.flashHint(br && br.status !== 'built' ? `${result.caption} — ${br.reason ?? br.status}` : result.caption, 8000);
    return true;
  }

  /** Ordinary concepts never reach retrieval — but they are not
      dimensionless either. The catalog resolves them into the same
      structured spec: typical dims + component hierarchy, honestly
      'assumed', user-stated values overriding. The ops are identical
      to retrieved grounding, so verification, the panel and edits
      behave the same way. */
  private beginCatalog(entry: Parameters<typeof catalogGrounding>[1], query: string, utterance: string): void {
    const g = catalogGrounding(query, entry, statedDims(utterance, entry));
    const result = this.executeOps([
      { kind: 'set-grounding', grounding: g },
      { kind: 'build-grounded' },
    ], `catalog · ${g.entity.label}`);
    this.working = this.applyReferences(this.working, utterance);
    this.flashHint(result.caption, 6000);
  }

  // ── Object Slice — typed idea edits → compiled world ──────
  private markTiming(event: 'edit_applied' | 'view_updated' | 'directions', ms: number, revision: number) {
    this.timings.push({ event, ms, revision });
    if (this.timings.length > 500) this.timings.shift();
    this.trace(event, `${ms.toFixed(1)} ms @r${revision}`);
  }

  /** design-language words the prompt carries — its own style words
      plus what resolved inspiration references contribute */
  private designLanguageFor(text: string): string[] {
    const words = styleWordsOf(text);
    for (const r of referencesOf(text)) {
      if (r.kind !== 'inspiration') continue;
      const hit = this.resolveIdeaReference(r.text);
      if (hit) words.push(`inspired by ${hit.label}`, ...hit.designLanguage);
      else words.push(...styleWordsOf(r.text));
    }
    return [...new Set(words)];
  }

  /** SeedOpts shared by every creation lane — domains + their real
      principles + the prompt's design-language words */
  private seedFor(text: string): SeedOpts {
    const domains = selectDomains(text).map((d) => d.id);
    return {
      prompt: text, domains,
      principles: [...new Set(domains.flatMap((id) => getDomain(id)?.principles ?? []))].slice(0, 6),
      designLanguage: this.designLanguageFor(text),
    };
  }

  /** resolve "like my kettle" / "inspired by my toaster" against saved
      idea docs first, then saved projects — deterministic name match */
  /** the named-saved-idea half of resolveIdeaReference, returning the
      doc itself — "put my kettle in a garage" needs the doc, not just
      its inspiration snapshot */
  private findIdeaDoc(name: string): IdeaDoc | null {
    const norm = name.toLowerCase().replace(/^(?:my|the|a|an|our|old)\s+/g, '').trim();
    if (!norm) return null;
    for (const doc of Ideas.listIdeas()) {
      const st = headOf(doc).state;
      const label = TEMPLATES[st.template].label;
      if (norm === label || norm === st.template.replace(/_/g, ' ') || label.includes(norm) || norm.includes(label))
        return doc;
    }
    return null;
  }

  private resolveIdeaReference(name: string):
    { label: string; designLanguage: string[]; materials: string[]; heroMaterial?: MaterialId } | null {
    const norm = name.toLowerCase().replace(/^(?:my|the|a|an|our|old)\s+/g, '').trim();
    if (!norm) return null;
    for (const doc of Ideas.listIdeas()) {
      const st = headOf(doc).state;
      const label = TEMPLATES[st.template].label;
      if (norm === label || norm === st.template.replace(/_/g, ' ') || label.includes(norm) || norm.includes(label))
        return { label, designLanguage: [...(st.style ?? []), label],
          materials: st.parts.map((p) => MATERIALS[p.material].label), heroMaterial: st.parts[0]?.material };
    }
    for (const p of Projects.listProjects()) {
      const hay = `${p.name} ${p.world.subject ?? ''}`.toLowerCase();
      if (!hay.includes(norm)) continue;
      return { label: p.world.subject ?? p.name,
        designLanguage: p.world.designDNA?.designLanguage ?? [],
        materials: p.world.designDNA?.materials ?? [] };
    }
    return null;
  }

  /** typed references for an utterance, with 'idea' sources resolved */
  private resolveReferences(text: string): Reference[] {
    return referencesOf(text).map((r) =>
      r.kind === 'inspiration' && r.source !== 'idea' && this.resolveIdeaReference(r.text)
        ? { ...r, source: 'idea' as const } : r);
  }

  /** merge the utterance's references into the canonical world +
      suppress avoid-words from seeded descriptors/style/materials.
      Returns the new working world (unchanged when nothing landed). */
  private applyReferences(w: WorldState, text: string): WorldState {
    const refs = this.resolveReferences(text);
    if (!refs.length) return w;
    const next = cloneWorld(w);
    next.references = mergeReferences(next.references, refs);
    const bad = avoidWords(refs);
    if (bad.size) {
      next.descriptors = next.descriptors.filter((d) => !bad.has(d.toLowerCase()));
      next.style = next.style.filter((s) => !bad.has(s.toLowerCase()));
      for (const o of next.objects) {
        if (o.material && [...bad].some((w) => o.material!.toLowerCase().includes(w))) o.material = 'wood';
      }
    }
    return next;
  }

  /** Design DNA — structural fields refresh on every applied change
      so they can never disagree with the geometry; intent fields
      persist. `seed` fills intent fields only when the world has no
      DNA yet (creation); `text` appends to modifications. */
  private withDNA(next: WorldState, text?: string, seed?: SeedOpts): WorldState {
    const revision = next.idea?.revision ?? next.stateVersion ?? 0;
    const designDNA = refreshDNA(next.designDNA, next,
      text ? { revision, text } : undefined, seed);
    return { ...next, designDNA };
  }

  /** the shared landing path: doc head → compiled world → undo →
      commit (label = readback) → autosave → view. One utterance,
      one commit — the idea doc is the state of record. */
  private landIdea(doc: IdeaDoc, utterance: string, readback: string, alternate?: string) {
    const head = headOf(doc);
    this.flushCommit();
    const prevWorld = this.working;
    this.undoStack.push(this.working);
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
    const world = ideaToWorld(head.state, this.working);
    world.idea = { ideaId: doc.ideaId, branchId: doc.current, revision: head.revision, stateHash: head.stateHash };
    this.working = this.withDNA(world, readback,
      head.revision === 1 ? this.seedFor(utterance) : undefined);
    // typed references ride the canonical world — "no chrome" is
    // already suppressed inside the doc; the record lands here
    const refs = this.resolveReferences(utterance);
    if (refs.length) this.working = { ...this.working, references: mergeReferences(this.working.references, refs) };
    // idea style words are design language — the set_style op wrote
    // them into state; the DNA's intent field reflects them
    if (head.state.style?.length && this.working.designDNA) {
      const dna = this.working.designDNA;
      this.working = { ...this.working, designDNA: { ...dna, designLanguage: [...new Set([...dna.designLanguage, ...head.state.style])] } };
    }
    this.caption = readback;
    this.ideaReadback = { text: readback, alternate, canUndo: head.revision > 1 };
    this.pendingLabel = readback;
    Ideas.saveIdea(doc);
    this.opRecord(operationOfEdit(head.edit), 'sentence', head.revision);
    // the idea lane replicates as a doc pointer — peers adopt this
    // exact revision of the SHARED doc (same device = same store),
    // not a re-parse of the utterance
    if (this.session) this.publishOp({
      stamp: this.nextStamp(), author: { id: this.session.me.id, name: this.session.me.name },
      label: readback, utterance, intents: [], seeded: head.revision === 1,
      ideaRef: { ideaId: doc.ideaId, branchId: doc.current, revision: head.revision },
    }, prevWorld);
    this.scheduleCommit(utterance);
    const v0 = performance.now();
    try { buildScene(world); } catch { /* headless — timing is best-effort */ }
    this.markTiming('view_updated', performance.now() - v0, head.revision);
    void this.render(world);
    this.notify();
  }

  /** utterance → sayIdea → compiled world. Returns false only when the
      doc can't answer AND the text is a fresh creation naming a
      different object — every other outcome stops the ladder. */
  private sayToIdea(text: string): boolean {
    const ptr = this.working.idea!;
    const doc = Ideas.loadIdea(ptr.ideaId);
    if (!doc) return false;
    // the world is what the person sees: if undo/history moved it, the
    // doc head follows the pointer (revisions are immutable; only the
    // head moves) so the next edit lands on the visible revision
    if (doc.head[ptr.branchId] !== undefined && doc.revisions.some((r) => r.branchId === ptr.branchId && r.revision === ptr.revision)) {
      if (doc.current !== ptr.branchId || doc.head[ptr.branchId] !== ptr.revision) {
        doc.current = ptr.branchId;
        doc.head[ptr.branchId] = ptr.revision;
        Ideas.saveIdea(doc);
      }
    }
    // reinterpret — a doc-level fork: new branch from the creation
    // revision, rebuilt with a different reading; original branch intact
    if (/\breinterpret\b|\b(?:entirely|completely|totally|wholly|a)?\s*different\s+(?:interpretation|reading|take|approach)\b/i.test(text)) {
      const rec = reinterpretIdea(doc, text);
      this.landIdea(doc, text, rec.readback);
      const creation = doc.revisions[0]?.sourceText ?? text;
      this.working = { ...this.working,
        designDNA: reinterpretDNA(this.working.designDNA, this.working,
          { revision: rec.revision, text },
          this.seedFor(creation)) };
      // landIdea recorded the recipe's edit kind — reinterpret is the op
      this.pendingOperation = { kind: 'reinterpret', revision: rec.revision, source: 'sentence' };
      this.opLog[this.opLog.length - 1] = this.pendingOperation;
      this.notify();
      return true;
    }
    const t0 = performance.now();
    const res = sayIdea(doc, text);
    const head = headOf(doc);
    this.markTiming('edit_applied', performance.now() - t0, head.revision);
    this.trace('idea', `"${text}" → ${res.readback}`);
    if (!res.records.length) {
      if (!res.outcomes.length && !res.unsupported) {
        const creation = /^\s*(?:imagine|create|make me|a |an )/i.test(text);
        if (creation && templateFor(text) !== head.state.template) return false;
      }
      // rejected / unsupported / no edit: nothing lands — no commit
      this.ideaReadback = { text: res.readback, alternate: res.alternate, canUndo: head.revision > 1 };
      this.caption = res.readback;
      this.notify();
      return true;
    }
    this.landIdea(doc, text, res.readback, res.alternate);
    // "give me four directions" — the doc now holds direction branches;
    // land them as history alternates so they render as options
    if (res.records.length > 1 && res.records.some((r) => r.branchId !== head.branchId)) {
      this.flushCommit(text);
      const base = H.head(this.history);
      if (base) this.commitIdeaAlternates(doc, text, base, res.records);
    }
    return true;
  }

  private beginIdea(tpl: TemplateId, utterance: string) {
    const id = `idea-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    // "like my kettle" — a resolved inspiration reference seeds the
    // hero material only when the prompt didn't state one
    const inspired = referencesOf(utterance)
      .filter((r) => r.kind === 'inspiration')
      .map((r) => this.resolveIdeaReference(r.text)).find((x) => x?.heroMaterial);
    const t0 = performance.now();
    const doc = createIdea(newIdea(tpl, id, 'main'), utterance,
      inspired?.heroMaterial ? { inspiredMaterial: inspired.heroMaterial } : undefined);
    this.markTiming('edit_applied', performance.now() - t0, 1);
    this.landIdea(doc, utterance, headOf(doc).readback);
    // a first prompt returns four readings — declared axes
    // (proportion / material / finish / size) as real branches,
    // committed to history + rendered; measured by the speed gate
    this.forkIdeaDirections(doc, utterance, 4);
  }

  /** fork `count` direction branches inside the doc, compile each to a
      world, commit them as history alternates, render their frames —
      same shape the 'alternate' control produces on the free path */
  private forkIdeaDirections(doc: IdeaDoc, utterance: string, count: number) {
    this.flushCommit(utterance);
    const base = H.head(this.history);
    if (!base) return;
    const t0 = performance.now();
    const recs = forkDirections(doc, utterance, count);
    Ideas.saveIdea(doc);
    this.markTiming('directions', performance.now() - t0, headOf(doc).revision);
    this.commitIdeaAlternates(doc, utterance, base, recs);
  }

  /** direction records → history alternates + tray + frames. `base`
      is the committed world each direction forks from; head returns
      to it so the working world is unchanged until the person picks */
  private commitIdeaAlternates(doc: IdeaDoc, utterance: string, base: VersionNode, recs: IdeaDoc['revisions']) {
    this.alternates = [];
    for (const rec of recs) {
      const bw = ideaToWorld(rec.state, this.working);
      bw.idea = { ideaId: doc.ideaId, branchId: rec.branchId, revision: rec.revision, stateHash: rec.stateHash };
      bw.direction = rec.readback.split(':')[0];
      const branchId = H.fork(this.history);
      const node = H.commit(this.history, this.withDNA(bw, rec.readback), utterance, bw.direction,
        { branch: branchId, forkFromId: base.id, operation: { kind: 'branch', revision: rec.revision, source: 'sentence' } });
      this.alternates.push(node);
    }
    this.history.headId = base.id;
    H.persist(this.history);
    this.notify();
    const options = [...this.alternates];
    void (async () => { for (const nd of options) {
      if (this.alternates !== null && this.history.nodes.has(nd.id)) await this.render(nd.world, nd.id);
    } })();
  }

  /** one-step idea undo — 'undo' through the same sayIdea path so the
      reverted revision is hash-exact in the doc too */
  ideaUndo() { if (this.working.idea) this.sayToIdea('undo'); }

  /** "build/put X in Y" — resolve X to a saved idea doc and apply the
      setting edits to it, or create a fresh template placed in the
      named setting. Returns false when the normal ladder should
      answer instead (unknown setting, the named thing is the open
      idea, or X isn't a saved doc or template). */
  private placeIdea(p: { thing: string; place: string }, text: string): boolean {
    const edits = settingEditsFor(p.place);
    if (!edits.length) return false;
    const doc = this.findIdeaDoc(p.thing);
    if (doc) {
      if (this.working.idea?.ideaId === doc.ideaId) return false; // the open idea — sayToIdea owns it
      const res = applyEdits(doc, edits, text);
      this.landIdea(doc, text, res.readback);
      return true;
    }
    const tpl = templateFor(p.thing);
    if (!tpl) return false;
    const openTpl = this.working.idea ? Ideas.loadIdea(this.working.idea.ideaId) : null;
    if (openTpl && headOf(openTpl).state.template === tpl) return false; // same object — edit path
    const id = `idea-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    const created = createIdea(newIdea(tpl, id, 'main'), text);
    const res = applyEdits(created, edits, text);
    this.landIdea(created, text, res.readback);
    return true;
  }

  /** photo → twin: POST the image to /api/imagine/twin, validate the
      extraction, seed a doc via docFromState (twin provenance stamped),
      land it. Unknown objects go to the MeshProvider ladder (procedural
      catalog composer) instead of inventing geometry. Every failure
      path is an honest hint, never a silent default. */
  async twinFromPhoto(imageDataUrl: string): Promise<void> {
    let extraction = null;
    try {
      const res = await fetch('/api/imagine/twin', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ image: imageDataUrl }),
      });
      const j = await res.json().catch(() => ({}));
      extraction = validateTwin(j.extraction ?? j);
      if (!res.ok || !extraction) {
        this.flashHint(j.error ?? 'The photo twin service could not read that image', 9000);
        this.notify();
        return;
      }
    } catch {
      this.flashHint('Photo twin service unreachable — nothing was changed', 8000);
      return;
    }
    const id = `idea-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
    const mapped = ideaFromExtraction(extraction, id, { photo: true });
    if ('open' in mapped) {
      // no template covers the object — the MeshProvider ladder:
      // registered AI-3D provider first, procedural catalog composer
      // always last. A miss answers honestly instead of drawing a
      // made-up shape.
      const provider = await pickMeshProvider();
      const asset = await provider.generate({ entityId: id, prompt: mapped.object, imageUri: imageDataUrl });
      if (!asset?.spec) {
        this.flashHint(`I can't twin a "${mapped.object}" yet — no template or catalog concept covers it`, 9000);
        return;
      }
      if (provider === proceduralFallbackProvider) {
        const entry = catalogConceptFor(mapped.object);
        if (entry) { this.beginCatalog(entry, mapped.object, `photo twin of a ${mapped.object}`); return; }
      }
      this.flashHint(`${provider.name} produced a mesh — sketch accuracy, an approximation only`, 9000);
      return;
    }
    const notes: string[] = [];
    // the silhouette gate runs only when the reference photo decodes —
    // 'measured' is earned, never assumed (needs front + side ≥ 0.9)
    try {
      const img = new Image();
      img.src = imageDataUrl;
      await img.decode();
      const cv = document.createElement('canvas');
      cv.width = img.naturalWidth; cv.height = img.naturalHeight;
      const cx = cv.getContext('2d')!;
      cx.drawImage(img, 0, 0);
      const { data, width, height } = cx.getImageData(0, 0, cv.width, cv.height);
      const ref = maskFromRGBA(data, width, height);
      const view = extraction.view === 'side' || extraction.view === 'front' ? extraction.view : null;
      if (ref && view) {
        const raw = await overlapOfIdea(mapped.state, { [view]: ref });
        const overlap = { ...(raw.front != null ? { front: raw.front } : {}), ...(raw.side != null ? { side: raw.side } : {}) };
        const prev = mapped.state.twin ?? { source: 'photo' as const };
        mapped.state.twin = { ...prev, overlap };
        const v = gateVerdict(raw);
        notes.push(`silhouette vs photo (${view}): ${v.detail}${v.passed ? '' : ' — below the 0.9 gate, so this is grounded, not measured'}`);
      }
    } catch { /* headless or undecodable — provenance stays honest */ }
    const sourceText = `photo twin of a ${extraction.object}`;
    const readback = `${TEMPLATES[mapped.state.template].label} — matched from your photo${notes.length ? '. ' + notes.join('. ') : ''}`;
    const doc = docFromState(mapped.state, sourceText, readback);
    this.landIdea(doc, sourceText, readback);
  }

  /** record an operation: lands in opLog always and on the next
      history commit (pendingOperation consumed by commitNow).
      `author` names the participant when the edit isn't the local
      user's — attribution rides the commit node, surviving undo
      and branching. */
  private opRecord(kind: OperationKind, source: RecordedOperation['source'], revision?: number, author?: string) {
    const op: RecordedOperation = { kind, revision: revision ?? this.working.stateVersion ?? 0, source, ...(author ? { author } : {}) };
    this.opLog.push(op);
    if (this.opLog.length > 200) this.opLog.shift();
    this.pendingOperation = op;
  }

  private trace(kind: string, detail: string) {
    this.traceLog.push({ t: Date.now(), kind, detail });
    if (this.traceLog.length > 300) this.traceLog.shift();
  }
  getTrace(): TraceEntry[] { return [...this.traceLog]; }
  private persistTrace() {
    try { localStorage.setItem('imagine.trace.v1', JSON.stringify(this.traceLog.slice(-120))); } catch { /* observability is best-effort */ }
  }

  // representation provenance — every frame/failure ties back to
  // the entities it depicts and the representation it continued from
  private recordRep(target: WorldState, rec: Omit<RepresentationRecord, 'id' | 'createdAt' | 'parentId'>) {
    const parentId = (target.representations ?? []).at(-1)?.id;
    const r: RepresentationRecord = { ...rec, id: `rep_${++this.repSeq}_${Date.now().toString(36)}`, parentId, createdAt: Date.now() };
    target.representations = [...(target.representations ?? []).slice(-29), r];
    return r;
  }

  private flashHint(text: string, ms = 2600) {
    this.hint = text;
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => { this.hint = null; this.notify(); }, ms);
    this.notify();
  }

  // ── input ────────────────────────────────────────────────
  onUtterance(text: string, interim: boolean, from?: PeerIdentity) {
    const t = text.trim();
    if (!t) return;
    const seq = this.inputSeq;

    if (interim) {
      // preview path stays synchronous + free — the world forms under speech
      const { intents, caption, scope } = interpret(t, this.ctx());
      const worldOps = intents.filter((i) => !CONTROL.has(i.type));
      if (worldOps.length) {
        const preview = applyIntents(this.working, worldOps, scope);
        this.previewing = true;
        this.renderPreview(preview);
        this.caption = caption ?? this.caption;
        this.notify();
      }
      return;
    }

    // the idea remembers its conversation — local goes out, remote came in
    if (from) this.pushTalk(from.name, t, false);
    else {
      this.pushTalk(this.session?.me.name ?? 'You', t, true);
    }

    // final: route through the semantic adapter chain (LLM if configured, rules always)
    this.inputQueue = this.inputQueue.then(async () => {
      if (seq !== this.inputSeq) return;
      // Section 8.8 grounded creation — named real things and explicit
      // "to real specs" requests resolve against published sources before
      // the free-imagination interpreter sees them.
      if (!from) {
        if (/\bimagine freely\b/i.test(t) && this.working.grounding) {
          const g = structuredClone(this.working.grounding);
          g.mode = 'free';
          this.executeOps([{ kind: 'set-grounding', grounding: g }], 'imagine freely');
          this.flashHint('Free mode — the spec stays for reference; nothing is sourced.', 5000);
          return;
        }
        // "build/put X in Y" — reach: X names a saved idea doc (apply
        // set_setting edits to THAT doc) or a template to create in a
        // named setting. Must run before sayToIdea so naming a
        // different doc isn't swallowed as an edit on the open idea.
        const pl = placementIn(t);
        if (pl && this.placeIdea(pl, t)) return;
        // Object Slice — an idea-bearing world routes utterances to the
        // typed-edit engine; falling through is what causes drift
        if (this.working.idea && this.sayToIdea(t)) return;
        // templates rank ahead of retrieval and the catalog (kettle exists
        // in both). Creation only — never hijacks an edit on another world.
        const tpl = templateFor(t);
        if (tpl && (!this.working.subject || this.working.idea || /^\s*(?:imagine|create|make me|a |an )/i.test(t))) { this.beginIdea(tpl, t); return; }
        // a space ask is claimed by the room pipeline downstream —
        // proper names in it ("…inspired by the Madeline Auberge
        // Collection") are references, not spec lookups; skipping the
        // grounding lane also skips its misleading not-found readback.
        // An explicit grounding word ("ground the city block…") still
        // owns the lane — the user asked for retrieval on purpose.
        const spaceAsk = !/\b(?:to real specs|as it exists|based on|exactly like|ground(?:ed)?|re-ground)\b/i.test(t)
          && !!spaceDraftFromText(t, { hasSubject: !!this.working.subject });
        const gq = spaceAsk ? null : groundingQuery(t, this.working);
        if (gq && await this.beginGrounding(gq.query, undefined, t)) return;
        const cq = spaceAsk ? null : catalogQuery(t, this.working);
        if (cq) { this.beginCatalog(cq.entry, cq.query, t); return; }
        // construct domains (rocket, chair, marble run…) are designed
        // experience pipelines — they keep precedence over the generic
        // entity resolver, which would otherwise hijack e.g. "rocket lab"
        // into a spec for the company Rocket Lab
        const er = spaceAsk || domainFor(t) ? null : await resolveEntity(t, this.working);
        if (er && await this.beginGrounding(er.query, er.via, t)) return;
      }
      const plan = planSpatialCommand(t, this.working);
      if (plan) {
        const result = this.executePlan(plan, !from, t);
        this.flashHint(result.caption, 6000);
        return;
      }
      // utterance text no longer travels — the stamped op record
      // carries the resolved intents, so peers fold the same edits
      // instead of re-interpreting against a possibly-different world
      this.interpreting = true;
      this.notify();
      this.trace('utterance', t);
      const { intents, caption, correction, scope } = await semanticInterpret(t, this.ctx());
      this.interpreting = false;
      this.previewing = false;
      this.trace('interpret', intents.map((i) => i.type).join(', ') + (caption ? ` → ${caption}` : '') || 'nothing recognized');
      if (seq !== this.inputSeq) return; // superseded by a newer utterance
      this.recent.push(t);
      if (this.recent.length > 8) this.recent.shift();

      // remote utterances (legacy peers) are conversation + control —
      // canonical edits arrive as stamped op records, never as a
      // second interpretation against a possibly-different world
      const worldOps = from ? [] : intents.filter((i) => !CONTROL.has(i.type));
      const control = intents.filter((i) => CONTROL.has(i.type));
      // a peer's lock rejects the edit honestly before it lands
      if (!from && this.session && worldOps.length) {
        const hit = this.lockConflict(worldOps);
        if (hit) {
          this.lastRejected = worldOps.map((i) => ({ type: i.type, kind: operationOf(i), reason: `${hit.name} is editing that` }));
          this.flashHint(`${hit.name} is editing that`, 3200);
          return;
        }
      }
      for (const i of control) this.runControl(i, t);
      if (!worldOps.length) {
        if (!control.length) {
          // pure conversation still travels as talk text
          if (!from) this.session?.say(t, this.history.headId);
          if (!from) {
            this.flashHint('Tell me a little more about what you want to see or change.');
            if (this.frameKey !== this.visualKey(this.working)) void this.render(this.working);
          }
        } else if (!from && this.session) {
          // a control-only edit (decide, choose, …) is still a shared
          // op — it folds verbatim instead of being re-interpreted
          this.publishOp({
            stamp: this.nextStamp(), author: { id: this.session.me.id, name: this.session.me.name },
            label: firstWords(t), utterance: t, intents: [], controls: control,
          }, this.working);
        }
        this.notify(); return;
      }
      this.alternates = null;
      this.flushCommit();

      // future scenarios fork instead of overwriting the present branch
      const hasScenario = worldOps.some((i) => i.type === 'scenario');
      const base = H.head(this.history);
      const branch = hasScenario && base && (this.working.mode !== 'future' || worldOps.some((i) => i.type === 'scenario' && i.newBranch))
        ? `future·${this.history.counter}` : undefined;

      const prev = this.working;
      // a live space stamps the edit before it lands — the stamp's
      // namespace mints this op's entity ids identically on every peer
      const stamp = !from && this.session ? this.nextStamp() : null;
      const report = applyWithReport(this.working, worldOps, scope ?? [], (a, b) => WORLD(a) === WORLD(b), stamp ? stampNs(stamp) : undefined);
      const next = report.world;
      this.lastRejected = report.rejected.map((r) => ({ type: r.intent.type, kind: operationOf(r.intent), reason: r.reason }));
      if (this.lastRejected.length) this.trace('rejected', this.lastRejected.map((r) => `${r.type}: ${r.reason}`).join(' | '));
      const batchKind = operationOfBatch(worldOps);
      if (batchKind) this.opRecord(batchKind, 'sentence');
      // constraint-bearing words feed the feasibility models —
      // "carry 20 lb for 40 min" is a requirement, not a description.
      // pure sim utterances ("add 20 seats") are assumptions applied
      // to the model, not base requirements — keep them out.
      const simOnly = worldOps.every((i) => i.type.startsWith('sim'));
      if (!simOnly && /\d|\bunder\b|\bover\b|\babove\b|\bbelow\b|at least|less than|more than|carry|weigh|\bcost\b|breaks? even/i.test(t))
        next.requirements = [...(next.requirements ?? []), t].slice(-8);
      this.trace('mutation', `applied ${worldOps.length} intent(s)${scope?.length ? ` (protected: ${scope.join('/')})` : ''}`);
      if (worldOps.some((i) => i.type === 'invite')) this.flashHint('They’re on the local list. Share a copy to show them; live collaboration isn’t connected.', 6500);
      // spaces S1 — an approximation speaks its assumptions; a
      // needs_input draft already asks via the clarify intent
      if (worldOps.some((i) => i.type === 'imagine' && (i as { space?: unknown }).space) && next.space?.buildState === 'approximation')
        this.flashHint(`approximation — ${next.space.buildNotes[0] ?? 'built with assumptions'}`, 8000);
      const changed = WORLD(next) !== WORLD(prev);
      if (worldOps.some((i) => i.type === 'materialize')) this.devOpen = true;
      const simGrew = (next.simulations?.length ?? 0) > (this.working.simulations?.length ?? 0);
      if (simGrew) { this.simOpen = true; this.simViewId = next.simulations!.at(-1)!.id; }
      else if (worldOps.some((i) => i.type === 'sim-analyze' && i.about === 'compare') && (next.simulations?.length ?? 0) > 1) {
        this.simOpen = true;   // "compare the runs" — the answer's already measured
        // pair the last two trajectory runs — "compare both outcomes"
        const trajs = (next.simulations ?? []).filter((s) => (s.trajectory?.length ?? 0) > 0);
        this.simCompare = trajs.length >= 2 ? { aId: trajs.at(-2)!.id, bId: trajs.at(-1)!.id } : null;
      }
      else if (worldOps.some((i) => i.type === 'sim-run' || i.type === 'sim-solve' || i.type === 'sim-analyze' || i.type === 'sim-optimize'))
        this.flashHint('No first-pass model for this idea yet — the thought is still on record.');
      if (changed || correction) {
        this.undoStack.push(prev);
        if (this.undoStack.length > 50) this.undoStack.shift();
        this.redoStack = [];
        this.working = this.withDNA(next, t,
          prev.designDNA ? undefined : this.seedFor(t));
        // typed references — "inspired by X", "no chrome" — merge into
        // the canonical world; avoid-words never land as attributes
        this.working = this.applyReferences(this.working, t);
        // selection safety — a deleted/replaced entity can't stay
        // scoped; point the cursor back at nothing rather than a ghost
        if (this.selectedId && this.selectedId !== next.subjectId
          && !next.objects.some((o) => o.id === this.selectedId)
          && !next.characters.some((c) => c.id === this.selectedId)) this.selectedId = null;
        if (correction) this.working.corrections.push(t);
        this.caption = caption ?? null;
        this.pendingLabel = caption ?? firstWords(t);
        if (stamp) this.publishOp({
          stamp, author: { id: this.session!.me.id, name: this.session!.me.name },
          label: caption ?? firstWords(t), utterance: t, intents: worldOps,
          scope: scope ?? undefined,
          controls: control.length ? control : undefined,
          correction: !!correction, seeded: !prev.designDNA,
        }, prev);
        if (branch && base) {
          H.commit(this.history, this.working, t, this.pendingLabel, { branch, forkFromId: base.id });
          this.pendingLabel = null;
          H.persist(this.history);
        } else this.scheduleCommit(t);
        this.render(this.working);
      } else if (this.frameKey !== this.visualKey(this.working) || this.materializing && this.frameKind === 'sketch') {
        void this.render(this.working);
      }
      this.notify();
    }).catch(() => {
      this.interpreting = false;
      this.flashHint('I couldn’t make that change. Your idea is still here.');
    });
  }

  private ctx() {
    const selected = this.selectedId && this.selectedName()
      ? { id: this.selectedId, name: this.selectedName()! }
      : undefined;
    return { mode: this.working.mode as Mode, hasSubject: !!this.working.subject, world: this.working, recent: this.recent, selected };
  }

  private commitNow(utterance: string) {
    const node = H.commit(this.history, this.working, utterance, this.pendingLabel ?? undefined,
      this.pendingOperation ? { operation: this.pendingOperation } : undefined);
    this.pendingLabel = null;
    this.pendingOperation = undefined;
    if (this.frame && this.frameKind && this.frameKey === this.visualKey(node.world)) H.attachFrame(this.history, node.id, this.frame, this.frameKind);
    if (!H.persist(this.history)) this.flashHint('Your idea is here, but browser storage is full. Keep this tab open.', 6000);
    this.notify();
  }

  // Land any coalesced commit before a timeline operation (undo/redo/rewind/
  // branch) so the version graph reflects what the user actually saw.
  private flushCommit(utterance = '') {
    if (!this.commitTimer) return;
    clearTimeout(this.commitTimer);
    this.commitTimer = null;
    this.commitNow(utterance);
  }

  private scheduleCommit(utterance: string) {
    if (this.commitTimer) clearTimeout(this.commitTimer);
    this.commitTimer = setTimeout(() => { this.commitTimer = null; this.commitNow(utterance); }, 900); // coalesce rapid utterances into one version
  }

  // controls that rebuild the working world from this device's own
  // timeline/storage can't be expressed as a shared op — while a
  // space is live they would silently fork the fold, so they refuse
  // honestly instead of diverging. Remote ops carrying one are
  // refused on every peer identically: the refusal IS the consensus.
  private static LOCAL_ONLY = new Set([
    'undo', 'redo', 'rewind', 'clear', 'load',
    'reinterpret', 'world-variant', 'choose', 'combine', 'delete-branch',
  ]);

  private runControl(i: Intent, utterance: string) {
    this.trace('control', i.type);
    if (this.session && ImagineEngine.LOCAL_ONLY.has(i.type)) {
      this.flashHint(`${i.type} isn't shared yet — the live space keeps every edit`, 3600);
      return;
    }
    // the op is recorded even when the control lands nothing — the
    // ledger is about what was asked, not only what committed
    this.opRecord(operationOf(i), 'sentence');
    switch (i.type) {
      case 'reinterpret': {
        // fork a branch and rebuild from the same creation text with
        // a different reading — the original branch stays intact
        const base = H.head(this.history);
        if (!base || !this.working.subject) { this.flashHint('imagine something first'); break; }
        const dirs = ['classic', 'modern', 'unexpected', 'rustic', 'luxurious', 'industrial'];
        const cur = this.working.direction ?? '';
        const nextName = dirs.find((d) => d !== cur) ?? 'modern';
        const branchId = H.fork(this.history);
        const variant = cloneWorld(base.world);
        variant.seed = Math.floor(Math.random() * 1e6);
        applyDirection(variant, nextName);
        const creation = variant.meta?.originalIntent ?? utterance;
        variant.designDNA = reinterpretDNA(base.world.designDNA, variant,
          { revision: variant.stateVersion ?? 0, text: utterance || `reinterpret → ${nextName}` },
          this.seedFor(creation));
        const node = H.commit(this.history, variant, utterance || 'reinterpret', `reinterpreted — ${nextName}`,
          { branch: branchId, forkFromId: base.id, operation: { kind: 'reinterpret', revision: variant.stateVersion ?? 0, source: 'sentence' } });
        this.pendingOperation = undefined;   // committed inline above
        this.undoStack.push(this.working);
        if (this.undoStack.length > 50) this.undoStack.shift();
        this.redoStack = [];
        this.working = variant;
        this.caption = `reinterpreted — ${nextName}`;
        this.render(variant, node.id);
        this.flashHint(`a different interpretation — ${nextName}`);
        this.notify();
        break;
      }
      case 'rename-branch': {
        // name the direction the head node belongs to
        const head = H.head(this.history);
        this.working.direction = i.name;
        if (head) { head.world.direction = i.name; H.persist(this.history); }
        this.flashHint(`direction — ${i.name}`);
        break;
      }
      case 'delete-branch': {
        // remove the current possibility; the original is never deleted
        this.flushCommit(utterance);
        const head = H.head(this.history);
        if (!head || head.branch === 'main') { this.flashHint('the original stays'); break; }
        const doomed = head.branch;
        const back = head.parentId && this.history.nodes.get(head.parentId)
          ? head.parentId
          : ([...this.history.nodes.values()].find((n) => n.branch === 'main')?.id ?? null);
        for (const [id, n] of this.history.nodes) if (n.branch === doomed) this.history.nodes.delete(id);
        this.history.headId = back;
        const target = back ? this.history.nodes.get(back) : null;
        this.working = target ? cloneWorld(target.world) : emptyWorld();
        this.alternates = null;
        this.cancelRenders();
        this.frame = target?.frame ?? null;
        this.frameKind = this.frame ? target?.frameKind ?? 'sketch' : null;
        this.frameKey = this.frame ? this.visualKey(this.working) : '';
        this.lastPrompt = this.frameKind === 'final' ? this.frameKey : '';
        this.lastSubjectId = this.frameKind === 'final' ? this.working.subjectId : undefined;
        this.render(this.working);
        H.persist(this.history);
        this.flashHint('direction removed');
        break;
      }
      case 'undo': {
        this.flushCommit(utterance);
        const prev = this.undoStack.pop();
        if (prev) {
          this.redoStack.push(cloneWorld(this.working));
          this.working = cloneWorld(prev);
          this.caption = null;
          this.pendingLabel = 'undone';
          this.lastSubjectId = undefined; // frame provenance uncertain after semantic undo
          this.scheduleCommit(utterance);
          this.render(this.working);
          this.flashHint('undone');
        } else this.flashHint('nothing to undo');
        break;
      }
      case 'redo': {
        this.flushCommit(utterance);
        const next = this.redoStack.pop();
        if (next) {
          this.undoStack.push(cloneWorld(this.working));
          this.working = cloneWorld(next);
          this.pendingLabel = 'redone';
          this.lastSubjectId = undefined;
          this.scheduleCommit(utterance);
          this.render(this.working);
          this.flashHint('redone');
        } else this.flashHint('nothing to redo');
        break;
      }
      case 'rewind': {
        this.flushCommit(utterance);
        let target: VersionNode | null = null;
        if (i.toLabel) {
          // "back to before the lighting change" — walk labels backwards
          const tl = H.timeline(this.history);
          for (let k = tl.length - 1; k >= 0; k--) {
            if (tl[k].label.toLowerCase().includes(i.toLabel.toLowerCase().slice(0, 12))) {
              target = tl[Math.max(0, k - 1)] ?? tl[k];
              break;
            }
          }
          if (!target) { this.flashHint(`no version matching "${i.toLabel}"`); break; }
          this.history.headId = target.id;
        } else {
          target = H.rewind(this.history, i.steps);
        }
        if (target) {
          this.working = cloneWorld(target.world);
          this.cancelRenders();
          this.frame = target.frame ?? null;
          this.frameKind = this.frame ? target.frameKind ?? 'sketch' : null;
          this.frameKey = this.frame ? this.visualKey(this.working) : '';
          this.lastPrompt = this.frameKind === 'final' ? this.frameKey : '';
          this.lastSubjectId = this.frameKind === 'final' ? this.working.subjectId : undefined;
          this.render(this.working);
          H.persist(this.history);
          this.flashHint(i.toLabel ? `back to before ${i.toLabel}` : 'went back');
        }
        break;
      }
      case 'alternate': {
        // base on latest committed version; if none exists yet, commit the
        // working world now so rapid follow-ups still branch correctly
        this.flushCommit(utterance);
        let base = H.head(this.history);
        if (!base && this.working.subject) {
          if (this.commitTimer) { clearTimeout(this.commitTimer); this.commitTimer = null; }
          base = H.commit(this.history, this.working, utterance || 'concept', this.pendingLabel ?? undefined);
        }
        if (!base) { this.flashHint('imagine something first'); break; }
        this.alternates = [];
        const names = i.directions?.length ? i.directions : [];
        const n = Math.max(Math.min(i.count, 4), Math.min(names.length, 4));
        // space asks get the plain-words direction lenses (S2) so the
        // four readings land as distinct DNA re-validations
        const fallback = base.world.space?.draft ? [...SPACE_DIRECTION_NAMES] : ['classic', 'modern', 'unexpected', 'rustic'];
        for (let k = 0; k < Math.max(n, 1); k++) {
          const direction = names[k] ?? fallback[k];
          const branchId = H.fork(this.history);
          const variant = cloneWorld(base.world);
          variant.seed = Math.floor(Math.random() * 1e6);
          applyDirection(variant, direction);
          const node = H.commit(this.history, variant, utterance, direction, { branch: branchId, forkFromId: base.id });
          this.alternates.push(node);
        }
        this.history.headId = base.id;
        H.persist(this.history);
        this.notify();
        const options = [...this.alternates];
        void (async () => { for (const nd of options) {
          if (this.alternates !== null && this.history.nodes.has(nd.id)) await this.render(nd.world, nd.id);
        } })();
        this.flashHint(names.length > 1 ? `${names.join(' · ')}` : 'another version');
        break;
      }
      case 'world-variant': {
        // a version of the generated world — a canonical branch where
        // only the stated field moved (Phase 9). Forks like
        // 'alternate' but applies the variant's own intents instead of
        // a direction lens; the original branch is untouched.
        this.flushCommit(utterance);
        let base = H.head(this.history);
        if (!base && this.working.subject) {
          if (this.commitTimer) { clearTimeout(this.commitTimer); this.commitTimer = null; }
          base = H.commit(this.history, this.working, utterance || 'concept', this.pendingLabel ?? undefined);
        }
        if (!base || !this.working.generation?.spec) { this.flashHint('a version of what? imagine a world first'); break; }
        const branchId = H.fork(this.history);
        const variant = applyWorldVariant(this.working, i.intents, i.label);
        const node = H.commit(this.history, variant, utterance, i.label,
          { branch: branchId, forkFromId: base.id, operation: { kind: 'world-variant', revision: variant.stateVersion ?? 0, source: 'sentence' } });
        this.undoStack.push(this.working);
        if (this.undoStack.length > 50) this.undoStack.shift();
        this.redoStack = [];
        this.working = variant;
        this.pendingOperation = undefined;
        this.caption = i.label;
        this.render(variant, node.id);
        H.persist(this.history);
        this.flashHint(i.label, 5000);
        this.notify();
        break;
      }
      case 'choose': {
        const pool = this.alternates ?? [...H.branches(this.history).values()].map((b) => b[b.length - 1]);
        const target = pool[i.index];
        if (target) {
          if (this.alternates) this.chooseAlternate(target.id);
          else this.restoreVersion(target.id);
          // the idea remembers what was weighed and what was let go
          const chosen = target.world.direction ?? target.label;
          const rejected = pool.filter((p) => p !== target).map((p) => p.world.direction ?? p.label);
          const nx = cloneWorld(this.working);
          (nx.decisions ??= []).push({ id: `dec_${Date.now().toString(36)}`, question: 'which direction', chosen, rejected: rejected.slice(0, 4), at: Date.now() });
          nx.narrative.events.push(`chose ${chosen}${rejected.length ? ` over ${rejected.slice(0, 3).join(', ')}` : ''}`);
          this.pushWorld(nx, `chose ${chosen}`);
        } else this.flashHint('nothing to choose yet');
        break;
      }
      case 'combine': {
        const pool = this.alternates ?? [...H.branches(this.history).values()].map((b) => b[b.length - 1]);
        const picks = i.indices.map((k) => pool[k]).filter(Boolean) as VersionNode[];
        if (picks.length < 2) { this.flashHint('need at least two versions to combine'); break; }
        const merged = cloneWorld(picks[0].world);
        merged.seed = Math.floor(Math.random() * 1e6);
        merged.direction = `combined ${i.indices.map((k) => k + 1).join(' + ')}`;
        for (const p of picks.slice(1)) {
          for (const d of p.world.descriptors) if (!merged.descriptors.includes(d)) merged.descriptors.push(d);
          for (const s of p.world.style) if (!merged.style.includes(s)) merged.style.push(s);
          for (const l of p.world.lighting) if (!merged.lighting.includes(l)) merged.lighting.push(l);
          for (const o of p.world.objects) if (!merged.objects.some((x) => x.name === o.name)) merged.objects.push({ ...o });
          for (const c of p.world.characters) if (!merged.characters.some((x) => x.name === c.name)) merged.characters.push({ ...c });
        }
        const branchId = H.fork(this.history);
        const mergedDna = this.withDNA(cloneWorld(merged), utterance);
        H.commit(this.history, mergedDna, utterance, `combined ${i.indices.map((k) => k + 1).join(' + ')}`, { branch: branchId, forkFromId: picks[0].id });
        this.working = mergedDna;
        this.alternates = null;
        this.render(merged);
        H.persist(this.history);
        this.flashHint(`combined ${i.indices.map((k) => k + 1).join(' + ')}`);
        break;
      }
      case 'compare': {
        const heads = [...H.branches(this.history).values()].map((b) => b[b.length - 1]).slice(-3);
        if (heads.length >= 2) { this.alternates = heads; this.flashHint('compare'); }
        else this.flashHint('only one direction exists — try "three directions"');
        break;
      }
      case 'explain': {
        const w = this.working;
        const bits: string[] = [];
        if (i.about === 'components') {
          const comps = w.objects.filter((o) => o.parent === w.subjectId || o.kind === 'component');
          const label = (o: (typeof w.objects)[number]) =>
            `${o.name}${o.parent && o.parent !== w.subjectId ? ` ⊂ ${w.objects.find((p) => p.id === o.parent)?.name ?? '?'}` : ''}`;
          this.flashHint(comps.length ? comps.map(label).join(' · ') : 'no components — just the subject', 5200);
          break;
        }
        if (i.about === 'assumptions' || w.scenario?.assumptions.length) {
          const a = w.scenario?.assumptions ?? [];
          this.flashHint(a.length ? `assuming: ${a.join(' · ')}` : 'no assumptions on record', 4200);
          break;
        }
        if (w.subject) bits.push(`${w.descriptors.slice(-3).join(' ')} ${w.subject}`.trim());
        if (w.environment.location) bits.push(`in ${w.environment.location}`);
        if (w.environment.timeOfDay) bits.push(`at ${w.environment.timeOfDay.replace('-', ' ')}`);
        if (w.objects.length) bits.push(`with ${w.objects.slice(-4).map((o) => o.name).join(', ')}`);
        this.flashHint(bits.join(' ') || 'a blank canvas', 4200);
        break;
      }
      case 'clarify':
        this.flashHint(i.question, 4000);
        break;
      case 'play-list': {
        const rules = this.working.play?.behaviors ?? [];
        this.flashHint(rules.length
          ? rules.map((b) => describeBehavior(b)).join(' · ')
          : 'no rules yet — say "when you touch the door it opens"', 8000);
        break;
      }
      case 'develop-query': {
        const dev = this.working.development ?? analyzeDevelopment(this.working, i.focus);
        const act = (id?: string) => dev.actions.find((a) => a.id === id);
        switch (i.query) {
          case 'next': {
            const r = dev.recommendation;
            const a = act(r?.actionId);
            this.flashHint(a ? `next — ${lower(a.description)}. ${r?.reason ?? ''}` : 'nothing actionable yet', 5200);
            break;
          }
          case 'blocked': {
            const b = dev.blockers.filter((x) => !x.resolved);
            this.flashHint(b.length ? b.slice(0, 2).map((x) => x.description).join(' · ') : 'nothing is blocking', 5200);
            break;
          }
          case 'missing': {
            const d = dev.decisions.filter((x) => x.status === 'open');
            this.flashHint(d.length ? `undecided: ${d.map((x) => x.question).join(' · ')}` : 'nothing obvious missing', 5200);
            break;
          }
          case 'plan':
            this.flashHint(`needs: ${dev.requirements.slice(0, 5).map((r) => r.description.toLowerCase()).join(' · ')}`, 5200);
            break;
          case 'fastest': {
            const ready = dev.actions.filter((a) => a.status === 'ready' && a.executionMode === 'internal');
            this.flashHint(ready.length
              ? `fastest — ${ready.length} step${ready.length > 1 ? 's' : ''} can run now: ${ready.slice(0, 3).map((a) => lower(a.description)).join(' · ')}`
              : 'fastest — nothing internal left to run; the gate is a decision or an external provider', 5200);
            break;
          }
          case 'cheapest': {
            const internal = dev.actions.filter((a) => a.executionMode === 'internal' && a.status !== 'complete');
            const external = dev.actions.filter((a) => a.executionMode === 'external');
            this.flashHint(`cheapest — ${internal.length} step${internal.length > 1 ? 's' : ''} happen in here; ${external.length} need outside providers`, 5200);
            break;
          }
        }
        this.devOpen = true;
        break;
      }
      case 'run-action': {
        void this.executeAction(i.match);
        break;
      }
      case 'decide': {
        const dev = this.working.development;
        const open = dev?.decisions.filter((x) => x.status === 'open') ?? [];
        const dec = i.decisionId ? open.find((x) => x.id === i.decisionId)
          : open.find((x) => x.options?.some((o) => o.label.toLowerCase() === i.value.toLowerCase())) ?? open[0];
        if (!dev || !dec) { this.flashHint('nothing waiting on a decision'); break; }
        const next = cloneWorld(this.working);
        const d = next.development!;
        const target = d.decisions.find((x) => x.id === dec.id)!;
        let opt = target.options?.find((o) => o.label.toLowerCase() === i.value.toLowerCase());
        if (!opt) {
          opt = { id: `${target.id}o${(target.options?.length ?? 0) + 1}`, label: i.value };
          (target.options ??= []).push(opt);
        }
        target.selectedOptionId = opt.id;
        target.status = 'resolved';
        this.recomputeDev(d);
        (next.decisions ??= []).push({ id: `dec_${Date.now().toString(36)}`, question: target.question, chosen: opt.label, at: Date.now() });
        next.narrative.events.push(`decided: ${opt.label}`);
        this.pushWorld(next, `decided — ${opt.label}`);
        this.flashHint(`decided — ${opt.label}`);
        void this.autoRun();
        break;
      }
      case 'save': {
        this.flushCommit();
        const project = Projects.saveProject(i.name ?? this.pendingLabel ?? undefined, this.history, this.working);
        if (project) {
          const n = H.head(this.history);
          if (n) { H.markSaved(this.history, n.id); H.persist(this.history); }
          this.flashHint(`saved — ${project.name}`);
        } else this.flashHint(this.working.subject ? 'Couldn’t save to this browser. Keep this tab open and check available storage.' : 'nothing to save yet');
        break;
      }
      case 'load': {
        const found = i.name
          ? Projects.listProjects().find((p) => p.name.toLowerCase().includes(i.name!.toLowerCase()))
          : Projects.listProjects()[0];
        if (found) { this.resumeProject(found.id); }
        else this.flashHint('no saved projects');
        break;
      }
      case 'clear': {
        if (this.beforeSwitch && !this.beforeSwitch()) break;
        ++this.inputSeq;
        this.cancelRenders();
        if (this.commitTimer) clearTimeout(this.commitTimer);
        this.commitTimer = null;
        this.pendingLabel = null;
        this.renderError = null;
        this.failure = null;
        this.caption = null;
        this.transcript = '';
        this.recent = [];
        this.interpreting = false;
        this.frameKey = '';
        this.lastSubjectId = undefined;
        this.working = emptyWorld();
        this.selectedId = null;
        this.simCompare = null;
        this.ideaReadback = null;
        this.frame = null;
        this.frameKind = null;
        this.alternates = null;
        this.devOpen = false;
        this.playbackSession = null;
        this.simOpen = false;
        this.simViewId = null;
        this.undoStack = [];
        this.redoStack = [];
        this.lastPrompt = '';
        this.history = H.emptyHistory();
        H.persist(this.history);
        this.flashHint('a blank canvas');
        break;
      }
    }
  }

  // ── action execution ─────────────────────────────────────
  // The boundary: internal actions run through registered providers
  // (drafting exists); external actions are honestly not_connected.
  private async executeAction(match: string) {
    const w = this.working;
    if (!w.development) {
      const next = cloneWorld(w);
      next.development = analyzeDevelopment(next);
      this.pushWorld(next, 'make it real');
      this.devOpen = true;
    }
    const dev = this.working.development!;
    const m = match.toLowerCase();
    const ALIAS: [RegExp, string][] = [
      [/website|site/, 'launch assets'],
      [/manufacturer|supplier|printer|vendor|contractor/, 'manufactur'],
      [/spec(ification)?/, 'specification'],
      [/packag/, 'packaging'],
      [/brand|logo/, 'brand'],
      [/designer/, 'design'],
    ];
    let target = dev.actions.find((a) => a.description.toLowerCase().includes(m));
    if (!target) {
      const alias = ALIAS.find(([re]) => re.test(m))?.[1];
      if (alias) target = dev.actions.find((a) => a.description.toLowerCase().includes(alias));
    }
    if (!target) { this.flashHint(`no step matches "${match}" — try "what do I need"`, 4200); return; }
    if (target.status === 'complete') { this.flashHint(`${lower(target.description)} — already done`); return; }
    if (target.status === 'blocked' || target.status === 'waiting_for_input') {
      const b = dev.blockers.find((x) => x.actionIds.includes(target.id));
      this.flashHint(b?.description ?? `${target.description} isn't ready yet`, 4800);
      return;
    }
    const provider = target.providerId ? registry.get(target.providerId) : undefined;
    if (target.executionMode === 'external' || !provider) {
      const ref = dev.providers.find((p) => p.integrationStatus === 'not_connected'
        && p.capabilityIds.some((cid) => target.requirementIds.some((rid) =>
          dev.requirements.find((r) => r.id === rid && `cap-${r.category}` === cid))));
      this.flashHint(`${target.description} requires ${ref?.name ?? 'an external provider'} — not connected yet`, 5200);
      return;
    }

    // execute through the registry; mutate a cloned world so undo works
    const source = this.working;
    const next = cloneWorld(source);
    const d = next.development!;
    const act = d.actions.find((x) => x.id === target!.id)!;
    act.status = 'running';
    const res = await provider.execute(act, { imaginationId: next.subjectId ?? 'current', imagination: next });
    if (this.working !== source) return;
    act.updatedAt = new Date().toISOString();
    if (res.ok) {
      this.applyOutcome(next, act.id, res);
      next.narrative.events.push(`completed: ${act.description}`);
      this.pushWorld(next, `did — ${lower(act.description)}`);
      this.devOpen = true;
      this.flashHint(`done — ${lower(act.description)}`);
      void this.autoRun();
    } else {
      act.status = 'failed';
      this.pushWorld(next, `failed — ${lower(act.description)}`);
      this.flashHint(res.error ?? `${lower(act.description)} failed`, 4800);
    }
  }

  // apply a successful ActionResult to a cloned world's dev state
  private applyOutcome(next: WorldState, actionId: string, res: import('../develop/types').ActionResult) {
    const d = next.development!;
    const act = d.actions.find((x) => x.id === actionId)!;
    act.status = 'complete';
    for (const o of res.outputs ?? []) {
      d.outputs.push({
        id: `out${d.outputs.length + 1}`,
        type: o.type === 'research' || o.type === 'decision' ? 'other' : o.type,
        actionId: act.id,
        description: o.description, reference: o.value,
        entityIds: act.inputEntityIds, createdAt: act.updatedAt,
      });
    }
    // closed loop — drafted specs attach back onto their entities
    const spec = res.outputs?.find((o) => o.type === 'specification');
    if (spec) {
      for (const id of act.inputEntityIds) {
        const e = next.objects.find((x) => x.id === id);
        if (e) e.spec = spec.value ?? spec.description;
      }
    }
    for (const r of d.requirements) if (act.requirementIds.includes(r.id)) r.status = 'complete';
    this.recomputeDev(d);
    for (const b of d.blockers) if (b.actionIds.includes(act.id)) b.resolved = true;
  }

  // re-derive action statuses after decisions/actions change
  private recomputeDev(d: NonNullable<WorldState['development']>) {
    for (const a of d.actions) {
      if (a.status === 'complete' || a.status === 'failed' || a.status === 'running' || a.status === 'in_progress') continue;
      const waiting = d.decisions.some((dec) => dec.status === 'open' && dec.affectsActionIds.includes(a.id));
      const still = d.dependencies.some((dd) => dd.toActionId === a.id && dd.type === 'requires'
        && d.actions.find((x) => x.id === dd.fromActionId)?.status !== 'complete');
      a.status = waiting ? 'waiting_for_input' : still ? 'blocked' : 'ready';
    }
  }

  // keep building: run every ready internal action in sequence —
  // stops at the first external step or open decision, honestly.
  private async autoRun(limit = 6) {
    for (let n = 0; n < limit; n++) {
      const dev = this.working.development;
      const next2 = dev?.actions.find((a) => (a.status === 'ready' || a.status === 'in_progress') && a.providerId);
      if (!dev || !next2) break;
      const source = this.working;
      const next = cloneWorld(source);
      const d = next.development!;
      const act = d.actions.find((x) => x.id === next2.id)!;
      const provider = registry.get(act.providerId!)!;
      act.status = 'running';
      const res = await provider.execute(act, { imaginationId: next.subjectId ?? 'current', imagination: next });
      if (this.working !== source) return;
      act.updatedAt = new Date().toISOString();
      if (!res.ok) { act.status = 'failed'; this.pushWorld(next, `failed — ${lower(act.description)}`); break; }
      this.applyOutcome(next, act.id, res);
      next.narrative.events.push(`completed: ${act.description}`);
      this.pushWorld(next, `did — ${lower(act.description)}`);
      this.flashHint(`done — ${lower(act.description)}`, 3200);
    }
    this.devOpen = true;
    this.notify();
  }

  // shared world-update path: undo → commit → render
  private pushWorld(next: WorldState, label: string) {
    this.flushCommit();
    next = this.withDNA(next, label);
    this.undoStack.push(this.working);
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
    this.working = next;
    this.pendingLabel = label;
    this.scheduleCommit(label);
    this.notify();
  }

  // ── rendering ────────────────────────────────────────────
  private renderPreview(w: WorldState) {
    this.materializing = true;
    const canvas = paintWorld(w, 1600, 900);
    this.frame = canvas.toDataURL('image/jpeg', 0.75);
    this.frameKind = 'sketch';
    this.frameKey = this.visualKey(w);
    this.notify();
  }

  private visualKey(w: WorldState) { return `${w.seed}:${compilePrompt(w)}`; }

  private cancelRenders() {
    ++this.renderSeq;
    this.renderAbort?.abort();
    for (const ctl of this.branchRenders.values()) ctl.abort();
    this.branchRenders.clear();
    this.materializing = false;
    if (this.working.subjectId) this.jobs.cancel(this.working.subjectId);
  }

  // ── hybrid pipeline: image job lifecycle ─────────────────
  // Jobs are side output. They never touch world state — a result
  // lands only when the depicted state still is the working state.

  private onJobUpdate(j: ImageJob) {
    if (j.entityId !== this.working.subjectId) return;
    if (j.status === 'pending' || j.status === 'failed' || j.status === 'unavailable')
      this.recordCapture(j, null, j.status === 'pending' ? 'pending' : j.status);
    if (j.status !== 'pending') this.trace('job', `${j.id} ${j.tier} → ${j.status}${j.error ? ` (${j.error})` : ''}`);
    this.persistTrace();
    if (j.status === 'unavailable' || j.status === 'failed') {
      // the 3D frame already on screen stays the truth
      this.materializing = false;
      this.renderError = `capture ${j.status} — ${j.error ?? 'no provider'}. The scene is still live.`;
      this.notify();
    }
  }

  private onJobResult(r: JobResult) {
    if (r.job.entityId !== this.working.subjectId) return;
    // every result lands in the captures tray under its own revision
    // — contract 2: `current` is computed against the working world
    // at snapshot time, an older capture is never shown as current
    this.recordCapture(r.job, r.url, r.job.status === 'ready_with_warning' ? 'ready_with_warning' : 'ready');
    if (r.job.stateHash !== appearanceHash(this.working)) {
      this.trace('job', `${r.job.id} landed after the state moved on — kept as an earlier-version capture`);
      this.notify();
      return;
    }
    this.latestJob = r;
    this.materializing = false;
    this.renderError = null;
    this.providerName = r.providerId;
    this.recordRep(this.working, {
      entityIds: r.job.entityIds,
      providerId: r.providerId,
      operation: 'edit',
      status: 'final',
      nodeId: this.history.headId ?? undefined,
    });
    this.trace('capture', `${r.job.id} final from ${r.providerId} (${r.job.conditioned})`);
    H.persist(this.history);
    this.notify();
  }

  private async render(w: WorldState, nodeId?: string) {
    const state = cloneWorld(w);
    const representation = represent(state);
    const prompt = representation.prompt;
    const key = this.visualKey(state);
    const entityIds = [state.subjectId, ...state.objects.map((o) => o.id), ...state.characters.map((c) => c.id)]
      .filter((x): x is string => !!x);
    const branch = nodeId
      ? this.history.nodes.get(nodeId)?.branch
      : H.head(this.history)?.branch;

    // what is this request trying to do? continuity is requested
    // when the same subject already has a resolved frame
    const prior = !nodeId && this.frame && this.frameKind === 'final' && this.lastSubjectId && this.lastSubjectId === state.subjectId
      ? { frame: this.frame, key: this.lastPrompt }
      : undefined;
    // branch variants inherit their parent's resolved frame so an
    // alternate direction still depicts the same thing, differently
    const parentRef = nodeId
      ? (() => { const p = this.history.nodes.get(nodeId)?.parentId; const pn = p ? this.history.nodes.get(p) : undefined; return pn?.frameKind === 'final' && pn.frame ? { frame: pn.frame, key: this.visualKey(pn.world) } : undefined; })()
      : undefined;
    const reference = prior ?? parentRef;
    const operation: RenderOperation = nodeId ? 'variant'
      : state.facet === 'experience' || state.experience ? 'experience'
      : prior ? 'edit' : 'generate';
    const needs: ProviderCapability[] = operation === 'edit' ? ['image-edit']
      : operation === 'variant' && reference ? ['image-reference'] : [];

    const cached = !nodeId && [...this.history.nodes.values()].find((n) => n.frameKind === 'final' && n.frame && this.visualKey(n.world) === key);
    if (cached) {
      this.renderAbort?.abort(); ++this.renderSeq;
      this.frame = cached.frame!; this.frameKind = 'final'; this.frameKey = key; this.lastPrompt = key;
      this.lastSubjectId = state.subjectId;
      this.renderError = null; this.failure = null; this.materializing = false; this.notify(); return;
    }
    if (!nodeId && key === this.lastPrompt && key === this.frameKey && this.frameKind === 'final' && this.frame) return; // identical world → keep frame
    const seq = nodeId ? this.renderSeq : ++this.renderSeq;
    const ctl = new AbortController();
    if (nodeId) {
      this.branchRenders.get(nodeId)?.abort();
      this.branchRenders.set(nodeId, ctl);
    } else {
      this.renderAbort?.abort();
      this.renderAbort = ctl;
      this.renderError = null; this.failure = null;
      if (!prompt && representationChannel(state) !== 'spatial') {
        this.frame = null; this.frameKind = null; this.frameKey = ''; this.materializing = false;
        this.notify(); return;
      }
      this.renderPreview(state);
    }
    // ── representation strategy: structural worlds take the
    // spatial channel — scale, material, camera and scene changes
    // are geometry, not regenerated pixels. No image model fires.
    if (representationChannel(state) === 'spatial') {
      const done = await this.renderSpatial(state, nodeId, entityIds, branch, operation, seq, ctl);
      if (done) return;              // real scene rendered — honest final frame
      // no WebGL here → fall through to the image providers, honestly
    }
    // generated images are captures — made only on engine.capture(),
    // never auto-rendered into the view (viewport rule)
    let gotFinal = false;
    let provider: VisualProvider | null = null;
    const attempted = new Set<string>();
    // a provider-side failure (quota, outage, unreachable) advances to
    // the next capable provider — a dead key shouldn't blind the canvas
    const nextProvider = async (): Promise<VisualProvider | null> => {
      for (const p of [...visualRegistry].sort((a, b) => (b.capabilityLevel ?? 0) - (a.capabilityLevel ?? 0))) {
        if (attempted.has(p.id)) continue;
        try { if (!p.available || await p.available()) return p; } catch { /* next */ }
      }
      return null;
    };
    do {
    try {
      provider = attempted.size ? await nextProvider() : await this.resolveProvider(needs);
      if (!provider) break;
      attempted.add(provider.id);
      if (ctl.signal.aborted || (seq !== this.renderSeq && !nodeId)) return; // superseded while probing
      if (!nodeId) this.providerName = provider.name;
      const caps = provider.capabilities ?? [];
      this.trace('request', `${operation} → ${provider.id} (level ${provider.capabilityLevel ?? 0})${reference ? ' with reference' : ''}${needs.length && !needs.every((c) => caps.includes(c)) ? ' — continuity requested, provider can’t honor it' : ''}`);
      const gen = provider.render({ world: state, representation, prompt, operation, entityIds, branch, reference, width: 1600, height: 900, signal: ctl.signal });
      for await (const frame of gen) {
        if (ctl.signal.aborted || (seq !== this.renderSeq && !nodeId)) { frame.release?.(); return; } // stale
        if (nodeId) {
          H.attachFrame(this.history, nodeId, frame.url, frame.kind);
          this.recordRep(this.history.nodes.get(nodeId)!.world, { entityIds, branch, providerId: provider.id, operation, status: frame.kind, nodeId });
        } else {
          this.frame = frame.url;
          this.frameKind = frame.kind;
          this.frameKey = key;
          this.recordRep(this.working, { entityIds, branch, providerId: provider.id, operation, status: frame.kind, nodeId: this.history.headId ?? undefined });
          this.trace('frame', `${frame.kind} from ${provider.id}`);
          for (const node of this.history.nodes.values()) {
            if (this.visualKey(node.world) === key) H.attachFrame(this.history, node.id, frame.url, frame.kind);
          }
        }
        if (frame.kind === 'final') {
          gotFinal = true;
          if (!nodeId) {
            this.materializing = false;
            this.lastPrompt = key;
            this.lastSubjectId = state.subjectId;
          }
          H.persist(this.history);
        }
        this.notify();
      }
    } catch (e) {
      if (ctl.signal.aborted) return;
      const failure: { kind: FailureKind; detail: string } = e instanceof ProviderFailure
        ? { kind: e.kind, detail: e.message }
        : { kind: 'provider_unavailable', detail: String((e as Error)?.message ?? e) };
      if (!nodeId) this.failure = failure;
      this.trace('error', `${failure.kind}: ${failure.detail}`);
      const target = nodeId ? this.history.nodes.get(nodeId)?.world : this.working;
      if (target) this.recordRep(target, { entityIds, branch, providerId: provider?.id ?? 'none', operation, status: 'failed', nodeId, error: failure.detail, failure: failure.kind });
      this.persistTrace();
      // provider-side trouble → another provider may still answer;
      // interpretation/representation errors won't heal by switching
      const retryable = ['provider_unavailable', 'provider_unauthorized', 'provider_rate_limited'].includes(failure.kind);
      if (retryable) continue;
    } finally {
      if (nodeId && this.branchRenders.get(nodeId) === ctl) this.branchRenders.delete(nodeId);
    }
    break;
    } while (!gotFinal);
    // provider gave up before a final frame → what's on screen is a
    // live approximation, not a generated image — say so honestly
    if (!nodeId && seq === this.renderSeq && !ctl.signal.aborted) {
      if (!gotFinal) this.renderError = `${this.failure ? FAILURE_TEXT[this.failure.kind] ?? this.failure.detail : 'The image couldn’t finish.'} Your idea is still here — this is a rough preview.`;
      this.materializing = false;
      this.notify();
    }
  }

  // The structural channel: ImaginationState → SceneSpec → renderer.
  // Same entity ids, same history, same provenance — the only thing
  // that changes is that geometry replaces regenerated pixels.
  // Returns false only when WebGL is unavailable (node tests, exotic
  // browsers) so the caller can degrade to the image path honestly.
  private async renderSpatial(state: WorldState, nodeId: string | undefined, entityIds: string[], branch: string | undefined, operation: RenderOperation, seq: number, ctl: AbortController): Promise<boolean> {
    let url: string | null = null;
    try {
      const { renderSceneSnapshot } = await import('../space/render');
      url = await renderSceneSnapshot(state, 1600, 900);
    } catch { /* no WebGL — degrade */ }
    if (ctl.signal.aborted || (seq !== this.renderSeq && !nodeId)) return true; // superseded — stay quiet
    if (!url) return false;
    const key = this.visualKey(state);
    if (!nodeId) this.providerName = 'the scene itself';
    if (nodeId) {
      H.attachFrame(this.history, nodeId, url, 'final');
      const node = this.history.nodes.get(nodeId);
      if (node) this.recordRep(node.world, { entityIds, branch, providerId: 'spatial-engine', operation, status: 'final', nodeId });
    } else {
      this.frame = url;
      this.frameKind = 'final';
      this.frameKey = key;
      this.lastPrompt = key;
      this.lastSubjectId = state.subjectId;
      this.materializing = false;
      this.recordRep(this.working, { entityIds, branch, providerId: 'spatial-engine', operation, status: 'final', nodeId: this.history.headId ?? undefined });
      for (const node of this.history.nodes.values()) {
        if (this.visualKey(node.world) === key) H.attachFrame(this.history, node.id, url, 'final');
      }
    }
    this.trace('frame', 'final from spatial-engine');
    H.persist(this.history);
    this.notify();
    return true;
  }

  // ── interaction surface for UI ───────────────────────────
  /** photo-mode capture — a frame of the live world view enters the
      provenance log under its real renderer id; returns the rep id
      so the caller can pin it as a Reality Frame. */
  recordWorldPhoto(providerId: 'world-raster' | 'world-pathtracer', samples: number): string {
    const r = this.recordRep(this.working, {
      entityIds: this.working.subjectId ? [this.working.subjectId] : [],
      providerId, operation: 'experience', status: 'final',
      nodeId: this.history.headId ?? undefined,
    });
    this.trace('photo', `${providerId} · ${samples} sample${samples === 1 ? '' : 's'}`);
    return r.id;
  }

  toggleMic() { this.speech.toggle(); }

  type(text: string) { this.onUtterance(text, false); }

  undo() { this.runControl({ type: 'undo' }, ''); }
  redo() { this.runControl({ type: 'redo' }, ''); }

  restoreVersion(id: string) {
    if (this.session) { this.flashHint("time travel isn't shared yet — leave the space to explore versions", 4000); return; }
    const n = this.history.nodes.get(id);
    if (!n) return;
    this.flushCommit();
    ++this.inputSeq;
    this.cancelRenders();
    this.history.headId = id;
    this.working = cloneWorld(n.world);
    this.frame = n.frame ?? null;
    this.frameKind = this.frame ? n.frameKind ?? 'sketch' : null;
    this.frameKey = this.frame ? this.visualKey(this.working) : '';
    this.lastPrompt = this.frameKind === 'final' ? this.frameKey : '';
    this.lastSubjectId = this.frameKind === 'final' ? this.working.subjectId : undefined;
    this.renderError = null;
    this.alternates = null;
    // the playing record belongs to the version we just left — a
    // restored world must never keep scrubbing a run it doesn't hold
    this.playbackSession = null;
    this.simViewId = null;
    this.simCompare = null;
    this.render(this.working);
    H.persist(this.history);
    this.notify();
  }

  chooseAlternate(id: string) {
    this.restoreVersion(id);
    this.alternates = null;
    this.flashHint('exploring this direction');
  }

  dismissAlternates() { this.alternates = null; this.notify(); }

  dismissDevelopment() { this.devOpen = false; this.notify(); }

  runAction(match: string) { void this.executeAction(match); }

  decide(value: string, decisionId?: string) { this.runControl({ type: 'decide', value, decisionId }, ''); }

  saveCurrent(name?: string) { this.runControl({ type: 'save', name }, ''); }

  // Studio guard also covers spoken clear / recall, which bypass the command bar.
  beforeSwitch?: () => boolean;

  keepDraft(name?: string) {
    if (this.session) return false;
    this.flushCommit();
    if (!this.history.headId) return !this.snap().hasWorld;
    return !!Projects.saveProject(name || this.working.subject || undefined, this.history, this.working, true);
  }

  /** portable project file — world + full version graph, commit flushed first. */
  exportProjectFile(name: string): string {
    this.flushCommit();
    return Projects.encodeProjectFile(name, this.working, this.history);
  }

  resumeProject(id: string) {
    if (this.session) { this.flashHint('loading a project would drop the shared space — leave it first', 4200); return; }
    const p = Projects.listProjects().find((x) => x.id === id);
    if (!p) { this.flashHint('project not found'); return; }
    if (this.beforeSwitch && !this.beforeSwitch()) return;
    this.flushCommit();
    ++this.inputSeq;
    this.cancelRenders();
    this.history = Projects.projectToHistory(p);
    this.selectedId = null;
    this.simCompare = null;
    this.ideaReadback = null;
    this.working = cloneWorld(p.world);
    this.frame = p.frame?.startsWith('blob:') ? null : p.frame ?? null;
    this.frameKind = this.frame ? H.head(this.history)?.frameKind ?? 'sketch' : null;
    this.frameKey = this.frame ? this.visualKey(this.working) : '';
    this.renderError = null;
    this.alternates = null;
    this.undoStack = [];
    this.redoStack = [];
    this.lastPrompt = '';
    this.lastSubjectId = undefined;
    this.playbackSession = null;
    this.simViewId = null;
    this.render(this.working);
    H.persist(this.history);
    this.flashHint(`resumed — ${p.name}`);
    this.notify();
    return p.name;
  }

  exportFrame(): string | null {
    return this.frame;
  }

  checkpoint() { this.flushCommit(); H.persist(this.history); }

  retryImage() { this.lastPrompt = ''; void this.render(this.working); }

  // ── collaboration ────────────────────────────────────────
  // One session = one shared space. Canonical edits travel as
  // stamped SharedOps — (client, seq) — and EVERY peer folds the
  // same op set in the same (seq, clientId) order over the same
  // base through applyIntents: same input, same order, same fold →
  // one state hash. Late arrivals rebase the tail. A reload catches
  // up from the persisted log + the sync tail.
  private pushTalk(who: string, text: string, local: boolean) {
    this.talk.push({ who, text, at: Date.now(), local });
    if (this.talk.length > 60) this.talk.shift();
    this.notify();
  }

  /** Phase 12 — the shared-world gate. A live shared space exists
      only after the safety / moderation / age safeguards pass the
      founder's review; the flag is typed and default-OFF. The
      read-only share copy is unaffected — this gates only the live
      space. */
  sharedGate(): { open: boolean; reason: string | null } {
    if (sharedWorldApproved()) return { open: true, reason: null };
    return {
      open: false,
      reason: 'shared spaces stay closed — safety, moderation and age safeguards are pending founder approval (the read-only share copy still works)',
    };
  }

  /** Create/join a shared space. Returns the link to hand someone. */
  shareSpace(): string | null {
    if (!collabSupported()) return null;
    if (!sharedWorldApproved()) { this.trace('gate', 'share blocked — shared-world safeguards pending approval'); return null; }
    if (this.session) { productEvent('invite_sent', { space: this.session.space }); return spaceUrl(this.session.space); }
    const id = ensureSpace();
    this.shareWith(id);
    // an existing idea seeds the space for whoever joins — the sync
    // carries the op log too, so they land inside the same fold
    this.flushCommit();
    if (this.history.nodes.size || this.collabLog.size) this.session!.sendSync(this.syncPayload());
    productEvent('invite_sent', { space: id });
    return spaceUrl(id);
  }

  leaveSpace() {
    const space = this.session?.space;
    this.session?.close();
    this.session = null;
    this.presence = [];
    this.myLocks.clear();
    this.peerLocks.clear();
    if (space) clearOpLog(space);
    this.lastHeadSent = null;
    try { localStorage.removeItem('imagine.space'); } catch { /* fine */ }
    const u = new URL(location.href); u.search = '';
    history.replaceState(null, '', u.toString());
    this.notify();
  }

  spaceUrl(): string | null { return this.session ? spaceUrl(this.session.space) : null; }

  /** ops from the command bus land through the one funnel — apply +
      stamp + share, exactly like a gesture. */
  broadcastOps(ops: Op[], label: string) {
    this.gesture(ops.flatMap((o) => opIntents(o, this.working)), label);
  }

  // ── the stamped op pipeline ───────────────────────────────

  /** my next stamp — (this session's client id, one past my highest
      seq in the shared log). Logical only: no clock. */
  private nextStamp(): OpStamp {
    return { client: this.session!.me.id, seq: this.collabLog.nextSeq(this.session!.me.id) };
  }

  /** A local edit already applied → record it in the log at its
      sorted position, broadcast it, and rebase if a later-stamped
      remote op had already landed ahead of it. */
  private publishOp(op: SharedOp, prev: WorldState) {
    const idx = this.collabLog.insert(op);
    if (idx < 0) return;
    const entries = this.collabLog.entries;
    if (idx === entries.length - 1) {
      entries[idx].before = prev;
    } else {
      // a later-stamped remote op already landed — my edit sorts
      // BEFORE it in the shared order: refold from the displaced
      // entry's anchor so my optimistic apply is replaced by the
      // canonical one.
      const anchor = entries[idx + 1]?.before;
      if (anchor) { entries[idx].before = anchor; this.rebaseFrom(idx); }
      else { entries[idx].before = prev; entries[idx].late = true; this.trace('collab', `op ${opKey(op.stamp)} landed inside sealed history`); }
    }
    this.ensureAuthor(this.working, op.author);
    this.session?.sendOp(op);
    this.persistOps();
  }

  /** every op adds its author to the canonical participant roster —
      the same fold step on every peer keeps authorship identical */
  private ensureAuthor(w: WorldState, author: { id: string; name: string }) {
    if (!w.participants.some((p) => p.id === author.id))
      w.participants = [...w.participants, { id: author.id, name: author.name, role: 'collaborator' }];
  }

  /** ONE fold step — the canonical shared apply. Deterministic:
      same world + same record → same result on every peer, whether
      it's the tail apply or a rebase replay. */
  private foldStep(w: WorldState, op: SharedOp): WorldState {
    let next: WorldState;
    if (op.ideaRef) {
      next = this.ideaFoldStep(w, op);
    } else {
      next = applyIntents(w, op.intents, op.scope ?? [], stampNs(op.stamp));
      next = this.withDNA(next, op.utterance ?? op.label, op.seeded ? this.seedFor(op.utterance ?? op.label) : undefined);
      if (op.utterance) {
        next = this.applyReferences(next, op.utterance);
        const simOnly = op.intents.every((i) => i.type.startsWith('sim'));
        if (!simOnly && /\d|\bunder\b|\bover\b|\babove\b|\bbelow\b|at least|less than|more than|carry|weigh|\bcost\b|breaks? even/i.test(op.utterance))
          next.requirements = [...(next.requirements ?? []), op.utterance].slice(-8);
        if (op.correction) next.corrections.push(op.utterance);
      }
    }
    this.ensureAuthor(next, op.author);
    return next;
  }

  /** idea-doc lane: adopt the exact revision the author landed —
      the doc is the shared canonical store on this device. */
  private ideaFoldStep(w: WorldState, op: SharedOp): WorldState {
    const ref = op.ideaRef!;
    const doc = Ideas.loadIdea(ref.ideaId);
    const rec = doc?.revisions.find((r) => r.branchId === ref.branchId && r.revision === ref.revision);
    if (!doc || !rec) {
      this.trace('collab', `idea ${ref.ideaId}@${ref.revision} not on this device — edit skipped`);
      return w;
    }
    const world = ideaToWorld(rec.state, w);
    world.idea = { ideaId: doc.ideaId, branchId: rec.branchId, revision: rec.revision, stateHash: rec.stateHash };
    let next = this.withDNA(world, op.label, rec.revision === 1 ? this.seedFor(op.utterance ?? op.label) : undefined);
    const refs = op.utterance ? this.resolveReferences(op.utterance) : [];
    if (refs.length) next = { ...next, references: mergeReferences(next.references, refs) };
    if (rec.state.style?.length && next.designDNA) {
      const dna = next.designDNA;
      next = { ...next, designDNA: { ...dna, designLanguage: [...new Set([...dna.designLanguage, ...rec.state.style])] } };
    }
    return next;
  }

  /** rebase: an op landed mid-log — refold everything after it from
      the displaced entry's anchor. Every entry's `before` is updated
      to the world the fold actually produced. */
  private rebaseFrom(idx: number) {
    const entries = this.collabLog.entries;
    const anchor = entries[idx].before;
    if (!anchor) return; // sealed (folded) region — guarded by callers
    let w = anchor;
    for (let j = idx; j < entries.length; j++) {
      entries[j].before = w;
      w = this.foldStep(w, entries[j].op);
    }
    this.working = w;
  }

  /** a remote op arrives: dedupe, place in the total order, apply —
      tail apply when it's newest, rebase when it lands mid-log. */
  private acceptOp(op: SharedOp) {
    const idx = this.collabLog.insert(op);
    if (idx < 0) return false;                    // replay — deduped
    const entries = this.collabLog.entries;
    const prev = this.working;
    if (idx === entries.length - 1) {
      entries[idx].before = prev;
      this.working = this.foldStep(prev, op);
    } else {
      const anchor = entries[idx + 1]?.before;    // the displaced entry's world
      if (anchor) {
        entries[idx].before = anchor;
        this.rebaseFrom(idx);
      } else {
        // landed inside the sealed sync prefix — no anchor exists to
        // refold from. Apply at the end honestly and flag it: the op
        // is NOT lost, but its fold position was approximated.
        entries[idx].late = true;
        entries[idx].before = prev;
        this.working = this.foldStep(prev, op);
        this.trace('collab', `late op ${opKey(op.stamp)} applied out of order`);
      }
    }
    this.persistOps();
    return true;
  }

  /** what lands around a remote op's world change — the same
      bookkeeping a local edit gets. */
  private afterSharedEdit(op: SharedOp, prev: WorldState) {
    const next = this.working;
    this.undoStack.push(prev);
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
    if (this.selectedId && this.selectedId !== next.subjectId
      && !next.objects.some((o) => o.id === this.selectedId)
      && !next.characters.some((c) => c.id === this.selectedId)) this.selectedId = null;
    const simGrew = (next.simulations?.length ?? 0) > (prev.simulations?.length ?? 0);
    if (simGrew) { this.simOpen = true; this.simViewId = next.simulations!.at(-1)!.id; }
    this.caption = `${op.author.name}: ${op.label}`;
    this.pendingLabel = `${op.author.name}: ${op.label}`;
    const kind = operationOfBatch(op.intents);
    if (kind) this.opRecord(kind, 'system', next.stateVersion, op.author.name);
    this.scheduleCommit(op.utterance ?? op.label);
    this.render(this.working);
    this.notify();
  }

  private receiveOp(op: SharedOp, who: PeerIdentity) {
    if (this.collabLog.has(op.stamp)) return;   // dedupe BEFORE side effects
    this.flushCommit();
    const prev = this.working;
    // the peer's control intents (decide, choose, alternate) run
    // through the same control path — view/timeline effects only
    for (const c of op.controls ?? [])
      if (c.type === 'decide' || c.type === 'choose' || c.type === 'alternate') this.runControl(c, op.utterance ?? op.label);
    if (op.utterance || op.intents.length || op.ideaRef)
      this.pushTalk(op.author.name || who.name, op.utterance ?? op.label, false);
    if (this.acceptOp(op)) this.afterSharedEdit(op, prev);
  }

  // ── locks — advisory mutual exclusion on a selection/facet ──

  /** the first peer-owned lock an intent batch touches, or null */
  private lockConflict(intents: Intent[]): PeerIdentity | null {
    if (!this.peerLocks.size) return null;
    for (const t of touchedTargets(intents)) {
      const owner = this.peerLocks.get(t);
      if (owner) return owner;
    }
    return null;
  }

  /** claim targets (entity ids, entity names, or facet words like
      'lighting'/'objects'/'camera') for this client — broadcast. */
  lockTargets(targets: string[]): boolean {
    if (!this.session || !targets.length) return false;
    for (const t of targets) { this.myLocks.add(t); this.peerLocks.delete(t); }
    this.session.sendLock(targets, true);
    this.notify();
    return true;
  }

  unlockTargets(targets: string[]) {
    if (!this.session || !targets.length) return;
    for (const t of targets) this.myLocks.delete(t);
    this.session.sendLock(targets, false);
    this.notify();
  }

  /** lock the current selection — the spatial click target */
  lockSelection(): boolean {
    const id = this.selectedId;
    if (!id) return false;
    return this.lockTargets([id]);
  }

  unlockSelection(): boolean {
    const id = this.selectedId;
    if (!id || !this.myLocks.has(id)) return false;
    this.unlockTargets([id]);
    return true;
  }

  isLockedByPeer(target: string): PeerIdentity | null { return this.peerLocks.get(target) ?? null; }

  /** the shared log's own accounting — how many ops it holds, how
      many arrived sealed by a sync, how many landed out-of-order
      (the honest divergence-risk counter). */
  collabStats() {
    return {
      ops: this.collabLog.size,
      folded: this.collabLog.folded,
      late: this.collabLog.entries.filter((e) => e.late).length,
    };
  }

  /** ask peers to re-send their sync — the tail catch-up path when
      a delivery gap is suspected. */
  requestSync() { this.session?.requestSync(); }

  private persistOps() {
    if (this.session) persistOpLog(this.session.space, this.collabLog, this.working);
  }

  /** the sync payload — history graph + the shared op log + the hash
      it folded to (for tail verification) + the locks I hold. */
  private syncPayload(): SyncPayload {
    this.flushCommit();
    return {
      history: H.serialize(this.history), headId: this.history.headId, counter: this.history.counter,
      ops: this.collabLog.entries.map((e) => e.op),
      worldHash: stateHash(this.working),
      locks: [...this.myLocks],
    };
  }

  /** ephemeral avatar pose → presence. Local physics play (drops,
      flight playback) is deliberately NOT replicated — canonical ops
      are. Positions are last-seen markers, honest about staleness. */
  updatePresence(pos: [number, number, number] | null, heading = 0, mode = 'walk') {
    if (pos) this.session?.setPresence(pos, heading, mode);
    else this.session?.clearPresence();
  }

  renameMe(name: string) {
    const me = renamePeer(name);
    if (this.session) {
      const space = this.session.space;
      this.session.close();
      this.session = null;
      this.presence = [];
      this.shareWith(space);
    }
    this.notify();
    return me;
  }

  /** Join a space someone else created — used on ?space= links. */
  joinSpace(id: string) {
    if (!sharedWorldApproved()) {
      this.trace('gate', `join ${id} blocked — shared-world safeguards pending approval`);
      this.flashHint('shared worlds are gated — safety, moderation and age safeguards are pending founder approval', 5200);
      return;
    }
    try { localStorage.setItem('imagine.space', id); } catch { /* fine */ }
    this.shareWith(id);
  }

  private shareWith(space: string) {
    if (!collabSupported() || !sharedWorldApproved() || this.session) return;
    this.session = new CollabSession(space, this.sessionHandlers());
    this.lastHeadSent = null;
    // resume the persisted log for this space — a reload catches up
    // from the tail instead of desyncing
    const saved = loadOpLog(space);
    if (saved?.ops.length) {
      this.collabLog.seed(saved.ops);
      if (WORLD(saved.world) !== WORLD(this.working)) {
        // the committed history lags the log's last fold — resume
        // from the canonical state the log produced
        this.working = cloneWorld(saved.world);
        this.render(this.working);
      }
    }
    this.notify();
  }

  private sessionHandlers(): ConstructorParameters<typeof CollabSession>[1] {
    return {
      onUtterance: (text, who) => {
        this.flashHint(`${who.name} — ${text.length > 40 ? text.slice(0, 40) + '…' : text}`, 3200);
        this.onUtterance(text, false, who);
      },
      onOps: (ops, label, who) => {
        // legacy peers — canonical ops lowered against OUR world,
        // applied locally (not re-shared: they aren't stamped)
        this.flushCommit();
        this.pushTalk(who.name, label, false);
        this.gesture((ops as Op[]).flatMap((o) => opIntents(o, this.working)), `${who.name}: ${label}`, { share: false });
      },
      onOp: (op, who) => this.receiveOp(op, who),
      onLock: (targets, on, who) => {
        for (const t of targets) {
          if (on) { if (!this.myLocks.has(t)) this.peerLocks.set(t, who); }
          else if (this.peerLocks.get(t)?.id === who.id) this.peerLocks.delete(t);
        }
        this.notify();
      },
      onPresence: (peers) => { this.presence = peers; this.notify(); },
      onSyncRequest: () => this.session?.sendSync(this.syncPayload()),
      onSync: (payload, from) => this.adoptSync(payload, from),
      onJoin: (peer) => { this.presence = this.session?.peersHere ?? []; productEvent('peer_joined', { peers: this.presence.length }); this.flashHint(`${peer.name} is here`, 2600); },
      onLeave: (peer) => {
        this.presence = this.session?.peersHere ?? [];
        for (const [t, owner] of [...this.peerLocks]) if (owner.id === peer.id) this.peerLocks.delete(t);
        this.flashHint(`${peer.name} left`, 2600);
      },
    };
  }

  /** Sync adoption. Three honest cases:
      1. my log is a prefix of theirs — same lineage, I'm behind:
         replay the TAIL through the reducer (real catch-up, not a
         snapshot), then verify against their folded hash.
      2. their log is a prefix of mine — I'm ahead: send my sync
         back so they catch up the same way.
      3. divergent logs or no shared lineage — the richer history
         snapshot wins wholesale and seeds the log as folded. */
  private adoptSync(payload: SyncPayload, from: PeerIdentity) {
    const inc = payload.ops ?? [];
    const mine = this.collabLog.entries.map((e) => e.op);
    if (this.collabLog.size && OpLog.isPrefix(mine, inc)) {
      if (inc.length > mine.length) {
        this.flushCommit();
        for (const op of inc.slice(mine.length)) this.receiveOp(op, from);
        if (payload.worldHash && stateHash(this.working) !== payload.worldHash) {
          // the tail replay didn't reproduce their world — fall back
          // to the snapshot honestly rather than staying diverged
          this.trace('collab', `tail replay hash ${stateHash(this.working)} ≠ theirs ${payload.worldHash} — adopting snapshot`);
          this.adoptSnapshot(payload, from);
          return;
        }
        this.mergeLocks(payload.locks, from);
        H.persist(this.history);
        this.flashHint(`caught up with ${from.name}`, 2600);
      } else this.mergeLocks(payload.locks, from);
      return;
    }
    if (inc.length && mine.length && OpLog.isPrefix(inc, mine)) {
      this.mergeLocks(payload.locks, from);
      this.session?.sendSync(this.syncPayload());  // they're behind — hand them the tail
      return;
    }
    const richer = payload.counter > this.history.counter
      || (payload.headId && !this.history.nodes.has(payload.headId) && payload.counter >= this.history.counter);
    if (!this.history.nodes.size || richer) this.adoptSnapshot(payload, from);
    else this.mergeLocks(payload.locks, from);
  }

  private mergeLocks(theirs: string[] | undefined, from: PeerIdentity) {
    if (!theirs) return;
    for (const t of theirs) if (!this.myLocks.has(t)) this.peerLocks.set(t, from);
  }

  private adoptSnapshot(payload: SyncPayload, from: PeerIdentity) {
    this.flushCommit();
    ++this.inputSeq;
    this.cancelRenders();
    this.history = H.deserialize(payload.history as { nodes: VersionNode[]; headId: string | null; counter: number });
    this.working = cloneWorld(H.head(this.history)?.world ?? emptyWorld());
    this.frame = H.head(this.history)?.frame ?? null;
    this.frameKind = this.frame ? H.head(this.history)?.frameKind ?? 'sketch' : null;
    this.frameKey = this.frame ? this.visualKey(this.working) : '';
    this.lastPrompt = '';
    this.lastSubjectId = undefined;
    this.alternates = null;
    this.undoStack = [];
    this.redoStack = [];
    // the adopted snapshot already contains every op they sent —
    // seed the log folded so ordering/dedupe continues correctly
    this.collabLog.seed(payload.ops ?? []);
    this.mergeLocks(payload.locks, from);
    this.persistOps();
    this.render(this.working);
    H.persist(this.history);
    this.flashHint(`inside ${from.name}'s idea`, 3000);
  }

  dismissSimulation() { this.simOpen = false; this.simCompare = null; this.notify(); }

  /** switch which recorded run the panel shows — a view, not a mutation */
  viewSim(id: string) {
    if (this.working.simulations?.some((s) => s.id === id)) { this.simViewId = id; this.notify(); }
  }

  dispose() {
    ++this.inputSeq;
    this.playbackSession = null;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.playbackRaf);
    this.cancelRenders();
    this.session?.close();
    this.session = null;
    this.flushCommit();
    this.trace('close', this.working.subject ?? 'empty');
    this.persistTrace();
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.speech.stop();
    this.listeners.clear();
  }

  startFresh() {
    const previous = this.history;
    this.runControl({ type: 'clear' }, '');
    return previous !== this.history;
  }
}

function firstWords(t: string) {
  return t.split(/\s+/).slice(0, 5).join(' ');
}

function lower(s: string) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}
