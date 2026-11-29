// Per-robot viewer configuration: identity, explode vectors, callouts, motion.
// Every callout text is taken from the robots' own repositories (README, report, firmware, MATLAB).
const BASE = import.meta.env.BASE_URL;

// ------------------------------------------------------------------ balance robot
const roleOf = (o) => o.userData?.role || '';
const balance = {
  id: 'balance',
  model: `${BASE}models/balance.glb`,
  identity: '#f0a43a',
  gridColor: '#f0a43a',
  exposure: 1.05,
  envIntensity: 1.0,
  ariaLabel: { en: 'Interactive 3D model of the self-balancing robot', es: 'Modelo 3D interactivo del robot autobalanceado' },
  pivotAnchor: 'axle',
  wheels: ['wheel-L', 'wheel-R'],
  wheelRadius: 0.0325,
  views: { iso: [1, 0.55, 1.25] },
  materials(mesh, mat) {
    // decks print in dark grey in the twin; lift them a touch so they read on a dark page
    if (mesh.userData.role === 'deck' && mat.color) { const m = mat.clone(); m.color.offsetHSL(0, 0, 0.05); m.roughness = 0.62; return m; }
    return null;
  },
  explode(o) {
    if (o.name === 'wheel-L') return [0, 0, -0.07];
    if (o.name === 'wheel-R') return [0, 0, 0.07];
    if (!o.isMesh) return null;
    const r = roleOf(o);
    if (o.name === 'upper-deck') return [0, 0.09, 0];
    if (o.name === 'deck-screws') return [0, 0.11, 0];
    if (o.name === 'mid-deck') return [0, 0.045, 0];
    if (r === 'imu') return [0, 0.125, 0];
    if (r === 'mcu') return [0, 0.07, 0];
    if (r === 'driver') return [0, 0.02, 0];
    if (r === 'motorL') return [0, 0.0, -0.035];
    if (r === 'motorR') return [0, 0.0, 0.035];
    return null;
  },
  anchorParent: {
    imu: (o) => o.name === 'mpu6050-pcb', mcu: (o) => o.name === 'shield-pcb', driver: (o) => o.name === 'l298n-pcb',
    motorL: (o) => o.name === 'gearbox' && roleOf(o) === 'motorL', motorR: (o) => o.name === 'gearbox' && roleOf(o) === 'motorR',
    wheelL: (o) => o.name === 'wheel-L', wheelR: (o) => o.name === 'wheel-R', top: (o) => o.name === 'upper-deck',
  },
  hotspots: [
    { anchor: 'imu', title: { en: 'MPU6050 IMU', es: 'IMU MPU6050' },
      text: { en: 'Read at register level over I²C at 400 kHz (±500 °/s, ±4 g). A complementary filter (α = 0.99) fuses gyro and accelerometer at 200 Hz.', es: 'Lectura a nivel de registros por I²C a 400 kHz (±500 °/s, ±4 g). Un filtro complementario (α = 0.99) combina giroscopio y acelerómetro a 200 Hz.' } },
    { anchor: 'mcu', title: { en: 'Arduino Nano / Nano ESP32', es: 'Arduino Nano / Nano ESP32' },
      text: { en: 'Runs the 5 ms control loop. On the ESP32 it is a FreeRTOS task on core 1, above WiFi, so the web app never delays balancing.', es: 'Ejecuta el lazo de control de 5 ms. En la ESP32 es una tarea FreeRTOS en el núcleo 1, por encima del WiFi, para que la app nunca retrase el equilibrio.' } },
    { anchor: 'driver', title: { en: 'L298N motor driver', es: 'Driver L298N' },
      text: { en: 'ENA/ENB jumpers removed: D9 and D3 send PWM to each motor; a minimum-PWM jump overcomes gearbox friction.', es: 'Sin jumpers ENA/ENB: D9 y D3 envían PWM a cada motor; un salto al PWM mínimo vence la fricción de la caja reductora.' } },
    { anchor: 'motorL', title: { en: 'TT 1:48 gear motor · stand-in', es: 'Motorreductor TT 1:48 · representativo' },
      text: { en: 'Catalogue-dimension stand-in, not CAD. The firmware defaults assume TT 1:48 motors and two 18650 cells.', es: 'Modelo con medidas de catálogo, no CAD. Los valores por defecto suponen motores TT 1:48 y dos celdas 18650.' } },
    { anchor: 'wheelR', title: { en: 'Ø65 mm wheel · no encoders', es: 'Rueda Ø65 mm · sin encoders' },
      text: { en: 'Speed is estimated from the applied PWM (back-EMF). Without that outer loop an angle-only PID drifts until it falls.', es: 'La velocidad se estima del PWM aplicado (fuerza contraelectromotriz). Sin ese lazo externo, un PID solo de ángulo deriva hasta caer.' } },
    { anchor: 'top', title: { en: 'Three-deck chassis · CAD', es: 'Chasis de tres placas · CAD' },
      text: { en: '150 × 100 mm plates on integrated posts, 48 mm and 53 mm apart. This is the original CAD geometry, unmodified.', es: 'Placas de 150 × 100 mm con postes integrados, separadas 48 y 53 mm. Es la geometría CAD original, sin modificar.' } },
  ],
  describe(mesh) {
    const es = document.documentElement.dataset.lang === 'es';
    const cad = mesh.userData.source === 'cad';
    const tris = mesh.userData.triangles ? `${mesh.userData.triangles.toLocaleString()} ${es ? 'triángulos' : 'triangles'}` : '';
    return {
      kicker: cad ? `${es ? 'Geometría CAD' : 'CAD geometry'} · ${tris}` : `${es ? 'Representativo' : 'Stand-in'} · ${es ? 'medidas de catálogo' : 'catalogue dimensions'}`,
      title: mesh.name,
      text: cad ? (es ? 'Malla original del archivo STL, sin decimar.' : 'Original STL mesh, not decimated.') : (es ? 'Modelo paramétrico de tools/build_twin.py.' : 'Parametric part from tools/build_twin.py.'),
    };
  },
};

