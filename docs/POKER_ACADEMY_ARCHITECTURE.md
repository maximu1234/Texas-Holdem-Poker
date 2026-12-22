# Personal Poker Academy — Technical Architecture

**Status:** draft for owner review (documentation only; not approved for implementation)  
**Paired with:** [`POKER_ACADEMY_SPEC.md`](POKER_ACADEMY_SPEC.md), [`POKER_ACADEMY_ROADMAP.md`](POKER_ACADEMY_ROADMAP.md)  
**Source of this edit:** corrective revision of the first owner-review draft recovered from agent transcript originals (SHA-verified). Prior intermediate `docs/` drafts are not a requirements source.

This document describes how the Academy is built as a **modular local application** on top of the existing TypeScript / Vite / React / Vitest codebase. It distinguishes **existing implementation**, **proposed architecture**, **future integrations**, and **external dependencies**.

---

## 1. Architectural goals

1. Preserve **R5**: decision pipelines consume only a frame-bound observation / `DecisionSnapshot` (+ explicit permitted non-secret config).  
2. Make **strategy provenance** a first-class type, not a UI disclaimer bolted on later.  
3. Keep **baseline (GTO/approximation/heuristic chart)** and **exploitative** pipelines separate until a deliberate merge step in the Coach presentation layer.  
4. Prefer a **modular monolith** in-process; no microservices, no mandatory backend.  
5. Local-first persistence with **honest** storage capabilities (browser quotas apply); cloud solvers only as optional owner-licensed tools.  
6. Extend working foundations; do not rewrite domain/engine/math without cause.  
7. Strategic correctness and data contracts **before** advanced adaptive coaching.  
8. Exact match or structured miss — no silent nearest-neighbor strategy.  
9. Privacy by default: no outbound personal data without explicit owner permission.

---

## 2. System boundaries

```text
┌─────────────────────────────────────────────────────────────────┐
│                     Trainer Interface (UI)                        │
│  tables · dashboard · drills · analytics · calculators · settings │
└───────────────┬─────────────────────────────┬───────────────────┘
                │ DTO / ports only            │
┌───────────────▼──────────────┐   ┌──────────▼──────────────────┐
│ Coach / Practice adapters    │   │ Learning + Player Model API │
└───────────────┬──────────────┘   └──────────┬──────────────────┘
                │                             │
     ┌──────────▼──────────┐       ┌──────────▼──────────┐
     │ Advice / Review     │       │ Learning Engine     │
     │ (facts + scoring +  │◄─────►│ Curriculum · SRS    │
     │  strategy compare)  │       │ Assessment          │
     └──────────┬──────────┘       └──────────┬──────────┘
                │                             │
     ┌──────────▼──────────┐       ┌──────────▼──────────┐
     │ Strategy Engine     │       │ Analytics Pipeline  │
     │ Baseline · Exploit  │       │ EV loss · leaks     │
     └──────────┬──────────┘       └──────────┬──────────┘
                │                             │
     ┌──────────▼─────────────────────────────▼──────────┐
     │ Persistence (learning adapter and OD-3 host — §10) │
     └───────────────────────────────────────────────────┘

     ┌─────────────────────┐     ┌──────────────────────────┐
     │ Game Engine         │────►│ Observation (R5)         │
     │ Cash · MTT (future) │     │ PlayerObservation        │
     └─────────┬───────────┘     └──────────────────────────┘
               │
               ▼
     ┌─────────────────────┐
     │ Hand Archive (full) │  ← may store future frames; graders must not peek
     └─────────────────────┘

     ┌─────────────────────┐     ┌──────────────────────────┐
     │ Math / Ranges       │     │ Optional external solvers│
     │ equity · odds · ICM │     │ import adapters (local)  │
     └─────────────────────┘     └──────────────────────────┘
```

**Hard boundaries**

| From | Must not |
| --- | --- |
| `*.tsx` UI | Import `engine`, `observation`, `ai`, `coach`, strategy internals (use ports) |
| Grading / Skill Assessment / Player Model update for decision D | Read `Hand`, `Deck`, `ShowdownView`, seed, future frames, future board, post-D actions |
| Strategy Engine | Invent mixes on miss; mutate `Hand` |
| Exploit layer | Silently overwrite baseline quality labels |
| Browser SPA | Claim secure vault semantics for ordinary web storage |

---

## 3. Existing implementation (as of research)

Verified in repository; do not confuse with docs that still say “R10 not started” in places — bots/`decide` and Trainer T0+T1 **exist in code**.

| Package | Path | Role | Academy stance |
| --- | --- | --- | --- |
| Domain | `src/domain/*` | Cards, evaluate, deck, RNG | Keep |
| Engine | `src/engine/hand.ts`, `pots.ts` | Cash NLHE hand lifecycle; bet/raise use **`to`** (target street total); streetBet then sweep into pot; `#refundUncalled` before collect | Extend for MTT/antes later |
| Observation | `src/observation/*` | R5 views | Keep; extend fields carefully |
| Math | `src/math/*` | Equity, outs, odds, EV, ranges | Keep; add ICM module later |
| AI | `src/ai/*` | Archetype bots | Keep as opponents; not Strategy Engine |
| Coach | `src/coach/*` | facts → scoring → templates → advise | Extend/refactor scoring sources |
| UI tables | `src/ui/table/*` | HU, bots, TrainerPort/Panel | Extend |
| Calculators | `src/ui/calculators/*` | Tools | Keep |
| Workers | `src/workers/*` | Equity jobs | Keep |
| Persistence | — | **Not implemented** (Trainer T4 planned as localStorage) | New |
| Strategy DB | — | Only heuristic `openingRange` | New |
| MTT / ICM | — | Absent (`HandConfig` has blinds only) | New |
| Hand archive | — | Absent (R13 planned) | New |

