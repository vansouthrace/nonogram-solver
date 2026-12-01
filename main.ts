// Nonogram solver (make.fun, program/v1).
// Reads /input/<id>/puzzle.txt and writes /output/<id>/solution.txt:
// one line a row, '#' filled and '.' empty. Any grid satisfying every row
// and column clue earns the points; a puzzle may have more than one solution.
// Node 22+, standard library only. Outside the grader, MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR stand in for /input and /output.
//
// Method: exact line solving (dynamic programming over block placements),
// then depth-first search. Small and medium puzzles are searched with
// probing at every node (each unknown cell tried both ways, keeping what
// both trials agree on); big puzzles use cheap nodes that re-solve only the
// branched cell's row and column, with randomised restarts when a node budget
// is spent. One wall-clock budget covers all instances, so a puzzle that runs
// out of time still hands in a format-valid grid.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// The scored run allows 60 seconds of wall clock for every instance together.
const TOTAL_BUDGET_MS = 50_000;

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0]!.split(' ').map(Number);
  const clue = (l: string): number[] =>
    l.trim() === '0' ? [] : l.trim().split(' ').map(Number);
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

// The clues of one solved line of cells.
function lineClue(cells: Int8Array | number[]): number[] {
  const out: number[] = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function sameClue(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function verify(puzzle: Puzzle, grid: Int8Array): boolean {
  const { width: W, height: H } = puzzle;
  for (let y = 0; y < H; y++) {
    if (!sameClue(lineClue(grid.subarray(y * W, (y + 1) * W)), puzzle.rows[y]!)) return false;
  }
  for (let x = 0; x < W; x++) {
    const col: number[] = [];
    for (let y = 0; y < H; y++) col.push(grid[y * W + x]!);
    if (!sameClue(lineClue(col), puzzle.cols[x]!)) return false;
  }
  return true;
}

// ---------- exact line solving ----------
// One line solved exactly: every placement of the blocks consistent with the
// known cells is weighed (forward/backward DP), and `out` gets the cells
// every placement agrees on. Returns false when no placement fits.
function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  // Prefix counts of EMPTY / FILLED cells, so "no empty in [a,b)" is O(1).
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b]! - emptyBefore[a]! === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b]! - filledBefore[a]! === 0;

  // fwd[j][i]: blocks 0..j-1 fit in [0, i). bwd[j][i]: blocks j..k-1 fit in [i, L).
  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        ok = j === 1 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        ok = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  // A cell can be empty when some split of the blocks leaves it out; it can
  // be filled when some block placement covers it.
  const canEmpty = new Uint8Array(L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  const fillMark = new Int32Array(L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]!++;
      fillMark[e]!--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c]!;
    const canFill = run > 0;
    const empty = canEmpty[c] === 1;
    if (!canFill && !empty) return false;
    out[c] = canFill && empty ? UNKNOWN : canFill ? FILLED : EMPTY;
  }
  return true;
}

// Line solving to a fixed point on `grid` (changed in place), from the dirty
// lines given (all of them by default). Answers 'solved', 'stuck' or
// 'contradiction'; stops at `deadline` with 'stuck'.
function lineSolve(
  puzzle: Puzzle,
  grid: Int8Array,
  deadline: number,
  dirtyRows: Uint8Array | null = null,
  dirtyCols: Uint8Array | null = null,
): { status: 'solved' | 'stuck' | 'contradiction' } {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x]!;
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (Date.now() > deadline) return { status: 'stuck' };
      if (!solveLine(rowBuf, rows[y]!, rowOut)) return { status: 'contradiction' };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x]!;
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x]!;
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (Date.now() > deadline) return { status: 'stuck' };
      if (!solveLine(colBuf, cols[x]!, colOut)) return { status: 'contradiction' };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y]!;
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck' };
  return { status: verify(puzzle, grid) ? 'solved' : 'contradiction' };
}

// ---------- probing ----------
// Line solving with one cell set, on a copy: the copy and its status.
function trial(
  puzzle: Puzzle,
  grid: Int8Array,
  cell: number,
  value: number,
  deadline: number,
): { grid: Int8Array; status: 'solved' | 'stuck' | 'contradiction' } {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = puzzle;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[Math.floor(cell / W)] = 1;
  dc[cell % W] = 1;
  const r = lineSolve(puzzle, g, deadline, dr, dc);
  return { grid: g, status: r.status };
}

// Probing on `grid` (changed in place): line solving, then each unknown cell
// tried filled and empty; a value that contradicts is ruled out, and the
// cells both trials agree on are set. Repeats until a full pass moves nothing.
// Expensive, but on small and medium puzzles it settles cells line solving
// alone never reaches, which is why it is the strategy there.
function probe(
  puzzle: Puzzle,
  grid: Int8Array,
  deadline: number,
): { status: 'solved' | 'stuck' | 'contradiction' } {
  let r = lineSolve(puzzle, grid, deadline);
  if (r.status !== 'stuck') return r;
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (Date.now() > deadline) return { status: 'stuck' };
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(puzzle, grid, cell, FILLED, deadline);
      if (a.status === 'solved') {
        grid.set(a.grid);
        return { status: 'solved' };
      }
      const b = trial(puzzle, grid, cell, EMPTY, deadline);
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return { status: 'solved' };
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') {
        return { status: 'contradiction' };
      }
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i]!;
            changed = true;
          }
        }
        if (changed) {
          r = lineSolve(puzzle, grid, deadline);
          if (r.status !== 'stuck') return r;
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck' };
}

