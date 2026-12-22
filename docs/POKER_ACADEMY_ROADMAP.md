# Personal Poker Academy — Implementation Roadmap

**Status:** draft for owner review (documentation only; not approved for implementation)  
**Paired with:** [`POKER_ACADEMY_SPEC.md`](POKER_ACADEMY_SPEC.md), [`POKER_ACADEMY_ARCHITECTURE.md`](POKER_ACADEMY_ARCHITECTURE.md)  
**Source of this edit:** corrective revision of the first owner-review draft recovered from agent transcript originals (SHA-verified). Prior intermediate `docs/` drafts are not a requirements source.  
**This revision:** records the accepted first vertical A0–A5, adds planning track **S1–S7**, and constrains S1 to zero-cost local tools. S1–S7 are not approved for implementation. No solver is an approved dependency, and none is a `solver-gto` source. The owner will not buy licenses, subscriptions, API access, or paid strategy databases.

This roadmap sequences work by **dependencies and repository reality**, not by listing the ten conceptual modules in order. Dates and person-week estimates are intentionally omitted.

**Priority rule:** establish strategic correctness, R5-safe snapshots, and data provenance **before** advanced personalized coaching that would amplify inaccurate baselines.

---

## 0. Current baseline (facts)

### 0.1 Baseline when this roadmap was first drafted

| Item | State |
| --- | --- |
| Domain, engine (cash), observation R5, math, ranges infra | Implemented |
| Heuristic `openingRange` | Implemented — **not GTO** |
| AI archetype bots | Implemented — practice opponents |
| Trainer T0+T1 + scoring S1–S5 | Implemented (heuristic lane) |
| Trainer T2 review, T3 drills/hub, T4 progress | Specced in TRAINER_* — **not implemented** |
| Strategy DB / solver import / ICM / MTT / Player Model / SRS | Absent |
| Persistence beyond in-memory sessions | Absent |

Academy phases **A0+** assume owner approval of the three Academy documents. Until then, existing Trainer plan may continue independently for T2–T4 if the owner so chooses; Phase A2 notes how to merge.

### 0.2 Accepted first vertical

The owner has accepted the first learning vertical. Phases A0–A5 below stay the record of that vertical. Their objectives, scope, and limits are not reopened by S1–S7.

| Item | State |
| --- | --- |
| A0–A5 and A4b | Accepted. Diagnostic, curriculum, exercises, grading, mastery, SRS, archive, reference, and the 6-max cash preflop table path exist |
| Preflop chart | `edu-6max-cash-preflop-100bb`, quality label `educational-chart`. Lines in use: unopened, facing-open, facing-3bet, BB option. This chart is not a solver baseline |
| Solver engines | None approved. S1 may study only zero-cost local tools. The research list is GTOpen, TexasSolver, ART/GTO, Pokeria, Desktop Postflop, and Simple Preflop Holdem. PioSOLVER and GTO+ are not mandatory candidates |
| Next planning track | S1–S7. Owner direction: settle computational solvers and strategic-data sources first; then a postflop library; then a 9-max cash vertical |
| A6–A10 | Still later Academy phases. They are not cancelled. Postflop library work and 9-max cash are reached through S3–S6 instead of a new A6 coding batch |
| Poker Trainer R1–R9 | Historical releases in [`ROADMAP.md`](ROADMAP.md). They are not Academy phases A0–A10 and not infrastructure phases S1–S7 |

SPEC §2.1 and ARCHITECTURE §3 still describe the draft-time baseline in §0.1. Those sections were not edited in this revision.

---

## Phase map (overview)

```text
A0  Governance & provenance contracts (BaselineQualityLabel ≠ EvidenceKind)
A1  SpotKey + PostflopLine + DecisionSnapshot + advice-source honesty
A2  Learning-loop foundations (T2–T4) + DecisionRecord shape (localStorage OK)
A3  Preflop strategy datasets (scoped) + coach baseline lane
A4  Persistence adapters + Player Model v1 + decision log (IndexedDB/…)
A4b Hand archive & replay (full frames; graders still R5)
A5  Practice engine + curriculum v1 + SRS + mixed-frequency drills + diagnostic
A6  Postflop strategy ingestion (bounded documented library)
A7  Analytics v1 partitioned by baseline lane + leak-driven study
A8  MTT engine + ICM math + MTT Chip EV & ICM monetary strategies + ICM analytics + curriculum (+ PKO when ready)
A9  Exploitative layer (evidence-gated)
A10 Advanced coach teaching + retention + transfer checks (honest scope)

S1  Solver research (zero-cost local tools only; no approved engine)
S2  Strategic data architecture (no storage technology chosen in advance)
S3  Postflop pilot (HU, SRP, 3-bet pot, manifest-scoped)
S4  Postflop Academy integration (reuse A0–A5; misses stay misses)
S5  Postflop library expansion (manifest coverage, no numeric target)
S6  9-max cash vertical (own baseline; 6-max chart is not reused as 9-max)
S7  Unified hand analysis (in-app hands first; local JSON is OD-12; site histories stay out)
```

S1–S7 are the next planning track. They do not replace A6–A10. A6’s bounded postflop library is supplied through S3–S5. S6 is 9-max **cash**, not the MTT work in A8.

Parallel tracks (after A0):

- Knowledge content authoring (stable node IDs from A5).
- Solver fixture preparation by owner (legal exports) — unblocks A3/A6.
- Bot table UX polish — independent of Strategy Engine.

---

## Phase A0 — Governance and provenance contracts

### Objective

Make it impossible to ship unlabeled “GTO” and define the data contracts all later phases share.

### Scope

- Encode `StrategyProvenance`, `BaselineQualityLabel`, `EvidenceKind`, `GameFormat`, `EconomicObjective`, `SpotKey` / `PostflopLine` stubs, `DecisionSnapshot`, `HeroActionTaken`, `StrategyMix`, `GradingResult`, `DatasetManifest`.
- Text policy: extend `assertNoGtoClaim` / template rules for heuristic paths.
- Dataset manifest schema (id, hashes, licenseNote, objective, format).
- Owner checklist for licenses (verify — do not assert legal rights).
- Grading policy shape for OD-4 parameters (values unresolved).

### Dependencies

None beyond existing repo.

### Existing components affected

`src/coach/templates.ts`; new `src/strategy/types.ts` only when implementation approved.

### Deliverables

- Typed provenance / grading contracts.
- Tests: heuristic advice strings cannot contain forbidden GTO claims; study authorization cannot set `solver-gto`.
- Written license verification checklist for the owner.

### Acceptance criteria

- No UI path claims GTO without `qualityLabel === "solver-gto"`.
- Manifest schema reviewed by owner.
- `population-prior` / `personal-stats` are not baseline quality labels.

### Tests / validation

Unit tests on label → allowed wording matrix; typecheck.

### Risks / open questions

- OD-1…OD-4.

---

## Phase A1 — Spot classification, DecisionSnapshot, advice-source honesty

### Objective

Correctly classify **preflop lines** from `PlayerObservation`, define and populate the typed `PostflopLine` **structure** (structural fields only), build `SpotKey` / `DecisionSnapshot`, and expose `recommendationSource` even before real baseline data exists.

A1 does **not** deliver a full postflop line taxonomy (`lineTag` street-by-street classification library). That work lands in **A6**, when bounded postflop datasets define the tags they require.

### Scope

- Preflop classifiers: unopened, limped, facing-open, facing-3bet, facing-4bet-plus, BB option, squeeze (using aggression/limp counts; pattern akin to helpers in `decide.ts` but **not** calling `decide`).
- Typed `PostflopLine` contract + population of observation-derivable structural fields (`potType` excluding `unopened`, IP/OOP, initiative, multiway, aggressor seats, etc.) even when postflop baselines are absent; `lineTag` may be a provisional/empty placeholder until A6.
- Position normalization HU cash / 6-max / 9-max (ARCHITECTURE §5.2.3).
- Extend advice pipeline: `recommendationSource: heuristic-scoring | facts-only | insufficient-data`.
- Fix product bug class: unopened with blinds must not be forced into “call as open” via facing-bet EV alone — until charts exist, prefer facts / explicit “no open chart”.
- DecisionSnapshot builder from observation + permitted config whitelist.

