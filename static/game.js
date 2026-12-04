/**
 * Cubiku Base Game v88 — 3D Sudoku frontend (Logic-graded difficulty + Base64URL Sharing + Tap-to-Hide Timer + Variant Select + Muscle-Memory Shortcuts)
 */

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function encodeCubikuBoard(grid) {
  let digits = '';
  for (let z = 0; z < 3; z++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        digits += String(grid[z][r][c] || 0);
      }
    }
  }
  let n = BigInt(digits);
  let out = '';
  for (let i = 0; i < 15; i++) {
    out = B64URL[Number(n & 63n)] + out;
    n >>= 6n;
  }
  return out;
}

function decodeCubikuBoard(code) {
  if (!code || !/^[A-Za-z0-9_-]{15}$/.test(code)) return null;
  let n = 0n;
  for (const ch of code) {
    const idx = B64URL.indexOf(ch);
    if (idx < 0) return null;
    n = (n << 6n) | BigInt(idx);
  }
  const digits = n.toString().padStart(27, '0');
  if (digits.length !== 27 || !/^\d{27}$/.test(digits)) return null;
  return digits;
}

function shuffleArray(array) {
  for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function isValid(grid, x, y, z, num, n = 3) {
  for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
          if (grid[z][i][j] === num) return false;
          if (grid[i][y][j] === num) return false;
          if (grid[i][j][x] === num) return false;
      }
  }
  return true;
}

// =====================================================================
// CUBIKU 3D HUMAN-LOGIC GRADER (Standard variant)
// Cells are flat indices i = 9z + 3y + x. Planes 0-2: z, 3-5: y, 6-8: x.
// =====================================================================

const CUBE = (() => {
  const coords = [];
  for (let i = 0; i < 27; i++) coords.push([Math.floor(i / 9), Math.floor(i / 3) % 3, i % 3]);
  const idx = (z, y, x) => 9 * z + 3 * y + x;

  const planes = [];               // planes[p] = 9 cell indices
  for (let a = 0; a < 3; a++) {
    for (let k = 0; k < 3; k++) {
      const cells = [];
      for (let i = 0; i < 27; i++) if (coords[i][a] === k) cells.push(i);
      planes.push(cells);
    }
  }
  const planeOf = (axis, k) => 3 * axis + k;

  const isPeer = Array.from({ length: 27 }, () => new Uint8Array(27));
  const peers = [];
  for (let i = 0; i < 27; i++) {
    const list = [];
    for (let j = 0; j < 27; j++) {
      if (i === j) continue;
      const [a, b, c] = coords[i], [d, e, f] = coords[j];
      if (a === d || b === e || c === f) { list.push(j); isPeer[i][j] = 1; }
    }
    peers.push(list);
  }

  // 36 transversals: one cell per z-slice, all y distinct, all x distinct.
  const perms = [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
  const transversals = [];
  for (const sy of perms) for (const sx of perms) {
    transversals.push([idx(0, sy[0], sx[0]), idx(1, sy[1], sx[1]), idx(2, sy[2], sx[2])]);
  }

  return { coords, idx, planes, planeOf, peers, isPeer, transversals };
})();

const STD_TIER_NAMES = ['Given', 'Easy', 'Medium', 'Hard', 'Fiendish'];

function bitCount9(m) { let c = 0; m &= 0x1ff; while (m) { m &= m - 1; c++; } return c; }
function lowDigit(m) { return 31 - Math.clz32(m & -m) + 1; }

/**
 * Human-style 3D logic solver for Standard Cubiku.
 * @param {number[][][]|number[]|string} puzzle 3D grid, flat 27 array, or 27-digit string (0 = empty)
 * @param {number} maxAllowedTier highest technique tier the solver may use (1..4)
 * @returns {{solved:boolean, valid:boolean, maxTier:number, score:number, counts:Object, grid:Int8Array}}
 *
 * Tier 1 Easy     : naked singles, hidden singles inside a visible z-slice
 * Tier 2 Medium   : hidden singles in depth (y / x) planes, plane–line intersections
 * Tier 3 Hard     : naked/hidden pairs & triples in any plane, 3D XY-Wing
 * Tier 4 Fiendish : XYZ-Wing, digit pattern overlay (36 transversal templates)
 * (A 2-plane "3D X-Wing" is deliberately absent: with only three parallel planes it is
 *  exactly a plane–line intersection on the complementary plane, i.e. already Tier 2.)
 * Every rule is sound: it never removes the true digit of a uniquely solvable puzzle,
 * so `solved === true` also proves uniqueness.
 */
function solveStandardLogically(puzzle, maxAllowedTier = 4) {
  const grid = new Int8Array(27);
  const cands = new Uint16Array(27).fill(0x1ff);
  const counts = {};
  let maxTier = 0, score = 0, broken = false;

  const flat = typeof puzzle === 'string'
    ? Array.from(puzzle, ch => Number(ch) || 0)
    : (Array.isArray(puzzle[0]) ? puzzle.flat(2) : Array.from(puzzle));

  function place(i, d) {
    if (grid[i] !== 0) { if (grid[i] !== d) broken = true; return; }
    const bit = 1 << (d - 1);
    if (!(cands[i] & bit)) { broken = true; return; }
    grid[i] = d; cands[i] = 0;
    for (const p of CUBE.peers[i]) cands[p] &= ~bit;
  }
  function eliminate(i, bits) {
    if (grid[i] !== 0 || !(cands[i] & bits)) return false;
    cands[i] &= ~bits;
    if (cands[i] === 0) broken = true;
    return true;
  }
  function credit(name, tier, weight) {
    counts[name] = (counts[name] || 0) + 1;
    score += weight;
    if (tier > maxTier) maxTier = tier;
    return true;
  }

  for (let i = 0; i < 27; i++) if (flat[i] > 0) place(i, flat[i]);
  if (broken) return { solved: false, valid: false, maxTier: 0, score: 0, counts, grid };

  // ---------- techniques (each returns true on progress) ----------
  function nakedSingle() {
    let hit = false;
    for (let i = 0; i < 27; i++) {
      if (grid[i] === 0) {
        if (cands[i] === 0) { broken = true; return false; }
        if ((cands[i] & (cands[i] - 1)) === 0) { place(i, lowDigit(cands[i])); hit = credit('nakedSingle', 1, 1); }
      }
    }
    return hit;
  }

  function hiddenSingle(planeFrom, planeTo, name, tier, weight) {
    for (let p = planeFrom; p < planeTo; p++) {
      const cells = CUBE.planes[p];
      let placed = 0;
      for (const i of cells) if (grid[i]) placed |= 1 << (grid[i] - 1);
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        if (placed & bit) continue;
        let n = 0, at = -1;
        for (const i of cells) if (cands[i] & bit) { n++; at = i; }
        if (n === 0) { broken = true; return false; }
        if (n === 1) { place(at, d); return credit(name, tier, weight); }
      }
    }
    return false;
  }

  // Plane–line intersection: if digit d in plane P is confined to one line L = P ∩ Q,
  // d cannot appear in Q outside L.
  function intersection() {
    for (let p = 0; p < 9; p++) {
      const axis = Math.floor(p / 3), k = p % 3;
      for (let d = 1; d <= 9; d++) {
        const bit = 1 << (d - 1);
        const withD = CUBE.planes[p].filter(i => cands[i] & bit);
        if (withD.length < 2) continue;
        for (let b = 0; b < 3; b++) {
          if (b === axis) continue;
          const v = CUBE.coords[withD[0]][b];
          if (!withD.every(i => CUBE.coords[i][b] === v)) continue;
          let hit = false;
          for (const j of CUBE.planes[CUBE.planeOf(b, v)]) {
            if (CUBE.coords[j][axis] !== k && eliminate(j, bit)) hit = true;
          }
          if (hit) return credit('intersection', 2, 4);
        }
      }
    }
    return false;
  }

  function nakedSubset(size) {
    for (let p = 0; p < 9; p++) {
      const empt = CUBE.planes[p].filter(i => grid[i] === 0);
      if (empt.length <= size) continue;
      const pick = (start, chosen, union) => {
        if (chosen.length === size) {
          if (bitCount9(union) !== size) return false;
          let hit = false;
          for (const j of empt) if (!chosen.includes(j) && eliminate(j, union)) hit = true;
          return hit;
        }
        for (let s = start; s < empt.length; s++) {
          const u = union | cands[empt[s]];
          if (bitCount9(cands[empt[s]]) > size || bitCount9(u) > size) continue;
          chosen.push(empt[s]);
          const r = pick(s + 1, chosen, u);
          chosen.pop();
          if (r) return true;
        }
        return false;
      };
      if (pick(0, [], 0)) return credit(size === 2 ? 'nakedPair' : 'nakedTriple', 3, size === 2 ? 6 : 8);
    }
    return false;
  }

  function hiddenSubset(size) {
    for (let p = 0; p < 9; p++) {
      const cells = CUBE.planes[p];
      const empt = cells.filter(i => grid[i] === 0);
      if (empt.length <= size) continue;
      const digitCells = [];   // digit -> 9-bit mask of positions within empt
      const free = [];
      for (let d = 1; d <= 9; d++) {
        let m = 0;
        empt.forEach((i, pos) => { if (cands[i] & (1 << (d - 1))) m |= 1 << pos; });
        if (m) { digitCells[d] = m; free.push(d); }
      }
      const pick = (start, digits, posUnion) => {
        if (digits.length === size) {
          if (bitCount9(posUnion) !== size) return false;
          let keep = 0; for (const d of digits) keep |= 1 << (d - 1);
          let hit = false;
          empt.forEach((i, pos) => { if ((posUnion >> pos) & 1) { if (eliminate(i, cands[i] & ~keep)) hit = true; } });
          return hit;
        }
        for (let s = start; s < free.length; s++) {
          const u = posUnion | digitCells[free[s]];
          if (bitCount9(u) > size) continue;
          digits.push(free[s]);
          const r = pick(s + 1, digits, u);
          digits.pop();
          if (r) return true;
        }
        return false;
      };
      if (pick(0, [], 0)) return credit(size === 2 ? 'hiddenPair' : 'hiddenTriple', 3, size === 2 ? 7 : 9);
    }
    return false;
  }

  function xyWing() {
    for (let pv = 0; pv < 27; pv++) {
      if (grid[pv] || bitCount9(cands[pv]) !== 2) continue;
      const pm = cands[pv];
      const wings = CUBE.peers[pv].filter(j => !grid[j] && bitCount9(cands[j]) === 2 && bitCount9(cands[j] & pm) === 1);
      for (let a = 0; a < wings.length; a++) for (let b = a + 1; b < wings.length; b++) {
        const A = wings[a], B = wings[b];
        if ((cands[A] & pm) === (cands[B] & pm)) continue;
        const zA = cands[A] & ~pm, zB = cands[B] & ~pm;
        if (zA !== zB) continue;
        let hit = false;
        for (let t = 0; t < 27; t++) {
          if (t !== A && t !== B && t !== pv && CUBE.isPeer[t][A] && CUBE.isPeer[t][B] && eliminate(t, zA)) hit = true;
        }
        if (hit) return credit('xyWing', 3, 12);
      }
    }
    return false;
  }

  function xyzWing() {
    for (let pv = 0; pv < 27; pv++) {
      if (grid[pv] || bitCount9(cands[pv]) !== 3) continue;
      const pm = cands[pv];
      const wings = CUBE.peers[pv].filter(j => !grid[j] && bitCount9(cands[j]) === 2 && (cands[j] & ~pm) === 0);
      for (let a = 0; a < wings.length; a++) for (let b = a + 1; b < wings.length; b++) {
        const A = wings[a], B = wings[b];
        const z = cands[A] & cands[B];
        if (bitCount9(z) !== 1 || (cands[A] | cands[B]) !== pm) continue;
        let hit = false;
        for (let t = 0; t < 27; t++) {
          if (t !== A && t !== B && t !== pv && CUBE.isPeer[t][A] && CUBE.isPeer[t][B] && CUBE.isPeer[t][pv] && eliminate(t, z)) hit = true;
        }
        if (hit) return credit('xyzWing', 4, 16);
      }
    }
    return false;
  }

  // Pattern overlay: keep only digit-d candidates that lie on at least one complete transversal.
  function digitTemplates() {
    for (let d = 1; d <= 9; d++) {
      const bit = 1 << (d - 1);
      let cover = 0, valid = 0;
      for (const T of CUBE.transversals) {
        if (T.every(i => grid[i] === d || (cands[i] & bit))) {
          valid++;
          for (const i of T) cover |= 1 << i;
        }
      }
      if (valid === 0) { broken = true; return false; }
      let hit = false;
      for (let i = 0; i < 27; i++) if (!((cover >> i) & 1) && eliminate(i, bit)) hit = true;
      if (hit) return credit('digitTemplate', 4, 20);
    }
    return false;
  }

  const ladder = [
    [1, nakedSingle],
    [1, () => hiddenSingle(0, 3, 'hiddenSingleSlice', 1, 1)],
    [2, () => hiddenSingle(3, 9, 'hiddenSingleDepth', 2, 2)],
    [2, intersection],
    [3, () => nakedSubset(2)],
    [3, () => hiddenSubset(2)],
    [3, () => nakedSubset(3)],
    [3, () => hiddenSubset(3)],
    [3, xyWing],
    [4, xyzWing],
    [4, digitTemplates],
  ];

  let filled = flat.filter(v => v > 0).length;
  for (;;) {
    let progressed = false;
    for (const [tier, technique] of ladder) {
      if (tier > maxAllowedTier) break;
      if (technique()) { progressed = true; break; }
      if (broken) break;
    }
    if (broken || !progressed) break;
  }
  filled = 0;
  for (let i = 0; i < 27; i++) if (grid[i]) filled++;
  return { solved: !broken && filled === 27, valid: !broken, maxTier, score, counts, grid };
}


