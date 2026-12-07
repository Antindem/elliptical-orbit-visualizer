/**
 * Keplerian elliptical orbit displacement and state calculation.
 *
 * Implements the exact two-body Keplerian algorithm from the
 * "Calculate Elliptical Orbit Displacement" derivation in SI units
 * (meters, seconds, radians), with the Sun at the origin (0, 0) and
 * perihelion along the +x axis.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.OrbitAlgo = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** Standard solar gravitational parameter G * M_sun (m^3 / s^2). */
  const MU_SUN = 1.3271244e20;

  /** Astronomical Unit in meters (IAU 2012 exact definition). */
  const AU = 1.495978707e11;

  /** Julian day in seconds. */
  const DAY = 86400;

  const TWO_PI = 2 * Math.PI;

  /**
   * Validate orbital parameters common to all functions.
   * @param {number} p Semi-latus rectum (focal parameter) in meters (> 0).
   * @param {number} e Orbital eccentricity (0 <= e < 1).
   */
  function validateOrbitParams(p, e) {
    if (!Number.isFinite(p) || p <= 0) {
      throw new RangeError(`Focal parameter p must be a positive finite number (got ${p}).`);
    }
    if (!Number.isFinite(e) || e < 0 || e >= 1) {
      throw new RangeError(`Eccentricity e must satisfy 0 <= e < 1 for an ellipse (got ${e}).`);
    }
  }

  /**
   * Solve Kepler's equation E - e * sin(E) = M for eccentric anomaly E
   * using Newton-Raphson iteration over range-reduced M in [-pi, pi].
   *
   * @param {number} M Mean anomaly in radians.
   * @param {number} e Eccentricity (0 <= e < 1).
   * @param {number} [tol=1e-12] Convergence tolerance in radians.
   * @param {number} [maxIter=50] Maximum Newton-Raphson iterations.
   * @returns {{ E: number, iterations: number, residual: number }}
   */
  function solveKepler(M, e, tol = 1e-12, maxIter = 50) {
    if (!Number.isFinite(M)) {
      throw new RangeError(`Mean anomaly M must be finite (got ${M}).`);
    }
    if (!Number.isFinite(e) || e < 0 || e >= 1) {
      throw new RangeError(`Eccentricity e must satisfy 0 <= e < 1 (got ${e}).`);
    }

    const k = Math.round(M / TWO_PI);
    const mNorm = M - TWO_PI * k;

    if (e === 0) {
      return { E: mNorm + TWO_PI * k, iterations: 0, residual: 0 };
    }

    let E = mNorm === 0 ? 0 : e < 0.8 ? mNorm : Math.PI * (mNorm >= 0 ? 1 : -1);
    let iterations = 0;

    for (let i = 0; i < maxIter; i++) {
      iterations = i + 1;
      const f = E - e * Math.sin(E) - mNorm;
      const fp = 1 - e * Math.cos(E);
      const correction = f / fp;
      E -= correction;
      if (Math.abs(correction) < tol) {
        break;
      }
    }

    const residual = Math.abs(E - e * Math.sin(E) - mNorm);
    return {
      E: E + TWO_PI * k,
      iterations,
      residual,
    };
  }

  /**
   * Compute initial velocity and exact Keplerian displacement after time dt.
   *
   * @param {number} p Focal parameter (semi-latus rectum) in meters.
   * @param {number} e Eccentricity (0 <= e < 1).
   * @param {number} phi0 Initial true anomaly in radians.
   * @param {number} dt Elapsed time interval in seconds.
   * @param {number} [mu=MU_SUN] Gravitational parameter in m^3/s^2.
   * @returns {object} Initial state, final state, exact displacement, and diagnostics.
   */
  function asteroidStep(p, e, phi0, dt, mu = MU_SUN) {
    validateOrbitParams(p, e);
    if (!Number.isFinite(phi0)) {
      throw new RangeError(`Initial true anomaly phi0 must be finite (got ${phi0}).`);
    }
    if (!Number.isFinite(dt)) {
      throw new RangeError(`Time interval dt must be finite (got ${dt}).`);
    }
    if (!Number.isFinite(mu) || mu <= 0) {
      throw new RangeError(`Gravitational parameter mu must be positive (got ${mu}).`);
    }

    // 1. Initial position in heliocentric polar and Cartesian coordinates
    const cosPhi0 = Math.cos(phi0);
    const sinPhi0 = Math.sin(phi0);
    const r0 = p / (1 + e * cosPhi0);
    const x0 = r0 * cosPhi0;
    const y0 = r0 * sinPhi0;

    // 2. Initial velocity components (radial, transverse, Cartesian)
    const k = Math.sqrt(mu / p);
    const Vr0 = k * e * sinPhi0;
    const Vphi0 = k * (1 + e * cosPhi0);
    const Vx0 = -k * sinPhi0;
    const Vy0 = k * (e + cosPhi0);
    const V0 = Math.hypot(Vx0, Vy0);

    // 3. Elliptical orbital elements
    const beta = Math.sqrt(1 - e * e);
    const a = p / (1 - e * e);
    const b = a * beta;
    const n = Math.sqrt(mu / (a * a * a));
    const period = TWO_PI / n;

    // 4. Initial eccentric and mean anomalies
    const E0 = Math.atan2(beta * sinPhi0, e + cosPhi0);
    const M0 = E0 - e * Math.sin(E0);

    // 5. Advance mean anomaly and solve Kepler's equation
    const M1 = M0 + n * dt;
    const kepler = solveKepler(M1, e);
    const E1 = kepler.E;

    // 6. Final position on the exact same ellipse and final true anomaly
    const cosE1 = Math.cos(E1);
    const sinE1 = Math.sin(E1);
    const x1 = a * (cosE1 - e);
    const y1 = a * beta * sinE1;
    const r1 = Math.hypot(x1, y1);
    const phi1 = Math.atan2(beta * sinE1, cosE1 - e);

    // 7. Numerically stable exact displacement components
    const dE = E1 - E0;
    const Emid = 0.5 * (E1 + E0);
    const sinHalfDE = Math.sin(0.5 * dE);
    const dx = -2 * a * Math.sin(Emid) * sinHalfDE;
    const dy = 2 * a * beta * Math.cos(Emid) * sinHalfDE;
    const ds = Math.hypot(dx, dy);

    // 8. Final velocity components at phi1
    const Vx1 = -k * Math.sin(phi1);
    const Vy1 = k * (e + Math.cos(phi1));
    const V1 = Math.hypot(Vx1, Vy1);

    // 9. Tangent-line approximation for comparison and ellipse equation check
    const xLin = x0 + Vx0 * dt;
    const yLin = y0 + Vy0 * dt;
    const linError = Math.hypot(xLin - x1, yLin - y1);

    const ellipseResidual = Math.abs(
      ((x1 + a * e) * (x1 + a * e)) / (a * a) + (y1 * y1) / (b * b) - 1
    );

    return {
      p,
      e,
      phi0,
      dt,
      mu,
      a,
      b,
      beta,
      n,
      period,
      r0,
      x0,
      y0,
      Vr0,
      Vphi0,
      Vx0,
      Vy0,
      V0,
      E0,
      M0,
      M1,
      E1,
      keplerIterations: kepler.iterations,
      keplerResidual: kepler.residual,
      r1,
      x1,
      y1,
      phi1,
      Vx1,
      Vy1,
      V1,
      dx,
      dy,
      ds,
      xLin,
      yLin,
      linError,
      ellipseResidual,
    };
  }

  /**
   * Sample points along the full elliptical orbit for plotting.
   *
   * @param {number} p Focal parameter in meters.
   * @param {number} e Eccentricity (0 <= e < 1).
   * @param {number} [numPoints=360] Number of sample segments.
   * @returns {Array<{ x: number, y: number }>}
   */
  function sampleOrbit(p, e, numPoints = 360) {
    validateOrbitParams(p, e);
    const beta = Math.sqrt(1 - e * e);
    const a = p / (1 - e * e);
    const points = new Array(numPoints + 1);

    for (let i = 0; i <= numPoints; i++) {
      const E = (TWO_PI * i) / numPoints;
      points[i] = {
        x: a * (Math.cos(E) - e),
        y: a * beta * Math.sin(E),
      };
    }
    return points;
  }

  /**
   * Sample intermediate positions along the exact Keplerian arc from t=0 to t=dt.
   *
   * @param {number} p Focal parameter in meters.
   * @param {number} e Eccentricity (0 <= e < 1).
   * @param {number} phi0 Initial true anomaly in radians.
   * @param {number} dt Time interval in seconds.
   * @param {number} [numSteps=120] Number of arc subdivisions.
   * @param {number} [mu=MU_SUN] Gravitational parameter in m^3/s^2.
   * @returns {Array<{ x: number, y: number, t: number }>}
   */
  function sampleArc(p, e, phi0, dt, numSteps = 120, mu = MU_SUN) {
    validateOrbitParams(p, e);
    const beta = Math.sqrt(1 - e * e);
    const a = p / (1 - e * e);
    const n = Math.sqrt(mu / (a * a * a));
    const E0 = Math.atan2(beta * Math.sin(phi0), e + Math.cos(phi0));
    const M0 = E0 - e * Math.sin(E0);

    const steps = Math.max(1, Math.floor(numSteps));
    const points = new Array(steps + 1);

    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const t = dt * frac;
      const M = M0 + n * t;
      const { E } = solveKepler(M, e);
      points[i] = {
        x: a * (Math.cos(E) - e),
        y: a * beta * Math.sin(E),
        t,
      };
    }
    return points;
  }

  return {
    MU_SUN,
    AU,
    DAY,
    solveKepler,
    asteroidStep,
    sampleOrbit,
    sampleArc,
  };
});
