# Personal Poker Academy — Product Specification

**Status:** draft for owner review (documentation only; not approved for implementation)  
**Audience:** single owner / learner of this application  
**Related documents:** [`POKER_ACADEMY_ARCHITECTURE.md`](POKER_ACADEMY_ARCHITECTURE.md), [`POKER_ACADEMY_ROADMAP.md`](POKER_ACADEMY_ROADMAP.md)  
**Existing product docs (unchanged):** [`TRAINER_SPEC.md`](TRAINER_SPEC.md), [`TRAINER_IMPLEMENTATION_PLAN.md`](TRAINER_IMPLEMENTATION_PLAN.md), [`ROADMAP.md`](ROADMAP.md), [`00-issledovanie-i-arhitektura.md`](00-issledovanie-i-arhitektura.md), [`R10-predlozhenie.md`](R10-predlozhenie.md)  
**Source of this edit:** corrective revision of the first owner-review draft recovered from agent transcript originals (SHA-verified). Prior intermediate `docs/` drafts are not a requirements source.

This specification describes the **Personal Poker Academy**: the long-term product concept that absorbs and extends the current Texas Hold'em application. Where this document conflicts with earlier Trainer MVP scope, Academy scope is aspirational until the owner explicitly approves a phase. Existing Trainer constraints (especially **R5**) remain binding unless the owner revises them.

---

## 1. Mission and design principles

### 1.1 Mission

Help the owner progress toward **professional-level No-Limit Texas Hold'em competence** through:

- solver-grounded strategy study;
- deliberate practice;
- continuous assessment;
- personalized coaching;
- measurable skill development over years, not sessions.

This is **not** a commercial multi-user product. There is no SaaS, monetization, public marketplace, or multi-tenant infrastructure requirement.

### 1.2 Design principles

| Principle | Meaning |
| --- | --- |
| Strategic accuracy first | Prefer correct provenance and honest uncertainty over polished but misleading advice |
| GTO as foundation | Baseline strategy comes from solver-derived (or clearly labeled heuristic) data |
| Exploitative as a separate layer | Opponent/population adjustments never overwrite or disguise GTO baselines |
| Local-first | Data and study live on the owner's machine; cloud is optional tooling, not the core |
| One learner | Optimize for one person's depth and diagnosis quality, not concurrent users |
| R5 integrity | Decision evaluation uses **only** information available to the acting seat at that decision moment (see §1.4) |
| No false GTO | Heuristics, approximations, and AI prose must never be labeled as exact solver strategy |
| Exact match or structured miss | No silent nearest-neighbor strategy substitution |
| Mixed strategies respected | Being off-modal frequency is not automatically a mistake |
| Measurable learning | Practice produces durable skill signals across distinct skill layers; not vanity streaks |
| Privacy by default | Personal history, profile, stats, and imports do not leave the device without explicit owner permission |
| Maintainability | Modular local app; avoid rewrites of working foundations |

### 1.3 Target learning outcome

The Academy succeeds when the owner can, across supported formats:

1. Identify the strategic situation (position, line, stack, street, players, objective).
2. Recall or look up a **baseline** with correct provenance (or accept a structured miss).
3. Explain *why* mixed frequencies and sizings exist.
4. Execute under time pressure in table practice.
5. Detect own leaks via analytics and close them with targeted drills.
6. Optionally apply **exploitative** deviations with stated confidence and sample size.
7. Transfer skills into real play **when evidence of real play is available** (see §10.2); do not claim measured transfer without such data.

Success is multi-dimensional (see §17). It is **not** a single Elo-like rating.

### 1.4 R5 — information isolation (normative product rule)

**Definition.** A *decision* is graded, coached for action choice, or used to update skill estimates **only** from information that was available to the hero seat at that moment.

**Forbidden inputs for grading / Skill Assessment evidence / Player Model updates caused by decision D**

- Opponent hole cards not yet revealed to hero at frame D.
- Deck order, RNG seed, or any future deal outcome.
- `ShowdownView` and any showdown-only fields.
- Board cards that appear only on later streets than frame D.
- Actions that occur after frame D (including later streets and later seats on the same street after D).
- Any reconstruction that peeks ahead in a full hand archive to obtain the above.

**Allowed**

- `PlayerObservation` at frame D (as produced by `observe` for that frame).
- Explicit **permitted non-secret session config** with a closed whitelist (ARCHITECTURE §5.0): format, economic objective, selected dataset ids/preferences, rake model id if any, UI mode/level. Never hidden cards or future board/actions.
- Immutable strategy datasets referenced by id/version that contain **no** future cards from hand D.

**Archive vs observation**

