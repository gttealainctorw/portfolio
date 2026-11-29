// Self-balancing robot simulation, ported line by line from
// gttealainctorw/self-balancing-robot-pid/matlab:
//   robot_params.m     -> PARAMS, GAINS
//   robot_dynamics.m   -> dynamics()
//   controller_init.m  -> controllerInit()
//   controller_step.m  -> controllerStep()   (itself a copy of the firmware's controlStep/runStep)
//   simulate_robot.m   -> BalanceSim.tick() (RK4 plant at 1 kHz, MPU6050 model, controller at 200 Hz)
// Nothing here is measured hardware data.

const D2R = Math.PI / 180;

export const PARAMS = (() => {
  const p = {
    g: 9.81, M: 0.55, m: 0.06, r: 0.0325, l: 0.07, Ib: 0.0015, J_rotor: 2.8e-4, h_imu: 0.05,
    V_nom: 6, T_stall: 0.078, w_noload: (200 * 2 * Math.PI) / 60, tau_c: 0.008, eps_f: 0.1,
    Vbat: 7.4, Vdrop: 2.0, fc_mpu: 42, noise_acc_deg: 0.3, noise_gyro: 0.15, bias_gyro: 0.8,
  };
  p.Iw_total = 2 * 0.5 * (p.m / 2) * p.r * p.r + p.J_rotor;
  p.k_tau = p.T_stall / p.V_nom;
  p.k_b = p.V_nom / p.w_noload;
  return Object.freeze(p);
})();

export const GAINS = Object.freeze({
  LOOP_HZ: 200, FALL_ANGLE: 40, ARM_ANGLE: 3, I_TERM_LIMIT: 120, DRIVE_SLEW: 1.5, TURN_SLEW: 4,
  SAT_PWM: 250, SOFT_START_MS: 1500, LATCH_MS: 250, LATCH_ANGLE: 6,
  kp: 45, ki: 0, kd: 0.6, dlpf: 0.5, trim: 0, ks: 20, kis: 0, vmax: 0.35, tauv: 0.2, lean: 10,
  minpwm: 28, db: 2, turn: 60, alpha: 0.99,
});

const sat = (x, L) => Math.min(Math.max(x, -L), L);

/** robot_dynamics.m: s = [x, v, th, thd]; returns [ds, xdd, thdd]. */
export function dynamics(s, V, p, Fpush = 0) {
  const v = s[1], th = s[2], thd = s[3];
  const { M, m, r, l, g, Ib } = p;
  const Iw = p.Iw_total;
  const wRel = v / r - thd;
  const tau = 2 * (p.k_tau * (V - p.k_b * wRel) - p.tau_c * Math.tanh(wRel / p.eps_f));
  const c = Math.cos(th), sn = Math.sin(th);
  const a11 = M + m + Iw / (r * r), a12 = M * l * c, a21 = M * l * c, a22 = Ib + M * l * l;
  const b1 = tau / r + M * l * sn * thd * thd + Fpush;
  const b2 = M * g * l * sn - tau + Fpush * l * c;
  const det = a11 * a22 - a12 * a21;
  const xdd = (b1 * a22 - a12 * b2) / det;
  const thdd = (a11 * b2 - a21 * b1) / det;
  return [[v, xdd, thd, thdd], xdd, thdd];
}

export function controllerInit(armed = true) {
  return { init: false, angle: 0, rateF: 0, tgt: 0, u: 0, vEst: 0, autoTrim: 0, iTerm: 0, driveSm: 0, turnSm: 0,
    armTicks: 0, runTicks: 0, satTicks: 0, run: armed, fallen: false };
}

function startRun(st) {
  Object.assign(st, { iTerm: 0, vEst: 0, autoTrim: 0, u: 0, rateF: 0, driveSm: 0, turnSm: 0, armTicks: 0, runTicks: 0, satTicks: 0, fallen: false, run: true });
}