### Dependencies

**A0 required** (contracts).

### Existing components affected

`src/coach/scoring.ts`, `facts.ts`, `types.ts`, `advice.ts`, TrainerPort DTO, templates.

### New components

`classifySpotKey`, `buildDecisionSnapshot`.

### Deliverables

- Preflop classifier + PostflopLine structural builder + snapshot builder with fixture tests.
- Honest advice source field in panel DTO.

### Acceptance criteria

- AA UTG unopened is not recommended as “call” purely from blind toCall EV.
- BB option distinguished from facing-bet.
- `PostflopLine.potType` never admits `unopened`.
- R5: snapshot contains no future board/actions; Showdown not accepted.
- Unknown required fields → miss flags, not fuzzy match.
- No claim of complete postflop lineTag coverage in A1.

### Tests / validation

Preflop classifier fixtures; PostflopLine structural field fixtures; coach advice regression; boundary tests; position tables.

### Risks / open questions

- Exact 9-max naming edge cases.
- Multiway squeeze granularity for v1.

---

## Phase A2 — Learning-loop foundations (Trainer T2–T4 alignment)

### Objective

Deliver hand review, drills hub, and thin progress persistence so Academy has a practice → feedback → memory loop **without** pretending solver accuracy.

### Scope

Align with existing `TRAINER_SPEC` / `TRAINER_IMPLEMENTATION_PLAN` blocks 2–3:

- T2: in-session hand review via observe frames; Showdown separate; grades vs **available** model.
- T3: `#trainer` hub, calculator tips, math drills.
- T4: progress + settings in **localStorage** + `schemaVersion` (thin store).

**DecisionRecord:** every graded decision writes the ARCHITECTURE §5.6 shape into localStorage JSON (or equivalent thin store). This is intentional: A4 later migrates the same records into IndexedDB/adapter storage. A2 does **not** require IndexedDB.

### Dependencies

**A1 is a hard dependency** for honesty labels and DecisionSnapshot. A2 must not claim GTO in review. (Original draft said “A1 recommended” — corrected: A1 required before shipping A2 as Academy-aligned.)

### Existing components affected

Sessions (`session.ts`, `bot-session.ts`), UI screens, coach review types (new).

### New components

ReviewReport builder; DrillEngine; TrainerProgress; `#trainer` route.

### Deliverables

Working review + drills + persisted settings/progress + DecisionRecord log (thin).

### Acceptance criteria

Per TRAINER_SPEC MVP checklist for T2–T4, plus:

- Review labels heuristic vs baseline-absent clearly.
- Frame replay grades only that frame’s observation (R5 leak tests).
- DecisionRecord round-trip in localStorage without Showdown fields.

### Tests / validation

Bad-call-wins still graded poorly; Showdown boundary; drill↔math parity; progress round-trip; snapshot leak tests.

### Risks / open questions

- Migration path localStorage → IndexedDB (A4).
- OD-5 for later leak gates (not required to exit A2).

### Compatibility

Preserve decide-first default, both tables via TrainerPort, no second trainer implementation.

---

## Phase A3 — Preflop strategy datasets + baseline lane

### Objective

Introduce the first **real Strategy Engine** path for preflop cash with provenance, and wire Coach to prefer baseline when present.

### Scope

- Storage + query for preflop nodes (class-level mixes OK for v1).
- Importers: (a) owner JSON charts; (b) optional solver export adapter once license verified — with full validation gates (ARCHITECTURE §7.2).
- Seed may use expanded charts beyond `openingRange`; **label correctly**.
- Lines: RFI, vs open, vs 3-bet, BB defend/option; limped & 4-bet may be thin stubs if declared in coverage map.
- Coach: baseline hit → `recommendationSource: strategy-baseline`; else heuristic lane.
- Mixed-strategy grading preview when action known.

### Dependencies

A0, A1; owner-provided or authored datasets. A2 helpful for drills against charts (not a hard blocker for store/query).

### Coverage definition (normative for “complete set”)

A “complete labeled preflop set” for acceptance means an **explicit coverage manifest**, for example:

- Format: `6max-cash`
- Objective: `chip-ev`
- Stack: ~100bb effective (method declared)
- Positions: all six
- Lines listed in manifest (minimum: unopened RFI, facing-open, facing-3bet, BB option)
- Actions/sizes declared per line
- Quality label stated

It is **not** “all NLHE preflop.” Manifest gaps → miss, not silent fill.

### Deliverables

- Baseline lookup API + one scoped labeled set.
- Coach/panel shows mix + provenance on Advanced.

### Acceptance criteria

- Heuristic opening lists never auto-tagged `solver-gto`.
- Missing node → miss, not invented frequency.
- Format/objective mismatch → miss.
- Membership: concrete hand ∈ range via 1326/`findCombo`.
- Golden tests cite **dataset id/version**, not universal strategic dogma.

### Tests / validation

Importer provenance; R5; golden spots bound to fixture dataset.

### Risks / open questions

- OD-1, OD-2, OD-10.
- Beginner UI for mixes vs pure recommendations.

---

## Phase A4 — Persistence, Player Model v1, decision log

### Objective

Durable personal state via Storage Adapter: migrate DecisionRecords, thin skill axes, settings.

### Scope

- `src/persist` adapter + migrations (IndexedDB and/or other backends per OD-3).
- Append-only decision log from table + drills + review (migrated from A2).
- Player Model v1 contracts (ARCHITECTURE §5.8) — **no single rating**.
- Export/import backup JSON (no seeds, no secrets, no closed folded cards).

### Boundary vs A4b

| A4 | A4b |
| --- | --- |
| DecisionRecords + DecisionSnapshots + Player Model + settings | Full hand archive frames for replay |
| Enough for graded analytics inputs | Needed for rich street-by-street archive UX and some A7 features |

### Dependencies

A2 (events exist); A3 optional but improves graded quality.

### Acceptance criteria

- Refresh keeps model.
- Import idempotence documented and tested.
- R5-safe export fields.
- Migration from A2 localStorage preserves DecisionRecords.

### Risks / open questions

- Browser quota (OD-3).
- Whether A4b starts immediately after A4 (recommended if yesterday’s hands matter).

#### Phase A4b — Hand archive & replay (R13-aligned)

- Persist hands with frame cursor; replay `observe`; no seed in exports.
- Graders still receive per-frame snapshots only.
- Depends on A4; strongly enables A7 archive-backed analytics.
- May proceed in parallel with A5 if it does not block A5 acceptance.

---

## Phase A5 — Practice engine, curriculum v1, spaced repetition

### Objective

Turn drills into a real education system: diagnostic placement, curriculum graph, mastery gates, SRS, next-study plan, including **mixed-frequency awareness** practice required by SPEC §9.

### Scope

- Initial diagnostic assessment → starting track/gaps (not blind “absolute beginner”).
- Curriculum nodes for Foundations + Cash 6-max preflop (using A3 coverage manifest).
- Practice types: math, range construction, spot decision, **mixed-frequency awareness**, timed.
- SRS scheduler + due queue on dashboard (`SrsItem.skillLayer` set correctly).
- Next-study selection: prerequisites, due items, diagnostic gaps, owner focus (leaks later in A7).
- Knowledge Base stubs linked to nodes.
- Mastery requires multi-layer evidence (SPEC §6.3); thresholds via `masteryPolicyId` (OD-11).

### Dependencies

