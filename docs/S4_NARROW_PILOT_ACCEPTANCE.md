# Narrow pilot — owner decision sheet

The owner accepted C4 in the narrow scope recorded below. C3 is technically complete for that same prototype. This sheet does not start S5, does not label the package `solver-gto`, and does not set OD-4 thresholds. OD-5's opportunity count stays unset.

Baseline of the code under review: `82367f6` plus the archive-text correction in the same working tree. The sealed package file is outside Git and is unchanged.

## Prototype

| Piece | Identity |
| --- | --- |
| HU preflop shelf | `hu-cash-preflop-shelf1`, version `iter12800` |
| Preflop nodes | `unopened` (BTN), `facing-open` (BB), `facing-3bet` (BTN), `facing-4bet-plus` (BB) |
| Confirmed prices | open 2.5bb, 3-bet 10bb, 4-bet 40bb. Exact chip equality with the table big blind. No rounding onto 2.5bb |
| Postflop | HU SRP, 100bb, one tree |
| Board | Ah Kd 2c |
| Package | `hu-cash-srp-ahkd2c-b50`, version `iter640` |
| Tree size | Sealed `integrity.json`: 335460 decision nodes, 317817398 present hands, 76683562 absent hand slots. `manifest.nodeCount` repeats the present-hand count. Host health reports the same three counts under `decisionNodes`, `presentHands`, and `absentHandSlots` |
| Later streets | The same tree lists `flop`, `turn`, and `river`. One visited line is graded in the learning cycle: flop path `flop` (hero check, hand `2h2d`); turn path `flop/HU_BB:check/HU_BTN:check/turn:3c`; river path `flop/HU_BB:check/HU_BTN:check/turn:3c/HU_BB:check/HU_BTN:check/river:4c`. A bet of 8 chips after the flop check misses. These are not new flops and not separate trees |

The sealed `provenance.json` keeps `qualityLabel` `solver-approximation` and `studyAuthorization.allowed` false. The learning cycle copies provenance and sets the educational grant on the copy only.

## Verified educational scope

The learning cycle has been shown for HU preflop, for the flop root of this tree, and for one continuation through turn `3c` and river `4c` on the check line above. Other lines in the same tree are looked up only when the action path matches a stored node. A path that is not stored stays a miss. That does not add a flop or a second tree.

## Limits that stay in force

- One postflop flop and one tree.
- Label is `solver-approximation`. Convergence is not claimed. The owner exploitability bar is 0.1 bb/100. This package is not confirmed against it.
- Nodes have frequencies and no EV.
- A grade is membership only: `mixed-ok` when the action is in the published row, otherwise `ungraded`.
- No numeric EV loss.
- Nothing in this prototype is `solver-gto`.
- The sealed provenance file is not edited.
- OD-3 is the localhost helper. OD-9 pins history, including a backup merge. OD-10 is exact chip equality. MB-02 is membership.
- OD-4 numbers are decided in `OD4_OWNER_THRESHOLDS`. The package has no EV, so grades stay membership-only.
- OD-5's owner minimum is 50. Cluster counting is not implemented. OD-12 is the local JSON action list, not a site history.
- S5 is outside this acceptance. The wide manifest is not part of this acceptance.

## C3 — technical soundness of the narrow path

The owner decides. The columns below are evidence, not a status.

### Source matches the spot

Checked: a 2.5bb open, a 10bb 3-bet after that open, and a 40bb 4-bet after those two resolve to the shelf nodes. The study flop root `2h2d` resolves to `iter640`. The same hand, after both players check the flop and both check the turn, resolves turn `3c` and river `4c` to the paths named above. Each street keeps its own snapshot. The flop snapshot still has three board cards after the river decision.

Enough to decide this line. Not enough to treat every turn or river node in the tree as shown.

### A different spot misses

Checked: another open size, a limp, a 3-bet or 4-bet at the wrong price, another board, a short stack, and a stopped library process. The fold against an 8-chip open stays `ungraded` with an empty baseline.