1. A **Hand Archive** may store a full replay (all frames, later board, showdown narrative) for review UX and analytics reconstruction.
2. **Coach / Strategy Engine / decision grading** receive a **frame-bound observation** (or a `DecisionSnapshot` wrapping that observation). Archive storage must not create an API that lets graders read future frames for decision D.

**Replay rule.** When reviewing a hand, each frame is graded only against that frame’s observation. Showdown is informational and **must not** rewrite grades of earlier decisions.

---

## 2. Relationship to the existing application

### 2.1 What already exists (verified in code)

| Area | Implemented today | Notes |
| --- | --- | --- |
| Domain / engine | Cards, deck, Hand, pots, 2–10 seats, cash blinds | No antes, no MTT blind clock, no ICM, no rake in engine |
| Observation (R5) | `PlayerObservation`, `ShowdownView`, frame cursor | Binding boundary; `observe` exposes current board/actions/legalActions for one seat — not future board |
| Math | Equity, outs, pot odds, EV helpers, workers | Single source of truth for calculators |
| Ranges | 1326 combos, 169 classes, `openingRange` heuristic templates | Explicitly `weightModel: "heuristic"` — **not GTO** |
| AI bots | Archetype `decide()` from observation | Entertainment / practice opponents; not Academy GTO |
| Calculators UI | Equity, hit, odds, outs, EV, range | |
| Tables | Manual HU `#table`, bots `#bots` | Preserve where reasonable |
| Trainer T0+T1 | `buildFacts` → `scoreLegalActions` → `renderAdviceRu` → `advise`; `TrainerPort`; `TrainerPanel` | Live advice on both tables |
| Scoring S1–S5 | Two-stage: facing-bet EV vs heuristic aggression / check-bet | Honest labels; raise not EV-ranked vs fold/call |
| Trainer T2–T4 | Specced, **not implemented** | Hand review, drills hub, progress persistence |
| Persistence | **Absent** beyond in-memory sessions | TRAINER plan mentions localStorage for T4 — not implemented as durable Academy store |

### 2.2 What Academy adds

Academy is not a rename of the Trainer MVP. It adds:

- a **Strategy Engine** with provenance-tagged baseline datasets and a separate exploitative layer;
- a **Learning Engine** (assessment, spaced repetition, mastery, next-study selection);
- a durable **Personal Player Model**;
- curriculum, practice modes, and performance analytics at professional depth;
- Cash / MTT / HU format coverage with ICM-aware tournament strategy;
- coach behavior that teaches from verified data first;
- optional import of **external hand histories** for transfer evidence (no assumed poker-site API).

Trainer T0–T4 remain valuable stepping stones and must stay compatible with R5.

---

## 3. Supported game formats

| Format | Required | Strategic currency | Notes |
| --- | --- | --- | --- |
| Heads-up cash | Yes | Chip EV | Preserve existing manual HU table |
| 6-max cash | Yes | Chip EV | Primary modern cash study format |
| 9-max cash | Yes | Chip EV | Full-ring opening/defend differences |
| 6-max MTT | Yes | Chip EV **and** ICM monetary EV | Blind structures, stages, antes |
| 9-max MTT | Yes | Chip EV **and** ICM monetary EV | Final table dynamics differ from 6-max |
| PKO / bounty (where appropriate) | Yes (later within MTT track) | Chip EV, ICM monetary EV, bounty value; total monetary EV only under a **documented** model | Must not collapse into plain cash EV |

**Hard rule:** tournament strategy is **not** cash strategy with different blinds. The product must surface which objective is active (chip EV vs ICM monetary EV vs bounty / documented total) on every MTT recommendation.

Antes, rising blinds, elimination, payout structures, and stack distributions are first-class MTT concerns. The current engine has **no** ante field in `HandConfig` / `PlayerObservation` — Academy requires extending the game model before MTT strategy claims. Claims that depend on ante/MTT fields are **blocked** until those fields exist.

---

## 4. Strategy capabilities

### 4.1 GTO / baseline layer (foundation)

Capabilities the Academy must eventually support:

- Solver-derived **preflop** ranges by format, position, line, and stack depth.
- Solver-derived **postflop** strategies (node strategies, mixed actions, sizings).
- Position- and stack-dependent **exact** lookup (or structured miss).
- Bet-sizing sets used in the solution (not invented at advice time).
- Multiway nodes where solutions exist; otherwise explicit “no solution / abstraction gap”.
- Cash chip-EV solutions vs ICM-aware tournament solutions as **distinct** datasets.
- Equity and EV analysis consistent with `src/math/*` where the Academy computes; solver EV quoted only with provenance and comparability (ARCHITECTURE §8).