A3 (something true to practice), A4 (persistence). A4b optional.

### Acceptance criteria

- Mastery requires recognition + application evidence, not only one MCQ.
- Interleaving quota enforced.
- Numbers in drills match `math/*`.
- Mix-awareness drills exist for lines covered by A3 mixes.
- Diagnostic runs before forcing Foundations-only path when owner already shows strength.

### Tests / validation

SRS due logic; mastery gate; curriculum prerequisites; math parity; mix drill fixtures.

### Risks / open questions

- Content volume; Russian copy workflow; OD-11.

---

## Phase A6 — Postflop strategy ingestion (bounded)

**Sequencing:** do not start an A6 implementation batch ahead of S1–S2. S3–S5 are the path that produces the bounded library this phase describes. The acceptance criteria in this section remain in force. No candidate solver becomes `solver-gto` by entering A6.

### Objective

Support a **bounded, documented** library of postflop solver nodes — not “all NLHE”.

### Scope

- Board isomorphism / bucket keys as needed for the chosen library (policy declared).
- Complete postflop **line classification** for the ingested library: map observation → `PostflopLine.lineTag` / street codes required by dataset keys (extends A1 structural `PostflopLine`; does not invent tags outside the library).
- Ingest with validation gates; Coach baseline lane on those spots; miss elsewhere.
- Practice generators for included boards.
- Coverage map lists formats, pot types, lineTags, boards/families, streets, sizes.

### Dependencies

A0, A1 (PostflopLine structure), A3 patterns; owner solver exports; A4 storage for large files.

### Acceptance criteria

- Sizing advice uses solution size tags, not invented percentages.
- Exploitability/params visible in provenance.
- Cash chip EV only in this phase (no ICM trees yet).
- Library-scoped postflop lineTags classify and miss cleanly outside coverage.
- “Library complete” means **manifest coverage**, not universal postflop.

### Risks / open questions

- Tree size vs browser memory; multiway likely out of scope; UPI stability; OD-1/OD-3/OD-6.

---

## Phase A7 — Analytics v1 and leak-driven study

### Objective

Measure recurring mistakes and feed Learning Engine with evidence-gated leaks.

### Scope

- Aggregations: accuracy, **EV loss (chip)**, by street/position/line — **partitioned** by `grading.method` / provenance lane (solver vs heuristic vs ungraded).
- Leak clusters with minimum opportunity counts (OD-5).
- Wire leaks into next-study.
- Calibration buckets when confidence captured.
- Versioned regrade policy (OD-9): no silent double-counting.
- **ICM monetary EV loss analytics are out of scope for A7** — they ship in **A8** once MTT / `icm-monetary` baselines exist. Chip EV loss and ICM monetary EV loss remain separate indicators (SPEC §10.1); never summed or substituted.

### Dependencies

A4 decision log; A4b recommended for archive-rich features; A5 learning hooks; A3/A6 improve EV loss quality.

### Acceptance criteria

- Won pot does not erase EV loss.
- Below-threshold samples cannot create leaks.
- Solver-graded and heuristic-graded series are not mixed into one unlabeled accuracy number.
- Decide-first pre-action reveal policy configurable; default per TRAINER honesty.
- No ICM monetary EV loss series claimed in A7 UI/aggregations.

### Risks / open questions

- OD-5, OD-9; external HH stats deferred to OD-12.

---

## Phase A8 — MTT engine, ICM, tournament curriculum

### Objective

Treat tournaments as a first-class format with distinct economic objectives — including **both** MTT strategic representations required by SPEC: Chip EV and ICM monetary EV.

### Scope

- Engine/session: antes, blind levels, elimination, payouts.
- Observation extensions for ante and tournament context.
- `math/icm` for small-N exact / documented approximations with labels.
- Strategy datasets for MTT as **two separate objectives** (never merged into one):
  - `objective: "chip-ev"` — MTT Chip EV baselines (imports if licensed);
  - `objective: "icm-monetary"` — MTT ICM monetary EV baselines (imports if licensed).
- Analytics extension (from A7 chip-only lane): **ICM monetary EV loss** aggregations, partitioned like chip EV loss, never summed with chip EV loss or used as a substitute (SPEC §10.1 / FR-8).
- Curriculum: stages, bubble, FT; **PKO / bounty** as explicit subsection with separate bounty value and documented total-monetary model when ready.
- Coach shows chip EV vs monetary EV side-by-side — never summed.

### Dependencies

A4; A7 analytics partitioning patterns; A3/A6 patterns; license for MTT Chip EV and ICM tooling if imported.

### Acceptance criteria

- Cash mode unchanged (no rising blinds leakage).
- ICM tests on known tiny payout tables.
- Antes visible in observation when present.
- Objective mismatch → miss.
- Both MTT Chip EV and MTT ICM monetary strategy lanes can be ingested/used when datasets exist; neither stands in for the other.
- ICM monetary EV loss reporting exists as its own series; chip and ICM losses are not combined into one number.

### Risks / open questions

- Large-field ICM abstraction; PKO complexity; 9-max FT data; OD-6.

**Cannot** be treated as a skin on cash strategy.

---

## Phase A9 — Exploitative layer

### Objective

Separate exploit suggestions from baselines using personal stats and optional population priors.

### Scope

- Stats from archive / logs with clear which stats need external HH (OD-12).
- Deviation engine with confidence / opportunityCount / observationCount.
- UI: dual panel Baseline vs Exploit.
- Exploit labs in practice.
- EvidenceProvenance required; never relabel as `solver-gto`.

### Dependencies

A7 analytics; A3/A6 baselines; A4b volume recommended.

### Acceptance criteria

- Exploit never relabels as GTO.
- Below-n disables auto-recommend (OD-5).
- Population priors carry evidence provenance.

### Risks / open questions

- Population data legality/quality; overfit; OD-5/OD-12.

---

## Phase A10 — Advanced coaching behaviors and transfer

### Objective

Deepen Coach as a teacher: misconception detection, adaptive depth, retention reassessment, and **honest** transfer checks.

### Scope

- Misconception classifiers from wrong drill patterns.
- Targeted drill generation from leak clusters.
- Explanation templates conditioned on mastered concepts.
- Periodic reassessment exams.
- Transfer metrics (aligned with SPEC §7.2 / §10.2 evidence tiers):
  - in-app table decide-first vs drills (always available);
  - **tier 1 — imported hands:** quantitative real-play decision / transfer evaluation **only if** an OD-12 import path exists **and** imported data is present;
  - **tier 2 — manual session notes / tags:** allowed as journaling and contextual evidence; UI may show them, but must **not** treat them as equivalent to imports or as basis for quantitative transfer scores;
  - without tier-1 data → quantitative transfer UI shows “transfer evidence unavailable” (tier-2 notes alone do not change that).
- Optional LLM explanatory layer strictly banned from inventing frequencies — OD-8; default off.

### Dependencies

A5–A7; preferably A8 if MTT coaching included.

### Acceptance criteria

- No invented solver % in any path.
- Retention measurement visible.
- Transfer claims match available data domains and evidence tiers (SPEC §10.2): quantitative real-play transfer requires imported hands; manual notes/tags never unlock those metrics alone.
- OD-12 is decided for a local JSON action list. A10 still does not treat that list, or manual notes, as quantitative real-play transfer, and it does not add a site importer.
- Firewall tests for any LLM path.

### Risks / open questions

- OD-8, OD-12; over-automation vs owner control.

---

## Cross-cutting work (any phase)

| Work | Notes |
| --- | --- |
| R5 / snapshot sole-source tests | Expand whenever new advise/strategy/grade/assessment APIs appear |
| UI port discipline | tsx stays free of engine/coach/strategy internals |
| Calculator parity | Never fork odds/equity formulas |
| Documentation | Update provenance catalogs when datasets added |
| Privacy | No outbound personal data without explicit permission |
| Bot AI | Optional later strategy-driven bots — after A3/A6; keep archetypes |