/* Difficulty = hardest technique tier the logic solver needs (not the clue count).
   clueFloor keeps easier tiers generous with givens; removal never goes below it. */
const STANDARD_DIFFICULTY_SPECS = {
  easy:     { minTier: 1, maxTier: 1, clueFloor: 11 },
  medium:   { minTier: 2, maxTier: 2, clueFloor: 9 },
  hard:     { minTier: 3, maxTier: 3, clueFloor: 8 },
  fiendish: { minTier: 4, maxTier: 4, clueFloor: 8 }
};
const TIER_TO_DIFFICULTY = ['easy', 'easy', 'medium', 'hard', 'fiendish'];

/**
 * Grades any Standard Cubiku board (3D grid, flat array or 27-digit string).
 * @returns {{difficulty:string|null, tier:number, score:number, solved:boolean, valid:boolean,
 *            unique:boolean|null, solution:number[][][]|null}}
 *  solved=false means the board needs guessing (or has several solutions); unique tells which.
 */
function gradeStandardPuzzle(puzzle) {
  const r = solveStandardLogically(puzzle, 4);
  const out = { difficulty: null, tier: r.maxTier, score: r.score, solved: r.solved, valid: r.valid, unique: null, solution: null };
  if (!r.valid) return out;
  if (r.solved) {
    out.difficulty = TIER_TO_DIFFICULTY[r.maxTier];
    out.unique = true;
    out.solution = Array.from({ length: 3 }, (_, z) =>
      Array.from({ length: 3 }, (_, y) => Array.from({ length: 3 }, (_, x) => r.grid[9 * z + 3 * y + x])));
    return out;
  }
  const flat = typeof puzzle === 'string' ? Array.from(puzzle, Number) : (Array.isArray(puzzle[0]) ? puzzle.flat(2) : Array.from(puzzle));
  const g = Array.from({ length: 3 }, (_, z) => Array.from({ length: 3 }, (_, y) => Array.from({ length: 3 }, (_, x) => flat[9 * z + 3 * y + x] || 0)));
  const count = { val: 0 };
  solveAndCount(g, 3, count);
  out.unique = count.val === 1;
  out.difficulty = 'fiendish';
  return out;
}

/* Kept for compatibility with existing callers: now grades by logic, not by clue count. */
function inferDifficultyFromDigits(digits) {
  const grade = gradeStandardPuzzle(digits);
  if (grade.difficulty) return grade.difficulty;
  let clues = 0;
  for (let i = 0; i < digits.length; i++) if (digits[i] !== '0') clues++;
  return clues >= 12 ? 'easy' : (clues >= 10 ? 'medium' : 'hard');
}

function normalizeDifficulty(diff) {
  if (STANDARD_DIFFICULTY_SPECS[diff]) return diff;
  if (diff === 'casual') return 'easy';
  return 'medium';
}

function ensureDifficultyOptions() {
  const sel = document.getElementById('difficulty-select');
  if (!sel || typeof sel.querySelector !== 'function') return;
  if (!sel.querySelector('option[value="fiendish"]')) {
    const opt = document.createElement('option');
    opt.value = 'fiendish';
    opt.textContent = 'Fiendish';
    sel.appendChild(opt);
  }
}

function solveAndCount(grid, n = 3, count = { val: 0 }) {
  if (count.val > 1) return;

  for (let z = 0; z < n; z++) {
      for (let y = 0; y < n; y++) {
          for (let x = 0; x < n; x++) {
              if (grid[z][y][x] === 0) {
                  for (let num = 1; num <= n * n && count.val < 2; num++) {
                      if (isValid(grid, x, y, z, num, n)) {
                          grid[z][y][x] = num;
                          solveAndCount(grid, n, count);
                          grid[z][y][x] = 0;
                      }
                  }
                  return;
              }
          }
      }
  }
  count.val += 1;
}

function generateSolvedGrid(grid, n = 3) {
  const cells = [];
  for (let z = 0; z < n; z++) {
      for (let y = 0; y < n; y++) {
          for (let x = 0; x < n; x++) {
              cells.push({ z, y, x });
          }
      }
  }

  for (const { z, y, x } of cells) {
      if (grid[z][y][x] === 0) {
          let nums = [1, 2, 3, 4, 5, 6, 7, 8, 9];
          shuffleArray(nums);

          for (const num of nums) {
              if (isValid(grid, x, y, z, num, n)) {
                  grid[z][y][x] = num;
                  if (generateSolvedGrid(grid, n)) return true;
                  grid[z][y][x] = 0;
              }
          }
          return false;
      }
  }
  return true;
}

/**
 * Generates a board that the logic solver finishes using exactly the target tier
 * (so it is unique and needs no guessing). Givens are removed in random order while the
 * board stays solvable with techniques up to spec.maxTier; boards that come out easier
 * than spec.minTier are discarded and retried (typically 1–10 tries, ~2 ms each).
 */
function generateUniquePuzzle(n = 3, difficulty = 'medium') {
  const spec = STANDARD_DIFFICULTY_SPECS[normalizeDifficulty(difficulty)];
  const deadline = performance.now() + 1500;
  let best = null;

  for (let attempt = 0; attempt < 500; attempt++) {
    if (best && performance.now() > deadline) break;

    const grid = Array.from({ length: n }, () => Array.from({ length: n }, () => Array(n).fill(0)));
    generateSolvedGrid(grid, n);
    const solution = grid.flat(2);
    const puzzle = solution.slice();
    let clueCount = 27;

    for (const i of shuffleArray([...Array(27).keys()])) {
      if (clueCount <= spec.clueFloor) break;
      const backup = puzzle[i];
      puzzle[i] = 0;
      if (solveStandardLogically(puzzle, spec.maxTier).solved) clueCount--;
      else puzzle[i] = backup;
    }

    const logic = solveStandardLogically(puzzle, spec.maxTier);
    if (!logic.solved) continue;
    const gap = spec.minTier - logic.maxTier;
    if (!best || gap < best.gap) best = { gap, puzzle: puzzle.slice(), solution, logic };
    if (gap <= 0) break;
  }

  const to3D = flat => Array.from({ length: n }, (_, z) =>
    Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => flat[9 * z + 3 * y + x])));
  const outGrid = to3D(best.puzzle);
  const clues = [];
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (outGrid[z][y][x] !== 0) clues.push([z, y, x, outGrid[z][y][x]]);

  return {
    grid: outGrid,
    clues,
    solvedGrid: to3D(best.solution),
    tier: best.logic.maxTier,
    score: best.logic.score,
    difficulty: TIER_TO_DIFFICULTY[best.logic.maxTier]
  };
}

