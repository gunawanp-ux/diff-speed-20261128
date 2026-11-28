# Diff two texts faster

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/gunawanp-ux/diff-speed-20261128/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/gunawanp-ux/diff-speed-20261128/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A fast drop-in for makefun-diff 1.0.0: `solve.js` answers every case with
exactly the patch makefun-diff returns, in less CPU time.

## How it works

`main.ts` reads every case from `/input/cases.json`, answers each one alone
with `run()` from `solve.js`, and writes `/output/answers.json`.

`solve.js` runs Myers's greedy search exactly the way makefun-diff defines
it — common prefix kept, then common suffix of what is left; between them the
search keeps, on each diagonal, the path reaching furthest into the old text,
takes the deletion when a deletion and an insertion reach the same point,
never steps past either text's end, prunes no edge diagonal, and follows every
run of equal lines as far as it goes; the first path to reach both ends is the
script — and then renders the patch from that script.

The speed comes from doing that search without the reference's per-step
object allocations: lines are interned to small integer ids once, so every
comparison in the search is one integer compare; the search keeps a single
`Int32Array` of furthest-x per depth instead of a linked list of path objects,
with `-1` sentinels at each row's ends so the two (d-1)-points a step reads
are always in bounds; and the edit script is rebuilt by walking those rows
back down.

## Measured speed

On the competition's practice set (4 cases, 20,000–40,000 lines each),
steady state on one machine, this entry answers a case in about 89 ms
against the house baseline's about 309 ms — roughly 3.5x faster — with
identical output on every case.