---

## Migration and compatibility

| Existing | Policy |
| --- | --- |
| Trainer T0+T1 UX | Keep modes/levels; extend DTO fields |
| S1–S5 scoring | Remain as heuristic lane indefinitely |
| `openingRange` | Remain heuristic tool; not Strategy default |
| `decide()` bots | Unchanged purpose |
| TRAINER_SPEC | Binding until owner records migration notes |
| ROADMAP.md R-numbers | Historical; Academy phases are the forward plan |
| HU manual table | Preserve through MTT work |
| A2 localStorage DecisionRecords | Migrate in A4; same schema |

---

## Independence matrix

| Workstream | Parallel with |
| --- | --- |
| License verification / solver exports by owner | A0–A2 |
| Educational chart authoring | After A0 schema |
| Knowledge prose | After A5 node IDs (drafts earlier OK) |
| Calculator UX polish | Anytime |
| Bot table cosmetics | Anytime |
| ICM research notes | Before A8 coding |
| A4b archive | After A4; may parallel A5 if non-blocking |
| T2–T4 (A2) | **After A1** (hard) |

Hard blockers:

- A1 blocked on A0.
- A2 blocked on A1 for Academy-aligned honesty.
- A3 blocked on A0 + dataset access.
- A6 blocked on solver export path + storage, and on checkpoints C1–C2 before any new postflop coding batch.
- S3 blocked on C1 and C2 before a new pilot. The narrow localhost reader and its Academy path are in place: C3 is technically complete for that prototype, and C4 accepts it in the narrow scope. S5 stays blocked until a separate owner request. S6 blocked on a shortlisted engine that can produce 9-max preflop, and on C5 unless the owner explicitly pulls it forward.
- S7 site-history import is outside OD-12. The local JSON action list is the OD-12 path. S7 in-app archive analysis is not blocked.
- A8 blocked on engine ante/MTT design. S6 does not remove that block.
- A9 blocked on baselines + sample-rich logs.

---

## Suggested minimum vertical slice (first valuable Academy)

1. A0 + A1  
2. A2 (T2–T4 + DecisionRecord thin store)  
3. A3 with **one manifest-scoped** 6-max ~100bb preflop dataset (educational or solver)  
4. A4 decision log migration + Player Model stub  
5. A5 diagnostic + curriculum for that preflop set + SRS + mix-awareness drills  

Stop and evaluate learning effectiveness before postflop trees / MTT / exploit. A4b before A7 if archive UX is desired.

**Status of this slice:** accepted. The stop-and-evaluate gate has been passed. The next planning track is S1–S7 below. That acceptance does not approve solver installation, S1 research execution, or a new A6–A10 coding batch.

---

## Solver infrastructure track (S1–S7)

This track is a plan. It does not assert that any named tool has been validated by running it, or that it reproduces a GTO solution.

**Owner constraint.** The Academy stays a personal local project. The owner will not buy commercial licenses, subscriptions, API access, or paid strategy databases. S1 studies only:

1. free open-source projects;
2. free programs whose terms allow personal use;
3. open strategy datasets whose own license allows that use;
4. free tools that can run locally.

A free price does not by itself allow copying that program’s source into this repository. An open-source code license does not by itself cover training datasets, neural-net weights, or precomputed solutions shipped beside the code.

The research list, and not an approved dependency set, is: **GTOpen**, **TexasSolver**, **ART/GTO**, **Pokeria**, **Desktop Postflop**, **Simple Preflop Holdem**. PioSOLVER and GTO+ are not mandatory candidates, because full use requires payment. Priority inside the list goes to tools that can be used completely free of charge and without an external service.

Owner direction for sequencing, recorded here and not yet mirrored in SPEC §19:

1. Settle computational solvers and strategic-data sources first.
2. Build a postflop library on that infrastructure.
3. Build a separate 9-max cash vertical after that pipeline exists.

Heads-up cash strategy expansion and MTT are not the next priority. The existing manual HU table stays as it is. A8 remains the MTT phase.

### Architectural principles for S1–S7

1. Do not bind the Academy to one solver. Importers are replaceable; the strategic database is not a vendor file format.
2. Keep computational engines separate from the strategic database. A solve job is not a dataset publish.
3. Store raw solver exports unchanged. Normalized nodes are a second artifact and cite the raw object by hash.
4. Do not present an approximate solve as an exact one. `solver-approximation` stays distinct from `solver-gto`.
5. Do not invent GTO frequencies or EV. A missing node is a structured miss.
6. Keep the GTO/baseline lane separate from exploitative analysis (A9). S1–S7 do not start the exploit layer.
7. Do not use an unconfirmed solve, a candidate tool, or `edu-6max-cash-preflop-100bb` as a `solver-gto` reference. Do not copy a candidate’s source into this repository just because the program is free. Do not treat a code license as a license for datasets shipped with that program.
8. Keep dataset version history. A new solve publishes a new version. It does not overwrite the version already stored on a DecisionRecord.
9. Do not send personal hands, the player model, or archives to an external service without a separate owner permission. Local solves of abstract trees are not an upload of the owner’s hands.
10. Reuse the accepted A0–A5 contracts: `SpotKey`, `DecisionSnapshot`, `StrategyProvenance`, `BaselineQualityLabel`, `StrategyNode`, `GradingResult`, the Storage Adapter, curriculum, SRS, archive replay, and R5.

`solver-gto` still requires the ARCHITECTURE §5.1 bar: owner-confirmed license materials, tool and version, tree config, usable exploitability metadata, passed validation, and an exploitability threshold from OD-4. Study use never upgrades the label. Charts cannot be `solver-gto`.

---

## Phase S1 — Solver research and validation

### Objective

Produce a comparative technical report on zero-cost local engines and open datasets so the owner can choose what may later produce baseline data.

### Why this phase

The accepted vertical can teach from one educational 6-max preflop chart. Postflop nodes and a real 9-max baseline need a compute source the owner can run without buying a license. Choosing a paid solver would contradict the owner constraint above.

### Main tasks

Compare this research list, and no others, unless the owner adds a name: **GTOpen**, **TexasSolver**, **ART/GTO**, **Pokeria**, **Desktop Postflop**, **Simple Preflop Holdem**.

For each candidate, record only what was checked, and mark unknowns as unknown:

- whether it is actually free for ongoing personal use, rather than a demo, a time-limited beta, or a free viewer for paid solves;
- limits of the free version;
- source-code license, if source is published;
- whether the owner’s own calculation results may be kept and imported locally;
- local execution, with no required account or network service;
- export and programmatic access;
- macOS and Apple Silicon;
- preflop, postflop, and multiway;
- stated accuracy and algorithm limits;
- whether integration is possible without breaking the license, including a separate answer for copying source into this repository.

Also record any open dataset shipped beside the tool, and the dataset’s own license. A pass for the program is not a pass for that dataset.

PioSOLVER and GTO+ are out of the mandatory list. HRC and ICMIZER-class tools stay named in SPEC §13 only as examples of paid or verify-first families; they are not S1 candidates unless the owner adds a zero-cost edition.

The report recommends a shortlist or records that no candidate is usable. It does not publish solves, install programs, or assign `solver-gto`. A public-page scan is not this report.

### Public-page scan

The notes below were read from public project pages. No program was installed, and no solve was run. They do not close S1.