### 3.1 Current coach pipeline

```text
PlayerObservation + AdviceContext
  → buildFacts (math facts + strengthEstimate heuristic)
  → scoreLegalActions (S1–S5 two-stage model)
  → pickRecommended
  → renderAdviceRu
  → AdviceBundle
```

Limitations relevant to Academy:

- Preflop unopened pots with blinds often classify as **facing-bet** → chip-EV fold/call, not open charts.
- `strengthEstimate` uses `startingTier` / made-band heuristics — not range equity vs opponent strategy.
- No strategy provenance field on `AdviceBundle`.
- Raise is scored in a separate group and is not recommended in facing-bet EV ranking by design.
- S1–S5 is **heuristic** scoring — not solver EV loss.

### 3.2 Range infrastructure

- `RangeModel.weights[1326]`, `findCombo`, blockers, class reports — **reusable**.
- `openingRange(position)` — heuristic open lists UTG/HJ/CO/BTN/SB + BB “defend” list — **not GTO**.
- Position enum in math (`UTG|HJ|CO|BTN|SB|BB`) ≠ AI `seatPosition` (`EP|MP|…|HU_*`) — mapping layer required (see §5.2.3).

---

## 4. Proposed module map

| Conceptual module | Proposed package / location | Notes |
| --- | --- | --- |
| Strategy Engine | `src/strategy/` | Baseline store, query API, provenance, exploit subpackage |
| Game Engine | `src/engine/` (+ future `src/engine/mtt/`) | Extend existing |
| Knowledge Base | `src/knowledge/` + content files | Static/MD or JSON content |
| Learning Engine | `src/learning/` | SRS, mastery, next-item, diagnostic |
| Practice | `src/practice/` | Drill runners; reuse math + strategy |
| Coach | `src/coach/` | Extend; add strategy comparison stage |
| Performance Analytics | `src/analytics/` | Aggregations over decision log |
| Curriculum | `src/curriculum/` | Graph of nodes + gates |
| Personal Player Model | `src/player-model/` | Persistent profile |
| Trainer Interface | `src/ui/` | Ports already started |
| Persistence | `src/persist/` | Schema, adapters, migrations |
| Solver ingestion | `src/strategy/ingest/` | Offline importers + validation |

Merge/split rationale unchanged from original draft: Analytics ≠ Player Model; Curriculum ≠ Knowledge; Practice ≠ Coach; bots outside Strategy Engine.

---

## 5. Core domain models (proposed)

### 5.0 DecisionSnapshot and permitted config (R5)

```ts
/** Closed whitelist — no hidden cards, no future board/actions. */
interface PermittedDecisionConfig {
  format: GameFormat;
  objective: EconomicObjective;
  datasetPrefs?: string[];       // preferred dataset ids
  rakeModelId?: string | null;
  adviceMode?: AdviceMode;
  adviceLevel?: AdviceLevel;
}

interface DecisionSnapshot {
  kind: "decision-snapshot";
  handArchiveId: string;         // may point at archive row; graders still must not peek ahead
  frame: number;
  observation: PlayerObservation; // frame D only
  spot: SpotKey;                  // derived from observation + permitted config only
  permittedConfig: PermittedDecisionConfig;
  createdAt: string;
  schemaVersion: number;
}
```

**Sole-source rule:** For decision D, situation classification, strategy lookup inputs, grading, AssessmentEvidence, and Player Model updates caused by D may read **only** `DecisionSnapshot` D plus immutable strategy datasets by id/version (no future cards of hand D).

**Hand Archive** may store later frames and showdown for narrative replay. Archive APIs used by graders must expose `observe(frame)` / snapshot builders that cannot return future information for frame D.

### 5.1 Provenance — baseline vs evidence

```ts
/** Baseline data-fidelity claim — never set by study authorization alone. */
type BaselineQualityLabel =
  | "solver-gto"
  | "solver-approximation"
  | "heuristic"
  | "educational-chart";

/** Evidence for exploit / priors — not a GTO baseline label. */
type EvidenceKind =
  | "population-prior"
  | "personal-stats"
  | "tagged-opponent"
  | "manual";

type EconomicObjective = "chip-ev" | "icm-monetary" | "bounty-value" | "total-monetary-documented";

interface StudyAuthorization {
  allowed: boolean;
  authorizedAt?: string;
  note?: string; // does NOT upgrade BaselineQualityLabel
}

interface StrategyProvenance {
  id: string;
  datasetId: string;
  datasetVersion: string;
  qualityLabel: BaselineQualityLabel;
  studyAuthorization: StudyAuthorization;
  source: string;
  tool?: string;
  toolVersion?: string;
  params: Record<string, string | number | boolean>;
  solvedAt?: string;
  exploitability?: string; // opaque as reported; thresholds are Owner Decision
  licenseNote: string;
  format: GameFormat;
  objective: EconomicObjective;
  coverageSummary: string;
  contentHash: string;
  validationStatus: "passed" | "passed-with-warnings" | "failed" | "requires-external-validation";
}

interface EvidenceProvenance {
  id: string;
  kind: EvidenceKind;
  source: string;
  licenseNote: string;
  collectedAt?: string;
  filters: string[];
  contentHash?: string;
}

interface DatasetManifest {
  datasetId: string;
  datasetVersion: string;
  provenance: StrategyProvenance;
  schemaVersion: number;
  nodeCount: number;
  contentHashes: string[];
  format: GameFormat;
  objective: EconomicObjective;
  limitations: string[];
}
```

