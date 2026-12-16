# Personal Poker Academy — Implementation Roadmap

**Status:** draft for owner review (documentation only; not approved for implementation)  
**Paired with:** [`POKER_ACADEMY_SPEC.md`](POKER_ACADEMY_SPEC.md), [`POKER_ACADEMY_ARCHITECTURE.md`](POKER_ACADEMY_ARCHITECTURE.md)  
**Source of this edit:** corrective revision of the first owner-review draft recovered from agent transcript originals (SHA-verified). Prior intermediate `docs/` drafts are not a requirements source.

This roadmap sequences work by **dependencies and repository reality**, not by listing the ten conceptual modules in order. Dates and person-week estimates are intentionally omitted.

**Priority rule:** establish strategic correctness, R5-safe snapshots, and data provenance **before** advanced personalized coaching that would amplify inaccurate baselines.

---

## 0. Current baseline (facts)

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
```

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
- OD-12 remains an open owner decision for the import path; A10 does not invent an import implementation if OD-12 is unresolved — it only defines honesty when data is / is not present.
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
- A6 blocked on solver export path + storage.
- A8 blocked on engine ante/MTT design.
- A9 blocked on baselines + sample-rich logs.

---

## Suggested minimum vertical slice (first valuable Academy)

1. A0 + A1  
2. A2 (T2–T4 + DecisionRecord thin store)  
3. A3 with **one manifest-scoped** 6-max ~100bb preflop dataset (educational or solver)  
4. A4 decision log migration + Player Model stub  
5. A5 diagnostic + curriculum for that preflop set + SRS + mix-awareness drills  

Stop and evaluate learning effectiveness before postflop trees / MTT / exploit. A4b before A7 if archive UX is desired.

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

---

## Unresolved questions (Owner Decisions OD-1…OD-12)

Identical intent to SPEC §19 / ARCHITECTURE references. Status: **unresolved**. Do not invent answers.

1. OD-1 Solvers/databases and first export formats  
2. OD-2 Educational charts before solver import?  
3. OD-3 Storage backend preference  
4. OD-4 Numeric grading / GTO thresholds (`ε_num`, `δ_indiff`, `ε_freq`, …)  
5. OD-5 Opportunity-count gates  
6. OD-6 Priority after first slice  
7. OD-7 Desktop shell / Bridge?  
8. OD-8 Optional LLM explainer? (default off)  
9. OD-9 Regrade UX defaults  
10. OD-10 Nearest-size fallback? (default off)  
11. OD-11 Mastery/SRS parameter policy  
12. OD-12 External hand-history import for transfer?

---

## Implementation note

This note does not close OD-1…OD-12 and does not change their meaning.

A6–A10 are wired into the Academy loop with the blocking decisions left open:

- A6 classifies only line tags listed on a dataset `postflopCoverage`, using declared board policy `suit-isomorphism-v1` or exact board. No solver library is shipped (OD-1). Cash postflop import rejects any objective other than `chip-ev`.
- A7 aggregates DecisionRecords in separate `grading.method` lanes. Chip EV loss is not mixed with ICM monetary EV loss. Leaks are not emitted while OD-5 is null. Regrade does not run while OD-9 is null.
- A8 adds optional `HandConfig.ante` (omitted ante leaves cash hands unchanged), exact Malmuth–Harville ICM up to 9 players, and separate chip / ICM displays. PKO returns `not-ready`. MTT chip-ev and icm-monetary datasets stay different objectives.
- A9 can describe personal-stats evidence and will not auto-recommend while OD-5 is open. Population priors require caller provenance. Nothing is labeled solver-gto from this layer.
- A10 stores wrong-answer patterns without mastery layers, keeps quantitative transfer unavailable (OD-12), and does not schedule retention exams while OD-11 intervals are unset. No LLM path.

## Document control

- Phase acceptance requires updating this ROADMAP and keeping SPEC/ARCHITECTURE aligned on shared types and OD list.
- No phase starts without owner approval of the three Academy documents and of that phase’s blocking Owner Decisions.
- Implementation must not start from this draft until the owner approves.