function frictionComp(x, c) {
  const a = Math.abs(x);
  if (a < c.db) return 0;
  let out = c.minpwm + ((a - c.db) * (255 - c.minpwm)) / (255 - c.db);
  out = Math.min(out, 255);
  return Math.sign(x) * Math.floor(out + 0.5);
}

/** controller_step.m. Returns [pwmL, pwmR]; mutates st. */
export function controllerStep(st, aFwd, aUp, gyroDps, cmdV, cmdT, c) {
  const dt = 1 / c.LOOP_HZ;
  const accAngle = (Math.atan2(aFwd, aUp) * 180) / Math.PI;
  const rate = gyroDps;
  if (!st.init) { st.angle = accAngle; st.rateF = 0; st.init = true; }
  else st.angle = c.alpha * (st.angle + rate * dt) + (1 - c.alpha) * accAngle;
  st.rateF = c.dlpf * st.rateF + (1 - c.dlpf) * rate;
  st.driveSm += sat(cmdV - st.driveSm, c.DRIVE_SLEW * dt);
  st.turnSm += sat(cmdT - st.turnSm, c.TURN_SLEW * dt);

  if (!st.run) {
    st.u = 0; st.tgt = c.trim;
    if (Math.abs(st.angle - c.trim) < c.ARM_ANGLE) {
      st.armTicks += 1;
      if (st.armTicks >= Math.round(0.4 * c.LOOP_HZ)) startRun(st);
    } else st.armTicks = 0;
    return [0, 0];
  }
  if (Math.abs(st.angle - c.trim) > c.FALL_ANGLE) {
    st.run = false; st.fallen = true; st.armTicks = 0; st.u = 0;
    return [0, 0];
  }
  if (Math.abs(st.u) < c.SAT_PWM) st.vEst += ((st.u / 255 - st.vEst) * dt) / c.tauv;
  st.runTicks += 1;
  const ks = c.ks * Math.min(1, st.runTicks / ((c.SOFT_START_MS / 1000) * c.LOOP_HZ));
  const vErr = st.driveSm * c.vmax - st.vEst;
  st.autoTrim = sat(st.autoTrim + c.kis * vErr * dt, c.lean);
  st.tgt = c.trim + sat(st.autoTrim + ks * vErr, c.lean);

  let err = st.angle - st.tgt;
  st.iTerm = sat(st.iTerm + c.ki * err * dt, c.I_TERM_LIMIT);
  let u = c.kp * err + st.iTerm + c.kd * st.rateF;
  u = sat(u, 255);
  st.pTerm = c.kp * err; st.dTerm = c.kd * st.rateF;

  if (Math.abs(u) >= c.SAT_PWM && Math.abs(st.angle - c.trim) < c.LATCH_ANGLE) {
    st.satTicks += 1;
    if (st.satTicks >= Math.round((c.LATCH_MS / 1000) * c.LOOP_HZ)) {
      st.satTicks = 0; st.vEst = 0; st.autoTrim = 0; st.iTerm = 0; st.tgt = c.trim;
      err = st.angle - st.tgt;
      u = sat(c.kp * err + c.kd * st.rateF, 255);
    }
  } else st.satTicks = 0;
  st.u = u;
  const tr = st.turnSm * c.turn;
  return [frictionComp(u + tr, c), frictionComp(u - tr, c)];
}