function generateGame(difficulty = 'medium') {
  const { clues, solvedGrid: candidateSolved } = generateUniquePuzzle(3, difficulty);
  solvedGrid = candidateSolved;
  return clues;
}

function check3SSC(grid, n = 3) {
  const conflicts = new Set();
  const addConflict = (z, y, x) => conflicts.add(`${z},${y},${x}`);

  for (let z = 0; z < n; z++) {
      for (let y = 0; y < n; y++) {
          for (let x = 0; x < n; x++) {
              const v = grid[z][y][x];
              if (typeof v !== 'number' || v < 1 || v > 9) {
                  return { valid: false, message: "Some cells are still empty or contain invalid values.", conflicts: [] };
              }
          }
      }
  }

  for (let z = 0; z < n; z++) {
      const seen = {};
      for (let y = 0; y < n; y++) {
          for (let x = 0; x < n; x++) {
              const num = grid[z][y][x];
              if (!seen[num]) seen[num] = [];
              seen[num].push({ y, x });
          }
      }
      for (const num in seen) {
          if (seen[num].length > 1) seen[num].forEach(({ y, x }) => addConflict(z, y, x));
      }
  }

  for (let y = 0; y < n; y++) {
      const seen = {};
      for (let z = 0; z < n; z++) {
          for (let x = 0; x < n; x++) {
              const num = grid[z][y][x];
              if (!seen[num]) seen[num] = [];
              seen[num].push({ z, x });
          }
      }
      for (const num in seen) {
          if (seen[num].length > 1) seen[num].forEach(({ z, x }) => addConflict(z, y, x));
      }
  }

  for (let x = 0; x < n; x++) {
      const seen = {};
      for (let z = 0; z < n; z++) {
          for (let y = 0; y < n; y++) {
              const num = grid[z][y][x];
              if (!seen[num]) seen[num] = [];
              seen[num].push({ z, y });
          }
      }
      for (const num in seen) {
          if (seen[num].length > 1) seen[num].forEach(({ z, y }) => addConflict(z, y, x));
      }
  }

  if (conflicts.size > 0) {
      return {
          valid: false,
          message: "Constraints violated — conflicting cells highlighted.",
          conflicts: Array.from(conflicts).map(c => c.split(',').map(Number))
      };
  }
  return { valid: true, message: "Puzzle solved correctly! 🎉", conflicts: [] };
}

function emptyGrid() {
  return Array.from({ length: 3 }, () =>
    Array.from({ length: 3 }, () => Array(3).fill(0))
  );
}

function emptyDrafts() {
  return Array.from({ length: 3 }, () =>
    Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => new Set()))
  );
}

let state           = emptyGrid();  
let drafts          = emptyDrafts();
let initialGrid     = emptyGrid(); 
let solvedGrid      = null;
let clueSet         = new Set();         
let selected        = null;
let selectedCells   = new Set();
let isDragSelecting = false;
let dragStartKey    = null;
let undoStack       = [];

let activeNumber = null;
let inspectedNumber = null;
let currentDifficulty = "medium"; 
let currentTheme = "cyan";
let currentColorMode = "light";
let stickyKeysEnabled = false; 
let timerHidden = false;
let pencilMode = false;
let isGameComplete = false; 
let isSharedPuzzle = false;

let tutorialMode = false;
let tutorialStep = 0;

const TUT_GRID = [
  [[1,5,9], [6,7,2], [8,3,4]],
  [[4,8,3], [9,1,5], [2,6,7]],
  [[7,2,6], [3,4,8], [5,9,1]]
];

const TUT_HOLES = [
  { z: 0, r: 0, c: 1, val: 5, msg: "Rule 1: Each flat 3x3 slice must contain 1-9. Look at this slice. What number is missing?" },
  { z: 1, r: 1, c: 0, val: 9, msg: "Rule 2: Horizontal rows cross the cube! The highlighted middle row across all slices contains 1-9. Place the missing number." },
  { z: 2, r: 0, c: 2, val: 6, msg: "Rule 3: Vertical columns cross the cube! Check the highlighted right-most column across all slices. Place the final number." }
];

const STATS_STORAGE_KEY = 'cubiku_stats_v2';
const STATS_BACKUP_KEY  = 'cubiku_stats_backup';
const DIFFICULTY_KEYS   = ['easy', 'medium', 'hard', 'fiendish'];

function createDefaultStats() {
  return {
    easy:   { wins: 0, bestTime: null, totalTime: 0, lastTime: null },
    medium: { wins: 0, bestTime: null, totalTime: 0, lastTime: null },
    hard:   { wins: 0, bestTime: null, totalTime: 0, lastTime: null },
    fiendish: { wins: 0, bestTime: null, totalTime: 0, lastTime: null }
  };
}

let stats = createDefaultStats();

function normalizeStats(raw) {
  const normalized = createDefaultStats();
  if (!raw || typeof raw !== 'object') return normalized;

  DIFFICULTY_KEYS.forEach(diff => {
    const src = raw[diff];
    if (src && typeof src === 'object') {
      const wins = Number(src.wins);
      const totalTime = Number(src.totalTime);
      normalized[diff] = {
        wins: Number.isFinite(wins) && wins >= 0 ? Math.floor(wins) : 0,
        bestTime: Number.isFinite(src.bestTime) && src.bestTime >= 0 ? src.bestTime : null,
        totalTime: Number.isFinite(totalTime) && totalTime >= 0 ? totalTime : 0,
        lastTime: Number.isFinite(src.lastTime) && src.lastTime >= 0 ? src.lastTime : null
      };
    }
  });

  return normalized;
}

function hasAnyRecordedStats(obj) {
  return DIFFICULTY_KEYS.some(diff => {
    const entry = obj && obj[diff];
    return entry && (entry.wins > 0 || entry.bestTime !== null || entry.lastTime !== null);
  });
}

const THEME_LABELS = {
  dark:  { cyan: 'Cyan', lavender: 'Lavender', rose: 'Rose',    gold: 'Gold',  silver: 'Silver' },
  light: { cyan: 'Teal', lavender: 'Violet',   rose: 'Crimson', gold: 'Amber', silver: 'Slate' }
};

function syncThemeLabels() {
  const themeSelect = document.getElementById('theme-select');
  if (!themeSelect) return;
  const labels = THEME_LABELS[currentColorMode] || THEME_LABELS.dark;
  Array.from(themeSelect.options).forEach(opt => {
    if (labels[opt.value]) opt.textContent = labels[opt.value];
  });
}

function applyColorMode(mode) {
  currentColorMode = mode === 'dark' ? 'dark' : 'light';
  document.body.setAttribute('data-mode', currentColorMode);

  const metaTheme = document.getElementById('meta-theme-color') || document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', currentColorMode === 'light' ? '#FFFFFF' : '#121212');
  }

  const darkToggle = document.getElementById('toggle-dark-mode');
  if (darkToggle) darkToggle.checked = currentColorMode === 'dark';

  syncThemeLabels();
}

function savePreferences() {
  localStorage.setItem('cubiku_prefs', JSON.stringify({
    theme: currentTheme,
    mode: currentColorMode,
    sticky: stickyKeysEnabled,
    difficulty: currentDifficulty,
    timerHidden: timerHidden
  }));
}

function loadPreferences() {
  ensureDifficultyOptions();
  const savedPrefs = localStorage.getItem('cubiku_prefs');
  if (savedPrefs) {
    try {
      const prefs = JSON.parse(savedPrefs);
      currentTheme = prefs.theme || "cyan";
      currentColorMode = prefs.mode || "light";
      stickyKeysEnabled = !!prefs.sticky;
      currentDifficulty = normalizeDifficulty(prefs.difficulty || "medium");
      timerHidden = !!prefs.timerHidden;
      
      document.body.setAttribute('data-theme', currentTheme);
      const themeSelect = document.getElementById('theme-select');
      if (themeSelect) themeSelect.value = currentTheme;
      
      const stickyToggle = document.getElementById('toggle-sticky-keys');
      if (stickyToggle) stickyToggle.checked = stickyKeysEnabled;
      
      const diffSelect = document.getElementById('difficulty-select');
      if (diffSelect) diffSelect.value = currentDifficulty;
    } catch(e) {}
  }
  applyColorMode(currentColorMode);
  syncTimerBarMeta();
  updateTimerDisplay();
}

function saveStats() {
  const serialized = JSON.stringify(stats);
  localStorage.setItem(STATS_STORAGE_KEY, serialized);
  localStorage.setItem(STATS_BACKUP_KEY, serialized);
  updateStatsUI();
}

function loadStats() {
  let loaded = false;

  const candidateKeys = [STATS_STORAGE_KEY, STATS_BACKUP_KEY];
  for (const key of candidateKeys) {
    const rawStr = localStorage.getItem(key);
    if (!rawStr) continue;
    try {
      const parsed = JSON.parse(rawStr);
      const normalized = normalizeStats(parsed);
      if (hasAnyRecordedStats(normalized) || key === STATS_STORAGE_KEY) {
        stats = normalized;
        loaded = true;
        break;
      }
    } catch (e) {}
  }

  if (!loaded) {
    const savedStatsV1 = localStorage.getItem('cubiku_stats');
    if (savedStatsV1) {
      try {
        const parsed = JSON.parse(savedStatsV1);
        if (parsed && parsed.bestTimes) {
          DIFFICULTY_KEYS.forEach(diff => {
            const bt = parsed.bestTimes[diff];
            if (Number.isFinite(bt) && bt >= 0) {
              stats[diff].bestTime = bt;
              stats[diff].lastTime = bt;
              stats[diff].wins = 1;
              stats[diff].totalTime = bt;
            }
          });
          loaded = true;
        }
      } catch (e) {}
    }
  }

  if (loaded && hasAnyRecordedStats(stats)) {
    const serialized = JSON.stringify(stats);
    localStorage.setItem(STATS_STORAGE_KEY, serialized);
    localStorage.setItem(STATS_BACKUP_KEY, serialized);
  }

  updateStatsUI();
}

