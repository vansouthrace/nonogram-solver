# Nonogram Solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/vansouthrace/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/vansouthrace/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

Entry for the [nonogram-solver-01-run-20261202](https://make.fun/bounty/nonogram-solver-01-run-20261202) bounty on make.fun.

## What it does

`main.ts` (Node 22+, standard library only) reads `/input/<id>/puzzle.txt` and
writes `/output/<id>/solution.txt`: one line a row, `#` filled and `.` empty.
Any grid satisfying every row and column clue earns the points; a puzzle may
have more than one solution.

## Method

- **Exact line solving.** Each line is solved by a forward/backward dynamic
  program over its block placements: a cell is set only when every placement
  consistent with the known cells agrees on it, and a line with no placement
  is a contradiction. Solved to a fixed point with dirty-line propagation.
- **Probing (small and medium puzzles).** Every unknown cell is tried both
  ways; a value that contradicts is ruled out, and the cells both trials
  agree on are set. This settles cells line solving alone never reaches.
- **Depth-first search (big puzzles).** Branches on the unknown cell of the
  shortest unknown line, re-solving only that cell's row and column at each
  node, with randomised restarts when a node budget is spent.
- **One wall-clock budget** (50 s) covers all 10 instances, shared fairly;
  a puzzle that runs out of time still hands in a format-valid grid.

## Why two search strategies

Probing is the stronger propagator but costs a full pass over every unknown
cell per node, so it pays only while a puzzle is small enough for a probe
pass to be cheap (up to 2500 cells here). Past that size the cheap-node DFS
explores far more of the tree in the same time, so the big puzzles get that
one instead. The switch is by puzzle size, measured before solving.

Against the kit's 10 practice instances: 6 of 10 solved exactly
(i001–i006, up to 49×40). The four 60–70-a-side puzzles are random grids at
~0.5 density, where line solving alone determines almost nothing (only 2 of
4026 cells on i007); even the kit's own reference search burns a million
line solves on i007 without finding a solution, so those four are handed in
as format-valid partial grids.

## Local run

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