| Candidate | What the public pages currently show | Fit to the owner constraint |
| --- | --- | --- |
| GTOpen | Apache-2.0 code. A community training dataset is named separately as CC BY 4.0. Local server; Apple Silicon is described as reported and not thoroughly tested, CPU only. HU postflop is described as a tree solve; preflop for 2–9 players is described as a model, not a full-tree solve; 3-way postflop is marked beta. An optional share-solves switch can upload abstract flop solves | Stays on the research list. Code license and dataset license are different. Do not enable the upload switch |
| TexasSolver | Author describes personal use as free and open source, license file AGPL-3.0. The same FAQ says copying the solver code into another program, or offering it as a network service, needs a commercial license. JSON dump and a console build are described. macOS is named; Apple Silicon was not checked here. Scope read so far is postflop Hold’em and short deck | Stays on the research list for local personal use. Do not copy its source into this repository on the strength of “free” |
| ART/GTO | Solver is free during an open beta that requires an account key, then a paid one-time license. Windows only on the vendor page. Not published as open source. Free preflop ranges have a separate personal-use content term. Own exported solves are described as usable in the user’s tools; hosted library bulk download is forbidden | Does not meet the priority bar: not independent of an external account, and not free after the beta. The owner will not buy the later license |
| Pokeria | MIT for the application and for the vendored HU postflop engine it names. Self-hosted stack (Rust, Python, Next.js, PostgreSQL). Preflop-range content was not found under a separate license. macOS was not checked | Stays on the research list. MIT on the code is not evidence that bundled ranges may be copied |
| Desktop Postflop | AGPL-3.0. Development suspended in October 2023; the author left the repository public under that license. It is a desktop shell on a postflop engine. Export format, preflop, multiway, and Apple Silicon were not verified in this pass | Stays on the research list as a free local postflop program whose development has stopped. AGPL still governs copying and network use |
| Simple Preflop Holdem | Vendor page lists a standalone license at $250 for one year, Windows, and internet activation. macOS is described as unsupported. Preflop for 2–10 players, with postflop abstractions | Does not meet the no-purchase, no-account, Apple Silicon bar on that page. Remains listed only so S1 can confirm there is no perpetual free personal edition |

### Dependencies

Accepted A0 provenance vocabulary so the report uses `BaselineQualityLabel` and license notes. No dataset and no S2 schema.

### Open Owner Decisions

| Decision | Relation to S1 |
| --- | --- |
| OD-1 | Decided after this research: GTOpen 1.48.5 and the pilot JSON export. Other research-list tools stay off the shortlist. The public-page scan is not a second integration |
| OD-7 | Decided: remain a browser SPA with the localhost helper. S1 does not add a desktop shell |
| OD-2, OD-3, OD-4, OD-5, OD-8, OD-9, OD-10, OD-11, OD-12, MB-02 | Not decided by S1. Current status is the registry at the end of this roadmap |
| OD-6 | Decided: postflop library, then 9-max cash, then MTT. MTT stays in the plan and is not started now |

The owner has already said no commercial license will be bought. The report must not assert rights from marketing pages, and it must not treat a beta key or a paid “free viewer” as ongoing free use.

### Completion criteria

- One written comparison covering every candidate and every check above, with unknowns left unknown.
- A shortlist, or an explicit finding that none is usable yet.
- No candidate labeled `solver-gto`.
- No solver binary, tree, or third-party database added to the repo.

### Expected result

A comparative technical report and a shortlist the owner can accept or reject.

### Risks and limits

- A named tool may have no free, local, or Apple Silicon path. That is a valid S1 finding, and it removes the tool from the priority bar.
- Export that is not automated still counts as a finding. It does not become an approved integration.
- Do not buy a license to close an unknown. Leave the cell unknown. Do not fill it with a guessed exploitability number.

---

## Phase S2 — Strategic data architecture

### Objective

Specify a local Strategic Data Engine that can store more than one solver’s output without adopting that solver’s file as the Academy’s format.

### Why this phase

A0 already defines provenance, manifests, nodes, and validation gates. Those types do not yet say where raw trees live, how a situation is indexed, or how a new version sits beside an old one. S3 needs that specification before any pilot solve is treated as a dataset.

### Main tasks

Specify, without choosing a product or a storage engine in this roadmap:

- raw solver data, stored byte-for-byte with its hash;
- normalized strategic data derived from a raw export;
- a strategic database queried by situation, separate from both of the above;
- one internal node format, mapped from each accepted exporter;
- situation identity using the existing `SpotKey` / `PostflopLine` rules, including declared board policy;
- indexing and lookup;
- storage of large collections, with the OD-3 options left visible: IndexedDB, OpFS, user-selected directory;
- dataset versions and immutable manifests;
- provenance and calculation parameters on every published version;
- import and the ARCHITECTURE §7.2 validation gates;
- backup of manifests and of the owner’s choice of payload location;
- local-only storage. No outbound copy of personal hands.

The specification must say how `educational-chart` datasets, including `edu-6max-cash-preflop-100bb`, remain queryable beside later solver datasets and cannot be relabeled.

### Dependencies

S1 report accepted at checkpoint C1, including a shortlist or a recorded decision to keep every importer hypothetical. A0–A4 contracts. ARCHITECTURE §7 and §10.

### Open Owner Decisions

| Decision | Relation to S2 |
| --- | --- |
| OD-1 | Decided: one approved export, the pilot JSON from GTOpen 1.48.5. The storage spec still does not collapse every future format into one vendor schema. Another format needs a separate owner decision |
| OD-3 | Decided at C2: the localhost helper. S2 did not assume IndexedDB was enough for large trees |
| OD-2 | Decided: keep the educational 6-max chart. S2 preserves that label. No further educational chart is authorized |
| OD-4, OD-5, OD-8, OD-9, OD-10, OD-11, OD-12, MB-02 | Current status is the registry at the end of this roadmap. S2 reserved the fields and did not invent the numbers |

### Completion criteria

- A written Strategic Data Engine specification the owner can approve.
- Raw export, normalized nodes, and the query database are three stores, not one file.
- Validation remains atomic: a failed import is not queryable.
- No storage product is described as already chosen inside this roadmap.

### Expected result

An approved specification for the Strategic Data Engine.

### Risks and limits

- Browser quotas may rule a backend out. That belongs in the OD-3 recommendation, not in a silent fallback.
- A unified format that drops solver parameters will fail later provenance checks. Keep the parameter record even when the normalized node is smaller than the raw tree.

---

## Phase S3 — Postflop pilot

### Objective

Run one manifest-scoped heads-up postflop library through the whole path: solver, export, importer, validation, database, lookup.

### Why this phase

Heads-up postflop is the smallest tree that still exercises streets, positions, and pot types. It does not claim to solve 6-max or 9-max postflop. The existing 6-max chart stays preflop and educational.

### Main tasks

The pilot manifest, written before any solve is published, names:

- format: heads-up cash;
- objective: `chip-ev`;
- pot types: single raised pot and 3-bet pot;
- several effective stacks, listed in the manifest rather than implied by a coverage percentage;
- IP and OOP;
- a limited set of betting trees, listed in the manifest;
- control flops, listed in the manifest.

Then:

- solve only that manifest with an engine the owner named at C1;
- keep the raw export unchanged;
- import, validate, and publish a versioned dataset;
- look up a node by `SpotKey` and show a miss for a flop or a size outside the manifest.

No numeric coverage target is set here. “Several” and “limited” are the manifest’s own lists, not a hidden quota.

### Dependencies

C2: approved S2 specification and an owner decision on OD-3 for the pilot store. A pilot engine and export format named from the S1 shortlist. A1 `PostflopLine` structure. Line tags exist only for lines the pilot dataset declares.

### Open Owner Decisions

