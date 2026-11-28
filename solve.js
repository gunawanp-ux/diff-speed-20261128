// diff-speed: a fast drop-in for makefun-diff 1.0.0.
//
// run(input) returns makefun-diff's patch of { old, new }, byte for byte.
// The work is Myers's greedy search, run exactly the way makefun-diff
// defines it: the common prefix is kept, then the common suffix of what is
// left; between them the search keeps, on each diagonal, the path reaching
// furthest into the old text, takes the deletion when a deletion and an
// insertion reach the same point, never steps past either text's end, prunes
// no edge diagonal, and follows every run of equal lines as far as it goes;
// the first path to reach both ends is the script.
//
// The speed comes from doing that search without the reference's per-step
// object allocations: lines are interned to small integer ids once, so every
// comparison in the search is one integer compare; the search keeps a single
// Int32Array of furthest-x per depth instead of a linked list of path
// objects, with -1 sentinels at each row's ends so the two (d-1)-points a
// step reads are always in bounds; and the edit script is rebuilt by walking
// those rows back down. The patch is then rendered from the script exactly
// as the format states.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/**
 * A text cut after every "\n": parts are the pieces between the newlines,
 * last the index of the final piece, and hasBare whether that piece is a
 * line of its own (the text does not end in "\n"). The line count is
 * last + (hasBare ? 1 : 0); line i < last carries its "\n", the bare last
 * line does not.
 */
function splitText(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const hasBare = parts[last] !== '';
  return { parts, last, hasBare, n: last + (hasBare ? 1 : 0) };
}

/** Line i of a split text, with its "\n" unless it is the bare last line. */
function lineAt(t, i) {
  return i < t.last ? t.parts[i] + '\n' : t.parts[t.last];
}

/**
 * Map each line of both texts to a small integer id. A line with its "\n"
 * and a bare line of the same words are different lines, so they intern
 * through separate maps that share one counter.
 */
function internBoth(a, b) {
  const mapNl = new Map();
  const mapBare = new Map();
  let nextId = 0;
  const intern = (t) => {
    const ids = new Int32Array(t.n);
    for (let i = 0; i < t.n; i++) {
      // i === t.last only ever holds for the bare last line.
      const map = i === t.last ? mapBare : mapNl;
      const part = t.parts[i];
      let id = map.get(part);
      if (id === undefined) {
        id = nextId++;
        map.set(part, id);
      }
      ids[i] = id;
    }
    return ids;
  };
  return [intern(a), intern(b)];
}

/**
 * The edit script of a into b, as runs [{ kind, count }] in order.
 * a and b are Int32Arrays of line ids. The search is the greedy one the
 * format defines; the rows it keeps are walked back down to rebuild the
 * script, which is the same script the forward search's winning path holds.
 */
function myersRuns(a, b) {
  const N = a.length;
  const M = b.length;
  // Rows are Int32Arrays of length 2d+5; row[t] is the furthest x on
  // diagonal k = t - d - 2, and the two slots at each end are -1 sentinels,
  // so the two (d-1)-points a step reads are always in bounds.
  const rows = [];
  // Depth 0: the snake from the start, diagonal 0.
  let x = 0;
  while (x < N && x < M && a[x] === b[x]) x++;
  const row0 = new Int32Array(5);
  row0[0] = -1;
  row0[1] = -1;
  row0[2] = x;
  row0[3] = -1;
  row0[4] = -1;
  rows.push(row0);
  if (x === N && x === M) return x > 0 ? [{ kind: KEEP, count: x }] : [];

  let D = -1;
  let kEnd = 0;
  const maxD = N + M;
  for (let d = 1; d <= maxD; d++) {
    const row = new Int32Array(2 * d + 5);
    row[0] = -1;
    row[1] = -1;
    row[2 * d + 3] = -1;
    row[2 * d + 4] = -1;
    const prev = rows[d - 1];
    for (let t = 2, k = -d; k <= d; k += 2, t += 2) {
      // The deletion candidate reaches one old line past the furthest
      // (d-1)-point on diagonal k-1, when that point exists and the line
      // is there to delete; the insertion candidate reaches the furthest
      // (d-1)-point on diagonal k+1, when that point exists and a new
      // line is there to insert. -1 marks a candidate that is not there.
      const delPv = prev[t - 2];
      const insPv = prev[t];
      const delX = delPv >= 0 && delPv < N ? delPv + 1 : -1;
      const insX = insPv >= 0 && insPv - (k + 1) < M ? insPv : -1;
      if (delX < 0 && insX < 0) {
        row[t] = -1;
        continue;
      }
      // Furthest into the old text wins; the deletion wins a tie.
      let nx = delX >= insX ? delX : insX;
      let ny = nx - k;
      while (nx < N && ny < M && a[nx] === b[ny]) {
        nx++;
        ny++;
      }
      row[t] = nx;
      if (nx === N && ny === M) {
        D = d;
        kEnd = k;
        break;
      }
    }
    rows.push(row);
    if (D >= 0) break;
  }
  if (D < 0) throw new Error('diff: the search ended without reaching both ends');

  // Walk the rows back down: at each depth the step that reached this
  // point is the same choice the forward pass made, recomputed from the
  // same two (d-1)-points, and the snake behind it is the gap between
  // this point and the point that step started from.
  const rev = [];
  let k = kEnd;
  x = N;
  for (let d = D; d >= 1; d--) {
    const prev = rows[d - 1];
    const t = k + d + 2;
    const delPv = prev[t - 2];
    const insPv = prev[t];
    const delX = delPv >= 0 && delPv < N ? delPv + 1 : -1;
    const insX = insPv >= 0 && insPv - (k + 1) < M ? insPv : -1;
    if (delX >= insX) {
      const snake = x - delPv - 1;
      if (snake > 0) rev.push({ kind: KEEP, count: snake });
      rev.push({ kind: DEL, count: 1 });
      x = delPv;
      k = k - 1;
    } else {
      const snake = x - insPv;
      if (snake > 0) rev.push({ kind: KEEP, count: snake });
      rev.push({ kind: INS, count: 1 });
      x = insPv;
      k = k + 1;
    }
  }
  if (x > 0) rev.push({ kind: KEEP, count: x });
  rev.reverse();
  // Merge runs of one kind that a zero-length keep left adjacent.
  const runs = [];
  for (const r of rev) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** One patch line: its op, the line, a newline, and "%" when the line had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff: the input is { old, new }, two strings');
  }
  const aText = splitText(input.old);
  const bText = splitText(input.new);
  const n = aText.n;
  const m = bText.n;
  const [a, b] = internBoth(aText, bText);

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  for (const r of myersRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix))) runs.push(r);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between
  // two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DEL) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', lineAt(aText, at)));
      for (let i = 0; i < c.dels; i++) out.push(written('-', lineAt(aText, c.o + i)));
      for (let i = 0; i < c.ins; i++) out.push(written('+', lineAt(bText, c.p + i)));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', lineAt(aText, at)));
  }
  return out.join('');
}