Every **baseline strategy** artifact carries provenance and a **baseline quality label**:

```text
label: "solver-gto" | "solver-approximation" | "heuristic" | "educational-chart"
```

`population-prior` and `personal-stats` are **not** baseline GTO labels. They belong to the exploitative / evidence layer (ARCHITECTURE §5.1).

A heuristic **must never** be presented as exact GTO. Approximations must not be called exact GTO.

### 4.2 Exploitative layer (separate)

Uses, when available:

- opponent-specific statistics from the owner's history / tagged sessions;
- population tendency priors (owner-curated, provenance-tagged);
- observed frequencies vs GTO baselines;
- confidence and sample-size gates.

Exploitative advice must always show:

1. GTO/baseline action/frequency (when a baseline exists);
2. proposed deviation;
3. reason (e.g. fold-to-cbet too high);
4. confidence / opportunity count / observation count;
5. clear UI separation (“Exploit” vs “Baseline”).

### 4.3 Situation identity (product)

Spots that are strategically different must not silently share a solution. Identification must be structured (ARCHITECTURE §5.2), including as applicable:

- format and participant count;
- normalized positions;
- stacks / effective stack method;
- canonical action history (raise-*to* vs chips-added);
- pot type / multiway / side-pot eligibility when relevant;
- street and board (with declared isomorphism policy when used);
- legal action tree / sizing set constraints of the dataset;
- economic objective;
- rake model and tournament/ante context when they affect the solution.

Unknown required fields → structured miss (or explicit declared abstraction), never silent guess by similar names or nearby stack buckets.

### 4.4 Mixed strategy and EV evaluation (product)

- Report frequency and frequency deviation **separately** from EV loss.
- An action that appears in the solver mix with material frequency is not an automatic mistake solely for being off-modal.
- EV loss is allowed **only** when comparable EV values exist for the chosen and best actions under the same node, ranges, objective, and units (ARCHITECTURE §8).
- Frequencies alone never invent EV loss.
- Chip EV and ICM monetary EV are never mixed into one grade metric.
- Grade vocabulary: `optimal` | `mixed-ok` | `inaccurate` | `blunder` | `ungraded` — see ARCHITECTURE §5.5. Do not assign `optimal` without sufficient data.

### 4.5 What current ranges are **not**

`openingRange` / `openingNotations` in `src/math/range.ts` are **heuristic educational open lists**. They may seed early drills but are not Academy GTO baselines.

Bot `decide.ts` policies are **archetype entertainment**, not GTO, and must not be reused as hero coaching strategy.

---

## 5. Functional modules (product view)

Conceptual modules (may map to one or more technical packages — see Architecture):

### 5.1 Strategy Engine

Stores and queries baseline and exploitative strategies; enforces provenance and format/objective compatibility; answers “what does the baseline do here?” or returns a structured miss.

### 5.2 Game Engine

Simulates Cash, MTT, HU hands; produces observations; later: antes, blind clocks, elimination, payouts.

### 5.3 Knowledge Base

Theory articles, concept cards, range explainers, glossary — linked to curriculum nodes and drills. Distinct from solver databases.

### 5.4 Learning Engine

Initial **diagnostic** assessment, skill diagnosis, spaced repetition, mastery gates, interleaving, reassessment. Decides **what to study next**. Does not assume the owner is an absolute beginner without evidence.

### 5.5 Practice

Interactive spots, range drills, decision trainers, timed drills, mixed-frequency awareness drills, table practice with optional coach overlay.

### 5.6 Coach

Teaching system: explains decisions, compares to solver when data exists, identifies misconceptions, generates drills, reviews hands. Not a free-form chatbot that invents frequencies.

### 5.7 Performance Analytics

Decision quality vs available model, EV loss when comparable, leak clusters with opportunity gates, calibration, progress over time. Partitions solver-graded / heuristic-graded / ungraded.

### 5.8 Curriculum

Ordered learning paths with prerequisites, format tracks (cash vs MTT), and mastery exits.

### 5.9 Personal Player Model

Persistent multi-axis skill and tendency model for the single owner (ARCHITECTURE §5.8).

### 5.10 Trainer Interface

Tables, Academy dashboard, drill UI, analytics, settings. Extends current `#table`, `#bots`, calculators, and planned `#trainer` hub.

---

## 6. Learning methodology

The Academy is an educational environment, not a pile of quizzes.

### 6.1 Process loop

```text
Diagnostic assess → Diagnose gaps → Set objectives → Study (knowledge)
  → Practice (active recall, interleaving) → Immediate feedback
  → Spaced review → Mastery check → Reassess → Transfer checks (when data exists)
```

### 6.2 Evidence posture