**Naming note:** Older draft used `StrategyLabel` including `population-prior` / `personal-stats`. Those are **removed** from baseline labels. UI copy must use `BaselineQualityLabel` for baselines and `EvidenceKind` for exploit evidence.

**Compatibility gate:** `getBaseline` must refuse to return a node whose `format`/`objective` disagree with the request (structured miss), unless an explicit, labeled conversion policy exists (none by default).

`solver-gto` requires owner-confirmed license materials, documented tool/version, tree/range config, usable convergence/exploitability metadata (or explicit N/A only for non-iterative charts — charts cannot be `solver-gto`), validation passed, and exploitability within Owner Decision threshold. Study authorization alone never upgrades label. Solver output never auto-qualifies as `solver-gto`.

### 5.2 Situation identity (`SpotKey`)

#### 5.2.1 Line types

```ts
type PreflopLine =
  | "unopened"
  | "limped"
  | "facing-open"
  | "facing-3bet"
  | "facing-4bet-plus"
  | "bb-option"
  | "squeeze"
  | "other-preflop";

type PotType =
  | "unopened"
  | "limped"
  | "srp"
  | "3bet-pot"
  | "4bet-pot"
  | "multiway"
  | "other";

/** Typed postflop line — was referenced but undefined in the original draft. */
interface PostflopLine {
  potType: Exclude<PotType, "unopened">;
  /** Stable tag within a dataset family, e.g. "srp-ip-cbet", "3bp-oop-donk". */
  lineTag: string;
  /** Compact street action code used by the dataset, if any. */
  streetsCoded?: string;
  preflopAggressorSeat: number | null;
  streetAggressorSeat: number | null;
  hasInitiative: boolean;
  heroIsIp: boolean | null;
  heroIsOop: boolean | null;
  isMultiway: boolean;
}
```

#### 5.2.2 SpotKey

```ts
type GameFormat =
  | "hu-cash" | "6max-cash" | "9max-cash"
  | "6max-mtt" | "9max-mtt";

interface SpotKey {
  format: GameFormat;
  objective: EconomicObjective;
  street: "preflop" | "flop" | "turn" | "river";
  /** Normalized Academy position id — see §5.2.3 */
  heroPosition: string;
  participants: number;          // seats dealt / in hand
  activeCount: number;           // not folded at decision
  line: PreflopLine | PostflopLine;
  /** Exact stack context — not only a bucket label. */
  stacksBb: number[];            // per-seat behind, in BB units used by dataset
  effectiveStackBb: number | null;
  effectiveStackMethod:
    | "hu-min"
    | "mw-hero-vs-active-min"
    | "mw-covering"
    | "unspecified"
    | "unknown";
  /** Optional index hint; never sole identity. */
  stackBucket?: string;
  boardKey?: string;             // only with declared isomorphism policy
  board?: string[];              // explicit when dataset requires exact board
  actionHistoryKey: string;      // canonical serialization of observation.actions (ObservedLogEntry[]) at frame D; richer normalized events may be added later without peeking ahead
  sizingSetId?: string;          // dataset legal tree / size tags
  rakeModelId?: string | null;
  anteBb?: number | null;        // null/unknown until engine supports ante
  tournamentContextId?: string | null;
  unknownFlags: string[];        // required unknowns → miss unless abstraction declared
}
```

Not every field is mandatory for every street: e.g. `PostflopLine` applies postflop; `anteBb` / tournament fields apply when format/objective require them. If a required field for the dataset is `unknown`, lookup **misses** (or uses an **explicit** dataset-declared abstraction recorded in provenance limitations) — never silent fuzzy match on similar names or nearby buckets.

#### 5.2.3 Position normalization

| Format | Canonical hero position ids (button-relative) |
| --- | --- |
| HU cash | `HU_BTN`, `HU_BB` (SB is BTN in HU cash engine rules) |
| 6-max | `UTG`, `HJ`, `CO`, `BTN`, `SB`, `BB` |
| 9-max | `UTG`, `UTG+1`, `MP`, `MP+1`, `HJ`, `CO`, `BTN`, `SB`, `BB` |

Mapping from AI `EP/MP/...` and math `UTG|HJ|...` lives in one pure function `normalizePosition(format, seatsFromButton, seatCount)`. Ambiguous seats → `unknownFlags` include `position-ambiguous` → miss for strategy lookup.

Derivation of lines uses only observation fields available at the frame (aggression counts, limps, blinds, stacks, button flags) — same spirit as helpers in `src/ai/decide.ts`, but living in `strategy/` or `coach/` classifiers, **not** calling `decide()`.

### 5.3 Action and strategy types (separated)