function resetStats() {
  const diff = (currentDifficulty === 'custom') ? 'medium' : currentDifficulty;
  const capitalizedDiff = diff.charAt(0).toUpperCase() + diff.slice(1);
  
  if (confirm(`Are you sure you want to erase your statistics for ${capitalizedDiff} mode? This cannot be undone.`)) {
    stats[diff] = { wins: 0, bestTime: null, totalTime: 0, lastTime: null };
    saveStats();
    showMessage(`${capitalizedDiff} statistics reset.`, "info");
    
    const settingsPanel = document.getElementById('settings-panel');
    if (settingsPanel) settingsPanel.style.display = 'none';
  }
}

function formatTime(seconds) {
  if (seconds === null || seconds === undefined) return "--:--";
  const m = String(Math.floor(seconds / 60)).padStart(2, '0');
  const s = String(Math.floor(seconds % 60)).padStart(2, '0');
  return `${m}:${s}`;
}

function updateStatsUI() {
  const diff = currentDifficulty === 'custom' ? 'medium' : currentDifficulty;
  const currentStats = stats[diff] || stats['medium'];

  const elWins = document.getElementById('stat-wins');
  if (elWins) elWins.textContent = currentStats.wins;

  const elBest = document.getElementById('stat-best');
  if (elBest) elBest.textContent = formatTime(currentStats.bestTime);

  const elAvg = document.getElementById('stat-avg');
  if (elAvg) {
    const avg = currentStats.wins > 0 ? Math.floor(currentStats.totalTime / currentStats.wins) : null;
    elAvg.textContent = formatTime(avg);
  }

  const elLast = document.getElementById('stat-last');
  if (elLast) elLast.textContent = formatTime(currentStats.lastTime);
}

function saveGame() {
  if (clueSet.size === 0) return; 
  if (tutorialMode) return; 

  const saveData = {
    state,
    drafts: drafts.map(zLevel => zLevel.map(row => row.map(cellSet => Array.from(cellSet)))),
    initialGrid,
    solvedGrid,
    clues: Array.from(clueSet),
    difficulty: currentDifficulty,
    timer: timerSeconds,
    isSharedPuzzle
  };
  localStorage.setItem('cubiku_save', JSON.stringify(saveData));
}

function clearSave() {
  localStorage.removeItem('cubiku_save');
}

function computeSolutionGrid() {
  const grid = emptyGrid();
  for (let z = 0; z < 3; z++) {
    for (let y = 0; y < 3; y++) {
      for (let x = 0; x < 3; x++) {
        if (initialGrid[z][y][x] > 0) {
          grid[z][y][x] = initialGrid[z][y][x];
        }
      }
    }
  }
  const solved = JSON.parse(JSON.stringify(grid));
  solveGridHelper(solved, 3);
  return solved;
}

function solveGridHelper(grid, n = 3) {
  for (let z = 0; z < n; z++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (grid[z][y][x] === 0) {
          for (let num = 1; num <= n * n; num++) {
            if (isValid(grid, x, y, z, num, n)) {
              grid[z][y][x] = num;
              if (solveGridHelper(grid, n)) return true;
              grid[z][y][x] = 0;
            }
          }
          return false;
        }
      }
    }
  }
  return true;
}

function loadGame() {
  const saved = localStorage.getItem('cubiku_save');
  if (!saved) return false;
  
  try {
    const data = JSON.parse(saved);
    state = data.state;
    
    if (data.drafts) {
        drafts = data.drafts.map(zLevel => 
            zLevel.map(row => row.map(cellArray => new Set(cellArray)))
        );
    } else {
        drafts = emptyDrafts();
    }

    initialGrid = data.initialGrid || emptyGrid();
    solvedGrid = data.solvedGrid || computeSolutionGrid();
    clueSet = new Set(data.clues);
    currentDifficulty = normalizeDifficulty(data.difficulty || "medium");
    isSharedPuzzle = !!data.isSharedPuzzle;
    timerSeconds = data.timer;
    undoStack = [];
    isGameComplete = false; 
    
    pencilMode = false;
    activeNumber = null;

    document.querySelectorAll('.key-btn').forEach(btn => {
      btn.classList.remove('control-disabled');
    });
    
    const diffSelect = document.getElementById('difficulty-select');
    if (diffSelect) diffSelect.value = currentDifficulty;

    updateStatsUI(); 
    
    renderState();
    updateDepletion();
    startTimer(); 
    showMessage('Game resumed.', 'info');
    return true;
  } catch (e) {
    clearSave();
    return false;
  }
}

function startTutorial() {
  const settingsPanel = document.getElementById('settings-panel');
  if (settingsPanel) settingsPanel.style.display = 'none';

  tutorialMode = true;
  tutorialStep = 1;
  stopTimer();
  clearSave(); 
  
  state = emptyGrid();
  initialGrid = emptyGrid();
  drafts = emptyDrafts();
  clueSet = new Set();
  undoStack = [];
  isGameComplete = false; 
  
  pencilMode = false;
  activeNumber = null;

  document.querySelectorAll('.key-btn').forEach(btn => {
    btn.classList.remove('control-disabled');
  });

  for(let z=0; z<3; z++) {
    for(let r=0; r<3; r++) {
      for(let c=0; c<3; c++) {
        state[z][r][c] = TUT_GRID[z][r][c];
        initialGrid[z][r][c] = TUT_GRID[z][r][c];
        clueSet.add(`${z},${r},${c}`);
      }
    }
  }
  
  TUT_HOLES.forEach(hole => {
    state[hole.z][hole.r][hole.c] = 0;
    initialGrid[hole.z][hole.r][hole.c] = 0;
    clueSet.delete(`${hole.z},${hole.r},${hole.c}`);
  });
  
  solvedGrid = JSON.parse(JSON.stringify(TUT_GRID));
  renderState();
  updateDepletion();
  updateTutorialUI();
  clearSelection();
}

function updateTutorialUI() {
  const target = TUT_HOLES[tutorialStep - 1];
  showMessage(target.msg, 'info');
  
  document.querySelectorAll('.cell').forEach(c => {
    c.classList.remove('tutorial-dim', 'tutorial-target');
  });
  
  for(let z=0; z<3; z++) {
    for(let y=0; y<3; y++) {
      for(let x=0; x<3; x++) {
        const el = getCell(z, y, x);
        if (!el) continue;
        let inPlane = false;
        
        if (tutorialStep === 1 && z === target.z) inPlane = true;
        if (tutorialStep === 2 && y === target.r) inPlane = true;
        if (tutorialStep === 3 && x === target.c) inPlane = true;
        
        if (!inPlane) {
          el.classList.add('tutorial-dim');
        }
        if (z === target.z && y === target.r && x === target.c) {
          el.classList.add('tutorial-target');
        }
      }
    }
  }
}

function endTutorial() {
  document.querySelectorAll('.cell').forEach(c => c.classList.remove('tutorial-dim', 'tutorial-target'));
  
  showMessage("Tutorial complete! 🎉", "success");
  
  const isStartingTutorial = !localStorage.getItem('cubiku_tutorial_complete');
  
  if (isStartingTutorial) {
    localStorage.setItem('cubiku_tutorial_complete', 'true');
    tutorialMode = false;
    
    setTimeout(() => {
       currentDifficulty = 'easy';
       const diffSelect = document.getElementById('difficulty-select');
       if (diffSelect) diffSelect.value = 'easy';
       updateStatsUI();
       newGame();
    }, 15000); 
  } else {
    tutorialMode = false;
  }
}

let timerSeconds  = 0;
let timerInterval = null;

function startTimer() {
  stopTimer();
  updateTimerDisplay();
  timerInterval = setInterval(() => {
    timerSeconds++;
    updateTimerDisplay();
    if (!tutorialMode) saveGame(); 
  }, 1000);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function syncTimerBarMeta() {
  const timerBar = document.getElementById('timer-bar');
  if (!timerBar) return;
  timerBar.title = timerHidden ? 'Timer hidden — click to show' : 'Click to hide timer';
  timerBar.setAttribute('aria-pressed', String(timerHidden));
}

function updateTimerDisplay() {
  const display = document.getElementById('timer-display');
  if (!display) return;
  if (timerHidden) {
    display.textContent = '--:--';
    return;
  }
  const m = String(Math.floor(timerSeconds / 60)).padStart(2, '0');
  const s = String(Math.floor(timerSeconds % 60)).padStart(2, '0');
  display.textContent = `${m}:${s}`;
}

function toggleTimerVisibility() {
  timerHidden = !timerHidden;
  syncTimerBarMeta();
  updateTimerDisplay();
  savePreferences();
}

let shareResetTimeout = null;

function copyTextFallback(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
  } finally {
    document.body.removeChild(ta);
  }
}

async function sharePuzzle() {
  const code = encodeCubikuBoard(initialGrid);
  const query = `?p=${code}&d=${encodeURIComponent(normalizeDifficulty(currentDifficulty))}`;
  const shareUrl = `${window.location.origin}${window.location.pathname}${query}`;

  window.history.replaceState({}, document.title, query);

  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(shareUrl);
    } else {
      copyTextFallback(shareUrl);
    }
  } catch (e) {
    copyTextFallback(shareUrl);
  }

  const btnShare = document.getElementById('btn-share');
  const iconShare = document.getElementById('icon-share');
  const iconCheck = document.getElementById('icon-share-check');
  if (btnShare && iconShare && iconCheck) {
    btnShare.classList.add('copied');
    iconShare.style.display = 'none';
    iconCheck.style.display = '';
    if (shareResetTimeout) clearTimeout(shareResetTimeout);
    shareResetTimeout = setTimeout(() => {
      btnShare.classList.remove('copied');
      iconShare.style.display = '';
      iconCheck.style.display = 'none';
    }, 1600);
  }

  showMessage('Puzzle link copied!', 'info');
}