| Source | Role |
| --- | --- |
| Established learning science (active recall, spacing, interleaving, mastery learning, immediate feedback) | Design defaults |
| Vendor marketing (GTO Wizard, PeakGTO, etc.) | Inspiration only; not proof of efficacy |
| Owner outcomes (retention tests, EV loss trends, imported real-hand review when available) | Primary personal evidence |

### 6.3 Skill layers (must distinguish)

1. **Knowledge** — recall of labeled facts/concepts.
2. **Understanding** — why (frequencies, blockers, geometric sizing, ICM risk premium…).
3. **Recognition** — identify the situation from a raw table state.
4. **Application** — choose correctly in drills without extreme time pressure.
5. **Application under time pressure** — timed drills / decide-first table.
6. **Retention** — performance after delay / SRS strength.
7. **Transfer** — isomorphic spots and (when data exists) real-session hands.

Mastery requires multi-layer evidence beyond a single correct quiz answer. Numeric mastery thresholds and SRS parameters are **configurable** (owner/policy); documentation must not invent universal magic numbers as fixed product law (see Owner Decisions).

### 6.4 Assessment types

- **Initial diagnostic** (format-specific; places the owner on tracks and surfaces gaps — does not default to “absolute beginner”).
- Topic quizzes (knowledge).
- Spot recognition drills.
- Timed decision drills.
- Mixed-frequency awareness drills.
- Table play with decide-first mode (existing Trainer mode).
- Periodic reassessment of previously mastered nodes (retention).
- Optional review of imported external hands (transfer evidence).

---

## 7. Personal Player Model

### 7.1 Purpose

A durable profile of the owner used to choose next study and to personalize coach explanations. **Not** a single rating.

### 7.2 Axes (minimum)

| Axis family | Examples |
| --- | --- |
| Strategic knowledge | Concept mastery scores (pot odds, ICM basics, range construction…) |
| Preflop proficiency | By format × position × line (RFI, vs open, vs 3-bet, BB defend…) |
| Postflop proficiency | By street × texture class × line (c-bet, check-raise, river bluff catch…) |
| Sizing quality | Frequency of non-solution sizes when solution sizes available |
| Frequency deviations | Hero frequencies vs baseline where n sufficient |
| EV loss | Aggregated vs baseline model; **chip EV and ICM monetary EV separate** |
| Confidence calibration | Stated confidence vs correctness |
| Retention | Spaced-repetition strength / half-life proxies |
| Time pressure | Accuracy drop under timer |
| Format transfer | Cash skill vs MTT skill tracked separately |
| Real-play transfer | Two evidence tiers (§10.2): (1) imported hands — structured basis for decision/transfer evaluation; (2) manual session notes/tags — context only, not equivalent to imports. Quantitative transfer metrics require tier 1; otherwise the axis is marked unavailable or contextual-only |

### 7.3 Next-study selection

Priority inputs:

1. High EV-loss / high-frequency leak clusters with adequate sample.
2. Prerequisites failing for current curriculum node.
3. Due spaced-repetition items.
4. Owner-selected focus (manual override always wins).
5. Interleaving quota (avoid only drilling one theme for days).
6. Diagnostic gaps not yet addressed.

Low-sample noise must not create false diagnoses (minimum opportunity counts — Owner Decision for numeric gates).

---

## 8. Coach behavior

### 8.1 Teaching system, not generic chat

Coach capabilities:

- Explain a decision using facts + strategy lookup.
- Compare hero action to baseline mix (when data exists).
- Explain mixed frequencies without implying the hero must randomize in study mode unless asked.
- Identify conceptual misunderstandings from wrong answers.
- Generate targeted drills from leak clusters.
- Review complete hands street-by-street **frame-by-frame under R5**.
- Explain EV loss relative to the **available comparable** model.
- Adjust depth to Beginner / Intermediate / Advanced (existing levels) and later to Player Model knowledge.

### 8.2 Honesty rules

| Data class | Coach may say |
| --- | --- |
| Solver import with provenance | “According to dataset X (params…), frequency is …” |
| Computed `math/*` | Exact formula language already used by calculators |
| Heuristic scoring (current S1–S5) | “Estimated chip EV / heuristic quality — not GTO” |
| Missing strategy node | “No solver baseline for this node” — no invented % |
| Incomparable EV | “EV loss unavailable” — not a fake 0 |
| LLM/generated prose (if ever used) | Explicitly “explanatory text”; never invent frequencies |

Showdown remains informational only for decision grading.

### 8.3 Modes (retain and extend)

Retain Trainer modes:

- Immediate recommendation;
- Decide-first (default);
- Facts-only.

Academy adds:

