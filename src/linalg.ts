/** Minimal dense linear algebra for small least-squares problems. */

/** Solve A x = b for square A with partial pivoting. Returns null if singular. */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/**
 * Damped minimum-norm Gauss-Newton: find x near x0 with r(x) = 0.
 * `jac` returns the Jacobian rows for the residuals.
 */
export function gaussNewton(
  x0: number[],
  residuals: (x: number[]) => number[],
  jac: (x: number[]) => number[][],
  opts: { iterations?: number; tol?: number } = {},
): { x: number[]; error: number } {
  let x = [...x0];
  let r = residuals(x);
  let err = Math.max(0, ...r.map(Math.abs));
  for (let it = 0; it < (opts.iterations ?? 50) && err > (opts.tol ?? 1e-13); it++) {
    const J = jac(x);
    const k = r.length;
    let lambda = 1e-12;
    let improved = false;
    for (let attempt = 0; attempt < 8 && !improved; attempt++, lambda *= 100) {
      const JJt = Array.from({ length: k }, (_, i) =>
        Array.from({ length: k }, (_, j) => J[i].reduce((s, v, c) => s + v * J[j][c], 0) + (i === j ? lambda : 0)),
      );
      const y = solve(JJt, r.map((v) => -v));
      if (!y) continue;
      const dx = x.map((_, c) => J.reduce((s, row, i) => s + row[c] * y[i], 0));
      const xn = x.map((v, i) => v + dx[i]);
      const rn = residuals(xn);
      const en = Math.max(0, ...rn.map(Math.abs));
      if (en < err) {
        x = xn;
        r = rn;
        err = en;
        improved = true;
      }
    }
    if (!improved) break;
  }
  return { x, error: err };
}

/** Deterministic pseudo-random numbers (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Nelder-Mead maximization of f over R^n. */
export function nelderMeadMax(f: (x: number[]) => number, x0: number[], step: number[], iterations = 300): { x: number[]; value: number } {
  const n = x0.length;
  let simplex = [x0, ...step.map((s, i) => x0.map((v, j) => (i === j ? v + s : v)))];
  let values = simplex.map(f);
  for (let it = 0; it < iterations; it++) {
    const order = values.map((v, i) => i).sort((a, b) => values[b] - values[a]);
    simplex = order.map((i) => simplex[i]);
    values = order.map((i) => values[i]);
    const centroid = x0.map((_, j) => simplex.slice(0, n).reduce((s, p) => s + p[j], 0) / n);
    const worst = simplex[n];
    const at = (t: number) => centroid.map((c, j) => c + t * (worst[j] - c));
    const xr = at(-1);
    const fr = f(xr);
    if (fr > values[0]) {
      const xe = at(-2);
      const fe = f(xe);
      [simplex[n], values[n]] = fe > fr ? [xe, fe] : [xr, fr];
    } else if (fr > values[n - 1]) {
      [simplex[n], values[n]] = [xr, fr];
    } else {
      const xc = at(0.5);
      const fc = f(xc);
      if (fc > values[n]) {
        [simplex[n], values[n]] = [xc, fc];
      } else {
        for (let i = 1; i <= n; i++) {
          simplex[i] = simplex[i].map((v, j) => simplex[0][j] + 0.5 * (v - simplex[0][j]));
          values[i] = f(simplex[i]);
        }
      }
    }
    const spread = Math.max(...simplex.map((p) => Math.max(...p.map((v, j) => Math.abs(v - simplex[0][j])))));
    if (spread < 1e-12) break;
  }
  const best = values.indexOf(Math.max(...values));
  return { x: simplex[best], value: values[best] };
}