// Depth-first search with probing at every node (for small/medium puzzles).
function searchProbe(puzzle: Puzzle, deadline: number): Int8Array | null {
  let out: Int8Array | null = null;
  const visit = (grid: Int8Array): boolean => {
    if (out !== null || Date.now() > deadline) return true;
    const settled = probe(puzzle, grid, deadline);
    if (Date.now() > deadline) return true;
    if (settled.status === 'contradiction') return false;
    if (settled.status === 'solved') {
      out = grid;
      return true;
    }
    const cell = branchCell(puzzle, grid, () => 0);
    if (cell < 0) return false;
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      if (visit(g)) return true;
      if (out !== null || Date.now() > deadline) return true;
    }
    return false;
  };
  visit(new Int8Array(puzzle.width * puzzle.height));
  return out;
}

// ---------- search ----------
// The unknown cell to branch on: the first unknown cell of the line with the
// fewest unknown cells (rows first, then columns). `rng` picks randomly among
// the tied lines, so restarts explore different corners of the tree.
function branchCell(puzzle: Puzzle, grid: Int8Array, rng: () => number): number {
  const { width: W, height: H } = puzzle;
  let bestCount = Infinity;
  const cands: number[] = [];
  const consider = (n: number, first: number): void => {
    if (n === 0) return;
    if (n < bestCount) {
      bestCount = n;
      cands.length = 0;
      cands.push(first);
    } else if (n === bestCount) {
      cands.push(first);
    }
  };
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    consider(n, first);
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    consider(n, first);
  }
  if (cands.length === 0) return -1;
  return cands[Math.floor(rng() * cands.length)]!;
}

// A small seeded RNG (mulberry32) for restart randomisation.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Depth-first search for one solution. The key to speed on these loose,
// under-constrained puzzles is cheap nodes: after branching on one cell only
// that cell's row and column are re-solved (lineSolve's dirty propagation
// cascades from there), instead of re-solving the whole grid at every node.
// A node budget triggers a restart with fresh randomisation, so a bad early
// guess does not burn the whole budget.
function search(puzzle: Puzzle, deadline: number): Int8Array | null {
  const { width: W, height: H } = puzzle;
  let out: Int8Array | null = null;
  let restart = 0;
  const NODE_LIMIT = 80000;
  while (out === null && Date.now() < deadline) {
    restart++;
    const rng = mulberry32((Date.now() & 0xffff) * 7919 + restart * 104729);
    let nodes = 0;
    let exhausted = false;
    const visit = (grid: Int8Array, dirtyRow: number, dirtyCol: number): boolean => {
      if (out !== null || Date.now() > deadline) return true;
      if (++nodes > NODE_LIMIT) {
        exhausted = true;
        return true;
      }
      const dr = new Uint8Array(H);
      const dc = new Uint8Array(W);
      if (dirtyRow < 0) {
        dr.fill(1);
        dc.fill(1);
      } else {
        dr[dirtyRow] = 1;
        dc[dirtyCol] = 1;
      }
      const settled = lineSolve(puzzle, grid, deadline, dr, dc);
      if (Date.now() > deadline) return true;
      if (settled.status === 'contradiction') return false;
      if (settled.status === 'solved') {
        out = grid;
        return true;
      }
      const cell = branchCell(puzzle, grid, rng);
      if (cell < 0) return false;
      // Random value order on restarts, so the same guess is not retried.
      const values = rng() < 0.5 ? [FILLED, EMPTY] : [EMPTY, FILLED];
      for (const v of values) {
        const g = grid.slice();
        g[cell] = v;
        if (visit(g, Math.floor(cell / W), cell % W)) return true;
        if (out !== null || Date.now() > deadline || exhausted) return true;
      }
      return false;
    };
    visit(new Int8Array(W * H), -1, -1);
    if (exhausted && Date.now() < deadline) continue;
    break;
  }
  return out;
}

// ---------- driver ----------
const start = Date.now();
const globalDeadline = start + TOTAL_BUDGET_MS;
const ids = readdirSync(INPUT).sort();
for (let n = 0; n < ids.length; n++) {
  const id = ids[n]!;
  const puzzle = parsePuzzle(readFileSync(join(INPUT, id, 'puzzle.txt'), 'utf8'));
  // Share the remaining budget fairly across the puzzles still to come.
  const remaining = ids.length - n;
  const deadline = Math.min(
    globalDeadline,
    Date.now() + Math.max(1000, Math.floor((globalDeadline - Date.now()) / remaining)),
  );
  // Strategy by size: probing settles the small and medium puzzles, where a
  // probe pass is affordable; the big puzzles get the cheap-node DFS instead.
  const useProbe = puzzle.width * puzzle.height <= 2500;
  let solved = useProbe ? searchProbe(puzzle, deadline) : search(puzzle, deadline);
  if (solved === null) {
    // Out of time: hand in the line-solved partial grid with the cells still
    // unknown left empty, so the answer is at least in the stated format.
    const partial = new Int8Array(puzzle.width * puzzle.height);
    lineSolve(puzzle, partial, Date.now() + 2000);
    for (let i = 0; i < partial.length; i++) if (partial[i] === UNKNOWN) partial[i] = EMPTY;
    solved = partial;
    console.log(`${id}: unsolved in budget, handing in partial grid`);
  } else {
    console.log(`${id}: solved ${puzzle.width}x${puzzle.height}`);
  }
  const lines: string[] = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += solved[y * puzzle.width + x] === FILLED ? '#' : '.';
    lines.push(row);
  }
  mkdirSync(join(OUTPUT, id), { recursive: true });
  writeFileSync(join(OUTPUT, id, 'solution.txt'), lines.join('\n') + '\n');
}
console.log(`done in ${((Date.now() - start) / 1000).toFixed(1)}s`);