- Study mode (pause table, open theory + solution);
- Exam mode (no solution until submit);
- Review mode (post-hand / archive);
- Import/Coverage mode (dataset browser).

---

## 9. Practice types

| Type | Goal |
| --- | --- |
| Math drills | Pot odds, outs, EV — parity with calculators |
| Range construction | Select classes/combos for a labeled line (existing `RangeModel`) |
| Spot decision | Choose action (± size) vs baseline |
| Mixed-frequency awareness | State approx. frequency / choose from mix buckets |
| Timed drills | Recognition + application under clock |
| Table practice HU / 6-max / 9-max | Transfer into play |
| Hand review practice | Grade past decisions under R5 |
| MTT bubble / FT scenarios | ICM-aware choices (when engine/datasets exist) |
| Exploit labs | Apply deviations with confidence gates (later) |
| External-hand review | Optional transfer practice when histories imported |

---

## 10. Performance analytics

### 10.1 Required reporting

Must report, at minimum:

- Decision accuracy vs available baseline (by format, street, position, line), **partitioned** by grading lane (solver / heuristic / ungraded).
- EV loss (chip) and, in MTT, ICM monetary EV loss — never summed as one number.
- Recurring mistake classes with opportunity denominators.
- Calibration plots (confidence vs outcome) when confidence is captured.
- Retention curves for curriculum nodes.
- Volume and opportunity denominators (never hide small n).
- Dataset version used for each stored grade; regrade produces a **new** result, does not silently duplicate volume.

Won pots must not rewrite decision grades.

### 10.2 Transfer to real play (honesty)

Distinguish study domains:

| Domain | What the app can measure |
| --- | --- |
| In-app drills | Drill accuracy / retention |
| In-app table practice | Decide-first / table grades |
| Real external play | Only with owner-supplied evidence (tiers below) |

**Evidence tiers for real external play** (not interchangeable):

1. **Imported hand histories** — structured decision-level data. This is the only basis for full evaluation of real-play decisions and for **quantitative** transfer / real-hand review metrics.
2. **Manual session notes and manual session tags** — additional context and self-reported evidence. Allowed and useful for journaling and study planning; **not** equivalent to an imported hand and **not** a basis for unconfirmed quantitative transfer conclusions.

No assumed live integration with poker platforms exists today. Acceptable paths: manual HH import (tier 1), manual session notes/tags (tier 2), or future owner-approved local adapters (OD-12 for import path) — each with privacy consent.

The product **must not** claim measured transfer into real poker-site play from tier-2 evidence alone, nor without any real-play evidence.

---

## 11. Curriculum

### 11.1 Tracks

- Foundations (rules, hand rankings, pot odds, outs) — builds on existing school ideas (R16).
- Cash 6-max (preflop → postflop streets).
- Cash 9-max / FR differences.
- Heads-up.
- MTT (stages, ICM, bubble, FT, PKO when ready).
- Exploitative play (after baseline literacy).

### 11.2 Node structure

Each node: objectives, prerequisites, knowledge items, practice set, multi-layer mastery criteria, reassessment interval, linked strategy datasets / calculator tools.

Progression is mastery-based: completing a lesson once is insufficient.

Start of learning: **diagnostic placement**, then curriculum — not a hard-coded “absolute beginner” assumption without assessment.

---

## 12. Data requirements

| Dataset | Purpose | Provenance required |
| --- | --- | --- |
| Preflop baseline charts / trees | Opens, 3-bets, defends… | Yes (baseline labels) |
| Postflop solution libraries | Node strategies | Yes |
| ICM / tournament models | Monetary EV comparisons | Yes |
| Population priors | Exploit layer | Yes (evidence provenance — not solver-gto) |
| Personal stats | Exploit layer | Yes (local evidence provenance) |
| Knowledge content | Theory | Cite sources; no false GTO |
| Player Model + history | Personalization | Local, schema-versioned |
| Decision log + snapshots | Analytics / assessment | R5-safe |
| Hand archive | Review + replay | May hold future frames; graders must not peek |
| External HH (optional) | Transfer evidence | Owner-imported; privacy-gated |

Heuristic charts may exist for early phases if labeled `educational-chart` / `heuristic`.

---

## 13. External integrations (product requirements)

See Architecture for technical detail. Product rules:

1. Prefer **local** solvers and **manual or licensed** import/export.
2. Do not scrape proprietary web apps.
3. Do not redistribute proprietary strategy databases.
4. Optional cloud solver APIs only with owner’s own credentials and license compliance.
5. Every imported artifact stores license/provenance notes; unresolved license → do not ship as `solver-gto`.
6. Vendor capabilities below are **inspiration / possible local use**, not guaranteed integrations. Legal permission is an **Owner Decision** and must be verified against the owner’s actual license — documentation does not grant rights.