function toggleMenu() {
  const panel = document.getElementById('settings-panel');
  if (panel) {
    panel.style.display = (panel.style.display === 'none' || panel.style.display === '') ? 'flex' : 'none';
  }
}

function cellId(z, row, col) { return `cell-${z}-${row}-${col}`; }
function getCell(z, row, col) { return document.getElementById(cellId(z, row, col)); }

function showMessage(text, type = 'info') {
  const bar = document.getElementById('message-bar');
  if (!bar) return;
  bar.textContent = text;
  bar.className   = `message-bar ${type}`;
}

function hideMessage() {
  const bar = document.getElementById('message-bar');
  if (bar) bar.className = 'message-bar hidden';
}

function clearHighlights() {
  document.querySelectorAll('.cell.active-cell, .cell.multi-selected, .cell.constraint-highlight')
    .forEach(el => el.classList.remove('active-cell', 'multi-selected', 'constraint-highlight'));
}

function applyCrosshair(selZ, selRow, selCol) {
  if (selectedCells.size > 1) {
    const activeEl = getCell(selZ, selRow, selCol);
    if (activeEl) activeEl.classList.add('active-cell');
    for (const key of selectedCells) {
      const [mz, mr, mc] = key.split(',').map(Number);
      const el = getCell(mz, mr, mc);
      if (el) el.classList.add('multi-selected');
    }
    return;
  }

  for (let z = 0; z < 3; z++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if (r !== selRow && c !== selCol) continue;
        const el = getCell(z, r, c);
        if (!el) continue;
        if (z === selZ && r === selRow && c === selCol) {
          el.classList.add('active-cell');
        } else {
          el.classList.add('constraint-highlight');
        }
      }
    }
  }
}

function renderSelection() {
  clearHighlights();
  if (!selected) return;
  applyCrosshair(selected.z, selected.row, selected.col);
  updateNumberHighlights();
}

function selectCell(z, row, col) {
  if (tutorialMode) {
    const target = TUT_HOLES[tutorialStep - 1];
    if (z !== target.z || row !== target.r || col !== target.c) return;
  }

  inspectedNumber = null;
  selectedCells.clear();
  if (clueSet.has(`${z},${row},${col}`)) {
    selected = null;
    clearHighlights();
    applyCrosshair(z, row, col);
    updateNumberHighlights();
  } else {
    selected = { z, row, col };
    selectedCells.add(`${z},${row},${col}`);
    renderSelection();
  }
}

function toggleCellSelection(z, row, col) {
  if (tutorialMode || clueSet.has(`${z},${row},${col}`)) return;
  inspectedNumber = null;
  const key = `${z},${row},${col}`;

  if (selectedCells.has(key)) {
    selectedCells.delete(key);
    if (selectedCells.size === 0) {
      selected = null;
      clearHighlights();
      updateNumberHighlights();
      return;
    }
    if (selected && selected.z === z && selected.row === row && selected.col === col) {
      const lastKey = Array.from(selectedCells).pop();
      const [lz, lr, lc] = lastKey.split(',').map(Number);
      selected = { z: lz, row: lr, col: lc };
    }
  } else {
    selectedCells.add(key);
    selected = { z, row, col };
  }
  renderSelection();
}

function selectRangeTo(z, row, col) {
  if (tutorialMode) return;
  inspectedNumber = null;
  if (!selected) {
    selectCell(z, row, col);
    return;
  }
  const zMin = Math.min(selected.z, z), zMax = Math.max(selected.z, z);
  const rMin = Math.min(selected.row, row), rMax = Math.max(selected.row, row);
  const cMin = Math.min(selected.col, col), cMax = Math.max(selected.col, col);

  for (let iz = zMin; iz <= zMax; iz++) {
    for (let ir = rMin; ir <= rMax; ir++) {
      for (let ic = cMin; ic <= cMax; ic++) {
        const key = `${iz},${ir},${ic}`;
        if (!clueSet.has(key)) selectedCells.add(key);
      }
    }
  }
  if (!clueSet.has(`${z},${row},${col}`)) {
    selected = { z, row, col };
  }
  renderSelection();
}

function clearSelection() {
  clearHighlights();
  selected = null;
  selectedCells.clear();
  inspectedNumber = null;
  updateNumberHighlights();
}

function updateNumberHighlights() {
  document.querySelectorAll('.cell').forEach(el => el.classList.remove('number-highlight'));
  
  const targetVal = activeNumber !== null && activeNumber !== 'erase' && activeNumber !== 'undo' && activeNumber !== 'pencil' 
                    ? Number(activeNumber) : (inspectedNumber !== null ? Number(inspectedNumber) : null);
  if (targetVal === null) return;

  for (let z = 0; z < 3; z++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if (state[z][r][c] === targetVal) {
          const el = getCell(z, r, c);
          if (el) el.classList.add('number-highlight');
        }
      }
    }
  }
}

function updateKeyboardUI() {
  document.body.classList.toggle('pencil-mode-active', pencilMode);

  document.querySelectorAll('.key-btn').forEach(b => {
    const val = b.dataset.val;
    
    if (val === 'pencil') {
       b.classList.toggle('active', pencilMode);
       return;
    }

    if (val === activeNumber) {
      b.classList.add('active');
    } else {
      b.classList.remove('active');
    }
    b.style.transform = '';
    b.style.fontWeight = '';
    b.style.border = '';
  });
}

function buildGrids() {
  for (let z = 0; z < 3; z++) {
    const container = document.getElementById(`grid-z${z}`);
    if (!container) continue;
    container.innerHTML = '';

    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const cell = document.createElement('div');
        cell.id          = cellId(z, row, col);
        cell.className   = 'cell';
        cell.dataset.z   = z;
        cell.dataset.row = row;
        cell.dataset.col = col;
        cell.tabIndex    = 0;
        cell.setAttribute('aria-label', `Slice z=${z} row ${row + 1} col ${col + 1}`);

        const mainVal = document.createElement('span');
        mainVal.className = 'main-value';
        cell.appendChild(mainVal);

        for (let i = 1; i <= 9; i++) {
            const cand = document.createElement('span');
            cand.className = `candidate cand-${i}`;
            cand.textContent = i;
            cell.appendChild(cand);
        }

        cell.addEventListener('focus', onCellFocus);
        cell.addEventListener('keydown', onCellKeydown);
        cell.addEventListener('pointerdown', onCellPointerDown);

        container.appendChild(cell);
      }
    }
  }
}

function renderState() {
  for (let z = 0; z < 3; z++) {
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const el = getCell(z, row, col);
        if (!el) continue;
        const isClue = clueSet.has(`${z},${row},${col}`);
        const val = state[z][row][col];
        const cellDrafts = drafts[z][row][col];

        el.tabIndex = isClue ? -1 : 0;
        el.classList.toggle('clue', isClue);
        el.classList.remove('conflict', 'flash-conflict', 'tutorial-dim', 'tutorial-target');

        const mainValSpan = el.querySelector('.main-value');
        
        for (let i = 1; i <= 9; i++) {
            const cand = el.querySelector(`.cand-${i}`);
            if (cand) {
                cand.style.display = 'none';
                cand.classList.remove('visible');
            }
        }

        if (val > 0) {
            el.classList.remove('draft-mode');
            if (mainValSpan) mainValSpan.textContent = val;
        } else {
            if (mainValSpan) mainValSpan.textContent = '';
            if (cellDrafts && cellDrafts.size > 0) {
                el.classList.add('draft-mode');
                for (const digit of cellDrafts) {
                    const cand = el.querySelector(`.cand-${digit}`);
                    if (cand) {
                        cand.style.display = 'block';
                        cand.classList.add('visible');
                    }
                }
            } else {
                el.classList.remove('draft-mode');
            }
        }
      }
    }
  }
  updateNumberHighlights();
  
  if (tutorialMode) {
    updateTutorialUI();
  }
}

function setLoading(on) {
  document.querySelectorAll('.grid').forEach(g => g.classList.toggle('loading', on));
  const newGameBtn = document.getElementById('btn-new-game');
  if (newGameBtn) newGameBtn.disabled = on;
}

function undoLastAction() {
  if (isGameComplete || undoStack.length === 0) return;
  const action = undoStack.pop();

  if (action.type === 'auto_draft_clear') {
      action.cells.forEach(({z: az, r: ar, c: ac}) => {
          drafts[az][ar][ac].add(action.digit);
      });
      undoLastAction();
      return; 
  }

  if (action.type === 'batch') {
      for (let i = action.items.length - 1; i >= 0; i--) {
          const item = action.items[i];
          const el = getCell(item.z, item.row, item.col);
          if (item.type === 'draft') drafts[item.z][item.row][item.col] = item.before;
          else if (item.type === 'value') {
              state[item.z][item.row][item.col] = item.before;
              if (item.beforeDrafts) drafts[item.z][item.row][item.col] = item.beforeDrafts;
          } else if (item.type === 'clear') {
              state[item.z][item.row][item.col] = item.beforeVal;
              drafts[item.z][item.row][item.col] = item.beforeDrafts;
          }
          if (el) el.classList.remove('conflict', 'flash-conflict');
      }
      updateDepletion();
      saveGame();
      renderState();
      renderSelection();
      checkAutoComplete();
      return;
  }

  const el = getCell(action.z, action.row, action.col);
  if (!el) return;

  if (action.type === 'draft') {
      drafts[action.z][action.row][action.col] = action.before;
  } else if (action.type === 'value') {
      state[action.z][action.row][action.col] = action.before;
      if (action.beforeDrafts) {
          drafts[action.z][action.row][action.col] = action.beforeDrafts;
      }
  } else if (action.type === 'clear') {
      state[action.z][action.row][action.col] = action.beforeVal;
      drafts[action.z][action.row][action.col] = action.beforeDrafts;
  } else {
      state[action.z][action.row][action.col] = action.before;
  }

  el.classList.remove('conflict', 'flash-conflict');

  updateDepletion();
  saveGame();
  renderState();
  renderSelection();
  checkAutoComplete();
}