// ------------------------------------------------------------------ PerPetro XIAO
// Firmware routines from en_speech_commands_recognition_F/main/servo.c, as {FL, FR, BL, BR}
// logical degrees (90 = leg straight down). Steps: ['e', pose, ms] = ease_to (smoothstep),
// ['w', ms] = vTaskDelay, ['s', pose, ms] = direct write then hold.
const N = [90, 90, 90, 90];
const RESET = [['e', N, 500], ['w', 150]];
const rep = (n, steps) => Array.from({ length: n }, () => steps).flat();
const ROUTINES = {
  goodboy: [...RESET,
    ...[75, 105, 70, 110, 75, 105, 82, 98, 90].map((a, i) => ['s', [90, 90, a, 180 - a], [120, 120, 110, 110, 100, 100, 90, 90, 80][i]]),
    ['e', N, 300], ['w', 100]],
  sit: [...RESET, ['e', [75, 75, 90, 90], 600], ['w', 200], ['e', [90, 90, 110, 110], 700], ['w', 200],
    ['e', [75, 75, 120, 120], 150], ['w', 80], ['e', [90, 90, 135, 135], 150], ['w', 400]],
  lie: [...RESET, ['e', [60, 60, 90, 90], 500], ['w', 150], ['e', [80, 80, 60, 60], 500], ['w', 100],
    ['e', [120, 120, 50, 50], 200], ['w', 80], ['e', [180, 180, 0, 0], 600], ['w', 300]],
  stretch: [...RESET, ['e', [160, 160, 90, 90], 1000], ['w', 600], ['e', N, 800], ['w', 300],
    ['e', [90, 90, 30, 30], 1000], ['w', 600], ['e', N, 800], ['w', 200]],
  walk: [...RESET, ['e', [100, 100, 80, 80], 600], ['w', 300],
    ...rep(8, [['e', [130, 130, 80, 80], 250], ['e', [130, 130, 60, 60], 250], ['w', 80], ['e', [70, 70, 60, 60], 250], ['e', [70, 70, 110, 110], 250], ['w', 80]]),
    ['e', [100, 100, 80, 80], 400], ['e', N, 500], ['w', 200]],
  dance: [...RESET,
    ...rep(4, [['e', [60, 90, 90, 60], 350], ['w', 100], ['e', [90, 60, 60, 90], 350], ['w', 100]]), ['e', N, 400], ['w', 200],
    ['e', [120, 120, 120, 120], 600], ['w', 300], ['e', [60, 60, 60, 60], 600], ['w', 300], ['e', [120, 120, 120, 120], 500], ['w', 200],
    ['e', [60, 60, 60, 60], 500], ['w', 200], ['e', [120, 120, 120, 120], 400], ['w', 150], ['e', [60, 60, 60, 60], 400], ['w', 150],
    ['e', N, 500], ['w', 300],
    ['e', [60, 60, 90, 90], 500], ['w', 150], ['e', [80, 80, 60, 60], 500], ['w', 100], ['e', [180, 180, 0, 0], 700], ['w', 800],
    ...rep(5, [['e', [170, 180, 0, 10], 250], ['w', 50], ['e', [180, 170, 10, 0], 250], ['w', 50]]), ['e', [180, 180, 0, 0], 300], ['w', 400],
    ['e', [80, 80, 60, 60], 600], ['w', 150], ['e', [60, 60, 90, 90], 600], ['w', 150], ['e', N, 600], ['w', 300]],
};
// Logical angle -> limb rotation. ASSUMPTION (documented): a higher logical angle swings the
// foot forward. This matches the walk/stretch/lie-down comments; one header comment says the opposite.
const legs = (p) => ({ 'Limb-FL': p[0] - 90, 'Limb-FR': p[1] - 90, 'Limb-RL': p[2] - 90, 'Limb-RR': p[3] - 90 });
function toKeys(steps) {
  let t = 0, cur = N;
  const keys = [{ t: 0, a: legs(N) }];
  for (const s of steps) {
    if (s[0] === 'e') { t += s[2] / 1000; cur = s[1]; keys.push({ t, a: legs(cur) }); }
    else if (s[0] === 'w') { t += s[1] / 1000; keys.push({ t, a: legs(cur) }); }
    else { t += 0.03; cur = s[1]; keys.push({ t, a: legs(cur) }); t += s[2] / 1000 - 0.03; keys.push({ t, a: legs(cur) }); }
  }
  return keys;
}
const PIVOT_H = 37.01;   // mm, servo axis above ground at neutral (z 17.56 - (-19.45))
const LEG_L = 37.0;      // mm, pivot to tip (STL)
const BELLY = 8.11;      // mm, servo axis above the BodyLower underside
const AXLE_DX = 45.19;   // mm, front-rear axis spacing
const perpetro = {
  id: 'perpetro',
  model: `${BASE}models/perpetro.glb`,
  identity: '#e5173f',
  gridColor: '#ffffff',
  exposure: 1.0,
  envIntensity: 0.85,
  ariaLabel: { en: 'Interactive 3D model of the PerPetro XIAO quadruped', es: 'Modelo 3D interactivo del cuadrúpedo PerPetro XIAO' },
  pivotAnchor: ['servoFL', 'servoRL', 'servoFR', 'servoRR'],
  views: { iso: [1, 0.55, -1.15], side: [0, 0.12, -1] },
  pivots: { 'Limb-FL': 'servoFL', 'Limb-RL': 'servoRL', 'Limb-FR': 'servoFR', 'Limb-RR': 'servoRR' },
  explode(o) {
    const n = o.name;
    if (n === 'BodyTop') return [0, 0.03, 0];
    if (n === 'EarL') return [0, 0.048, -0.012];
    if (n === 'EarR') return [0, 0.048, 0.012];
    if (n === 'BodyPlate') return [0, 0.014, 0];
    if (n === 'Limb-FL' || n === 'Limb-RL') return [0, -0.003, -0.02];
    if (n === 'Limb-FR' || n === 'Limb-RR') return [0, -0.003, 0.02];
    return null;
  },
  anchorParent: {
    servoFL: (o) => o.name === 'Limb-FL', servoRL: (o) => o.name === 'Limb-RL', servoFR: (o) => o.name === 'Limb-FR', servoRR: (o) => o.name === 'Limb-RR',
    earL: (o) => o.name === 'EarL', earR: (o) => o.name === 'EarR', top: (o) => o.name === 'BodyTop', plate: (o) => o.name === 'BodyPlate',
  },
  poses: Object.fromEntries(Object.entries(ROUTINES).map(([k, steps]) => [k, { keys: toKeys(steps) }])),
  /** Simple contact model for the poses: each end of the body rests on its lowest support
   *  (feet, or the belly when the legs fold flat). Not part of the firmware. */
  ground(a) {
    const drop = (deg) => LEG_L * Math.cos((deg * Math.PI) / 180);
    const hf = Math.max(BELLY, drop(a['Limb-FL'] ?? 0), drop(a['Limb-FR'] ?? 0));
    const hr = Math.max(BELLY, drop(a['Limb-RL'] ?? 0), drop(a['Limb-RR'] ?? 0));
    return { dy: ((hf + hr) / 2 - PIVOT_H) / 1000, pitch: Math.atan2(hf - hr, AXLE_DX) };
  },
  hotspots: [
    { anchor: 'top', title: { en: 'Top shell · BodyTop', es: 'Carcasa superior · BodyTop' },
      text: { en: 'Encloses the XIAO ESP32-S3 Sense, the LiPo and the electronics. White PLA, 0.2 mm layers, 20 % infill.', es: 'Encierra la XIAO ESP32-S3 Sense, la LiPo y la electrónica. PLA blanco, capa de 0.2 mm, 20 % de relleno.' } },
    { anchor: 'plate', title: { en: 'Electronics plate · BodyPlate', es: 'Plataforma electrónica · BodyPlate' },
      text: { en: 'Carries the perfboard and the XIAO board, fixed with M2 × 4 screws.', es: 'Sostiene la placa perforada y la XIAO, fijadas con tornillos M2 × 4.' } },
    { anchor: 'servoFL', title: { en: 'Servo axis FL · D2 / GPIO 3', es: 'Eje servo FL · D2 / GPIO 3' },
      text: { en: 'MG90S on hardware LEDC PWM: 50 Hz, 14-bit, 500–2500 µs. One degree of freedom per leg, in the sagittal plane.', es: 'MG90S con PWM LEDC por hardware: 50 Hz, 14 bits, 500–2500 µs. Un grado de libertad por pata, en el plano sagital.' } },
    { anchor: 'servoRR', title: { en: 'Rear axis · 45.19 mm behind', es: 'Eje trasero · 45.19 mm atrás' },
      text: { en: 'The rear servo slots mirror the front ones in BodyLower; the three missing legs are placed from that geometry.', es: 'Las ranuras traseras de BodyLower reflejan las delanteras; las tres patas faltantes se colocan a partir de esa geometría.' } },
    { anchor: 'earL', title: { en: 'Ears · EarL / EarR', es: 'Orejas · EarL / EarR' },
      text: { en: 'Red PLA panels on the head end, fixed with M2 × 6 screws.', es: 'Paneles de PLA rojo en la cabeza, fijados con tornillos M2 × 6.' } },
  ],
  describe(mesh) {
    const es = document.documentElement.dataset.lang === 'es';
    const file = mesh.userData.file || `${mesh.name}.stl`;
    const derived = mesh.userData.placement === 'derived instance';
    return {
      kicker: `${es ? 'Geometría CAD' : 'CAD geometry'} · ${file}`,
      title: mesh.name,
      text: derived
        ? (es ? 'Instancia de la misma malla de pata, colocada en el eje de servo medido en BodyLower.' : 'Instance of the same limb mesh, placed on the servo axis measured in BodyLower.')
        : (es ? 'Malla original del STL, en su posición de ensamble.' : 'Original STL mesh in its assembly position.'),
    };
  },
};

export const CONFIGS = { balance, perpetro };