```ts
/** What the hero actually did (or submitted in a drill). */
interface HeroActionTaken {
  type: "fold" | "check" | "call" | "bet" | "raise" | "all-in";
  /** Street contribution target after action (engine `to`), chips. Null for fold/check. */
  toChips: number | null;
  /** Chips added from stack this action. */
  amountAdded: number | null;
  unit: "chips";
  allIn: boolean;
}

/** Legal action at the decision (from observation). */
interface LegalActionSpec {
  type: "fold" | "check" | "call" | "bet" | "raise";
  minTo?: number;
  maxTo?: number;
  callAmount?: number;
  checkWasAvailable?: boolean;
}

/** One branch of a solver/educational mix. */
interface StrategyAction {
  type: "fold" | "check" | "call" | "bet" | "raise" | "all-in";
  sizeTag?: string;       // dataset size label: "33%", "2.5x", "all-in"
  toChips?: number;       // when absolute chips are meaningful
  frequency: number;      // 0..1
}

interface StrategyMix {
  actions: StrategyAction[];
}

/** Validation: frequencies finite, each in [0,1], sum ≈ 1 within ε_freq_sum (policy); sizes match sizingSetId when present. */
```

Do **not** reuse `StrategyAction` as the type for hero’s factual action.

### 5.4 Strategy node

```ts
interface StrategyNode {
  spot: SpotKey;                 // or dataset-native key + adapter
  handKey: string;               // classId or comboId — representation declared by dataset
  mix: StrategyMix;
  evByAction?: Record<string, number>;
  evUnit?: "chips" | "bb" | "money";
  provenanceId: string;
  dataCompleteness:
    | "complete"
    | "freqs-without-ev"
    | "ev-without-freqs"
    | "structure-only"
    | "partial-hands"
    | "unknown";
}
```

Incomplete nodes cannot claim full EV loss or full mixes.

### 5.5 Grading result and mixed-strategy policy

```ts
type DecisionGrade =
  | "optimal"
  | "mixed-ok"
  | "inaccurate"
  | "blunder"
  | "ungraded";

interface GradingResult {
  grade: DecisionGrade;
  method:
    | "solver-ev"
    | "solver-frequency"
    | "heuristic-scoring"
    | "none";
  inMix: boolean | null;           // null if no baseline mix
  frequencySelected?: number;
  frequencyDeviation?: number;     // orthogonal to EV
  evLoss?: number;
  evUnit?: "chips" | "bb" | "money";
  evLossAvailable: boolean;
  unavailableReason?:
    | "no-baseline"
    | "unmapped-action"
    | "missing-ev"
    | "incomplete-node"
    | "unit-mismatch"
    | "objective-mismatch"
    | "format-mismatch"
    | "comparability-failed";
  policyId: string;
  policyVersion: string;
  provenanceId?: string;
  datasetVersion?: string;
}
```

**Assignment rules (normative)**

| Grade | When |
| --- | --- |
| `ungraded` | No baseline, incomparable EV, unmapped size (unless OD-10 fallback enabled), or heuristic-only path that does not claim solver grades |
| `mixed-ok` | Baseline exists; hero action maps into mix with frequency **> ε_freq** (policy); not requiring modal action |
| `optimal` | Comparable EV exists and hero EV is within `ε_num` of best, **or** policy explicitly equates modal+indifferent — never without sufficient data |
| `inaccurate` | Out of mix or material EV loss above indifference but below blunder threshold (thresholds = Owner Decision / policy) |
| `blunder` | EV loss above blunder threshold when EV comparable; thresholds Owner Decision |

Frequencies alone never invent `evLoss`. Chip EV and ICM monetary EV never share one `evLoss` field without `evUnit` + objective checks.

OD-4 numbers are decided and recorded once in `OD4_OWNER_THRESHOLDS`: `ε_num` 0.01 bb, `δ_indiff` 0.05 bb, visibility 5%, blunder 0.25 bb, exploitability bar 0.1 bb/100. The active grader does not read them. `iter640` and the preflop shelf have no EV, and a chip loss is not compared with a bb threshold. The 5% floor does not assign `inaccurate`.

### 5.6 DecisionRecord

```ts
interface DecisionRecord {
  id: string;
  at: string;
  source: "table" | "drill" | "review" | "external-import";
  decideFirst: boolean;
  /** Sole R5 handle for this decision. */
  snapshotRef: string;           // DecisionSnapshot id
  spot: SpotKey;                 // frozen copy from snapshot
  heroHandClass: string;
  heroComboId?: number | null;
  legalActions: LegalActionSpec[];
  heroAction: HeroActionTaken;
  sizeMapStatus: "mapped" | "unmapped" | "fallback" | "n/a";
  baselineMix?: StrategyMix | null;
  provenanceId?: string;
  datasetVersion?: string;
  grading: GradingResult;        // immutable; regrade → new DecisionRecord or new grading revision row
  gradingRevision: number;
}
```

`DecisionRecord` must **not** embed `ShowdownView`, future board, or opponent holes. It may reference `handArchiveId` indirectly via snapshot, but consumers that grade must load only the snapshot.

Early phases may persist DecisionRecords as JSON in localStorage (A2) with the same shape, then migrate to IndexedDB (A4).

### 5.7 Advice extensions

Extend (do not break) existing `AdviceBundle`:

