// Runs simulate_robot.m's default scenario on the JS port and prints the same metrics.
import { BalanceSim } from '../src/js/sim/balance-sim.js';

function run(gains = {}, label = 'defaults') {
  const sim = new BalanceSim({ gains, angle0: 4 });
  const log = [];
  let pushed = false;
  while (sim.t < 14 - 1e-9) {
    if (!pushed && sim.t >= 5.0 - 1e-9) { sim.push(0.6, 0.1); pushed = true; }
    sim.drive = sim.t >= 8 && sim.t < 11 ? 0.6 : 0;
    const s = sim.tick();
    log.push(s);
    if (s.fallen) break;
  }
  const rms = (a) => Math.sqrt(a.reduce((q, x) => q + x * x, 0) / a.length);
  const fell = log.at(-1).fallen;
  console.log(`=== ${label}: kp=${sim.c.kp} kd=${sim.c.kd} ks=${sim.c.ks} ===`);
  if (fell) { console.log('  FELL at t =', log.at(-1).t.toFixed(2)); return; }
  console.log('  RMS tilt at rest (2-5 s)     :', rms(log.filter((s) => s.t >= 2 && s.t < 5).map((s) => s.theta)).toFixed(2), 'deg');
  console.log('  Max tilt after the push      :', Math.max(...log.filter((s) => s.t >= 5 && s.t < 7.9).map((s) => Math.abs(s.theta))).toFixed(2), 'deg');
  console.log('  Max PWM used                 :', Math.max(...log.map((s) => Math.abs(s.pwm))).toFixed(0), 'of 255');
  const at = log.reduce((a, s) => (Math.abs(s.t - 10.5) < Math.abs(a.t - 10.5) ? s : a));
  console.log('  Speed with joystick (10.5 s) :', at.v.toFixed(2), 'm/s');
  console.log('  Total distance travelled     :', log.at(-1).x.toFixed(2), 'm');
}
run();
run({ kp: 20 }, 'low kp');
run({ ks: 0 }, 'no speed loop');