// seeded normal noise (rng(1) in MATLAB is not reproducible bit-for-bit; the statistics are)
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export class BalanceSim {
  constructor({ gains = {}, seed = 1, angle0 = 4 } = {}) {
    this.p = PARAMS;
    this.c = { ...GAINS, ...gains };
    this.seed = seed;
    this.reset(angle0);
  }

  reset(angle0 = 4) {
    const rnd = mulberry32(this.seed);
    this.randn = () => { let u = 0, v = 0; while (u === 0) u = rnd(); v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    this.s = [0, 0, angle0 * D2R, 0];
    this.st = controllerInit(true);
    this.kf = 1 - Math.exp(-2 * Math.PI * this.p.fc_mpu * 1e-3);
    this.fFwdF = 0; this.fUpF = this.p.g; this.gyrF = 0;
    this.V = 0; this.xdd = 0; this.thdd = 0;
    this.t = 0; this.pwm = 0; this.pushes = []; this.fallen = false; this.fellAt = 0;
    this.drive = 0;
  }

  setGains(g) { Object.assign(this.c, g); }
  push(F = 0.6, dur = 0.1) { this.pushes.push({ t0: this.t, t1: this.t + dur, F }); }
  pushForce(t) { let F = 0; for (const q of this.pushes) if (t >= q.t0 && t < q.t1) F += q.F; return F; }

  /** One controller period (5 ms): controller at 200 Hz, plant RK4 at 1 kHz. */
  tick() {
    const p = this.p, c = this.c;
    const dtSim = 1e-3, nSub = Math.round(1 / c.LOOP_HZ / dtSim);
    if (!this.fallen) {
      const aFwd = -this.fFwdF + p.g * Math.sin(p.noise_acc_deg * this.randn() * D2R);
      const aUp = this.fUpF;
      const gyro = this.gyrF + p.bias_gyro + p.noise_gyro * this.randn();
      const [pwmL, pwmR] = controllerStep(this.st, aFwd, aUp, gyro, this.drive, 0, c);
      this.pwm = (pwmL + pwmR) / 2;
      this.V = (this.pwm / 255) * (p.Vbat - p.Vdrop);
    } else {
      this.pwm = 0; this.V = 0;
    }
    for (let j = 0; j < nSub; j++) {
      const tt = this.t + j * dtSim;
      const F = this.pushForce(tt);
      const s = this.s;
      const [k1, xdd, thdd] = dynamics(s, this.V, p, F);
      const k2 = dynamics(s.map((x, i) => x + 0.5 * dtSim * k1[i]), this.V, p, F)[0];
      const k3 = dynamics(s.map((x, i) => x + 0.5 * dtSim * k2[i]), this.V, p, F)[0];
      const k4 = dynamics(s.map((x, i) => x + dtSim * k3[i]), this.V, p, F)[0];
      this.s = s.map((x, i) => x + (dtSim / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
      this.xdd = xdd; this.thdd = thdd;
      const th = this.s[2], thd = this.s[3], h = p.h_imu;
      const pddX = xdd + h * Math.cos(th) * thdd - h * Math.sin(th) * thd * thd;
      const pddZ = -h * Math.sin(th) * thdd - h * Math.cos(th) * thd * thd;
      const fx = pddX, fz = pddZ + p.g;
      const fFwd = fx * Math.cos(th) - fz * Math.sin(th);
      const fUp = fx * Math.sin(th) + fz * Math.cos(th);
      this.fFwdF += this.kf * (fFwd - this.fFwdF);
      this.fUpF += this.kf * (fUp - this.fUpF);
      this.gyrF += this.kf * ((thd * 180) / Math.PI - this.gyrF);
    }
    this.t += 1 / c.LOOP_HZ;
    // lying on the floor: the body cannot rotate past the deck edge
    if (Math.abs(this.s[2]) > 60 * D2R && !this.fallen) { this.fallen = true; this.fellAt = this.t; }
    if (this.fallen) { this.s[2] = Math.sign(this.s[2]) * 60 * D2R; this.s[3] = 0; this.s[1] *= 0.9; }
    this.pushes = this.pushes.filter((q) => q.t1 > this.t - 1);
    return this.sample();
  }

  sample() {
    return { t: this.t, theta: (this.s[2] * 180) / Math.PI, est: this.st.angle, tgt: this.st.tgt, pwm: this.pwm, x: this.s[0], v: this.s[1],
      vEst: this.st.vEst, p: this.st.pTerm || 0, d: this.st.dTerm || 0, fallen: this.fallen, run: this.st.run, push: this.pushForce(this.t) };
  }
}