```ts
interface AdviceBundle {
  // existing fields from src/coach/types.ts …
  baseline?: {
    mix: StrategyMix;
    provenance: StrategyProvenance;
  } | null;
  heuristicScores: ActionScore[];
  recommendationSource:
    | "strategy-baseline"
    | "heuristic-scoring"
    | "facts-only"
    | "insufficient-data";
  exploit?: {
    mix: StrategyMix;
    evidence: EvidenceProvenance;
    confidence: number;
    opportunityCount: number;
    observationCount: number;
  } | null;
  gradingPreview?: GradingResult | null;
}
```

UI templates branch on `recommendationSource` and never print “GTO” unless `qualityLabel === "solver-gto"` (softer wording for `solver-approximation`).

### 5.8 Personal Player Model contracts

```ts
type SkillLayer =
  | "knowledge"
  | "understanding"
  | "recognition"
  | "application"
  | "application-timed"
  | "retention"
  | "transfer";

interface SkillAxisState {
  axisId: string;
  layer: SkillLayer;
  estimate: number | null;     // null = unknown
  confidence: number;          // 0..1
  n: number;
  lastUpdatedAt: string;
}

interface LeakCluster {
  id: string;
  definition: string;
  opportunityCount: number;
  observationCount: number;
  reliabilityBand: "high" | "medium" | "low" | "insufficient";
  provenanceLane: "solver" | "heuristic" | "mixed" | "ungraded";
  datasetVersions: string[];
}

interface SrsItem {
  id: string;
  nodeId: string;
  skillLayer: SkillLayer;
  dueAt: string;
  stability: number;
  lastResult?: "pass" | "fail";
}

interface CalibrationBucket {
  confidenceBin: string;
  predicted: number;
  observed: number;
  n: number;
}

interface CurriculumNode {
  id: string;
  trackId: string;
  objectives: string[];
  prerequisites: string[];
  practiceSetIds: string[];
  masteryPolicyId: string;     // references configurable policy — not hard-coded magic
  reassessmentIntervalDays?: number;
  datasetIds: string[];
}

interface NextStudyPlan {
  items: { nodeId: string; reason: string }[];
  generatedAt: string;
  diagnosticId?: string;
}

interface PlayerModel {
  schemaVersion: number;
  axes: Record<string, SkillAxisState>;
  leaks: LeakCluster[];
  srs: SrsItem[];
  calibration: CalibrationBucket[];
  preferences: { focusFormat?: GameFormat; manualLevel?: AdviceLevel };
  diagnostic?: { at: string; summary: string };
}
```

No single scalar rating as primary output. One miss must not create durable weakness (updates require adequate n — policy configurable).

### 5.9 ExploitEvidence

```ts
interface ExploitEvidence {
  evidence: EvidenceProvenance;
  opportunityCount: number;
  observationCount: number;
  sampleSize: number;
  filters: string[];
  observationPeriod?: { from: string; to: string };
  statisticDefinition: string;
  reliabilityMethod: string;
  confidence: number;
  reliabilityBand: "high" | "medium" | "low" | "insufficient";
}
```

The owner minimum for a confirmed leak is 50 suitable observations. `detectLeaks` does not count them, so it creates no cluster and auto-recommend stays off. A later street stays out of an earlier decision.

---

## 6. Strategy Engine design

### 6.1 Responsibilities

- Register datasets with manifests + provenance.
- Query node/mix by `SpotKey` + hand with format/objective checks.
- Resolve abstractions (suit isomorphism, board buckets) **only** when declared.
- Refuse to answer with fake mixes when missing.
- Serve exploitative overlays as a **separate** query API.

### 6.2 Query flow

```text
DecisionSnapshot
  → SpotKey (already on snapshot) / revalidate
  → strategy.getBaseline(spotKey, handKey)
       ├─ hit + compatible → StrategyNode + Provenance
       └─ miss → null
  → coach merges with heuristic scores for display policy
```

---

## 7. Solver data ingestion and validation

### 7.1 Principles

- Ingestion is **offline / owner-triggered**.
- Importers produce Academy-normalized nodes + provenance + manifest.
- No scraper modules for web study platforms.
- No redistribution packaging of third-party solves.
- **No silent partial load:** failed validation → dataset not available for advice.

### 7.2 Validation gates (normative)

Before a dataset becomes queryable:

1. Schema / format version recognized.  
2. Manifest present; `contentHash`(es) match payload.  
3. Completeness checks vs declared coverage.  
4. Parameter compatibility (format, objective, stack model).  
5. Frequency validation (bounds, sum policy).  
6. Size tags ⊆ declared sizing set (or explicit extras flagged).  
7. Provenance + licenseNote present; unresolved license → cannot be `solver-gto`.  
8. Atomic publish: either fully available or not at all.

### 7.3 Tool matrix (honesty)

**Owner constraint.** The owner will not buy a solver license, subscription, paid API, or paid database. S1’s mandatory research list is GTOpen, TexasSolver, ART/GTO, Pokeria, Desktop Postflop, and Simple Preflop Holdem. None is an approved dependency. A public-page scan is recorded in the roadmap and is not a completed validation.

