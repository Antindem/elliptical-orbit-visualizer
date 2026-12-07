(function () {
  'use strict';

  const { AU, DAY, MU_SUN, asteroidStep, sampleOrbit, sampleArc } = window.OrbitAlgo;

  const PRESETS = {
    ceres: { pAU: 2.75, e: 0.08, phi0Deg: 35, dtDays: 180 },
    eccentricBelt: { pAU: 2.4, e: 0.35, phi0Deg: 40, dtDays: 180 },
    highEcc: { pAU: 1.2, e: 0.78, phi0Deg: 30, dtDays: 120 },
    circular: { pAU: 2.5, e: 0.0, phi0Deg: 45, dtDays: 200 },
  };

  const state = {
    pAU: PRESETS.ceres.pAU,
    e: PRESETS.ceres.e,
    phi0Deg: PRESETS.ceres.phi0Deg,
    dtDays: PRESETS.ceres.dtDays,
    activePreset: 'ceres',
    playing: false,
    speed: 1,
    layers: {
      displacement: true,
      velocity: true,
      tangent: true,
      sector: true,
      grid: true,
    },
  };

  // DOM references
  const canvas = document.getElementById('orbitCanvas');
  const canvasWrapper = document.getElementById('canvasWrapper');
  const ctx = canvas.getContext('2d');
  const errorBanner = document.getElementById('errorBanner');

  const controls = {
    p: { range: document.getElementById('range_p'), num: document.getElementById('input_p') },
    e: { range: document.getElementById('range_e'), num: document.getElementById('input_e') },
    phi0: { range: document.getElementById('range_phi0'), num: document.getElementById('input_phi0') },
    dt: { range: document.getElementById('range_dt'), num: document.getElementById('input_dt') },
  };

  const btnPlayPause = document.getElementById('btnPlayPause');
  const selectSpeed = document.getElementById('selectSpeed');
  const btnStep = document.getElementById('btnStep');
  const btnReset = document.getElementById('btnReset');
  const presetButtons = Array.from(document.querySelectorAll('#presetButtons .btn-preset'));

  const layerInputs = {
    displacement: document.getElementById('toggle_displacement'),
    velocity: document.getElementById('toggle_velocity'),
    tangent: document.getElementById('toggle_tangent'),
    sector: document.getElementById('toggle_sector'),
    grid: document.getElementById('toggle_grid'),
  };

  const outputs = {
    r0AU: document.getElementById('out_r0_au'),
    r0Km: document.getElementById('out_r0_km'),
    xy0AU: document.getElementById('out_xy0_au'),
    xy0Km: document.getElementById('out_xy0_km'),
    vxy0Kms: document.getElementById('out_vxy0_kms'),
    vxy0Ms: document.getElementById('out_vxy0_ms'),
    v0Kms: document.getElementById('out_v0_kms'),
    v0Ms: document.getElementById('out_v0_ms'),
    dxyAU: document.getElementById('out_dxy_au'),
    dxyKm: document.getElementById('out_dxy_km'),
    dsAU: document.getElementById('out_ds_au'),
    dsKm: document.getElementById('out_ds_km'),
    xy1AU: document.getElementById('out_xy1_au'),
    xy1Km: document.getElementById('out_xy1_km'),
    phi1Deg: document.getElementById('out_phi1_deg'),
    phi1Rad: document.getElementById('out_phi1_rad'),
    abAU: document.getElementById('out_ab_au'),
    period: document.getElementById('out_period'),
    E01: document.getElementById('out_E01'),
    keplerIter: document.getElementById('out_kepler_iter'),
    ellipseRes: document.getElementById('out_ellipse_res'),
    linErrAU: document.getElementById('out_lin_err_au'),
    linErrKm: document.getElementById('out_lin_err_km'),
  };

  let lastFrameTime = null;
  let rafId = null;

  function degToRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function radToDeg(rad) {
    return (rad * 180) / Math.PI;
  }

  function normalizeDeg(deg) {
    const m = deg % 360;
    return m < 0 ? m + 360 : m;
  }

  function formatKm(meters) {
    const km = meters / 1000;
    const abs = Math.abs(km);
    if (abs >= 1e7) {
      return `${(km / 1e6).toFixed(3)}×10⁶ km`;
    }
    if (abs >= 1e4) {
      return `${km.toLocaleString('en-US', { maximumFractionDigits: 0 })} km`;
    }
    return `${km.toLocaleString('en-US', { maximumFractionDigits: 1 })} km`;
  }

  function formatSci(val) {
    if (val === 0) return '0.00e+0';
    return val.toExponential(2);
  }

  function syncControlInputs() {
    controls.p.range.value = state.pAU;
    controls.p.num.value = Number(state.pAU.toFixed(3));
    controls.e.range.value = state.e;
    controls.e.num.value = Number(state.e.toFixed(4));
    controls.phi0.range.value = state.phi0Deg;
    controls.phi0.num.value = Number(state.phi0Deg.toFixed(2));
    controls.dt.range.value = state.dtDays;
    controls.dt.num.value = Number(state.dtDays.toFixed(1));

    presetButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === state.activePreset);
    });
  }

  function showError(message) {
    if (message) {
      errorBanner.textContent = message;
      errorBanner.classList.add('visible');
    } else {
      errorBanner.textContent = '';
      errorBanner.classList.remove('visible');
    }
  }

  function resizeCanvas() {
    const rect = canvasWrapper.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = Math.max(1, Math.floor(rect.width * dpr));
    const height = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return { cssWidth: rect.width, cssHeight: rect.height, dpr };
  }

  function chooseGridStepAU(spanAU) {
    const candidates = [0.2, 0.5, 1, 2, 5, 10, 20, 50];
    for (const step of candidates) {
      if (spanAU / step <= 9) return step;
    }
    return 100;
  }

  function drawArrow(ctx, x1, y1, x2, y2, color, lineWidth = 2, headLen = 9, dashed = false) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1.5) return;

    const angle = Math.atan2(dy, dx);
    const actualHead = Math.min(headLen, len * 0.45);

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (dashed) {
      ctx.setLineDash([6, 5]);
    }

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2 - Math.cos(angle) * (actualHead * 0.6), y2 - Math.sin(angle) * (actualHead * 0.6));
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - actualHead * Math.cos(angle - Math.PI / 7),
      y2 - actualHead * Math.sin(angle - Math.PI / 7)
    );
    ctx.lineTo(
      x2 - actualHead * Math.cos(angle + Math.PI / 7),
      y2 - actualHead * Math.sin(angle + Math.PI / 7)
    );
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /**
   * Clip segment (x1, y1) -> (x2, y2) to rectangle [minX, maxX] x [minY, maxY]
   * using Liang-Barsky, returning clipped endpoint or null if completely outside.
   */
  function clipEndpointToRect(x1, y1, x2, y2, minX, minY, maxX, maxY) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    let t0 = 0;
    let t1 = 1;
    const checks = [
      [-dx, x1 - minX],
      [dx, maxX - x1],
      [-dy, y1 - minY],
      [dy, maxY - y1],
    ];
    for (const [p, q] of checks) {
      if (p === 0) {
        if (q < 0) return null;
      } else {
        const r = q / p;
        if (p < 0) {
          if (r > t1) return null;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return null;
          if (r < t1) t1 = r;
        }
      }
    }
    return {
      x: x1 + t1 * dx,
      y: y1 + t1 * dy,
      clipped: t1 < 1,
    };
  }

  function drawLegend(ctx, width, layers) {
    const items = [
      { color: '#fbbf24', label: 'Sun (Focus)' },
      { color: '#60a5fa', label: 'Keplerian Ellipse' },
      { color: '#38bdf8', label: 'P₀ & Velocity V₀', enabled: true },
      { color: '#34d399', label: 'P₁ & Exact ds₁', enabled: layers.displacement },
      { color: '#fb7185', label: 'Tangent r₀ + V₀ dt', enabled: layers.tangent },
      { color: '#a78bfa', label: 'Swept Sector', enabled: layers.sector },
    ].filter((item) => item.enabled !== false);

    const padX = 12;
    const padY = 9;
    const rowH = 18;
    const boxW = 166;
    const boxH = padY * 2 + items.length * rowH;
    const x = 14;
    const y = 14;

    ctx.save();
    ctx.fillStyle = 'rgba(8, 13, 25, 0.78)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, 9);
    ctx.fill();
    ctx.stroke();

    ctx.font = '500 11.5px "Inter", "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';

    items.forEach((item, idx) => {
      const iy = y + padY + idx * rowH + rowH / 2;
      ctx.fillStyle = item.color;
      ctx.beginPath();
      ctx.arc(x + padX + 4, iy, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(item.label, x + padX + 14, iy);
    });
    ctx.restore();
  }

  function drawHudTag(ctx, width, result) {
    const periodDays = result.period / DAY;
    const orbits = state.dtDays / periodDays;
    const text = `dt = ${state.dtDays.toFixed(0)} d (${orbits.toFixed(2)} T)`;

    ctx.save();
    ctx.font = '600 11.5px "JetBrains Mono", Consolas, monospace';
    const textW = ctx.measureText(text).width;
    const boxW = textW + 22;
    const boxH = 26;
    const x = width - boxW - 14;
    const y = 14;

    ctx.fillStyle = 'rgba(8, 13, 25, 0.78)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#bae6fd';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 11, y + boxH / 2);
    ctx.restore();
  }

  function renderTelemetry(result) {
    const phi1Deg = normalizeDeg(radToDeg(result.phi1));

    outputs.r0AU.textContent = `${(result.r0 / AU).toFixed(4)} AU`;
    outputs.r0Km.textContent = formatKm(result.r0);

    outputs.xy0AU.textContent = `(${(result.x0 / AU).toFixed(4)}, ${(result.y0 / AU).toFixed(4)}) AU`;
    outputs.xy0Km.textContent = `(${formatKm(result.x0)}, ${formatKm(result.y0)})`;

    outputs.vxy0Kms.textContent = `(${(result.Vx0 / 1000).toFixed(3)}, ${(result.Vy0 / 1000).toFixed(3)}) km/s`;
    outputs.vxy0Ms.textContent = `(${Math.round(result.Vx0).toLocaleString('en-US')}, ${Math.round(result.Vy0).toLocaleString('en-US')}) m/s`;

    outputs.v0Kms.textContent = `${(result.V0 / 1000).toFixed(4)} km/s`;
    outputs.v0Ms.textContent = `${Math.round(result.V0).toLocaleString('en-US')} m/s`;

    outputs.dxyAU.textContent = `(${(result.dx / AU).toFixed(4)}, ${(result.dy / AU).toFixed(4)}) AU`;
    outputs.dxyKm.textContent = `(${formatKm(result.dx)}, ${formatKm(result.dy)})`;

    outputs.dsAU.textContent = `${(result.ds / AU).toFixed(4)} AU`;
    outputs.dsKm.textContent = formatKm(result.ds);

    outputs.xy1AU.textContent = `(${(result.x1 / AU).toFixed(4)}, ${(result.y1 / AU).toFixed(4)}) AU`;
    outputs.xy1Km.textContent = `(${formatKm(result.x1)}, ${formatKm(result.y1)})`;

    outputs.phi1Deg.textContent = `${phi1Deg.toFixed(2)}°`;
    outputs.phi1Rad.textContent = `${result.phi1.toFixed(4)} rad`;

    outputs.abAU.textContent = `a=${(result.a / AU).toFixed(3)}, b=${(result.b / AU).toFixed(3)} AU`;
    const periodDays = result.period / DAY;
    outputs.period.textContent = `T = ${periodDays.toFixed(1)} d (${(periodDays / 365.25).toFixed(2)} yr)`;

    outputs.E01.textContent = `${result.E0.toFixed(4)} → ${result.E1.toFixed(4)} rad`;
    outputs.keplerIter.textContent = `${result.keplerIterations} NR iters (res ${formatSci(result.keplerResidual)})`;

    outputs.ellipseRes.textContent = formatSci(result.ellipseResidual);

    outputs.linErrAU.textContent = `${(result.linError / AU).toFixed(4)} AU`;
    outputs.linErrKm.textContent = formatKm(result.linError);
  }

  function render() {
    const p = state.pAU * AU;
    const e = state.e;
    const phi0 = degToRad(state.phi0Deg);
    const dt = state.dtDays * DAY;

    let result;
    try {
      result = asteroidStep(p, e, phi0, dt, MU_SUN);
      showError('');
    } catch (err) {
      showError(err.message);
      return;
    }

    renderTelemetry(result);

    const { cssWidth: W, cssHeight: H, dpr } = resizeCanvas();
    ctx.save();
    ctx.scale(dpr, dpr);

    // Background clear
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, W, H);

    // Ellipse extent in AU
    const aAU = result.a / AU;
    const bAU = result.b / AU;
    const minX = -aAU * (1 + e);
    const maxX = aAU * (1 - e);
    const minY = -bAU;
    const maxY = bAU;

    const worldW = Math.max(maxX - minX, 0.5);
    const worldH = Math.max(maxY - minY, 0.5);
    const centerX = 0.5 * (minX + maxX);
    const centerY = 0.5 * (minY + maxY);

    const padPx = 56;
    const availW = Math.max(W - padPx * 2, 100);
    const availH = Math.max(H - padPx * 2, 100);
    const pxPerAU = Math.min(availW / worldW, availH / worldH);

    function toScreen(xMeters, yMeters) {
      const xAU = xMeters / AU;
      const yAU = yMeters / AU;
      return {
        x: W * 0.5 + (xAU - centerX) * pxPerAU,
        y: H * 0.5 - (yAU - centerY) * pxPerAU,
      };
    }

    const sunPt = toScreen(0, 0);

    // 1. AU Grid & Cartesian Axes
    if (state.layers.grid) {
      const leftAU = centerX - (W * 0.5) / pxPerAU;
      const rightAU = centerX + (W * 0.5) / pxPerAU;
      const bottomAU = centerY - (H * 0.5) / pxPerAU;
      const topAU = centerY + (H * 0.5) / pxPerAU;
      const stepAU = chooseGridStepAU(Math.max(rightAU - leftAU, topAU - bottomAU));

      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
      ctx.lineWidth = 1;
      ctx.font = '500 10.5px "JetBrains Mono", Consolas, monospace';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';

      const startGx = Math.ceil(leftAU / stepAU) * stepAU;
      for (let gx = startGx; gx <= rightAU; gx += stepAU) {
        const sx = W * 0.5 + (gx - centerX) * pxPerAU;
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, H);
        ctx.stroke();

        if (Math.abs(gx) > 1e-6) {
          ctx.fillText(`${Number(gx.toFixed(2))} AU`, sx + 4, sunPt.y - 5);
        }
      }

      const startGy = Math.ceil(bottomAU / stepAU) * stepAU;
      for (let gy = startGy; gy <= topAU; gy += stepAU) {
        const sy = H * 0.5 - (gy - centerY) * pxPerAU;
        ctx.beginPath();
        ctx.moveTo(0, sy);
        ctx.lineTo(W, sy);
        ctx.stroke();

        if (Math.abs(gy) > 1e-6) {
          ctx.fillText(`${Number(gy.toFixed(2))}`, sunPt.x + 6, sy - 4);
        }
      }

      // Main +x (perihelion) and +y axes through Sun
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(0, sunPt.y);
      ctx.lineTo(W, sunPt.y);
      ctx.moveTo(sunPt.x, 0);
      ctx.lineTo(sunPt.x, H);
      ctx.stroke();

      ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
      ctx.fillText('+x (perihelion)', W - 108, sunPt.y + 14);
      ctx.fillText('+y', sunPt.x + 8, 28);
      ctx.restore();
    }

    // 2. Full elliptical orbit
    const orbitPts = sampleOrbit(p, e, 360);
    ctx.save();
    ctx.strokeStyle = 'rgba(96, 165, 250, 0.52)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    orbitPts.forEach((pt, idx) => {
      const s = toScreen(pt.x, pt.y);
      if (idx === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // Perihelion and Aphelion ticks
    const periPt = toScreen(result.a * (1 - e), 0);
    const aphPt = toScreen(-result.a * (1 + e), 0);
    ctx.save();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
    ctx.font = '500 10.5px "JetBrains Mono", Consolas, monospace';
    [
      { pt: periPt, label: 'q (perihelion)', dx: -36, dy: 16 },
      { pt: aphPt, label: 'Q (aphelion)', dx: -32, dy: 16 },
    ].forEach(({ pt, label, dx, dy }) => {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
      ctx.fill();
      if (e > 0.01) {
        ctx.fillText(label, pt.x + dx, pt.y + dy);
      }
    });
    ctx.restore();

    // 3. Swept sector & exact Keplerian arc from P0 to P1
    const arcSteps = Math.max(48, Math.min(360, Math.ceil((Math.abs(dt) / result.period) * 180) + 48));
    const arcPts = sampleArc(p, e, phi0, dt, arcSteps, MU_SUN);

    if (state.layers.sector && Math.abs(dt) > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(167, 139, 250, 0.14)';
      ctx.beginPath();
      ctx.moveTo(sunPt.x, sunPt.y);
      arcPts.forEach((pt) => {
        const s = toScreen(pt.x, pt.y);
        ctx.lineTo(s.x, s.y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Highlighted exact arc along the ellipse
    if (Math.abs(dt) > 0) {
      ctx.save();
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      arcPts.forEach((pt, idx) => {
        const s = toScreen(pt.x, pt.y);
        if (idx === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.stroke();
      ctx.restore();
    }

    const p0Screen = toScreen(result.x0, result.y0);
    const p1Screen = toScreen(result.x1, result.y1);

    // Subtle radius vectors r0 and r1
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sunPt.x, sunPt.y);
    ctx.lineTo(p0Screen.x, p0Screen.y);
    ctx.moveTo(sunPt.x, sunPt.y);
    ctx.lineTo(p1Screen.x, p1Screen.y);
    ctx.stroke();
    ctx.restore();

    // 4. Tangent approximation vector r0 + V0 * dt
    if (state.layers.tangent && Math.abs(dt) > 0) {
      const pLinScreen = toScreen(result.xLin, result.yLin);
      const clipped = clipEndpointToRect(
        p0Screen.x,
        p0Screen.y,
        pLinScreen.x,
        pLinScreen.y,
        12,
        12,
        W - 12,
        H - 12
      );

      if (clipped) {
        drawArrow(ctx, p0Screen.x, p0Screen.y, clipped.x, clipped.y, '#fb7185', 2, 9, true);

        if (!clipped.clipped) {
          // Dotted error connector between exact P1 and tangent P_lin
          ctx.save();
          ctx.strokeStyle = 'rgba(251, 113, 133, 0.42)';
          ctx.setLineDash([2, 3]);
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.moveTo(p1Screen.x, p1Screen.y);
          ctx.lineTo(pLinScreen.x, pLinScreen.y);
          ctx.stroke();
          ctx.restore();

          ctx.save();
          ctx.fillStyle = '#fb7185';
          ctx.beginPath();
          ctx.arc(pLinScreen.x, pLinScreen.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.font = '600 11px "JetBrains Mono", Consolas, monospace';
          ctx.fillText('r₀ + V₀dt', pLinScreen.x + 8, pLinScreen.y - 6);
          ctx.restore();
        } else {
          ctx.save();
          ctx.fillStyle = '#fda4af';
          ctx.font = '600 10.5px "JetBrains Mono", Consolas, monospace';
          ctx.fillText('r₀ + V₀dt (off-view)', Math.min(W - 125, Math.max(12, clipped.x - 45)), Math.min(H - 12, Math.max(22, clipped.y - 8)));
          ctx.restore();
        }
      }
    }

    // 5. Exact displacement vector ds_1 from P0 to P1
    if (state.layers.displacement && result.ds > 0) {
      drawArrow(ctx, p0Screen.x, p0Screen.y, p1Screen.x, p1Screen.y, '#34d399', 2.4, 10, false);
    }

    // 6. Initial velocity vector V0 tangent at P0
    if (state.layers.velocity && result.V0 > 0) {
      // Visual scaling: scale relative to orbit characteristic speed sqrt(mu / a)
      const vChar = Math.sqrt(MU_SUN / result.a);
      const arrowPx = Math.min(115, Math.max(42, (result.V0 / vChar) * 64));
      const vxNorm = result.Vx0 / result.V0;
      const vyNorm = result.Vy0 / result.V0;
      const tipX = p0Screen.x + vxNorm * arrowPx;
      const tipY = p0Screen.y - vyNorm * arrowPx;
      drawArrow(ctx, p0Screen.x, p0Screen.y, tipX, tipY, '#38bdf8', 2.4, 9.5, false);

      ctx.save();
      ctx.fillStyle = '#38bdf8';
      ctx.font = '600 11.5px "JetBrains Mono", Consolas, monospace';
      ctx.fillText('V₀', tipX + 6, tipY - 4);
      ctx.restore();
    }

    // 7. Sun at focus (0, 0)
    ctx.save();
    const sunGlow = ctx.createRadialGradient(sunPt.x, sunPt.y, 2, sunPt.x, sunPt.y, 24);
    sunGlow.addColorStop(0, 'rgba(253, 224, 71, 0.95)');
    sunGlow.addColorStop(0.35, 'rgba(251, 191, 36, 0.45)');
    sunGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = sunGlow;
    ctx.beginPath();
    ctx.arc(sunPt.x, sunPt.y, 24, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(sunPt.x, sunPt.y, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.font = '600 11px "Inter", sans-serif';
    ctx.fillText('Sun', sunPt.x + 10, sunPt.y + 14);
    ctx.restore();

    // 8. Asteroid markers P0 and P1
    ctx.save();
    // P0
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#070b14';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p0Screen.x, p0Screen.y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.font = '700 12px "JetBrains Mono", Consolas, monospace';
    ctx.fillText('P₀', p0Screen.x + 9, p0Screen.y + 15);

    // P1
    ctx.fillStyle = '#34d399';
    ctx.beginPath();
    ctx.arc(p1Screen.x, p1Screen.y, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#d1fae5';
    ctx.fillText('P₁', p1Screen.x + 9, p1Screen.y - 8);
    ctx.restore();

    // 9. Legend & HUD
    drawLegend(ctx, W, state.layers);
    drawHudTag(ctx, W, result);

    ctx.restore();
  }

  function bindRangeAndNumber(key, stateProp, minVal, maxVal) {
    const { range, num } = controls[key];

    range.addEventListener('input', () => {
      state[stateProp] = parseFloat(range.value);
      state.activePreset = null;
      syncControlInputs();
      render();
    });

    num.addEventListener('input', () => {
      const parsed = parseFloat(num.value);
      if (Number.isNaN(parsed)) return;
      const clamped = Math.min(maxVal, Math.max(minVal, parsed));
      state[stateProp] = clamped;
      state.activePreset = null;
      range.value = clamped;
      presetButtons.forEach((b) => b.classList.remove('active'));
      render();
    });

    num.addEventListener('blur', () => {
      syncControlInputs();
      render();
    });
  }

  function setPlaying(shouldPlay) {
    state.playing = shouldPlay;
    btnPlayPause.textContent = shouldPlay ? 'Pause' : 'Play dt';
    btnPlayPause.classList.toggle('playing', shouldPlay);

    if (shouldPlay) {
      lastFrameTime = null;
      if (!rafId) {
        rafId = requestAnimationFrame(tick);
      }
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function tick(timestamp) {
    if (!state.playing) {
      rafId = null;
      return;
    }
    if (lastFrameTime !== null) {
      const dtSec = Math.min((timestamp - lastFrameTime) / 1000, 0.05);
      state.dtDays += dtSec * 120 * state.speed;
      if (state.dtDays > 1500) {
        state.dtDays = 0;
      }
      syncControlInputs();
      render();
    }
    lastFrameTime = timestamp;
    rafId = requestAnimationFrame(tick);
  }

  function applyPreset(presetKey) {
    const preset = PRESETS[presetKey];
    if (!preset) return;
    state.pAU = preset.pAU;
    state.e = preset.e;
    state.phi0Deg = preset.phi0Deg;
    state.dtDays = preset.dtDays;
    state.activePreset = presetKey;
    syncControlInputs();
    render();
  }

  // Event bindings
  bindRangeAndNumber('p', 'pAU', 0.3, 5.5);
  bindRangeAndNumber('e', 'e', 0, 0.95);
  bindRangeAndNumber('phi0', 'phi0Deg', 0, 360);
  bindRangeAndNumber('dt', 'dtDays', -1500, 1500);

  presetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      setPlaying(false);
      applyPreset(btn.dataset.preset);
    });
  });

  btnPlayPause.addEventListener('click', () => {
    setPlaying(!state.playing);
  });

  selectSpeed.addEventListener('change', () => {
    state.speed = parseFloat(selectSpeed.value) || 1;
  });

  btnStep.addEventListener('click', () => {
    try {
      const res = asteroidStep(state.pAU * AU, state.e, degToRad(state.phi0Deg), state.dtDays * DAY, MU_SUN);
      state.phi0Deg = normalizeDeg(radToDeg(res.phi1));
      state.activePreset = null;
      syncControlInputs();
      render();
    } catch (err) {
      showError(err.message);
    }
  });

  btnReset.addEventListener('click', () => {
    setPlaying(false);
    applyPreset(state.activePreset || 'ceres');
  });

  Object.entries(layerInputs).forEach(([key, input]) => {
    input.addEventListener('change', () => {
      state.layers[key] = input.checked;
      render();
    });
  });

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => render());
    ro.observe(canvasWrapper);
  } else {
    window.addEventListener('resize', render);
  }

  syncControlInputs();
  render();
})();