Not checked here: every off-tree postflop size in the browser.

Enough to decide the miss rule for the cases the audits named.

### Versions are stored

Checked: a shelf hit stores `hu-cash-preflop-shelf1` / `iter12800`. A flop hit stores `hu-cash-srp-ahkd2c-b50` / `iter640`. A miss still names the dataset that was asked and does not attach a mix.

Enough to decide.

### History is not recomputed

Checked: a saved `solver-approximation` grade reopens with its stored frequencies. The first line says the live lookup does not replace that grade. A later street does not rewrite the flop record. A pure HU miss reopen does not rewrite the stored `ungraded` grade.

Enough to decide.

### HU and 6-max stay apart

Checked: a successful HU grade does not write `cash6-preflop-*`, does not change 6-max mastery, and does not move SRS. A 6-max chart grade still updates its own axis. The 6-max fingerprint does not use the HU action-history key.

Enough to decide.

### No invented EV and no heuristic substitute

Checked: `evLossAvailable` stays false. The heads-up table hides the trainer recommendation on a miss and on a hit. Facts-only remains a separate mode. Reopening a pure HU miss with no `qualityLabel` now starts with «Подтверждённой стратегии для этого спота нет» and does not call the saved grade heuristic.

Checked again in Chromium after the sentence change: the pure HU miss opens with that first line, and the saved `solver-approximation` record still opens with «Сохранённая оценка солверного приближения. Живой поиск её не заменяет и не подменяет эвристикой.» Neither stored record changed.

Enough to decide the grading rule for HU preflop and the flop.

## C4 — fitness of the narrow prototype for study

The owner accepted study use of this prototype in the narrow scope below. The limits in that acceptance stay in force.

### The student can play the study hand

Checked in Chromium on `http://127.0.0.1:4192`: the Academy button deals Ah Kd 2c, hero `2h2d`, pot 5bb. The same hand continued to turn 3c and river 4c. Hero checked each street. The bot checked after each of those checks. The hand reached showdown.

### The covered flop returns the library strategy

Checked: the scripted flop check is `mixed-ok`, dataset `hu-cash-srp-ahkd2c-b50`, version `iter640`, saved frequencies for `2h2d` at the root. The turn check and the river check on the named paths are also `mixed-ok` for `2h2d`, with their own frequencies and no EV. `mixed-ok` means the action is in the published row. It is not a claim that the action is optimal.

Enough to decide this line. Not enough to claim every later-street node has been studied.

### The grade is honest

Checked: an action in the row is `mixed-ok`. An action outside the row, or a spot outside the tree, is `ungraded`. Frequencies may be shown beside `mixed-ok`. They are not a numeric score and they are not EV loss.

Enough to decide under the current membership rule. OD-4 remains the block on `optimal`, `inaccurate`, `blunder`, and numeric EV loss.

### The archive keeps the result

Checked: the saved flop record survives the turn and river decisions and a reopen. Its review does not mention the later streets. After the library process was stopped, the three stored records were byte-for-byte the same, and the river review still showed `mixed-ok` and the stored frequencies. The panel said the local process was unavailable and that the strategy was not substituted.

Enough to decide for this line.

### Limits of accuracy and coverage are visible

Checked: the library panel says one flop in the same tree as turn and river, and that it is not a published standard. The table note for each graded street says the action is in the published row, that this is not optimality and not an exact standard, that convergence is not claimed, and that EV is absent. A fold against an open to 4 chips says no suitable strategy exists and that the action is not called an error. The sealed file stays unauthorized.

Enough to decide the visible limits of this line. Not enough to treat the rest of the tree as studied.

## What this acceptance does not include

- The wide S3 manifest, another flop, or S5.
- S4 beyond this prototype.
- OD-4 numeric thresholds, or an EV export of the sealed tree.
- OD-5's opportunity count.
- A poker-site hand-history format.
- Changing the sealed provenance or the shelf frequencies.