| Decision | Relation to S3 |
| --- | --- |
| OD-1 | Decided: GTOpen 1.48.5 and the existing pilot JSON export. Other research-list tools are not approved. S5 may reuse this pipeline and does not add a solver |
| OD-3 | Decided for this library: the localhost read-only helper. IndexedDB, OpFS, and a user-selected directory are not the store |
| OD-4 | Decision resolved: `ε_num` 0.01 bb, indifference 0.05 bb, visibility 5%, blunder 0.25 bb, exploitability bar 0.1 bb/100. The active grade does not apply them. Data dependency: `iter640` and the preflop shelf have no EV, so grades stay membership-only |
| OD-10 | Decided: exact chip equality. A nearby amount misses. Nearest-size fallback stays off |
| OD-9 | Decided: a stored grade, snapshot, and earlier archive frame stay pinned. A backup merge uses that same pin. Silent regrade does not run |
| OD-12 | Decided for one local JSON action list, `hu-cash` and `6max-cash` only. A site history file is not a supported format |
| OD-5 | Decision resolved: 50 suitable observations. The street boundary is implemented. Cluster counting is not, so leaks stay off |
| OD-8, OD-11, MB-02 | MB-02 is membership, frequency greater than zero, not a numeric mix score. OD-8 is decided: no language model. OD-11 is decided: keep the current mastery and repetition policy, with no new numbers |

### Completion criteria

- The manifest lists the stacks, trees, and control flops that were actually solved.
- A known in-manifest node is returned with provenance, version, and hash of the raw export.
- An out-of-manifest board, stack, or size misses.
- Frequencies and EV are present only where the export contained them. Missing EV stays missing.
- The pipeline can be repeated for the same manifest and produce the same content hash, or the report says why it cannot.

### Expected result

A working, checked prototype library. Not a 6-max postflop solution and not a `solver-gto` catalog.

### Storage path under review

A localhost reader now serves the copied flop package from `~/Library/Application Support/Personal Poker Academy/library/`. The Academy page can request one hand and receive a node or a miss. Learning history stays in the Academy adapter. Raw solver saves stay in `~/PokerData/GTOpen/` and are not read by that request. The package remains `solver-approximation`. Chromium is the pilot browser; Safari is outside this stage.

The owner accepted this one flop, HU SRP Ah Kd 2c at 100bb and iter640, as a limited technical prototype for educational grading. The sealed package file keeps `studyAuthorization.allowed` false. The learning cycle copies that provenance and sets the educational grant on the copy only. The quality label does not become `solver-gto`. OD-3 is closed: the store is the localhost helper. OD-9 is closed: a stored grade, its snapshot, and earlier archive frames stay pinned, and a backup merge uses that same pin. OD-10 is closed: chip sizes match exactly. OD-12 is closed for one local JSON action list. MB-02 is closed as membership in the published row, with frequency greater than zero, not as optimality. OD-4 numbers are decided and recorded in `OD4_OWNER_THRESHOLDS`; the EV export is still absent, so the active grade stays membership-only. OD-5’s minimum is 50, the street boundary is in place, and cluster counting is not built. OD-1, OD-2, OD-6, OD-7, OD-8, and OD-11 are decided as recorded in the registry. F1, F2, and F5 are closed. The wide S3 manifest is not complete. S5 has published one additional package, `hu-cash-srp-9s8s6h-b50` version `iter640`, beside the Ah Kd 2c pilot. S6 has not started. C3 is technically complete for this narrow prototype. C4 is the owner's acceptance of that same narrow scope, not of a wide library.

A later correction keeps the same datasets. The HU preflop shelf matches only the solved prices, a heads-up decision does not write a 6-max axis, and a heads-up library miss does not display the trainer heuristic as the strategy. The host reports decision nodes, present hands, and absent hand slots separately. A heads-up postflop lookup uses the published version and does not fall through to the chart store. The study hand grades one visited line through turn `3c` and river `4c` inside this same tree. C3 is technically complete for this narrow prototype. C4 is accepted in that same narrow scope: one studied line, real `iter640` frequencies, historical records kept, no substitution when the strategy is absent, and `mixed-ok` meaning membership in the published row. Other nodes of the tree were not all exercised through the interface. The wide manifest is not this prototype and is not started. S5 later published one additional flop, `hu-cash-srp-9s8s6h-b50` version `iter640`, through the same pipeline. That publication does not extend this study line.

### Risks and limits

- Heads-up equilibrium is not a 6-max node. Lookup must refuse a 6-max `SpotKey` even when the board text matches.
- A candidate may solve preflop only. That ends the pilot until the owner amends the shortlist. It does not authorize a hand-built postflop chart labeled as a solve.

---

## Phase S4 — Postflop Academy integration

### Objective

Let the accepted Academy grade a hero decision when the pilot library contains that node, and say that it does not when the library does not.

### Why this phase

S3 proves storage and lookup. The student path still uses A0–A5: table or drill, `DecisionSnapshot`, grade, explanation, archive. Integration reuses that path instead of building a second coach.

### Main tasks

For spots inside the pilot manifest:

- rebuild the situation from the frame-bound observation only (R5);
- find the published node or return a structured miss;
- show ranges, action frequencies, and EV only when that node contains them;
- compute EV loss only when ARCHITECTURE §8 comparability holds;
- grade mixed strategies under MB-02: an action in the published row, at the exact size, with frequency greater than zero, is `mixed-ok`; an action outside the row is `ungraded`; numeric frequencies are not a grade. The decided OD-4 numbers stay unapplied while the package has no EV, so this membership grade is not optimality;
- explain the miss or the row without inventing a recommendation;
- store the decision and the dataset version in the existing archive and decision log;
- leave `edu-6max-cash-preflop-100bb` on its own preflop path.

### Dependencies

The narrow S3 prototype is technically complete, and C4 accepts S4 in that same narrow scope. That acceptance does not start S5. A0–A5 grading, curriculum, and archive. ARCHITECTURE §8.

### Open Owner Decisions

| Decision | Relation to S4 |
| --- | --- |
| OD-4 | Numbers are decided: 0.01 bb, 0.05 bb, 5%, 0.25 bb, and 0.1 bb/100. Where a node has a complete finite EV table, the number `best − chosen` is stored. `optimal`, `inaccurate`, and `blunder` are not emitted while the active policy fields stay null. The sealed package and the preflop shelf have no EV, so their grades stay membership-only |
| MB-02 | Decided. An action in the published row, at the exact size, with frequency greater than zero, is `mixed-ok`. That is membership, not a numeric mix score and not optimality |
| OD-9 | Decided. A stored grade, its snapshot, and earlier archive frames stay pinned. A backup merge uses that same pin. Silent regrade does not run |
| OD-10 | Decided. Exact chip equality. Nearest-size fallback stays off |
| OD-5, OD-8, OD-11, OD-12 | OD-5's minimum is 50 and its cluster counter is not built. OD-8 is no language model. OD-11 keeps the current mastery policy. OD-12 allows the local JSON action list and does not add a site importer |

### Completion criteria

- An in-manifest hero action produces a grade allowed by the rules above and a stored record whose version matches the published dataset.
- An out-of-manifest spot produces no frequency, no EV, and no positive grade.
- A later street in the archive does not change the earlier grade (R5).
- Preflop 6-max educational grading still behaves as accepted.

### Expected result

End-to-end analysis of the postflop spots the pilot manifest supports.

### Risks and limits

- Showing a frequency beside a `mixed-ok` membership grade can look like a numeric verdict. Copy must keep those apart.
- A heads-up library miss does not show the trainer heuristic as the strategy for that decision. Facts-only stays a separate mode. The 6-max chart path is unchanged.

---

## Phase S5 — Postflop library expansion

### Objective

Grow the postflop library by publishing additional manifest versions through the same pipeline.

### Why this phase

A pilot that cannot accept a new flop without a new architecture is not a library. Expansion is repeated publication, not a new product phase and not a promise of complete postflop.

### Main tasks

Add only through a new manifest version, using the S3 pipeline:

- further flops;
- further betting trees;
- further stacks;
- further pot types;
- turn and river nodes when the export contains those streets;
- a later research note on multiway postflop.

Multiway research is not a completion requirement and does not authorize invented multiway frequencies.