| Tool | Role in S1 | License posture to verify | Prohibited assumption |
| --- | --- | --- | --- |
| **GTOpen** | Research candidate | Apache-2.0 claimed for code; a training dataset is claimed separately under CC BY 4.0 | Code license covers the dataset or neural-net weights; optional solve upload may be left on |
| **TexasSolver** | Research candidate | AGPL-3.0 file; author FAQ also says embedding the source needs a commercial license | “Free for personal use” allows copying the source into this repository |
| **ART/GTO** | Research candidate | Proprietary EULA; beta key then a paid license on the vendor page; free preflop ranges have a separate personal-use term | A beta or a free range pack is a perpetual local solver, or an open-source grant |
| **Pokeria** | Research candidate | MIT claimed for the application and its vendored postflop engine | MIT covers bundled preflop ranges or other content |
| **Desktop Postflop** | Research candidate | AGPL-3.0; development suspended | Free software may be vendored without AGPL duties |
| **Simple Preflop Holdem** | Research candidate | Vendor page lists a paid yearly Windows license and internet activation | A free viewer or a paid solution pack makes the solver free |
| **PioSOLVER, GTO+** | Not mandatory S1 candidates | Full use requires payment | They are available because they appear in older notes |
| **HRC, ICMIZER-class, web study apps** | Not S1 candidates unless a zero-cost personal edition is shown | Verify; subscription data is not ours | Scraping or bulk extraction |
| **Public educational charts** | Usable only under their own license and `educational-chart` / `heuristic` | Chart license, separate from any solver license | Relabeling as `solver-gto` |

Statements about “allowed integration” are **not** legal advice. Categorical claims from marketing copy are forbidden; mark unknowns as Owner Decisions / `requires-external-validation`.

### 7.4 Recommended ingestion path

**Default:** locally produced exports from a zero-cost tool, or an open dataset under its own license → validator → atomic publish → the localhost helper chosen for OD-3. Learning records stay in the storage adapter.  
Secondary: hand-authored JSON with `educational-chart` / `heuristic`.  
Paid vendor cloud APIs and paid databases are out of scope. A local optional upload, if a candidate tool has one, stays off unless the owner gives a separate permission.

---

## 8. Solver EV evaluation contract

Before numeric EV loss:

| Must match | Notes |
| --- | --- |
| Same node / datasetVersion | No cross-tree compare |
| Same hand representation | Combo vs class as declared |
| Same range setup | Per provenance summary |
| Same `EconomicObjective` | Never cross chip vs ICM monetary |
| Same EV unit | chips / bb / money |
| Mapped hero action | size map status `mapped` (or approved fallback) |

Else `evLossAvailable: false` with reason — not a fake 0.

Indifference (`δ_indiff` 0.05 bb) and numerical tolerance (`ε_num` 0.01 bb) are the owner values in `OD4_OWNER_THRESHOLDS`. The blunder line is 0.25 bb. The exploitability bar for a confirmed solver source is 0.1 bb/100. Frequency membership follows MB-02: frequency greater than zero at the exact chip size. The 5% visibility floor does not create an `inaccurate` grade and does not delete a rare action.

When `evByAction` has a finite value for every compared action and `evUnit` is set, EV loss is `max(EV) − EV(chosen)`. The active policy keeps its threshold fields null, so the grade stays `mixed-ok` or `ungraded` and the reason stays `policy-thresholds-unresolved`. A missing or partial table sets `evLossAvailable` false and does not store zero. The sealed `iter640` blocks store hand-major weights and an absent bitset. They do not store EV. The heads-up preflop shelf is the same. Reading EV out of the existing `.gto` would be a new package version and was not run. The sealed files stay unchanged. A source with unknown or higher exploitability is not labeled `solver-gto`.

Heuristic scoring never fills solver EV loss fields.

---

## 9. Game Engine extensions

### 9.1 Keep

Current `Hand` cash semantics, side pots, HU blind rules, frame journal, `observe`. Bet/raise **`to`** semantics; pending `streetBet` excluded from `observation.pot` until street collect; uncalled refund before sweep.

### 9.2 Extend (future)

| Capability | Observation / config impact |
| --- | --- |
| Antes | Add to config + observation (currently absent) |
| Blind clock / levels | MTT session wrapper |
| Elimination | Tournament session state |
| Payout structures | ICM input tables |
| Bounty / PKO | Extra economic state |
| Format presets | 6-max / 9-max seating labels |
| Rake | Only with documented rake events / model id |

ICM computation belongs in `src/math/icm` (new). **Forbidden:** mixing chip EV into monetary EV silently.

Economic quantities: Chip EV; ICM monetary EV (ex-bounty); Bounty value; Total monetary EV only under documented model id/version.

---

## 10. Persistence and secrets

### 10.1 Learning Engine

- Inputs: Player Model, curriculum graph, due SRS items, recent DecisionRecords, diagnostic results.
- Outputs: `NextStudyPlan`.
- Algorithms (SM-2-like spacing, mastery thresholds) are implementation details behind `masteryPolicyId`; numeric defaults are Owner Decisions / reviewed suggestions — not invented universal law in this doc.

### 10.2 Storage adapters (honest capabilities)

| Store | Typical use | Limits / caveats |
| --- | --- | --- |
| localStorage | Early thin progress / settings (A2) | Quota small; synchronous; not for large trees; not secure for secrets |
| IndexedDB | Player Model, decision log, manifests, small charts | Browser quota; eviction policies vary; durability not absolute across browsers/profiles |
| OpFS | Larger caches when available | Not everywhere; permission/origin scoped; verify before depending |
| User-selected directory (FS Access API) | Not the OD-3 store and not an OD-7 shell | OD-7 keeps the browser. A desktop shell is not built |