function removeDraftFromPeers(z, row, col, digit) {
    const affected = [];
    
    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            if ((i !== row || j !== col) && drafts[z][i][j].has(digit)) {
                affected.push({z, r: i, c: j});
            }
            if ((i !== z || j !== col) && drafts[i][row][j].has(digit)) {
                affected.push({z: i, r: row, c: j});
            }
            if ((i !== z || j !== row) && drafts[i][j][col].has(digit)) {
                affected.push({z: i, r: j, c: col});
            }
        }
    }
    
    const uniqueAffected = [];
    const seen = new Set();
    for (const cell of affected) {
        const key = `${cell.z},${cell.r},${cell.c}`;
        if (!seen.has(key)) {
            seen.add(key);
            uniqueAffected.push(cell);
        }
    }

    if (uniqueAffected.length > 0) {
        undoStack.push({ type: 'auto_draft_clear', digit, cells: uniqueAffected });
        uniqueAffected.forEach(({z: az, r: ar, c: ac}) => {
            drafts[az][ar][ac].delete(digit);
        });
    }
}

function fillCell(z, row, col, digitStr, forcePencil = false) {
  if (isGameComplete) return; 
  if (clueSet.has(`${z},${row},${col}`)) return;

  const el = getCell(z, row, col);
  if (!el) return;
  const digit = digitStr ? Number(digitStr) : 0;
  const beforeVal = state[z][row][col];
  const beforeDrafts = new Set(drafts[z][row][col]);

  if (tutorialMode) {
    const target = TUT_HOLES[tutorialStep - 1];
    if (z !== target.z || row !== target.r || col !== target.c) return; 
    
    if (digit > 0 && digit !== target.val) {
      showMessage(`Not quite! Look at the highlighted cells. The correct number is ${target.val}.`, "error");
      return;
    }
    
    state[z][row][col] = digit;
    
    if (digit > 0) {
        tutorialStep++;
        if (tutorialStep > 3) {
          endTutorial();
        } else {
          updateTutorialUI();
        }
    }
    renderState();
    return;
  }

  if (digitStr === '') {
      undoStack.push({ type: 'clear', z, row, col, beforeVal, beforeDrafts });
      state[z][row][col] = 0;
      drafts[z][row][col].clear();
      hideMessage();
      updateDepletion();
      saveGame();
      renderState();
      return;
  }

  if (pencilMode || forcePencil) {
      if (state[z][row][col] !== 0) return; 
      
      undoStack.push({ type: 'draft', z, row, col, before: beforeDrafts });
      if (drafts[z][row][col].has(digit)) {
          drafts[z][row][col].delete(digit);
      } else {
          drafts[z][row][col].add(digit);
      }
      saveGame();
      renderState();
      return;
  }

  if (beforeVal === digit) return;

  undoStack.push({ type: 'value', z, row, col, before: beforeVal, beforeDrafts: beforeDrafts });
  state[z][row][col] = digit;
  
  if (digit > 0) {
      drafts[z][row][col].clear();
      removeDraftFromPeers(z, row, col, digit);
      flashConflicts(z, row, col, digit);
  }

  hideMessage();
  updateDepletion();
  saveGame(); 
  renderState();
  checkAutoComplete();
}

function applyToSelection(digitStr, forcePencil = false) {
  if (isGameComplete || selectedCells.size === 0) return;

  const targets = Array.from(selectedCells)
    .map(k => k.split(',').map(Number))
    .filter(([z, row, col]) => !clueSet.has(`${z},${row},${col}`));

  if (targets.length === 0) return;

  if (targets.length === 1) {
    const [z, row, col] = targets[0];
    fillCell(z, row, col, digitStr, forcePencil);
    return;
  }

  const batchItems = [];

  if (digitStr === '') {
    for (const [z, row, col] of targets) {
      const beforeVal = state[z][row][col];
      const beforeDrafts = new Set(drafts[z][row][col]);
      if (beforeVal !== 0 || beforeDrafts.size > 0) {
        batchItems.push({ type: 'clear', z, row, col, beforeVal, beforeDrafts });
        state[z][row][col] = 0;
        drafts[z][row][col].clear();
      }
    }
    if (batchItems.length > 0) {
      undoStack.push({ type: 'batch', items: batchItems });
      hideMessage();
      updateDepletion();
      saveGame();
      renderState();
    }
    return;
  }

  if (!pencilMode && !forcePencil) {
    showMessage("Enable Pencil to enter candidates.", "info");
    return;
  }

  const digit = Number(digitStr);
  const emptyTargets = targets.filter(([z, row, col]) => state[z][row][col] === 0);
  if (emptyTargets.length === 0) return;
  const allHaveDigit = emptyTargets.every(([z, row, col]) => drafts[z][row][col].has(digit));

  for (const [z, row, col] of emptyTargets) {
    const beforeDrafts = new Set(drafts[z][row][col]);
    if (allHaveDigit) {
      drafts[z][row][col].delete(digit);
      batchItems.push({ type: 'draft', z, row, col, before: beforeDrafts });
    } else if (!drafts[z][row][col].has(digit)) {
      drafts[z][row][col].add(digit);
      batchItems.push({ type: 'draft', z, row, col, before: beforeDrafts });
    }
  }
  if (batchItems.length > 0) {
    undoStack.push({ type: 'batch', items: batchItems });
    saveGame();
    renderState();
  }
}

function updateDepletion() {
  if (tutorialMode) {
    document.querySelectorAll('.key-btn').forEach(btn => {
      btn.style.opacity = '1';
      btn.style.textDecoration = 'none';
      btn.classList.remove('depleted');
    });
    return;
  }

  const counts = Array(10).fill(0);
  for (let z = 0; z < 3; z++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const val = state[z][r][c];
        if (val > 0) counts[val]++;
      }
    }
  }

  let activeWasDepleted = false;

  document.querySelectorAll('.key-btn').forEach(btn => {
    const valStr = btn.dataset.val;
    if (!valStr || ['erase', 'undo', 'pencil'].includes(valStr)) {
       if (btn) {
           btn.style.opacity = '1';
           btn.style.textDecoration = 'none';
           btn.classList.remove('depleted');
       }
       return; 
    }
    
    const val = Number(valStr);
    if (counts[val] >= 3) {
      btn.style.opacity = '0.3';
      btn.style.textDecoration = 'line-through';
      btn.classList.add('depleted');
      btn.classList.remove('active');

      if (activeNumber === String(val)) {
        activeWasDepleted = true;
      }
    } else {
      btn.style.opacity = '1';
      btn.style.textDecoration = 'none';
      btn.classList.remove('depleted');
    }
  });

  if (activeWasDepleted) {
    activeNumber = null;
    updateKeyboardUI();
    clearSelection();
    if (document.activeElement && document.activeElement.classList.contains('cell')) {
      document.activeElement.blur();
    }
    updateNumberHighlights();
  }
}

function checkAutoComplete() {
  let emptyCount = 0;
  for (let z = 0; z < 3; z++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        if (state[z][r][c] === 0) emptyCount++;
      }
    }
  }
  if (emptyCount === 0) {
    checkSolution(); 
  }
}

function flashConflicts(z, row, col, value) {
  if (!value) return;
  const clashEls = [];

  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      if ((i !== row || j !== col) && state[z][i][j] === value) clashEls.push(getCell(z, i, j));
      if ((i !== z || j !== col) && state[i][row][j] === value) clashEls.push(getCell(i, row, j));
      if ((i !== z || j !== row) && state[i][j][col] === value) clashEls.push(getCell(i, j, col));
    }
  }

  clashEls.forEach(el => {
    if(!el) return;
    el.classList.remove('flash-conflict');
    void el.offsetWidth;
    el.classList.add('flash-conflict');
    setTimeout(() => el.classList.remove('flash-conflict'), 1000);
  });
}

function onCellFocus(e) {
  if (isDragSelecting) return;
  const el = e.currentTarget;
  const z = Number(el.dataset.z);
  const row = Number(el.dataset.row);
  const col = Number(el.dataset.col);

  if (clueSet.has(`${z},${row},${col}`)) {
    el.blur();
    return;
  }

  if (activeNumber === null && !selected && inspectedNumber === null) {
    selectCell(z, row, col);
  }
}

function onCellPointerDown(e) {
  e.preventDefault(); 
  
  const el = e.currentTarget;
  const z = Number(el.dataset.z);
  const row = Number(el.dataset.row);
  const col = Number(el.dataset.col);
  const key = `${z},${row},${col}`;
  
  if (inspectedNumber !== null) {
    inspectedNumber = null;
    clearHighlights();
  }

  if (clueSet.has(key)) {
    inspectedNumber = String(state[z][row][col]);
    activeNumber = null;
    selected = null;
    selectedCells.clear();
    updateKeyboardUI();
    updateNumberHighlights();
    clearHighlights();
    applyCrosshair(z, row, col);
    return;
  }

  if (activeNumber !== null) {
    const placedNumber = activeNumber; 
    
    if (placedNumber === 'erase') {
      fillCell(z, row, col, '');
    } else {
      fillCell(z, row, col, placedNumber);
    }
    
    if (activeNumber !== null) {
      if (!stickyKeysEnabled && !pencilMode) {
        activeNumber = null;
        clearSelection();
      } else {
        selectCell(z, row, col);
      }
    } else {
      clearSelection();
    }
    
    updateKeyboardUI();
    updateNumberHighlights();
    return;
  }

  if (e.shiftKey && selected) {
    selectRangeTo(z, row, col);
    el.focus();
    return;
  }

  if (e.ctrlKey || e.metaKey) {
    toggleCellSelection(z, row, col);
    el.focus();
    return;
  }

  if (!tutorialMode) {
    isDragSelecting = true;
    dragStartKey = key;
  }
  selectCell(z, row, col);
  el.focus();
}