Each version publishes coverage statistics from its own manifest: what was solved, what was rejected, what is absent. No target percentage is set in this roadmap.

### Dependencies

S4 is accepted at C4 only in the narrow prototype. That acceptance does not start S5 by itself. S5 waits for a separate owner request. The engine shortlist and the OD-3 helper stay, unless the owner reopens them because a new tree does not fit.

### Open Owner Decisions

| Decision | Relation to S5 |
| --- | --- |
| OD-1, OD-3 | Reopened only if a new tree needs an engine or a store outside the approved spec |
| OD-4, MB-02, OD-9, OD-10 | Same bounds as S4. Expansion does not loosen grading |
| OD-5, OD-12 | OD-5's minimum is 50. Clustering is not implemented. OD-12 stays the local JSON action list. S5 does not add a site importer |

### Completion criteria

- At least one new manifest version is published beside the pilot version, without deleting it.
- Coverage statistics are computed from stored nodes and match the manifest.
- A spot outside every published version still misses.
- Turn or river data appears only where an export for that street was validated.

### Expected result

An expandable library with an honest coverage report.

### Current publication

One additional version is published beside the pilot: dataset `hu-cash-srp-9s8s6h-b50`, version `iter640`, board 9s 8s 6h, HU cash SRP, stack bucket `start:100`, sizing set `hu-srp-open2.5-b50-r100-d50-cap1-ai100`. The solver is GTOpen 1.48.5, commit `e3f8a3912`, DCFR, iteration budget 640. The published import is every visited decision node: 335,460 nodes, of which 6 are flop, 1,470 are turn, and 333,984 are river. 6,958 action nodes in the solved tree were not visited and are not in the package. Present hand slots are 305,806,712 and absent hand slots are 88,694,248. The package stores frequencies and does not store EV. `studyAuthorization.allowed` stays false, and the label stays `solver-approximation`. The Ah Kd 2c package was not rewritten. S6 has not started.

### Risks and limits

- Tree size can exceed the store chosen in OD-3. Stop and report. Do not truncate a solve and still mark the node complete.
- Adding 6-max postflop is allowed only as its own manifest. It is not implied by “more flops” on the heads-up pilot.

---

## Phase S6 — 9-max cash

### Objective

Add a 9-max cash learning vertical with its own baseline, parallel to the accepted 6-max preflop vertical.

### Why this phase

The owner named 9-max cash as a strategic direction. ARCHITECTURE §5.2.3 already reserves nine position ids. The engine can deal up to ten seats. Neither fact is a 9-max strategy. A 6-max range copied onto `UTG+1` or `MP` would be a false baseline.

### Main tasks

- Confirm the S1 shortlist can produce 9-max preflop output, or record that it cannot and stop this phase.
- Calculate or import 9-max preflop data into the Strategic Data Engine under format `9max-cash` and objective `chip-ev`.
- Seat nine players and keep action order and blind positions explicit.
- Use the existing position ids: `UTG`, `UTG+1`, `MP`, `MP+1`, `HJ`, `CO`, `BTN`, `SB`, `BB`.
- Publish charts as their own dataset. Do not map `edu-6max-cash-preflop-100bb` onto them.
- Connect the dataset to the existing Academy: exercises, grading, mastery, archive, and tests, under the same grade limits as S4.
- Keep the 6-max table, the HU table, and the 6-max educational chart working.

9-max postflop is outside this phase.

### Dependencies

S5 accepted at C5, unless the owner explicitly pulls 9-max preflop forward after C2. Default order is S5 then S6, so 9-max uses a pipeline that has already published more than one version. A1 position normalization. A3 manifest rules applied to `9max-cash`.

### Open Owner Decisions

| Decision | Relation to S6 |
| --- | --- |
| OD-1 | The 9-max preflop source must be one the owner already shortlisted, or S6 waits for an S1 addendum |
| OD-3 | Uses the store approved at C2 |
| OD-4, MB-02, OD-9, OD-10 | Same grade limits as S4 |
| OD-11 | Decided: keep the accepted recognition and application layers. S6 does not set new numeric mastery or SRS intervals |
| OD-6 | Decided: this phase is the 9-max cash step after the postflop library. MTT stays later |
| OD-5, OD-8, OD-12 | OD-5's minimum is 50 and its counter is not built. OD-8 is no language model. OD-12 stays the local JSON action list |

### Completion criteria

- A 9-max manifest names stacks, positions, and lines that were actually imported.
- Lookup with a 6-max `SpotKey` does not return a 9-max node, and the reverse also misses.
- Exercises and a table or drill path grade only against that dataset.
- Archive replay of a 9-max decision uses the frame that was graded.
- The accepted 6-max educational path still passes its existing checks.

### Expected result

A 9-max cash learning vertical of the same kind as the accepted 6-max preflop vertical: manifest-scoped, not “all full-ring poker”.

### Risks and limits

- If no shortlisted engine solves nine-handed preflop, this phase stops at that finding.
- Nine-handed trees are large. A partial position set is allowed only when the manifest says which positions are absent.

---

## Phase S7 — Unified hand analysis

### Objective

Analyze a played hand decision by decision, using the published preflop and postflop datasets, and feed the existing learning loop.

### Why this phase

After S4 and S6 the Academy can grade a spot it already knows. A hand still crosses streets and datasets. Unified analysis is that walk, under R5, not a new strategy source.

### Main tasks

- Rebuild each decision from the stored frame. Do not grade from a later street or from showdown.
- Resolve a baseline per decision. A street without a dataset stays a miss for that street only.
- Report EV loss only where comparability holds.
- Apply the same mix rule as S4 (MB-02 until the owner changes it).
- Show repeated patterns as listings of graded decisions. Do not create leak clusters while the OD-5 counter is unimplemented. The owner minimum is 50.
- Point the existing next-study and SRS path at nodes the curriculum already has. Do not skip prerequisites.
- Keep the dataset version on each stored grade (OD-9).

Two sources of hands:

- in-app archive hands, using A4b;
- a local JSON action list, which OD-12 already allows. A poker-site history stays out, and quantitative real-play transfer stays unavailable (SPEC §10.2).

### Dependencies

S4 for postflop nodes and S6 for 9-max preflop nodes if those formats are in the hand. A 6-max preflop educational hand can be analyzed with the accepted chart before S6, for streets the chart covers. S7’s unified claim waits until the datasets it names are published.

### Open Owner Decisions

| Decision | Relation to S7 |
| --- | --- |
| OD-12 | The local JSON action list is allowed. A site history and quantitative transfer scores stay out. In-app archive analysis is not blocked |
| OD-4, MB-02 | Same grade limits as S4. No numeric mix grade and no EV loss without comparable EV |
| OD-9 | No silent regrade when a newer dataset exists. A new analysis pass writes a new grading revision |
| OD-5 | The minimum is 50. Cluster detection is not implemented, so leaks and exploit recommendations stay off. A9 is not pulled forward |
| OD-8 | Decided: no language model. Explanations stay on stored nodes and templates |
| OD-11 | Decided: SRS intervals and mastery numbers stay as in the accepted vertical |

### Completion criteria

- A saved in-app hand shows one grade per stored decision, each tied to a dataset version or to an explicit miss.
- A future board in the archive is visible in replay and absent from the earlier grade.
- A site-history importer stays unavailable. The local JSON action list is the OD-12 import.
- Personal hands are not sent off the machine.

### Expected result

One analysis path for played hands across the datasets that exist. Not a claim of measured real-site transfer.

### Risks and limits

- A hand that is only partly covered will look unfinished. That is the correct report.
- Reconstructing an external history without OD-12 would invent a second source of truth. Do not do it inside S7’s in-app path.

---

## Decision order and checkpoints

No S phase starts implementation because this file was edited. The existing document-control rule still applies: the owner approves the phase and its blocking decisions first.