**Owner constraint.** No commercial solver license, subscription, paid API, or paid strategy database will be bought. Solver research (roadmap S1) may consider only free open-source projects, free programs with permitted personal use, open datasets under their own licenses, and free tools that run locally.

The S1 research list is GTOpen, TexasSolver, ART/GTO, Pokeria, Desktop Postflop, and Simple Preflop Holdem. That list is not an approved dependency set. PioSOLVER and GTO+ are not mandatory candidates, because full use requires payment. HRC and ICMIZER-class tools remain examples of families whose license must be verified; they are not S1 candidates unless a zero-cost personal edition exists.

A price of zero does not allow copying a program’s source into this repository. An open-source code license does not license datasets, weights, or precomputed solutions shipped beside that code. Vendor marketing feature lists are **not** acceptance criteria. Public educational charts remain usable only when their own license allows it, and only under `educational-chart` or `heuristic`, never by relabeling them `solver-gto`.

---

## 14. User workflows (learner perspective)

### 14.1 Daily study

Open Academy dashboard → diagnostic or due reviews + recommended node → complete knowledge + interleaved spots (including mix awareness when baselines exist) → brief summary of EV loss / accuracy → optional short table session with decide-first coach.

### 14.2 Table practice

Play HU or multiway → coach uses Strategy Engine when node exists, else honest heuristic/math facts → after hand, optional review → leaks update Player Model **from DecisionSnapshots only**.

### 14.3 Deep work

Import or select a solver dataset (after validation) → browse ranges / trees → drill that subtree → annotate personal notes in Knowledge Base.

### 14.4 Tournament block

Select MTT scenario (stack distribution, payout, stage) → decide under ICM objective → compare chip EV vs monetary EV → review.

### 14.5 Exploit lab (later)

Tag opponent or population → view deviations from baseline → practice exploit spots with confidence display.

### 14.6 Real-hand review (optional)

Import the local JSON action list described in §19 → replay it in the engine → grade each hero decision from that street's frame → feed transfer axes only from those records. A poker-site file is not imported.

---

## 15. Functional requirements (summary)

**FR-1** Support formats in §3 with correct strategic objective labeling when those phases ship.  
**FR-2** Strategy lookup returns provenance and baseline label; never silent heuristic-as-GTO; format/objective mismatch → miss.  
**FR-3** Coach and practice grade decisions only from frame-bound `PlayerObservation` / `DecisionSnapshot` (+ permitted non-secret config whitelist).  
**FR-4** Showdown, future board cards, and future actions cannot alter grades, assessment evidence, or Player Model updates for earlier decisions. Automated leak tests required when those paths ship.  
**FR-5** Baseline and Exploit recommendations are visually and structurally distinct.  
**FR-6** Personal Player Model persists locally with schema versioning; no primary global rating.  
**FR-7** Learning Engine schedules practice using spacing, interleaving, mastery, diagnostic gaps, and leak priority.  
**FR-8** Analytics separate chip EV and ICM monetary EV; partition solver / heuristic / ungraded.  
**FR-9** Existing HU manual table remains usable.  
**FR-10** Calculators remain single math source; Academy does not fork formulas.  
**FR-11** Owner can study without network after datasets are local.  
**FR-12** Missing or incompatible data yields structured miss / `ungraded` / `insufficient-data`, not invented frequencies or EV.  
**FR-13** Mixed-strategy grading distinguishes in-mix vs out-of-mix; EV loss only with comparable EV data.  
**FR-14** Import validation rejects corrupt/incomplete/incompatible datasets before they can advise.  
**FR-15** Personal data stays local unless the owner explicitly permits an outbound path.  
**FR-16** Quantitative transfer-to-real-play metrics exist only when imported (tier-1) external hand evidence exists; manual notes/tags (tier 2) are contextual only (§10.2).

---

## 16. Non-functional requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Local-first; no mandatory account |
| NFR-2 | Single-user performance on owner hardware is enough |
| NFR-3 | Strategy DB may be large; load/query must be lazy and indexed; storage backend choice is an Owner Decision (browser quota limits apply) |
| NFR-4 | Clear module boundaries; no microservices requirement |
| NFR-5 | TypeScript boundaries continue to enforce R5 |
| NFR-6 | All user-facing strategy claims are testable against stored provenance |
| NFR-7 | UI remains Russian for core product copy unless owner decides otherwise |
| NFR-8 | Documentation of datasets is part of the product, not an afterthought |
| NFR-9 | Secrets (API keys) are never committed, never embedded in exports/logs; browser storage is **not** marketed as a secure vault (ARCHITECTURE §10.3) |
| NFR-10 | No SaaS / multi-user / mandatory backend |

