/* 물 고리 걸기 — 물속 고리를 물줄기로 띄워 기둥에 거는 게임 */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const canvas = $('#game');
  const ctx = canvas.getContext('2d');
  const DEG = Math.PI / 180;

  // ---------- 월드 치수 (세로 화면 기준: 가로 600, 세로는 화면비에 맞춤) ----------
  const VIEW_W = 600;
  const VIEW_MIN_H = 960;    // PC 등 가로로 넓은 화면에서는 이 높이로 맞추고 가운데 정렬
  const FRAME = 34;          // 물통 테두리 두께
  const TOP_PAD = 78;        // 위쪽 아이콘 버튼 자리
  const BASE_H = 190;        // 아래 버튼 받침 높이
  const RING_R = 33;         // 고리 바깥 반지름
  const TUBE = 7;            // 고리 굵기(반지름)
  const RC = RING_R - TUBE;  // 고리 중심선 반지름 = 캡슐 반길이
  const INV_I = 1 / (RC * RC * 0.45);
  const RING_COUNT = 12;
  const PEG_R = 4.5, BALL_R = 12, PEG_LEN = 150;
  const HOLE_TOL = RC - TUBE - PEG_R;   // 기둥이 구멍을 지날 수 있는 좌우 여유
  const G = 300;             // 물속 유효 중력(px/s²)
  const DRAG = 1.3, ADRAG = 2.4;
  const JET_ACCEL = 5200;
  const NOZ_HALF = 36;       // 물 나오는 구멍의 좌우 반폭 (첫 버전 12의 3배)
  const JET_W0 = 138;        // 물줄기 시작 폭 (첫 버전 46의 3배)
  const BTN_D = 150;         // 버튼 지름(월드 단위)

  const COLORS = [
    { main: '#ff5548', dark: '#a8241a', light: '#ffd3cf' },
    { main: '#ffb21f', dark: '#b06d06', light: '#fff1c4' },
    { main: '#35c06c', dark: '#18723f', light: '#d4f8e3' },
  ];

  let W = VIEW_W, H = VIEW_MIN_H, scale = 1, dpr = 1, offX = 0;
  const tank = { l: 0, r: 0, t: 0, b: 0 };
  let pegs = [];
  let floorPts = [];
  let rings = [];
  const bubbles = [];
  const sparks = [];
  // 물 나오는 구멍은 오른쪽 아래 하나
  const jets = [
    { side: 1, held: false, s: 0, ox: 0, oy: 0, dx: 0, dy: 0, el: $('#jetBtn') },
  ];

  const grav = { x: 0, y: 1 };
  const gravTarget = { x: 0, y: 1 };
  let keyTilt = 0;           // Q/E 키 기울기 (라디안)
  let sensorSeen = false;
  let sensorAsked = false;

  let state = 'title';       // title | play | win
  let elapsed = 0;
  let allHookedFor = 0;
  let simTime = 0;
  let hookedCount = 0;
  let paused = false;
  let attractTimer = 0;

  // ---------- 레이아웃 ----------
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const vw = window.innerWidth, vh = window.innerHeight;
    scale = Math.min(vw / VIEW_W, vh / VIEW_MIN_H);
    W = VIEW_W;
    H = vh / scale;
    offX = (vw / scale - VIEW_W) / 2;
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    layout();
  }

  function layout() {
    tank.l = FRAME; tank.r = W - FRAME; tank.t = TOP_PAD; tank.b = H - BASE_H;
    const tw = tank.r - tank.l, th = tank.b - tank.t;
    // 기둥 5개: 아래 줄 3개, 위 줄 2개 (높이는 물통 높이 비율)
    // 오른쪽 아래 물구멍의 물줄기에 걸린 고리가 빠지지 않도록 위쪽·왼쪽에 둠
    const spec = [
      { fx: 0.13, fy: 0.40 },
      { fx: 0.37, fy: 0.46 },
      { fx: 0.61, fy: 0.40 },
      { fx: 0.25, fy: 0.66 },
      { fx: 0.49, fy: 0.66 },
    ];
    pegs = spec.map((s) => {
      const x = tank.l + tw * s.fx;
      const ballY = tank.b - th * s.fy;
      return { x, ballY, tipY: ballY - PEG_LEN };
    });
    const j = jets[0];
    j.ox = tank.r - NOZ_HALF - 34;
    j.oy = tank.b - 4;
    const dx = -0.38, dy = -1, m = Math.hypot(dx, dy);
    j.dx = dx / m; j.dy = dy / m;
    // 버튼은 받침 오른쪽, 물 나오는 구멍 바로 아래
    const bx = tank.r - 20 - BTN_D / 2;
    const by = H - BASE_H / 2 + 2;
    const d = BTN_D * scale;
    Object.assign(j.el.style, {
      width: d + 'px', height: d + 'px',
      left: ((offX + bx) * scale - d / 2) + 'px', top: (by * scale - d / 2) + 'px',
    });
    j.bx = bx; j.by = by;
    // 바닥: 왼쪽이 높고 오른쪽 구멍 쪽으로 기울어 고리가 구멍 위로 모임
    floorPts = [[tank.l, tank.b - 120], [j.ox - NOZ_HALF - 10, tank.b], [j.ox + NOZ_HALF + 10, tank.b], [tank.r, tank.b - 30]];
    for (const r of rings) clampIntoTank(r);
  }

  function clampIntoTank(r) {
    r.x = Math.min(tank.r - RING_R, Math.max(tank.l + RING_R, r.x));
    r.y = Math.min(floorY(r.x) - RING_R, Math.max(tank.t + RING_R, r.y));
  }

  // ---------- 고리 ----------
  function newRings() {
    rings = [];
    for (let i = 0; i < RING_COUNT; i++) {
      rings.push({
        x: tank.l + 60 + Math.random() * (tank.r - tank.l - 120),
        y: tank.t + 120 + Math.random() * (tank.b - tank.t - 260),
        vx: 0, vy: 0,
        a: (Math.random() - 0.5) * Math.PI, w: 0,
        c: i % COLORS.length,
        peg: -1, hooked: false, prevY: 0,
        phase: Math.random() * Math.PI * 2,
        spin: 0.6 + Math.random() * 1.2,
      });
    }
    for (const r of rings) r.prevY = r.y;
  }

  function floorY(x) {
    for (let i = 0; i < floorPts.length - 1; i++) {
      const [x0, y0] = floorPts[i], [x1, y1] = floorPts[i + 1];
      if (x <= x1) return y0 + (y1 - y0) * Math.max(0, (x - x0) / (x1 - x0 || 1));
    }
    return tank.b;
  }

  const wrapHalf = (a) => {
    a = (a + Math.PI / 2) % Math.PI;
    if (a < 0) a += Math.PI;
    return a - Math.PI / 2;
  };

  function ringEnds(r) {
    const cx = Math.cos(r.a) * RC, cy = Math.sin(r.a) * RC;
    return [r.x - cx, r.y - cy, r.x + cx, r.y + cy];
  }

  // ---------- 물줄기 ----------
  function jetField(j, px, py, out) {
    const rx = px - j.ox, ry = py - j.oy;
    const along = rx * j.dx + ry * j.dy;
    if (along < -15 || j.s < 0.01) { out.x = 0; out.y = 0; return; }
    const nx = -j.dy, ny = j.dx;
    const perp = rx * nx + ry * ny;
    const w = JET_W0 + Math.max(0, along) * 0.30;
    const g = Math.exp(-(perp / w) * (perp / w));
    const fall = Math.exp(-Math.max(0, along) / 560);
    const mag = JET_ACCEL * j.s * g * fall;
    const spread = (perp / w) * 0.35 + Math.sin(simTime * 11 + along * 0.045 + j.side * 3) * 0.28;
    out.x = (j.dx + nx * spread) * mag;
    out.y = (j.dy + ny * spread) * mag;
  }

  function pressJet(j) {
    if (j.held) return;
    j.held = true;
    j.s = Math.min(1.45, j.s + 1.0);
    j.el.classList.add('pressed');
    puffSound(j.side);
    for (let i = 0; i < 26; i++) spawnBubble(j, 1);
    if (navigator.vibrate) navigator.vibrate(8);
  }
  function releaseJet(j) {
    j.held = false;
    j.el.classList.remove('pressed');
  }

  function spawnBubble(j, power) {
    if (bubbles.length > 500) bubbles.shift();
    const sp = (300 + Math.random() * 600) * power;
    const ang = (Math.random() - 0.5) * 0.5;
    const c = Math.cos(ang), s = Math.sin(ang);
    bubbles.push({
      x: j.ox + (Math.random() - 0.5) * NOZ_HALF * 2, y: j.oy - Math.random() * 6,
      vx: (j.dx * c - j.dy * s) * sp, vy: (j.dx * s + j.dy * c) * sp,
      r: 1.5 + Math.random() * 4.5, life: 0, max: 0.9 + Math.random() * 1.4,
    });
  }

  // ---------- 충돌 ----------
  function closestSegSeg(p1x, p1y, q1x, q1y, p2x, p2y, q2x, q2y, out) {
    const d1x = q1x - p1x, d1y = q1y - p1y, d2x = q2x - p2x, d2y = q2y - p2y;
    const rx = p1x - p2x, ry = p1y - p2y;
    const a = d1x * d1x + d1y * d1y, e = d2x * d2x + d2y * d2y;
    const f = d2x * rx + d2y * ry, c = d1x * rx + d1y * ry, b = d1x * d2x + d1y * d2y;
    const denom = a * e - b * b;
    let s = denom > 1e-6 ? clamp01((b * f - c * e) / denom) : 0;
    let t = (b * s + f) / e;
    if (t < 0) { t = 0; s = clamp01(-c / a); } else if (t > 1) { t = 1; s = clamp01((b - c) / a); }
    out.ax = p1x + d1x * s; out.ay = p1y + d1y * s;
    out.bx = p2x + d2x * t; out.by = p2y + d2y * t;
  }
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  function closestOnSeg(px, py, ax, ay, bx, by, out) {
    const dx = bx - ax, dy = by - ay;
    const t = clamp01(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
    out.x = ax + dx * t; out.y = ay + dy * t;
  }

  // n: A에서 B(없으면 고정물) 방향 단위벡터, (px,py): 접촉점
  function resolve(A, B, px, py, nx, ny, pen) {
    const wA = 1, wB = B ? 1 : 0;
    const k = (pen / (wA + wB)) * 0.85;
    A.x -= nx * k * wA; A.y -= ny * k * wA;
    if (B) { B.x += nx * k * wB; B.y += ny * k * wB; }

    const rAx = px - A.x, rAy = py - A.y;
    let vAx = A.vx - A.w * rAy, vAy = A.vy + A.w * rAx;
    let vBx = 0, vBy = 0, rBx = 0, rBy = 0;
    if (B) { rBx = px - B.x; rBy = py - B.y; vBx = B.vx - B.w * rBy; vBy = B.vy + B.w * rBx; }
    const relx = vBx - vAx, rely = vBy - vAy;
    const vn = relx * nx + rely * ny;
    if (vn > 0) return;
    const rnA = rAx * ny - rAy * nx;
    const rnB = rBx * ny - rBy * nx;
    const denom = wA + wB + rnA * rnA * INV_I * wA + rnB * rnB * INV_I * wB;
    const j = (-(1 + 0.15) * vn) / denom;
    A.vx -= j * nx; A.vy -= j * ny; A.w -= rnA * j * INV_I;
    if (B) { B.vx += j * nx; B.vy += j * ny; B.w += rnB * j * INV_I; }

    // 접선 마찰(약하게)
    const tx = -ny, ty = nx;
    const vt = relx * tx + rely * ty;
    const jt = Math.max(-j * 0.25, Math.min(j * 0.25, -vt / (wA + wB) * 0.5));
    A.vx -= jt * tx; A.vy -= jt * ty;
    if (B) { B.vx += jt * tx; B.vy += jt * ty; }
  }

  const tmp = { ax: 0, ay: 0, bx: 0, by: 0, x: 0, y: 0 };

  function collide() {
    // 고리끼리
    for (let i = 0; i < rings.length; i++) {
      const A = rings[i];
      for (let k = i + 1; k < rings.length; k++) {
        const B = rings[k];
        const dx = B.x - A.x, dy = B.y - A.y;
        if (dx * dx + dy * dy > (2 * RING_R) * (2 * RING_R)) continue;
        const ea = ringEnds(A), eb = ringEnds(B);
        closestSegSeg(ea[0], ea[1], ea[2], ea[3], eb[0], eb[1], eb[2], eb[3], tmp);
        let nx = tmp.bx - tmp.ax, ny = tmp.by - tmp.ay;
        const d = Math.hypot(nx, ny);
        if (d >= 2 * TUBE) continue;
        if (d < 1e-4) { nx = 0; ny = 1; } else { nx /= d; ny /= d; }
        resolve(A, B, (tmp.ax + tmp.bx) / 2, (tmp.ay + tmp.by) / 2, nx, ny, 2 * TUBE - d);
      }
    }

    for (const r of rings) {
      // 벽
      const e = ringEnds(r);
      for (let s = 0; s < 4; s += 2) {
        const ex = e[s], ey = e[s + 1];
        if (ex - TUBE < tank.l) resolve(r, null, ex - TUBE, ey, -1, 0, tank.l - (ex - TUBE));
        if (ex + TUBE > tank.r) resolve(r, null, ex + TUBE, ey, 1, 0, ex + TUBE - tank.r);
        if (ey - TUBE < tank.t) resolve(r, null, ex, ey - TUBE, 0, -1, tank.t - (ey - TUBE));
        if (ey + TUBE > tank.b) resolve(r, null, ex, ey + TUBE, 0, 1, ey + TUBE - tank.b);
      }
      // 기운 바닥: 고리 몸통 vs 바닥 선분, 꼭짓점
      for (let i = 0; i < floorPts.length - 1; i++) {
        const [x0, y0] = floorPts[i], [x1, y1] = floorPts[i + 1];
        if (r.x < x0 - RING_R || r.x > x1 + RING_R) continue;
        const ee = ringEnds(r);
        closestSegSeg(ee[0], ee[1], ee[2], ee[3], x0, y0, x1, y1, tmp);
        let nx = tmp.bx - tmp.ax, ny = tmp.by - tmp.ay;
        const d = Math.hypot(nx, ny);
        if (d < TUBE) {
          if (d < 1e-4) { const ux = x1 - x0, uy = y1 - y0, m = Math.hypot(ux, uy); nx = -uy / m; ny = ux / m; }
          else { nx /= d; ny /= d; }
          resolve(r, null, tmp.bx, tmp.by, nx, ny, TUBE - d);
        }
      }

      // 기둥
      for (let p = 0; p < pegs.length; p++) {
        const peg = pegs[p];
        if (Math.abs(r.x - peg.x) > RING_R + BALL_R + 4) continue;
        if (r.y < peg.tipY - RING_R - 10 || r.y > peg.ballY + RING_R + BALL_R) continue;
        const ee = ringEnds(r);
        // 막대: 고리 몸통(양 끝)만 부딪힘 — 구멍은 통과
        if (r.peg !== p) {
          for (let s = 0; s < 4; s += 2) {
            closestOnSeg(ee[s], ee[s + 1], peg.x, peg.tipY, peg.x, peg.ballY, tmp);
            let nx = tmp.x - ee[s], ny = tmp.y - ee[s + 1];
            const d = Math.hypot(nx, ny);
            const lim = TUBE + PEG_R;
            if (d < lim && d > 1e-4) {
              nx /= d; ny /= d;
              resolve(r, null, ee[s] + nx * TUBE, ee[s + 1] + ny * TUBE, nx, ny, lim - d);
            }
          }
        }
        // 아래 공
        closestOnSeg(peg.x, peg.ballY, ee[0], ee[1], ee[2], ee[3], tmp);
        let nx = peg.x - tmp.x, ny = peg.ballY - tmp.y;
        const d = Math.hypot(nx, ny);
        const lim = TUBE + BALL_R;
        if (d < lim) {
          if (d < 1e-4) { nx = 0; ny = 1; } else { nx /= d; ny /= d; }
          resolve(r, null, tmp.x + nx * TUBE, tmp.y + ny * TUBE, nx, ny, lim - d);
        }
      }
    }
  }

  function constrainThreaded() {
    for (const r of rings) {
      if (r.peg < 0) continue;
      const peg = pegs[r.peg];
      if (r.y < peg.tipY - 3) { r.peg = -1; continue; }   // 위로 빠져나감
      const slack = HOLE_TOL * 0.8;
      const dx = r.x - peg.x;
      if (Math.abs(dx) > slack) {
        r.x = peg.x + Math.sign(dx) * slack;
        r.vx *= 0.3;
      }
      const a = wrapHalf(r.a), lim = 0.42;
      if (Math.abs(a) > lim) {
        r.a = Math.sign(a) * lim;
        r.w *= 0.4;
      }
    }
  }

  function detectThreading() {
    for (const r of rings) {
      if (r.peg < 0) {
        for (let p = 0; p < pegs.length; p++) {
          const peg = pegs[p];
          if (r.prevY < peg.tipY && r.y >= peg.tipY && r.y < peg.ballY &&
              Math.abs(r.x - peg.x) < HOLE_TOL && Math.abs(wrapHalf(r.a)) < 0.65) {
            r.peg = p;
            break;
          }
        }
      }
      const wasHooked = r.hooked;
      r.hooked = r.peg >= 0 && r.y > pegs[r.peg].tipY + 14;
      if (r.hooked && !wasHooked && state === 'play') onHook(r);
      r.prevY = r.y;
    }
  }

  function onHook(r) {
    dingSound();
    if (navigator.vibrate) navigator.vibrate(18);
    const col = COLORS[r.c].light;
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2, s = 60 + Math.random() * 140;
      sparks.push({ x: r.x, y: r.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 0.6, col });
    }
  }

  // ---------- 물리 한 걸음 ----------
  const f = { x: 0, y: 0 };
  function step(dt) {
    simTime += dt;
    // 기울기 → 중력 방향 (부드럽게)
    let tx = gravTarget.x, ty = gravTarget.y;
    if (keyTilt) {
      const c = Math.cos(keyTilt), s = Math.sin(keyTilt);
      const nx = tx * c - ty * s; ty = tx * s + ty * c; tx = nx;
    }
    const kk = Math.min(1, dt * 7);
    grav.x += (tx - grav.x) * kk; grav.y += (ty - grav.y) * kk;
    const gm = Math.hypot(grav.x, grav.y) || 1;
    const gx = grav.x / gm, gy = grav.y / gm;

    for (const j of jets) {
      const target = j.held ? 0.5 : 0;
      j.s += (target - j.s) * Math.min(1, dt * (j.held ? 1.8 : 3.5));
      if (j.s > 0.05 && Math.random() < j.s * dt * 60) spawnBubble(j, 0.5 + j.s * 0.5);
    }

    const damp = Math.exp(-DRAG * dt), adamp = Math.exp(-ADRAG * dt);
    for (const r of rings) {
      let ax = gx * G, ay = gy * G, alpha = 0;
      const e = ringEnds(r);
      const pts = [r.x, r.y, e[0], e[1], e[2], e[3]];
      // 기둥에 꿰인 고리는 기둥이 잡아줘서 물살에 덜 밀림
      const hold = r.peg >= 0 ? 0.22 : 1;
      for (const j of jets) {
        if (j.s < 0.01) continue;
        // 펌프가 물을 빨아들이는 흐름: 바닥 근처 고리가 노즐 쪽으로 끌려감
        const hx = j.ox - r.x, hy = j.oy - r.y, hd = Math.hypot(hx, hy) || 1;
        const low = Math.max(0, 1 - (j.oy - r.y) / 320);
        const pull = j.s * 1100 * low * Math.exp(-hd / 900);
        ax += (hx / hd) * pull * hold; ay += (hy / hd) * pull * 0.3 * hold;
        // 물통 전체가 출렁이는 흔들림
        ax += Math.sin(simTime * 5.3 + r.phase * 2 + j.side) * 160 * j.s * hold;
        ay += Math.cos(simTime * 4.1 + r.phase * 3) * 160 * j.s * hold;
        for (let p = 0; p < 6; p += 2) {
          jetField(j, pts[p], pts[p + 1], f);
          ax += f.x / 3 * hold; ay += f.y / 3 * hold;
          alpha += ((pts[p] - r.x) * f.y - (pts[p + 1] - r.y) * f.x) / 3 * INV_I * hold;
        }
      }
      // 기둥 끝 바로 위에서 가라앉는 고리는 살짝 기둥 쪽으로(손맛 보정)
      if (r.peg < 0 && r.vy > 0) {
        for (const peg of pegs) {
          const dx = peg.x - r.x, above = peg.tipY - r.y;
          if (above > 0 && above < 70 && Math.abs(dx) < HOLE_TOL * 2) {
            ax += dx * 6;
            alpha -= wrapHalf(r.a) * 8;
          }
        }
      }
      // 고리마다 살짝 다른 흔들림(물 저항이 고르지 않은 느낌)
      alpha += Math.sin(simTime * 1.7 + r.phase) * 0.9 * (Math.abs(r.vy) + Math.abs(r.vx)) * 0.02;
      r.vx = (r.vx + ax * dt) * damp;
      r.vy = (r.vy + ay * dt) * damp;
      r.w = (r.w + alpha * dt) * adamp;
      if (r.peg >= 0) {
        r.w *= 0.9;
        if (r.vy < 0) r.vy *= Math.exp(-5 * dt);   // 기둥에 걸려 위로는 잘 안 빠짐
      }
      r.x += r.vx * dt; r.y += r.vy * dt;
      r.a = wrapHalf(r.a + r.w * dt);
      r.phase += r.spin * dt * (1 + Math.min(3, Math.hypot(r.vx, r.vy) / 120));
    }

    for (let it = 0; it < 3; it++) { collide(); constrainThreaded(); }
    detectThreading();

    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.life += dt;
      const bd = Math.exp(-2.8 * dt);
      b.vx = (b.vx - gx * 420 * dt) * bd;
      b.vy = (b.vy - gy * 420 * dt) * bd;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.life > b.max || b.y < tank.t + 2 || b.x < tank.l || b.x > tank.r || b.y > tank.b) bubbles.splice(i, 1);
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.life += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.95; s.vy *= 0.95;
      if (s.life > s.max) sparks.splice(i, 1);
    }

    hookedCount = 0;
    for (const r of rings) if (r.hooked) hookedCount++;

    if (state === 'play') {
      elapsed += dt;
      if (hookedCount === rings.length) {
        allHookedFor += dt;
        if (allHookedFor > 0.8) win();
      } else allHookedFor = 0;
    } else if (state === 'title') {
      // 시작 화면에서는 저절로 가끔 물을 쏨
      attractTimer -= dt;
      if (attractTimer < 0) {
        const j = jets[0];
        j.s = Math.min(1.2, j.s + 0.8);
        for (let i = 0; i < 12; i++) spawnBubble(j, 1);
        attractTimer = 1.2 + Math.random() * 1.8;
      }
    }
  }

  // ---------- 그리기 ----------
  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function hudBox() {
    const hl = tank.l, hr = jets[0].bx - BTN_D / 2 - 26;
    return { hl, hr, cx: (hl + hr) / 2, cy: H - BASE_H / 2 + 2 };
  }

  function drawBody() {
    // 플라스틱 본체
    let g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#22b8c4'); g.addColorStop(0.75, '#119aa6'); g.addColorStop(1, '#0b7680');
    ctx.fillStyle = g;
    roundRect(4, 4, W - 8, H - 8, 46); ctx.fill();
    // 받침 줄무늬
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    roundRect(14, tank.b + 18, W - 28, 10, 5); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    roundRect(14, H - 24, W - 28, 12, 6); ctx.fill();
    // 버튼 자리
    for (const j of jets) {
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath(); ctx.arc(j.bx, j.by + 4, BTN_D / 2 + 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.arc(j.bx, j.by - 2, BTN_D / 2 + 8, Math.PI * 1.1, Math.PI * 1.9); ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.stroke();
    }
    if (state === 'title') {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = '700 34px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const hb = hudBox();
      ctx.fillText('물 고리 걸기', hb.cx, hb.cy);
    }
  }

  function drawWater() {
    const w = tank.r - tank.l, h = tank.b - tank.t;
    ctx.save();
    roundRect(tank.l, tank.t, w, h, 22);
    ctx.clip();
    const g = ctx.createLinearGradient(0, tank.t, 0, tank.b);
    g.addColorStop(0, '#c9f3fb'); g.addColorStop(0.5, '#9fe3f2'); g.addColorStop(1, '#6cc9e0');
    ctx.fillStyle = g;
    ctx.fillRect(tank.l, tank.t, w, h);
    // 일렁이는 빛
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      const y0 = tank.t + 40 + i * (h / 6);
      for (let x = tank.l; x <= tank.r; x += 30) {
        const y = y0 + Math.sin(x * 0.012 + simTime * (0.8 + i * 0.13) + i) * 10;
        if (x === tank.l) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 기운 바닥
    ctx.fillStyle = 'rgba(240,252,255,0.7)';
    ctx.beginPath(); ctx.moveTo(tank.l, tank.b);
    for (const [x, y] of floorPts) ctx.lineTo(x, y);
    ctx.lineTo(tank.r, tank.b); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 3;
    ctx.beginPath(); floorPts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
    // 바닥 노즐
    for (const j of jets) {
      ctx.fillStyle = '#2a8aa3';
      ctx.beginPath(); ctx.ellipse(j.ox, tank.b, NOZ_HALF + 22, 22, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#0f4f60';
      ctx.beginPath(); ctx.ellipse(j.ox, tank.b - 6, NOZ_HALF, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(j.ox, tank.b, NOZ_HALF + 22, 22, 0, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    }

    // 고리(기둥 뒤쪽 반)
    for (const r of rings) if (r.peg >= 0) drawRing(r, 'back');
    for (const p of pegs) drawPeg(p);
    for (const r of rings) if (r.peg >= 0) drawRing(r, 'front');
    for (const r of rings) if (r.peg < 0) drawRing(r, 'all');

    // 물방울
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.2;
    for (const b of bubbles) {
      const a = 1 - b.life / b.max;
      ctx.globalAlpha = Math.max(0, a);
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const s of sparks) {
      ctx.globalAlpha = Math.max(0, 1 - s.life / s.max);
      ctx.fillStyle = s.col;
      ctx.beginPath(); ctx.arc(s.x, s.y, 4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 유리 반사
    const rg = ctx.createLinearGradient(tank.l, tank.t, tank.l + w * 0.4, tank.b);
    rg.addColorStop(0, 'rgba(255,255,255,0.28)');
    rg.addColorStop(0.35, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = rg;
    ctx.fillRect(tank.l, tank.t, w, h);
    ctx.restore();

    // 물통 테두리
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    roundRect(tank.l, tank.t, w, h, 22); ctx.stroke();
  }

  function drawPeg(p) {
    // 막대
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#b3226a';
    ctx.lineWidth = PEG_R * 2 + 2;
    ctx.beginPath(); ctx.moveTo(p.x + 1, p.tipY); ctx.lineTo(p.x + 1, p.ballY); ctx.stroke();
    ctx.strokeStyle = '#ef4f9a';
    ctx.lineWidth = PEG_R * 2;
    ctx.beginPath(); ctx.moveTo(p.x, p.tipY); ctx.lineTo(p.x, p.ballY); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(p.x - 1.5, p.tipY + 3); ctx.lineTo(p.x - 1.5, p.ballY - 8); ctx.stroke();
    // 아래 공
    const g = ctx.createRadialGradient(p.x - 4, p.ballY - 4, 2, p.x, p.ballY, BALL_R);
    g.addColorStop(0, '#ffc2df'); g.addColorStop(0.5, '#ef4f9a'); g.addColorStop(1, '#a81f61');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(p.x, p.ballY, BALL_R, 0, Math.PI * 2); ctx.fill();
  }

  function drawRing(r, part) {
    const col = COLORS[r.c];
    const minor = RC * (0.52 + 0.22 * Math.sin(r.phase));
    let a0 = 0, a1 = Math.PI * 2;
    if (part === 'back') { a0 = Math.PI; a1 = Math.PI * 2; }
    if (part === 'front') { a0 = 0; a1 = Math.PI; }
    ctx.lineCap = 'round';
    // 그림자 쪽
    ctx.strokeStyle = col.dark;
    ctx.lineWidth = TUBE * 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y + 1.5, RC, minor, r.a, a0, a1); ctx.stroke();
    // 본색
    ctx.strokeStyle = col.main;
    ctx.lineWidth = TUBE * 1.5;
    ctx.beginPath(); ctx.ellipse(r.x, r.y - 0.5, RC, minor, r.a, a0, a1); ctx.stroke();
    // 하이라이트
    ctx.strokeStyle = col.light;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(r.x, r.y - TUBE * 0.45, RC, Math.max(1, minor - 1), r.a, a0, a1); ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function fmtTime(t) {
    const m = Math.floor(t / 60), s = Math.floor(t % 60);
    return m + ':' + String(s).padStart(2, '0');
  }

  function drawHud() {
    if (state === 'title') return;
    const { hl, hr, cx, cy } = hudBox();
    const pw = hr - hl, ph = 70;
    ctx.fillStyle = 'rgba(3,45,52,0.55)';
    roundRect(hl, cy - ph / 2, pw, ph, 35); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.font = '800 27px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('고리 ' + hookedCount + '/' + rings.length, hl + 22, cy + 1);
    ctx.font = '600 25px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(fmtTime(elapsed), hr - 72, cy + 1);
    // 기울기 표시(수평계): 점이 아래로 고리가 가라앉는 방향
    const lx = hr - 40, ly = cy;
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(lx, ly, 22, 0, Math.PI * 2); ctx.stroke();
    const gm = Math.hypot(grav.x, grav.y) || 1;
    ctx.fillStyle = '#ffd25a';
    ctx.beginPath(); ctx.arc(lx + (grav.x / gm) * 13, ly + (grav.y / gm) * 13, 7, 0, Math.PI * 2); ctx.fill();
    if (!sensorSeen && sensorAsked && elapsed > 1.5) {
      ctx.font = '500 20px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText('기울기 센서를 못 찾았어요 · PC는 Q / E 키', cx, cy + ph / 2 + 22);
    }
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#062a30';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * scale * offX, 0);
    drawBody();
    drawWater();
    drawHud();
  }

  // ---------- 루프 ----------
  let last = performance.now(), acc = 0;
  const STEP = 1 / 120;
  function frame(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1;
    if (!paused) {
      acc += dt;
      while (acc >= STEP) { step(STEP); acc -= STEP; }
    }
    render();
    requestAnimationFrame(frame);
  }

  // ---------- 게임 진행 ----------
  function startGame() {
    newRings();
    elapsed = 0; allHookedFor = 0;
    state = 'play';
    $('#titleScreen').classList.add('hidden');
    $('#winScreen').classList.add('hidden');
  }

  function win() {
    state = 'win';
    const best = parseFloat(localStorage.getItem('wr-best') || '0');
    let msg = '기록 ' + fmtTime(elapsed);
    if (!best || elapsed < best) {
      localStorage.setItem('wr-best', String(elapsed));
      msg += ' · 새 최고 기록!';
    } else msg += ' · 최고 ' + fmtTime(best);
    $('#winText').textContent = msg;
    $('#winScreen').classList.remove('hidden');
    if (navigator.vibrate) navigator.vibrate([30, 60, 30, 60, 80]);
    fanfare();
  }

  function showBest() {
    const best = parseFloat(localStorage.getItem('wr-best') || '0');
    $('#bestLine').textContent = best ? '최고 기록 ' + fmtTime(best) : '';
  }

  // ---------- 센서 ----------
  function screenAngle() {
    if (screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
    if (typeof window.orientation === 'number') return window.orientation;
    return 0;
  }

  function onOrient(e) {
    if (e.beta == null || e.gamma == null) return;
    sensorSeen = true;
    const b = e.beta * DEG, g = e.gamma * DEG;
    // 기기 좌표계(x 오른쪽, y 위쪽)에서의 중력 방향
    const dx = Math.sin(g) * Math.cos(b);
    const dy = -Math.sin(b);
    // 화면 회전 반영 → 화면 좌표(x 오른쪽, y 아래쪽)
    const ang = screenAngle() * DEG;
    const sx = dx * Math.cos(ang) - dy * Math.sin(ang);
    const sy = -(dx * Math.sin(ang) + dy * Math.cos(ang));
    const m = Math.hypot(sx, sy);
    if (m < 0.12) return; // 거의 눕혀 놓으면 이전 방향 유지
    gravTarget.x = sx / m;
    gravTarget.y = sy / m;
  }

  function askSensor() {
    sensorAsked = true;
    const DOE = window.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === 'function') {
      return DOE.requestPermission().then((res) => {
        if (res === 'granted') window.addEventListener('deviceorientation', onOrient);
      }).catch(() => {});
    }
    window.addEventListener('deviceorientation', onOrient);
    return Promise.resolve();
  }

  function goFullscreen() {
    const el = document.documentElement;
    let p;
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        if (el.requestFullscreen) p = el.requestFullscreen({ navigationUI: 'hide' });
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      }
    } catch (_) { /* 지원 안 함 */ }
    Promise.resolve(p).catch(() => {}).then(() => {
      if (screen.orientation && screen.orientation.lock) screen.orientation.lock('portrait').catch(() => {});
    });
  }

  // ---------- 소리 ----------
  let actx = null, noiseBuf = null, muted = localStorage.getItem('wr-mute') === '1';
  function initAudio() {
    if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    actx = new AC();
    noiseBuf = actx.createBuffer(1, actx.sampleRate, actx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function puffSound(side) {
    if (!actx || muted) return;
    const t = actx.currentTime;
    const src = actx.createBufferSource(); src.buffer = noiseBuf;
    const bp = actx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, t); bp.frequency.exponentialRampToValueAtTime(260, t + 0.45); bp.Q.value = 0.9;
    const gn = actx.createGain();
    gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(0.45, t + 0.03);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    let node = gn;
    if (actx.createStereoPanner) { const pn = actx.createStereoPanner(); pn.pan.value = side * 0.6; gn.connect(pn); node = pn; }
    src.connect(bp); bp.connect(gn); node.connect(actx.destination);
    src.start(t, Math.random() * 0.4); src.stop(t + 0.6);
  }
  function tone(freq, t0, dur, vol) {
    const o = actx.createOscillator(), gn = actx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(freq, t0);
    gn.gain.setValueAtTime(0.0001, t0); gn.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(gn); gn.connect(actx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
  }
  function dingSound() {
    if (!actx || muted) return;
    const t = actx.currentTime;
    tone(1046, t, 0.18, 0.18); tone(1568, t + 0.07, 0.25, 0.14);
  }
  function fanfare() {
    if (!actx || muted) return;
    const t = actx.currentTime;
    [523, 659, 784, 1046].forEach((fq, i) => tone(fq, t + i * 0.12, 0.35, 0.18));
  }
  function updateSoundBtn() { $('#btnSound').textContent = muted ? '🔇' : '🔊'; }

  // ---------- 입력 ----------
  for (const j of jets) {
    const el = j.el;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      initAudio();
      pressJet(j);
    });
    const up = (e) => { e.preventDefault(); releaseJet(j); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  const keyMap = { Space: 0, ArrowUp: 0, ArrowRight: 0, ArrowLeft: 0, KeyA: 0, KeyD: 0, KeyW: 0 };
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code in keyMap) { initAudio(); pressJet(jets[keyMap[e.code]]); e.preventDefault(); }
    if (e.code === 'KeyQ') keyTilt = -25 * DEG;
    if (e.code === 'KeyE') keyTilt = 25 * DEG;
  });
  window.addEventListener('keyup', (e) => {
    if (e.code in keyMap) releaseJet(jets[keyMap[e.code]]);
    if (e.code === 'KeyQ' || e.code === 'KeyE') keyTilt = 0;
  });

  $('#btnStart').addEventListener('click', () => {
    const p = askSensor();
    goFullscreen();
    initAudio();
    document.body.classList.add('started');
    p.then(startGame);
  });
  $('#btnAgain').addEventListener('click', () => { initAudio(); startGame(); });
  $('#btnRestart').addEventListener('click', () => {
    if (state === 'title') return;
    startGame();
  });
  $('#btnSound').addEventListener('click', () => {
    muted = !muted;
    localStorage.setItem('wr-mute', muted ? '1' : '0');
    updateSoundBtn();
    initAudio();
  });
  $('#btnFull').addEventListener('click', () => {
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen();
    else goFullscreen();
  });

  function checkPause() {
    // 휴대폰을 가로로 눕히면 멈춤(PC 화면은 가운데 세로 판으로 그대로 진행)
    const landscape = window.innerWidth > window.innerHeight;
    const touch = window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : false;
    paused = document.hidden || (landscape && touch && document.body.classList.contains('started'));
    if (paused) for (const j of jets) releaseJet(j);
  }
  document.addEventListener('visibilitychange', checkPause);
  window.addEventListener('resize', () => { resize(); checkPause(); });
  if (screen.orientation) screen.orientation.addEventListener('change', () => setTimeout(() => { resize(); checkPause(); }, 120));

  // ---------- 시작 ----------
  resize();
  newRings();
  showBest();
  updateSoundBtn();
  checkPause();
  requestAnimationFrame((t) => { last = t; frame(t); });

  // 테스트·디버그용
  window.__waterRing = { get rings() { return rings; }, get pegs() { return pegs; }, jets, step, grav, gravTarget,
    startGame, get state() { return state; }, get hooked() { return hookedCount; } };
})();
