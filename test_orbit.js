'use strict';

const assert = require('assert');
const {
  MU_SUN,
  AU,
  DAY,
  solveKepler,
  asteroidStep,
  sampleOrbit,
  sampleArc,
} = require('./orbit.js');

function assertNear(actual, expected, tol, label) {
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= tol,
    `${label}: expected ${expected}, got ${actual} (|diff| = ${diff} > ${tol})`
  );
}

function assertRelNear(actual, expected, relTol, label) {
  const denom = Math.max(Math.abs(expected), 1e-30);
  const relErr = Math.abs(actual - expected) / denom;
  assert.ok(
    relErr <= relTol,
    `${label}: expected ${expected}, got ${actual} (relErr = ${relErr} > ${relTol})`
  );
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// 1. Vis-viva equation and specific angular momentum conservation
test('Vis-viva equation and specific angular momentum across eccentricities and angles', () => {
  const eccentricities = [0, 0.08, 0.35, 0.78, 0.9];
  const anglesDeg = [0, 27, 90, 143, 180, 225, 315];
  const p = 2.6 * AU;

  for (const e of eccentricities) {
    for (const deg of anglesDeg) {
      const phi0 = (deg * Math.PI) / 180;
      const res = asteroidStep(p, e, phi0, 100 * DAY);

      // Vis-viva: V0^2 = mu * (2/r0 - 1/a)
      const vSq = res.Vx0 * res.Vx0 + res.Vy0 * res.Vy0;
      const visViva = MU_SUN * (2 / res.r0 - 1 / res.a);
      assertRelNear(vSq, visViva, 1e-13, `Vis-viva (e=${e}, phi0=${deg})`);

      // Specific angular momentum: h = x0*Vy0 - y0*Vx0 = sqrt(mu*p)
      const hActual = res.x0 * res.Vy0 - res.y0 * res.Vx0;
      const hExpected = Math.sqrt(MU_SUN * p);
      assertRelNear(hActual, hExpected, 1e-13, `Angular momentum h0 (e=${e}, phi0=${deg})`);

      // Also verify at final point (x1, y1, Vx1, Vy1)
      const hFinal = res.x1 * res.Vy1 - res.y1 * res.Vx1;
      assertRelNear(hFinal, hExpected, 1e-12, `Angular momentum h1 (e=${e}, phi0=${deg})`);
    }
  }
});

// 2. Ellipse residual < 1e-12 across eccentricities and dt scales
test('Final position stays on the exact ellipse across eccentricities and dt scales', () => {
  const cases = [
    { name: 'circular', p: 2.5 * AU, e: 0.0, phi0: 0.7 },
    { name: 'main-belt', p: 2.7 * AU, e: 0.15, phi0: 1.1 },
    { name: 'high-ecc', p: 1.4 * AU, e: 0.9, phi0: 2.3 },
  ];

  for (const c of cases) {
    const a = c.p / (1 - c.e * c.e);
    const n = Math.sqrt(MU_SUN / (a * a * a));
    const T = (2 * Math.PI) / n;
    const dts = [1, 180 * DAY, T, 3.7 * T, -250 * DAY];

    for (const dt of dts) {
      const res = asteroidStep(c.p, c.e, c.phi0, dt);
      assert.ok(
        res.ellipseResidual < 1e-12,
        `${c.name} dt=${dt}: ellipseResidual=${res.ellipseResidual} >= 1e-12`
      );
      assert.ok(
        res.keplerResidual < 1e-12,
        `${c.name} dt=${dt}: keplerResidual=${res.keplerResidual} >= 1e-12`
      );
    }
  }
});

// 3. Exact periodicity after one orbital period T
test('Exact periodicity after dt = T', () => {
  const cases = [
    { p: 2.75 * AU, e: 0.08, phi0: 0.6 },
    { p: 2.0 * AU, e: 0.55, phi0: 2.8 },
    { p: 1.5 * AU, e: 0.9, phi0: Math.PI },
  ];

  for (const c of cases) {
    const init = asteroidStep(c.p, c.e, c.phi0, 0);
    const full = asteroidStep(c.p, c.e, c.phi0, init.period);
    assertNear(full.dx, 0, 1e-3, `Periodicity dx (e=${c.e})`);
    assertNear(full.dy, 0, 1e-3, `Periodicity dy (e=${c.e})`);
    assertNear(full.x1, full.x0, 1e-3, `Periodicity x1==x0 (e=${c.e})`);
    assertNear(full.y1, full.y0, 1e-3, `Periodicity y1==y0 (e=${c.e})`);
  }
});

// 4. Consistency between stable half-angle dx, dy and x1 - x0, y1 - y0
test('Consistency between half-angle displacement and coordinate difference', () => {
  const cases = [
    { p: 2.75 * AU, e: 0.08, phi0: 0.5, dt: 180 * DAY },
    { p: 1.8 * AU, e: 0.65, phi0: 4.1, dt: 95 * DAY },
    { p: 1.2 * AU, e: 0.9, phi0: 0.1, dt: -400 * DAY },
  ];

  for (const c of cases) {
    const res = asteroidStep(c.p, c.e, c.phi0, c.dt);
    assertNear(res.dx, res.x1 - res.x0, 1e-2, `dx vs x1-x0 (e=${c.e})`);
    assertNear(res.dy, res.y1 - res.y0, 1e-2, `dy vs y1-y0 (e=${c.e})`);
  }
});

// 5. Small-dt limit: dx/dt -> Vx0 and dy/dt -> Vy0
test('Small-dt limit matches instantaneous initial velocity Vx0, Vy0', () => {
  const dt = 0.01; // seconds
  const cases = [
    { p: 2.75 * AU, e: 0.08, phi0: 0.6 },
    { p: 2.1 * AU, e: 0.45, phi0: 1.9 },
    { p: 1.5 * AU, e: 0.85, phi0: 3.1 },
  ];

  for (const c of cases) {
    const res = asteroidStep(c.p, c.e, c.phi0, dt);
    assertRelNear(res.dx / dt, res.Vx0, 1e-5, `dx/dt vs Vx0 (e=${c.e})`);
    assertRelNear(res.dy / dt, res.Vy0, 1e-5, `dy/dt vs Vy0 (e=${c.e})`);
  }
});

// 6. Step composition: 10 sequential steps of 30d match 1 step of 300d
test('Step composition across 10 sequential 30-day steps equals single 300-day step', () => {
  const p = 2.4 * AU;
  const e = 0.35;
  const phi0 = 0.7;
  const stepDt = 30 * DAY;

  let currentPhi = phi0;
  let totalDx = 0;
  let totalDy = 0;
  let lastStep = null;

  for (let i = 0; i < 10; i++) {
    lastStep = asteroidStep(p, e, currentPhi, stepDt);
    totalDx += lastStep.dx;
    totalDy += lastStep.dy;
    currentPhi = lastStep.phi1;
  }

  const single = asteroidStep(p, e, phi0, 300 * DAY);

  assertNear(lastStep.x1, single.x1, 1e-3, 'Composed x1 vs single 300d x1');
  assertNear(lastStep.y1, single.y1, 1e-3, 'Composed y1 vs single 300d y1');
  assertNear(totalDx, single.dx, 1e-3, 'Composed sum(dx) vs single 300d dx');
  assertNear(totalDy, single.dy, 1e-3, 'Composed sum(dy) vs single 300d dy');
});

// 7. Helper coverage: solveKepler range reduction, sampleOrbit, sampleArc, validation
test('Helper functions solveKepler, sampleOrbit, sampleArc, and parameter validation', () => {
  const k = solveKepler(100 * Math.PI + 1.2, 0.92);
  assert.ok(k.residual < 1e-12, `solveKepler high-e large-M residual=${k.residual}`);

  const orbit = sampleOrbit(2.5 * AU, 0.3, 180);
  assert.strictEqual(orbit.length, 181);
  assertNear(orbit[0].x, orbit[180].x, 1e-3, 'sampleOrbit closes in x');
  assertNear(orbit[0].y, orbit[180].y, 1e-3, 'sampleOrbit closes in y');

  const arc = sampleArc(2.5 * AU, 0.3, 0.5, 100 * DAY, 40);
  const direct = asteroidStep(2.5 * AU, 0.3, 0.5, 100 * DAY);
  assert.strictEqual(arc.length, 41);
  assertNear(arc[0].x, direct.x0, 1e-3, 'sampleArc start x');
  assertNear(arc[40].x, direct.x1, 1e-3, 'sampleArc end x');
  assertNear(arc[40].y, direct.y1, 1e-3, 'sampleArc end y');

  assert.throws(() => asteroidStep(-1, 0.2, 0, 10), RangeError);
  assert.throws(() => asteroidStep(AU, 1.0, 0, 10), RangeError);
  assert.throws(() => asteroidStep(AU, -0.1, 0, 10), RangeError);
});

console.log(`\nAll ${passed} test groups passed.`);