function handleGlobalPointerMove(e) {
  if (!isDragSelecting || tutorialMode) return;
  const target = document.elementFromPoint(e.clientX, e.clientY);
  const cellEl = target ? target.closest('.cell') : null;
  if (!cellEl) return;

  const z = Number(cellEl.dataset.z);
  const row = Number(cellEl.dataset.row);
  const col = Number(cellEl.dataset.col);
  const key = `${z},${row},${col}`;

  if (clueSet.has(key)) return;

  if (!selectedCells.has(key)) {
    selectedCells.add(key);
    selected = { z, row, col };
    renderSelection();
  }
}

function handleGlobalPointerUp() {
  if (!isDragSelecting) return;
  isDragSelecting = false;
  dragStartKey = null;
}

const SHIFT_DIGIT_SYMBOLS = {
  '!': '1', '@': '2', '#': '3', '$': '4', '%': '5',
  '^': '6', '&': '7', '*': '8', '(': '9'
};

function getDigitFromKeyEvent(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (/^[1-9]$/.test(e.key)) return e.key;
  if (e.shiftKey) {
    if (/^Digit([1-9])$/.test(e.code)) return e.code.slice(5);
    if (/^Numpad([1-9])$/.test(e.code)) return e.code.slice(6);
    if (SHIFT_DIGIT_SYMBOLS[e.key]) return SHIFT_DIGIT_SYMBOLS[e.key];
  }
  return null;
}

function onCellKeydown(e) {
  const el = e.currentTarget;
  const z = Number(el.dataset.z);
  const row = Number(el.dataset.row);
  const col = Number(el.dataset.col);

  if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    if (selectedCells.size > 0) {
      applyToSelection('');
      renderSelection();
    } else if (!clueSet.has(`${z},${row},${col}`)) {
      fillCell(z, row, col, '');
    }
    return;
  }

  const digit = getDigitFromKeyEvent(e);
  if (digit) {
    e.preventDefault();
    const forcePencil = e.shiftKey;
    const usePencil = pencilMode || forcePencil;
    if (selectedCells.size > 0) {
      applyToSelection(digit, forcePencil);
      if (!stickyKeysEnabled && !usePencil && selectedCells.size === 1) {
        clearSelection();
      } else {
        renderSelection();
      }
    } else if (!clueSet.has(`${z},${row},${col}`)) {
      fillCell(z, row, col, digit, forcePencil);
      if (!stickyKeysEnabled && !usePencil) {
        clearSelection();
      }
    }
    return;
  }

  if (e.key.toLowerCase() === 'p') {
      e.preventDefault();
      pencilMode = !pencilMode;
      updateKeyboardUI();
      return;
  }

  if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
      e.preventDefault();
      undoLastAction();
      return;
  }

  if (e.key === 'Escape') { clearSelection(); el.blur(); return; }

  const moves = {
    ArrowRight: [z, row, (col + 1) % 3],
    ArrowLeft:  [z, row, (col + 2) % 3],
    ArrowDown:  [z, (row + 1) % 3, col],
    ArrowUp:    [z, (row + 2) % 3, col],
  };
  if (moves[e.key]) {
    e.preventDefault();
    const [nz, nr, nc] = moves[e.key];
    getCell(nz, nr, nc)?.focus();
    if (e.shiftKey && selected) selectRangeTo(nz, nr, nc);
    else selectCell(nz, nr, nc);
  }
}

function handleKeyboardTap(valStr) {
  if (!valStr) return; 

  if (valStr === 'undo') {
    undoLastAction();
    return;
  }

  inspectedNumber = null;

  if (valStr !== 'erase' && valStr !== 'pencil') {
    const btn = document.querySelector(`.key-btn[data-val="${valStr}"]`);
    if (btn && btn.classList.contains('depleted')) return;
  }

  if (selectedCells.size > 0 && selected !== null) {
    if (valStr === 'pencil') {
        pencilMode = !pencilMode;
        updateKeyboardUI();
        renderSelection();
        return;
    }

    const wasMulti = selectedCells.size > 1;
    if (valStr === 'erase') {
      applyToSelection('');
    } else {
      applyToSelection(valStr);
    }
    
    const btn = document.querySelector(`.key-btn[data-val="${valStr}"]`);
    const isNowDepleted = btn && btn.classList.contains('depleted');

    if (isNowDepleted) {
        activeNumber = null;
        clearSelection();
    } else if (!stickyKeysEnabled) {
        if (!pencilMode && !wasMulti) {
            activeNumber = null;
            clearSelection(); 
        } else {
            renderSelection(); 
        }
    } else {
        renderSelection(); 
    }
    
    updateKeyboardUI();
    updateNumberHighlights();
  } else {
    clearHighlights();
    if (valStr === 'pencil') {
      pencilMode = !pencilMode;
    } else if (activeNumber === valStr) {
      activeNumber = null;
    } else {
      activeNumber = valStr;
    }
    updateKeyboardUI();
    updateNumberHighlights();
  }
}

async function newGame() {
  setLoading(true);
  hideMessage();
  stopTimer();
  clearSave();
  clearSelection();
  tutorialMode = false;
  isGameComplete = false; 
  isSharedPuzzle = false;

  if (window.location.search) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }
  
  pencilMode = false;
  activeNumber = null;
  
  document.querySelectorAll('.key-btn').forEach(btn => {
    btn.classList.remove('control-disabled');
  });
  
  updateKeyboardUI();

  drafts = emptyDrafts();

  document.querySelectorAll('.cell').forEach(c => {
    c.classList.remove('tutorial-dim', 'tutorial-target');
  });

  await new Promise(resolve => setTimeout(resolve, 50));

  try {
    const clues = generateGame(currentDifficulty);

    state = emptyGrid();
    drafts = emptyDrafts();
    initialGrid = emptyGrid();
    clueSet = new Set();
    undoStack = [];
    timerSeconds = 0; 

    for (const [z, row, col, value] of clues) {
      state[z][row][col] = value;
      initialGrid[z][row][col] = value;
      clueSet.add(`${z},${row},${col}`);
    }

    renderState();
    updateDepletion();
    startTimer();
    saveGame(); 
    showMessage(`New puzzle loaded. Good luck!`, 'info');
  } catch (err) {
    showMessage(`Failed to load puzzle: ${err.message}`, 'error');
  } finally {
    setLoading(false);
  }
}

function loadGameFromSeed(seedStr, difficultyStr) {
    setLoading(true);
    state = emptyGrid();
    drafts = emptyDrafts();
    initialGrid = emptyGrid();
    clueSet = new Set();
    undoStack = [];
    timerSeconds = 0;
    isGameComplete = false;
    isSharedPuzzle = true;
    clearSelection(); 
    
    pencilMode = false;
    activeNumber = null;

    document.querySelectorAll('.key-btn').forEach(btn => {
      btn.classList.remove('control-disabled');
    });

    updateKeyboardUI();

    const grade = gradeStandardPuzzle(seedStr);
    const normalizedUrlDiff = difficultyStr ? difficultyStr.trim().toLowerCase() : '';
    if (normalizedUrlDiff === 'casual') {
      currentDifficulty = 'easy';
    } else if (DIFFICULTY_KEYS.includes(normalizedUrlDiff)) {
      currentDifficulty = normalizedUrlDiff;
    } else if (grade.solved) {
      currentDifficulty = grade.difficulty;
    } else {
      currentDifficulty = 'fiendish';
    }
    
    let index = 0;
    for (let z = 0; z < 3; z++) {
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          let val = parseInt(seedStr[index], 10);
          if (val > 0) {
            state[z][row][col] = val;
            initialGrid[z][row][col] = val;
            clueSet.add(`${z},${row},${col}`);
          }
          index++;
        }
      }
    }
    
    solvedGrid = grade.solution || computeSolutionGrid();
    const diffSelect = document.getElementById('difficulty-select');
    if (diffSelect) diffSelect.value = currentDifficulty;

    updateStatsUI();
    
    renderState();
    updateDepletion();
    startTimer();
    setLoading(false);
    saveGame();
    if (grade.unique === false) {
      showMessage('Shared puzzle loaded — note: it has more than one solution.', 'info');
    } else if (!grade.solved) {
      showMessage('Shared puzzle loaded — this one may need trial and error.', 'info');
    } else {
      showMessage('Shared puzzle loaded!', 'info');
    }
}

async function checkSolution() {
  if (isGameComplete) return; 

  hideMessage();
  document.querySelectorAll('.cell.conflict').forEach(c => c.classList.remove('conflict'));

  setLoading(true);
  
  await new Promise(resolve => setTimeout(resolve, 50));

  try {
    const data = check3SSC(state, 3);

    if (data.valid) {
      isGameComplete = true; 
      document.querySelectorAll('.key-btn').forEach(btn => btn.classList.add('control-disabled')); 

      stopTimer();
      showMessage(data.message, 'success');
      clearSelection();
      clearSave(); 
      
      if (!isSharedPuzzle) {
        const diff = (currentDifficulty === 'custom') ? 'medium' : currentDifficulty;
        stats[diff].wins++;
        stats[diff].totalTime += timerSeconds;
        stats[diff].lastTime = timerSeconds;
        
        if (stats[diff].bestTime === null || timerSeconds < stats[diff].bestTime) {
          stats[diff].bestTime = timerSeconds;
        }
        saveStats();
      }

    } else {
      showMessage(data.message, 'error');
      if (!solvedGrid) solvedGrid = computeSolutionGrid();
      if (Array.isArray(data.conflicts)) {
        data.conflicts.forEach(([z, row, col]) => {
          if (!clueSet.has(`${z},${row},${col}`) && state[z][row][col] !== solvedGrid[z][row][col]) {
            getCell(z, row, col)?.classList.add('conflict');
          }
        });
      }
    }
  } catch (err) {
    showMessage(`Could not check solution: ${err.message}`, 'error');
  } finally {
    setLoading(false);
  }
}