---

## 17. Definition of success

### 17.1 Near-term (foundation)

- Provenance system live; heuristic advice clearly labeled.
- Preflop baselines for at least one **explicitly scoped** cash format/stack/line set imported or owner-authored with labels (not marketed as “complete NLHE”).
- Coach never claims GTO without dataset.
- R5 leak tests on grade/assessment paths.

### 17.2 Mid-term

- Spaced curriculum with Player Model driving next steps after diagnostic.
- Hand archive + analytics with versioned grades and partitioned EV loss.
- Postflop solutions for a **documented bounded** library of spots.

### 17.3 Long-term

- Owner can prepare for 6-max/9-max cash and MTT with ICM-aware study.
- Measurable reduction in repeated leak classes and improved retention scores.
- Exploit layer used deliberately, not confused with GTO.
- Optional real-hand transfer analytics when imports exist.

### 17.4 Non-goals

- Multi-user SaaS, subscriptions, social features.
- Claiming global GTO coverage of all NLHE.
- Replacing licensed solvers with a free reimplementation of their engines.
- Using bot archetype logic as professional baseline.
- Claiming measured real-site transfer without imported evidence.

---

## 18. Classification of existing modules (product decision)

| Module | Classification | Reasoning |
| --- | --- | --- |
| Domain (`card`, `hand`, `deck`, `random`) | **Keep** | Solid foundation |
| Engine `Hand` / pots | **Extend** | Need antes, MTT modes later; cash core is sound |
| Observation / R5 | **Keep** (sacred) | Non-negotiable safety boundary |
| Math + workers | **Keep / Extend** | Add ICM helpers later as new math, not forks of pot odds |
| `RangeModel` 1326 | **Keep / Extend** | Infrastructure for charts; templates not GTO |
| `openingRange` templates | **Keep as heuristic**; **do not promote** | Seed drills only |
| AI bots / `decide` | **Keep** for practice opponents; **Deprecate as coaching source** | Wrong purpose |
| Coach facts/scoring/templates/advise | **Extend / Refactor** | Split “math heuristic scoring” from “strategy baseline scoring” |
| TrainerPort / TrainerPanel | **Extend** | Academy table UX surface |
| Calculators UI | **Keep** | Tooling + drill backends |
| TRAINER T2–T4 (planned) | **Keep plan**; implement as Academy Phase alignment | Review/drills/progress are prerequisites for learning loop |
| Claiming current advice is GTO | **Deprecate forever** | Explicitly forbidden |

---

## 19. Owner Decisions

The questions below stay unanswered until an owner decision is recorded. A recorded decision can still name an open data dependency or an unimplemented mechanism. Unset numbers are not invented.

| ID | Decision |
| --- | --- |
| **OD-1** | Which zero-cost local solvers or open datasets will be used as primary baseline sources, and which export formats to validate first? Paid licenses, subscriptions, paid APIs, and paid databases are out of scope |
| **OD-2** | Accept educational-chart preflop for training before any solver import? |
| **OD-3** | Large strategy storage preference: IndexedDB only vs OpFS vs user-selected directory (knowing browser quotas are limited)? |
| **OD-4** | Numeric grading policy: EV numerical tolerance, indifference band, mix frequency floor, and `solver-gto` exploitability thresholds? |
| **OD-5** | Minimum opportunity-count gates for leak auto-creation and exploit auto-recommend? |
| **OD-6** | Priority after first vertical slice: HU cash vs 9-max cash vs postflop library vs MTT? |
| **OD-7** | Desire Desktop Bridge / Electron-Tauri packaging, or remain browser SPA? |
| **OD-8** | Desire optional LLM explanatory layer? (design default **off**) |
| **OD-9** | Regrade UX: pin historical datasetVersion vs opt-in regrade defaults? |
| **OD-10** | Allow nearest-size FallbackPolicy, or exact size match only (design default **off**)? |
| **OD-11** | Mastery threshold / SRS parameter policy (owner-tuned vs suggested defaults to be reviewed)? |
| **OD-12** | Whether to invest in external hand-history import for transfer analytics? |

The published library is stored by the localhost read-only helper. That is the OD-3 decision for this library. IndexedDB, OpFS, and a user-selected directory are not the store. Package metadata is hashed at open. A symlink is not followed. A stopped process does not change a saved grade, and starting the process again reads the same package.

OD-1 is decided: the approved local solver for this stage is GTOpen 1.48.5, and the approved export is the JSON format already used by the pilot pipeline. The other research-list tools are not on the shortlist. A new integration or a new import format needs a separate owner decision. S5 may reuse this pipeline. It does not add a solver.