Architecture uses a **Storage Adapter** interface so backends can change. The published multi-GB library does not use IndexedDB. OD-3 for that library is the localhost helper below. Learning records stay in the adapter. A merge of a backup applies the same historical pin as an ordinary save: an identical decision, snapshot, or earlier archive frame is left as stored, and a different body is refused before the adapter writes.

### 10.2.1 Pilot library host

The owner approved a read-only process for one unpublished heads-up flop package. The page calls `http://127.0.0.1:4737`. The process binds to `127.0.0.1` and opens only `~/Library/Application Support/Personal Poker Academy/library/packages/<datasetId>/<datasetVersion>/`. A request cannot name a filesystem path. Raw solver saves stay in `~/PokerData/GTOpen/` and a study lookup does not open them.

`GET /v1/health` lists the packages the process could open. Each open package reports `decisionNodes`, `presentHands`, and `absentHandSlots` separately. For this pilot, `manifest.nodeCount` repeats `presentHands`; it is not the decision-node count. `POST /v1/lookup` requires `datasetId`, `datasetVersion`, `handKey`, and `spot`. A combo key is compared in canonical order, so `2d2h` is the same hand as `2h2d`. The body is a `StrategyNode` with its provenance, or a closed miss. Stored weights are normalized only when every weight is finite and non-negative and their sum is positive. A zero sum stays absent. A negative or non-finite weight is `validation-failed` and is not clipped into another mix. A stopped process, a missing package, a missing version, a damaged package, a block-read error, a malformed spot, a path that leaves the library root, and an absent hand stay misses. A package file that is a symlink is not opened. The directory's real path must stay inside the root. At open, `manifest.json`, `provenance.json`, `source.json`, and `index.plib` are checked against `integrity.json`. `blocks.bin` must match the recorded size; each block's SHA-256 is checked when that block is read. The process accepts a loopback `Host` and a loopback browser origin only. The client keeps no frequencies from a miss, rejects a returned mix that does not sum to one, and does not fill a zero mix. An even mix that does sum to one is a real mix. The recorded `.gto` path is not opened; GTOpen does not need to be running.

Run it with `npm run library-host`. The pilot browser is Chromium. Safari is outside this stage. The package stays `solver-approximation`. This host is the OD-3 store for the library. C3 is technically complete for the narrow prototype. C4 is accepted in the narrow scope recorded in the roadmap. S5 has published one additional package, `hu-cash-srp-9s8s6h-b50` version `iter640`, beside `hu-cash-srp-ahkd2c-b50` version `iter640`. Both stay `solver-approximation`. S6 has not started.

The learning cycle may grade a heads-up decision against this prototype. `processDecision` asks the host for an unpinned heads-up postflop spot, or for one explicitly pinned to `iter640`, and does not ask `StrategyStore` for that spot. A hit copies provenance and sets `studyAuthorization.allowed` on that copy. The sealed file stays unauthorized. A miss stays `ungraded`. `academyAdvise` is synchronous and does not call the host. For a heads-up postflop spot that belongs to this prototype it returns a library miss and does not grade that spot with the trainer heuristic. Reopening a saved decision reads the stored record and does not recompute it from the current package. On a heads-up table the trainer does not show its heuristic recommendation for that decision; facts-only remains a separate mode. The 6-max chart table is unchanged. The separate HU preflop shelf `hu-cash-preflop-shelf1` version `iter12800` matches only its solved action sequence: unopened, open 2.5bb, 3-bet 10bb, 4-bet 40bb. Another price or sequence is a miss. It is not mixed with `edu-6max-cash-preflop-100bb` version `1.0.0`, and a HU decision does not update a 6-max curriculum axis. Empty line tags declared by the prototype are looked up by the canonical action path. An undeclared empty tag still flags `line-tag-outside-library`. `postflopLibraryIsComplete` is true only for `all-visited-decision-nodes` without a listed-path or not-a-full-tree limit. One board can satisfy that import scope. It does not mean every flop is present. The study hand reaches three stored nodes of this tree: flop path `flop`, turn path `flop/HU_BB:check/HU_BTN:check/turn:3c`, and river path `flop/HU_BB:check/HU_BTN:check/turn:3c/HU_BB:check/HU_BTN:check/river:4c`. The bot checks only on those continuations. Another size, such as a bet to 8 chips, stays a miss.

Hand archive (A4b) is separate from the decision log (A4): log stores DecisionRecords/snapshots; archive stores full replay frames.

### 10.3 API keys and secrets

- Ordinary browser storage (localStorage/IndexedDB) is **not** a secure secret vault.
- OD-7 keeps the browser and the localhost helper. There is no desktop shell. Preferred patterns: (1) **manual entry each session**; (2) ephemeral memory only.
- Never commit keys; never include keys in backup JSON, decision exports, logs, or analytics payloads.
- If a key must be remembered in-browser, label the UX as **convenience storage with theft risk on shared machines**, not “secure storage”.

---

## 11. Coach integration architecture

```text
advise(snapshot | observation+config)
  facts = buildFacts(observation)
  heuristicScores = scoreLegalActions(facts)
  baseline = strategy.getBaseline(spot, handKey)     // may be null
  exploit = exploit.getSuggestion(...)               // may be null; evidence-gated
  gradingPreview = grade(heroAction?, baseline, …)   // when action known
  recommended = policySelect({ mode, baseline, heuristicScores, legalActions })
  text = renderAdviceRu(..., { baseline, exploit, source })
```