| Checkpoint | After | Owner decides | What may start next |
| --- | --- | --- | --- |
| C0 | This roadmap revision | Accept, amend, or reject S1–S7 as the planning track | Nothing technical. S1 research starts only after a separate approval |
| C1 | S1 report | Shortlist and first export formats (OD-1), or a finding that no candidate is usable. Every shortlisted tool must be usable at no purchase cost, locally, without a subscription or a paid database | S2 specification. No installs are implied by C1 alone if the owner limits S1 to documents |
| C2 | S2 specification | Approve the Strategic Data Engine spec and the pilot storage backend (OD-3) | S3 pilot on the manifest the owner names |
| C3 | S3 pipeline | Technically complete for the narrow prototype. The label stays `solver-approximation`. `solver-gto` stays rejected | S4 on this prototype is in place |
| C4 | S4 | Accepted in the narrow scope: one studied line through four streets, misses elsewhere, historical records kept. OD-4 numbers are decided and are not applied while the EV export is absent. MB-02, OD-9, and OD-10 are decided as recorded above | S5 only after a separate owner request |
| C5 | S5 | Accept a second published version and its coverage report. Optionally pull S6 forward only by saying so; default is to continue | S6 |
| C6 | S6 | Accept the 9-max dataset as its own format. Confirm the 6-max educational chart was not reused | S7 in-app analysis |
| C7 | S7 in-app path | Accept per-decision grades on archived hands. A site-history importer stays out. The local JSON list is already decided | A site importer only after a separate owner request |

A checkpoint that records “no candidate” or “store too small” stops the next phase. It is a successful checkpoint, not a prompt to invent data.

---

## Risks register (global)

| Risk | Mitigation |
| --- | --- |
| Heuristic advice trusted as GTO | Provenance + copy firewall (A0/A1) |
| Future-frame leakage into grades | DecisionSnapshot sole-source tests |
| Proprietary data in git | Manifest-only; local storage; license notes |
| Browser memory / quota | Bounded libraries; OD-3; truncation |
| Scope explosion | Vertical slice gate |
| Cash/MTT confusion | Separate objectives and UI labels (A8) |
| Weak charts baked in | Prefer miss over false confidence |
| Overfitting Player Model | Min-n gates; multi-axis; owner override |
| Fake “complete coverage” | Manifest-scoped acceptance language |
| Claiming real-site transfer without tier-1 import data | SPEC §10.2 / A10 honesty (manual notes ≠ quantitative transfer) |
| Treating a candidate solver as `solver-gto` before S1 and OD-4 | S1 report; label bar in ARCHITECTURE §5.1; raw export kept separate from the published node |
| Binding the Academy to one vendor file | S2: engines, raw exports, and the query database stay separate |
| Using the 6-max educational chart as a 9-max baseline | S6 format check; lookup misses across formats |
| Uploading personal hands to a solver service | S1–S7 privacy rule; external calls need a separate owner permission |

---

## Unresolved questions (Owner Decisions OD-1…OD-12)

Identical intent to SPEC §19 / ARCHITECTURE references. A row is closed only where this revision records an owner decision. Unset numbers are not invented.

1. OD-1 Decided: GTOpen 1.48.5 and the pilot JSON export. Other research-list tools are not approved. A new solver or format needs a separate owner decision. Further use is S5 on this same pipeline. S5 has published `hu-cash-srp-9s8s6h-b50` version `iter640` with GTOpen 1.48.5. S6 has not started  
2. OD-2 Decided: keep `edu-6max-cash-preflop-100bb`. No further educational chart until a concrete teaching need and checked sources exist. Solver-library growth is not that need  
3. OD-3 Decided for the published library: the localhost helper under Application Support. Not IndexedDB, OpFS, or a user-selected directory  
4. OD-4 Decision resolved, data dependency open. `ε_num` 0.01 bb, indifference 0.05 bb, visibility 5%, blunder 0.25 bb, exploitability bar 0.1 bb/100, recorded in `OD4_OWNER_THRESHOLDS`. The active policy stays `od4-unresolved`. `iter640` and the preflop shelf have no EV, so `optimal`, `inaccurate`, and `blunder` are not emitted. A later EV package is a separate export, not this decision  
5. OD-5 Decision resolved, implementation incomplete. The minimum is 50 suitable observations. Street boundaries are implemented. `detectLeaks` does not count observations and creates no cluster. The counter belongs to a later analytics pass, not to S5  
6. OD-6 Decided: postflop library expansion, then 9-max cash, then MTT. MTT stays in the plan and is not started now. S5 is the next library step and waits for a separate owner request  
7. OD-7 Decided: browser plus the localhost helper. No desktop shell and no second UI client  
8. OD-8 Decided: no language model. Explanations stay on stored nodes, checked data, and templates  
9. OD-9 Decided: pin the historical grade, its snapshot, and earlier archive frames, including a backup merge. Silent regrade does not run  
10. OD-10 Decided: exact chip equality. Nearest-size fallback is off  
11. OD-11 Decided: keep the current mastery and repetition policy. No new mastery numbers and no new repetition intervals  
12. OD-12 Decided for a local JSON action list of `hu-cash` and `6max-cash`. A poker-site history is not imported

MB-02 is decided: grade membership in the published action set, frequency greater than zero, at the exact size. It is not a numeric mix score. MB-02 is not a SPEC §19 row.

OD-6 records the order: postflop library, then 9-max cash, then MTT. SPEC §19 records the same order.

---

## Implementation note

This note records the owner decisions named above. OD-1, OD-2, OD-6, OD-7, OD-8, and OD-11 are decided. OD-4's numbers are decided and its EV export is still absent. OD-5's minimum is 50 and its cluster counter is not built. F1, F2, and F5 stay closed. Editing this roadmap does not install a solver, download a library, or start S5.

A6–A10 are wired into the Academy loop with the blocking decisions left open:

- A6 classifies only line tags listed on a dataset `postflopCoverage`, using declared board policy `suit-isomorphism-v1` or exact board. No solver library is shipped (OD-1). Cash postflop import rejects any objective other than `chip-ev`.
- A7 aggregates DecisionRecords in separate `grading.method` lanes. Chip EV loss is not mixed with ICM monetary EV loss. Leaks are not emitted: the owner minimum is 50 and the counter is not built. Silent regrade does not run; historical grades, snapshots, and earlier archive frames stay pinned, including when a backup is merged.
- A8 adds optional `HandConfig.ante` (omitted ante leaves cash hands unchanged), exact Malmuth–Harville ICM up to 9 players, and separate chip / ICM displays. PKO returns `not-ready`. MTT chip-ev and icm-monetary datasets stay different objectives.
- A9 can describe personal-stats evidence and does not auto-recommend: the OD-5 counter is not built. Population priors require caller provenance. Nothing is labeled solver-gto from this layer.
- A10 stores wrong-answer patterns without mastery layers, keeps quantitative transfer unavailable (OD-12), and does not add retention intervals. OD-11 keeps the current policy. OD-8 adds no language-model path.

## Document control

- Phase acceptance requires updating this ROADMAP and keeping SPEC/ARCHITECTURE aligned on shared types and OD list.
- No phase starts without owner approval of the three Academy documents and of that phase’s blocking Owner Decisions.
- Implementation must not start from this draft until the owner approves.
- S1–S7 were added as a planning track after the owner accepted A0–A5 and named solver infrastructure, a postflop library, and 9-max cash as the next direction. They are not evidence that any candidate engine has been validated.
- S1 is limited to zero-cost local tools. The research list is GTOpen, TexasSolver, ART/GTO, Pokeria, Desktop Postflop, and Simple Preflop Holdem. PioSOLVER and GTO+ are not mandatory candidates. The public-page scan in S1 is not a completed validation and does not approve copying any source or dataset into this repository.