OD-2 is decided: the educational 6-max chart stays in force. Further educational charts are not created. A later chart needs a concrete teaching need and checked source data. Growing the solver library is not that need.

OD-4 is decided and still has an open data dependency. The numbers, in one place at `OD4_OWNER_THRESHOLDS`, are `ε_num` 0.01 bb, indifference 0.05 bb, a 5% visibility floor, a blunder line of 0.25 bb, and an exploitability bar of 0.1 bb/100. Indifference means a loss of at most 0.05 bb is practically equal for a teaching grade. A loss above that and below 0.25 bb may be inaccurate. A loss of 0.25 bb or more may be a blunder. The 0.01 bb tolerance guards rounding and does not replace indifference. The 5% floor does not delete a rare solver action and does not by itself set the grade. A source is not confirmed solver-accurate when exploitability is missing or above 0.1 bb/100. Numeric EV loss is stored only when the node has a finite EV for every compared action in one unit. Missing EV is not zero. The sealed package and the heads-up preflop shelf are frequencies without EV, so the active policy stays `od4-unresolved` and they do not gain an `optimal`, `inaccurate`, or `blunder` grade. MB-02 stays membership: frequency greater than zero at the exact chip size. Classification waits for a later package that actually contains EV. This decision does not start that export.

OD-5 is decided and the cluster mechanism is not built. The minimum is 50 suitable observations. Below that count the Academy must not confirm a leak or assign a study item from it. The number is a policy, not a proof of statistical significance. Decision frames already exclude a later street. `detectLeaks` does not count observations and still returns no clusters. The counter, when it is built, belongs to a later analytics pass. It is not part of S5.

OD-6 is decided: postflop library expansion, then 9-max cash, then MTT. MTT stays in the architecture and the roadmap and is not started in the current stage.

OD-7 is decided: the browser interface and the localhost helper stay. No desktop shell and no second UI client.

OD-8 is decided: no language model. Explanations stay on stored nodes, checked data, and the existing templates. No model dependency, API, key, setting, or hidden fallback is added.

OD-9 pins the stored decision, its snapshot, and earlier archive frames. A backup merge uses the same pin: an identical body is skipped, and a different body is refused before any write. OD-10 is exact chip equality; a nearby size stays unmapped. OD-11 is decided: the current mastery and repetition policy stays. No new mastery numbers and no new repetition intervals are introduced.

OD-12 is unchanged. It is a local JSON action list for `hu-cash` and `6max-cash`: id, blinds, stacks, button, hero seat, two hole cards per seat, a board of 0, 3, 4, or 5 cards, and an ordered action list with street, seat, type, and integer `toChips` for a bet or raise. The list is replayed by the game engine. Hero decisions are graded from the frame of that action. An unfinished list, an illegal action, a repeated card, or another format stores nothing. A poker-site hand-history file is not a supported format.

The owner accepted C4 in the narrow scope: one studied line through all four streets on `iter640`, historical records kept, no substitution of a missing strategy, and `mixed-ok` as membership rather than optimality. C3 is technically complete for that prototype. The sealed package keeps `studyAuthorization.allowed` false. The learning cycle applies the educational grant to a copied provenance. The quality label stays `solver-approximation`.

The pilot host reports decision nodes, present hands, and absent hand slots as three counts. On this package `manifest.nodeCount` repeats the present-hand count. A heads-up postflop request for version `iter640` uses that host. It does not fall through to another dataset or to a heuristic baseline. A saved decision keeps its stored grade when the package is stopped, replaced, or absent. On the study hand, the learning cycle grades the flop root, the turn node `flop/HU_BB:check/HU_BTN:check/turn:3c`, and the river node `flop/HU_BB:check/HU_BTN:check/turn:3c/HU_BB:check/HU_BTN:check/river:4c` from this same package. A path that is not in the package stays ungraded. This acceptance does not start S5 and does not label the package `solver-gto`.

---

## 20. Document control

- Changes to Academy scope require owner review of this SPEC and mirrored updates to ARCHITECTURE and ROADMAP.
- Existing `TRAINER_SPEC.md` remains the binding MVP Trainer contract until an approved migration note says otherwise.
- Implementation must not start from this draft until the owner approves.
- This corrective revision preserves the original draft’s mission and module set while repairing R5, situation identity, grading, provenance, storage honesty, learning contracts, analytics, transfer claims, and phase logic.
- Solver research stays inside zero-cost local tools. OD-1 names GTOpen 1.48.5 and the pilot JSON export. A free program is not permission to copy its source, and a code license is not a license for datasets shipped with it.