**Selection policy**

1. If baseline exists and covers legal sizes → prefer baseline (GTO wording only if label allows).  
2. Else if street/math heuristic applicable → S1–S5 with honest labels.  
3. Else facts-only / insufficient-data.

Never average baseline and exploit into one unlabeled bar.

---

## 12. Analytics pipeline

```text
DecisionRecord append-only (versioned gradingRevision)
  → aggregators partitioned by grading.method / provenance lane
  → LeakCluster detector (owner minimum 50; counter not implemented)
  → Player Model axis updates (snapshot-bound evidence only)
  → Curriculum / SRS feedback
```

Regrade creates a new grading revision; aggregations must not double-count the same decision volume. Won pots do not rewrite grades.

Stats available from in-app logs vs requiring external HH import must be labeled in UI.

---

## 13. Interfaces with existing app

| Existing | Academy hook |
| --- | --- |
| `TrainerPort` / `TrainerPanel` | Consume extended `AdviceBundle` DTO |
| `session.ts` / `bot-session.ts` | Provide observation + table format config; never Showdown into advise |
| Calculators | Practice verification + deep links |
| `RangeGrid` | Visualize strategy ranges with provenance badge |
| AI bots | Optional practice opponents; separate from baseline |
| `tests/views/coach-boundary.ts` | Extend for strategy advise / grading paths |
| `tests/views/decision-boundary.ts` | Keep for bots |

---

## 14. Error handling and validation

- Missing strategy node → structured miss, not empty mix.  
- Corrupt import → reject dataset entirely.  
- Observation/schema mismatch → fail closed for grading.  
- ICM inputs incomplete → block `icm-monetary` recommendations.  
- Small sample exploit → show data but disable auto-recommend.  
- UI surfaces `licenseNote` / quality label / study authorization separately.  
- Future-frame peek attempts in tests → fail.

---

## 15. Testing strategy

| Layer | Tests |
| --- | --- |
| R5 / types | No Hand/Showdown/future frame into advise/grade/assessment/model update |
| Spot classification | Fixtures: unopened, limped, facing open/3bet/4bet, BB option, squeeze, HU; postflop line tags |
| Position normalize | HU / 6-max / 9-max tables |
| Provenance | Label wording matrix; auth cannot upgrade to solver-gto; format/objective mismatch miss |
| Mixed grading | in-mix vs out-of-mix; EV unavailable reasons; no frequency-invented EV |
| Math parity | Drills == calculator functions |
| Strategy query | Golden files from small **synthetic** or owner-approved fixtures — never universal “truth” without dataset id |
| Learning | Diagnostic placement; SRS due; mastery multi-evidence; min-n leak suppression |
| ICM | Tiny known payout tables vs independent recomputation |
| Regression | Existing coach S1–S5 tests stay green when baseline missing |
| Import | Checksum fail rejects; atomic publish |
| Privacy | Exports omit secrets; no unexpected network |

---

## 16. Architectural decisions and trade-offs

| Decision | Choice | Trade-off |
| --- | --- | --- |
| Deployment | Modular local SPA | Large libs need careful storage; no multi-user sync |
| Baseline vs heuristic | Parallel lanes + explicit source | More UI complexity; honesty preserved |
| Solvers | Import from zero-cost local tools, not reimplement CFR and not buy a license | Incomplete coverage OK; code license is not a dataset license |
| MTT | Separate objective + engine session | Longer roadmap; prevents cash contamination |
| Bots | Keep archetypes | Not realistic GTO opponents unless later replaced |
| LLM coach | Owner decision OD-8: not built. No model, API, key, or hidden fallback | Explanations stay on stored nodes and templates |
| Microservices | Rejected | Unnecessary for one user |
| Single rating | Rejected | Multi-axis Player Model instead |
| Secure browser secrets | Rejected as a claim | Manual/desktop secret patterns instead |

---

## 17. Mapping conceptual modules → build order

```text
Game Engine + Observation + Math (exist)
    → Strategy contracts + SpotKey + DecisionSnapshot (A0–A1)
        → Learning loop + DecisionRecord persistence path (A2→A4)
            → Preflop baseline datasets (A3)
                → Practice + Curriculum + SRS (A5)
                    → Postflop bounded library (A6)
                        → Analytics + leaks (A7)
                            → MTT/ICM (A8) → Exploit (A9) → Advanced teaching (A10)
```

Knowledge content can be authored in parallel once curriculum IDs are stable.

---

## 18. Consistency with existing documentation

- `TRAINER_SPEC.md` remains binding for current Trainer MVP behavior.  
- Academy docs expand long-term vision (solvers, MTT, Player Model) but do not authorize weakening R5.  
- Older `ROADMAP.md` version labels are historical; Academy ROADMAP is the planning instrument after owner approval.  
- Shared vocabulary: `BaselineQualityLabel`, `EvidenceKind`, `SpotKey`, `PostflopLine`, `HeroActionTaken`, `StrategyMix`, `GradingResult`, `DecisionSnapshot`, `DecisionRecord`, `EconomicObjective`, OD-1…OD-12.
- Solver research follows the owner constraint in SPEC §13 and the roadmap S1 list. Paid tools are not mandatory candidates. A code license is not a dataset license.