function repairDOM() {
    const pencilBtn = document.getElementById('btn-pencil');
    if (pencilBtn) {
        pencilBtn.removeAttribute('disabled');
        pencilBtn.title = "Toggle Pencil Mode";
        pencilBtn.className = 'key-btn';
        
        pencilBtn.dataset.val = 'pencil';
        pencilBtn.setAttribute('data-val', 'pencil'); 
        
        pencilBtn.style.setProperty('pointer-events', 'auto', 'important');
        pencilBtn.style.setProperty('cursor', 'pointer', 'important');
        pencilBtn.style.setProperty('opacity', '1', 'important');
        pencilBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="16" height="16"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path></svg>`;
    }
    
    document.querySelectorAll('.key-btn').forEach(btn => {
        btn.classList.remove('control-disabled', 'depleted');
        btn.removeAttribute('disabled');
    });
}

const WELCOME_SEEN_KEY = 'cubiku_welcome_seen_v1';
let isFirstVisitModalOpen = false;

function openRulesModal(isFirstVisit = false) {
  const modal = document.getElementById('rules-modal');
  if (!modal) return;
  isFirstVisitModalOpen = isFirstVisit;
  stopTimer();
  modal.classList.remove('hidden');
}

function closeRulesModal() {
  const modal = document.getElementById('rules-modal');
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  localStorage.setItem(WELCOME_SEEN_KEY, 'true');

  if (!tutorialMode && !isGameComplete) {
    if (isFirstVisitModalOpen) {
      timerSeconds = 0;
      isFirstVisitModalOpen = false;
    }
    startTimer();
  }
}

async function init() {
  repairDOM(); 

  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().then(persistent => {
      console.log(persistent ? "Storage is persistent." : "Storage is temporary.");
    });
  }

  buildGrids();
  loadPreferences();
  loadStats();

  window.addEventListener('storage', (e) => {
    if (e.key === STATS_STORAGE_KEY || e.key === STATS_BACKUP_KEY) {
      loadStats();
    }
  });
  
  const btnNew = document.getElementById('btn-new-game');
  if (btnNew) btnNew.addEventListener('click', newGame);

  const btnMenu = document.getElementById('btn-menu');
  if (btnMenu) btnMenu.addEventListener('click', toggleMenu);

  const btnRestart = document.getElementById('btn-restart');
  if (btnRestart) btnRestart.addEventListener('click', () => {
      if (confirm("Are you sure you want to restart this puzzle from the beginning?")) {
          for (let z = 0; z < 3; z++) {
              for (let y = 0; y < 3; y++) {
                  for (let x = 0; x < 3; x++) {
                      state[z][y][x] = initialGrid[z][y][x];
                  }
              }
          }
          undoStack = [];
          drafts = emptyDrafts();
          isGameComplete = false; 
          clearSelection();
          
          pencilMode = false;
          activeNumber = null;

          document.querySelectorAll('.key-btn').forEach(btn => {
            btn.classList.remove('control-disabled');
          });

          updateKeyboardUI();

          timerSeconds = 0;
          renderState();
          updateDepletion();
          startTimer();
          saveGame();
          showMessage("Puzzle restarted.", "info");
      }
  });

  const timerBar = document.getElementById('timer-bar');
  if (timerBar) {
    timerBar.addEventListener('click', toggleTimerVisibility);
    timerBar.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleTimerVisibility();
      }
    });
  }

  const btnShare = document.getElementById('btn-share');
  if (btnShare) btnShare.addEventListener('click', sharePuzzle);

  const btnSettingsRules = document.getElementById('btn-settings-rules');
  if (btnSettingsRules) {
      btnSettingsRules.addEventListener('click', () => {
          document.getElementById('settings-panel').style.display = 'none';
          openRulesModal(false);
      });
  }

  const rulesModal = document.getElementById('rules-modal');
  const btnCloseRules = document.getElementById('btn-close-rules');
  const btnStartTut = document.getElementById('btn-start-tutorial');
  const btnSkipTut = document.getElementById('btn-skip-tutorial');

  if (btnCloseRules) btnCloseRules.addEventListener('click', closeRulesModal);
  if (btnSkipTut) btnSkipTut.addEventListener('click', closeRulesModal);
  if (btnStartTut) {
      btnStartTut.addEventListener('click', () => {
          isFirstVisitModalOpen = false;
          localStorage.setItem(WELCOME_SEEN_KEY, 'true');
          if (rulesModal) rulesModal.classList.add('hidden');
          startTutorial();
      });
  }
  if (rulesModal) {
      rulesModal.addEventListener('click', (e) => {
          if (e.target === rulesModal) closeRulesModal();
      });
  }

  const btnSettingsReset = document.getElementById('btn-settings-reset-stats');
  if (btnSettingsReset) {
      btnSettingsReset.addEventListener('click', (e) => {
          e.stopPropagation();
          resetStats();
      });
  }

  const diffSelect = document.getElementById('difficulty-select');
  if (diffSelect) {
    diffSelect.addEventListener('change', (e) => {
      currentDifficulty = normalizeDifficulty(e.target.value);
      updateStatsUI();
      savePreferences();
    });
  }

  const themeSelect = document.getElementById('theme-select');
  if (themeSelect) {
    themeSelect.addEventListener('change', (e) => {
      currentTheme = e.target.value;
      document.body.setAttribute('data-theme', currentTheme);
      updateNumberHighlights();
      savePreferences();
    });
  }

  const variantSelect = document.getElementById('variant-select');
  if (variantSelect) {
    variantSelect.value = 'standard';
    variantSelect.addEventListener('change', (e) => {
      if (e.target.value === 'killer') {
        savePreferences();
        try {
          const killerPrefsRaw = localStorage.getItem('killer_cubiku_prefs');
          const killerPrefs = killerPrefsRaw ? JSON.parse(killerPrefsRaw) : {};
          localStorage.setItem('killer_cubiku_prefs', JSON.stringify({
            ...killerPrefs,
            theme: currentTheme,
            mode: currentColorMode,
            sticky: stickyKeysEnabled,
            difficulty: currentDifficulty,
            timerHidden: timerHidden
          }));
        } catch (err) {}
        window.location.href = 'https://xfpqc.github.io/KillerCubiku/';
      }
    });
    window.addEventListener('pageshow', () => {
      variantSelect.value = 'standard';
    });
  }

  const toggleDark = document.getElementById('toggle-dark-mode');
  if (toggleDark) {
    toggleDark.addEventListener('change', (e) => {
      applyColorMode(e.target.checked ? 'dark' : 'light');
      savePreferences();
    });
  }

  const toggleSticky = document.getElementById('toggle-sticky-keys');
  if (toggleSticky) {
    toggleSticky.addEventListener('change', (e) => {
      stickyKeysEnabled = e.target.checked;
      savePreferences();
    });
  }

  document.addEventListener('keydown', (e) => {
      const modal = document.getElementById('rules-modal');
      const isModalOpen = modal && !modal.classList.contains('hidden');

      if (e.key === 'Escape' && isModalOpen) {
          closeRulesModal();
          return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
          e.preventDefault();
          undoLastAction();
          return;
      }

      if (isModalOpen || isGameComplete) return;
      if (e.target.closest('input, select, textarea, #timer-bar, #settings-panel')) return;

      if ((e.code === 'Space' || e.key === ' ') && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          if (!e.repeat) {
              pencilMode = !pencilMode;
              updateKeyboardUI();
              if (selectedCells.size > 0) renderSelection();
          }
          return;
      }

      if (!e.target.closest('.cell') && selectedCells.size > 0) {
          const digit = getDigitFromKeyEvent(e);
          if (digit) {
              e.preventDefault();
              const forcePencil = e.shiftKey;
              const usePencil = pencilMode || forcePencil;
              applyToSelection(digit, forcePencil);
              if (!stickyKeysEnabled && !usePencil && selectedCells.size === 1) {
                  clearSelection();
              } else {
                  renderSelection();
              }
          }
      }
  });

  document.querySelectorAll('.key-btn').forEach(btn => {
    btn.addEventListener('click', (e) => handleKeyboardTap(e.currentTarget.dataset.val));
  });

  document.addEventListener('click', (e) => {
    const settingsPanel = document.getElementById('settings-panel');
    const btnM = document.getElementById('btn-menu');
    if (settingsPanel && settingsPanel.style.display === 'flex') {
      if (!settingsPanel.contains(e.target) && !btnM.contains(e.target)) {
        settingsPanel.style.display = 'none';
      }
    }
  });

  document.addEventListener('pointermove', handleGlobalPointerMove);
  document.addEventListener('pointerup', handleGlobalPointerUp);
  document.addEventListener('pointercancel', handleGlobalPointerUp);

  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.slices-container') && 
        !e.target.closest('.keyboard-container') && 
        !e.target.closest('.top-action-bar') &&
        !e.target.closest('.settings-panel') &&
        !e.target.closest('.modal-overlay')) {
      
      activeNumber = null;
      updateKeyboardUI();
      clearSelection();
      
      if (document.activeElement && document.activeElement.classList.contains('cell')) {
        document.activeElement.blur();
      }
    }
  });

  const urlParams = new URLSearchParams(window.location.search);
  const packedSeed = urlParams.get('p');
  const legacySeed = urlParams.get('b');
  const difficultySeed = urlParams.get('d');
  const decodedDigits = decodeCubikuBoard(packedSeed) ||
    (legacySeed && legacySeed.length === 27 && /^\d{27}$/.test(legacySeed) ? legacySeed : null);

  if (decodedDigits) {
      loadGameFromSeed(decodedDigits, difficultySeed);
      const canonicalCode = encodeCubikuBoard(initialGrid);
      window.history.replaceState({}, document.title, `?p=${canonicalCode}&d=${encodeURIComponent(currentDifficulty)}`);
  } else if (!loadGame()) {
      await newGame();
      if (!localStorage.getItem(WELCOME_SEEN_KEY) && !localStorage.getItem('cubiku_tutorial_complete')) {
          openRulesModal(true);
      }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  init();
});