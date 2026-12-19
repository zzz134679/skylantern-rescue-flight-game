// game.js — SKYLANTERN RESCUE: ride the wind currents.
//
// You open already flying, on autopilot, straight into a glowing golden
// current that streams through the first ring: the signature mechanic is
// under your wings in the first second and the first ring is seconds away.
// Any input hands you the controls. Currents boost speed and lift and sip
// fuel back, so the fast line through every mission is the wind's line.
//
// 12 campaign missions over 5 airspaces, Ring Rush, Rescue Ops and Free
// Flight; 4 aircraft; 24 achievements; fuel, hull, stall and gusting wind;
// chase and cockpit cameras; keyboard, mouse and touch.

import { AIRSPACES, AIRCRAFT, MISSIONS, ACHIEVEMENTS, MODES } from './data.js';
import { terrainHeight, RUNWAY, RUNWAY_ALT } from './world.js';
import { Renderer } from './render.js';
import { FlightAudio } from './audio.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapAngle = (a) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};
const SAVE_KEY = 'skylantern-rescue-v1';

const canvas = document.getElementById('sky');
const bannerEl = document.getElementById('banner');
const toastEl = document.getElementById('toast');
const overlayEl = document.getElementById('overlay');
const overlayContent = document.getElementById('overlay-content');
const renderer = new Renderer(canvas);
const audio = new FlightAudio();

// ---------- saved progress ----------
function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* private mode: play unsaved */ }
  return { stars: {}, achievements: [], aircraft: 'sparrow', stats: { rings: 0, rescues: 0, missions: 0 } };
}
const save = loadSave();
function persist() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* unsaved is fine */ }
}
const totalStars = () => Object.values(save.stars).reduce((a, b) => a + b, 0);
const unlockedMission = () => {
  let n = 1;
  for (const m of MISSIONS) if (save.stars[m.id]) n = Math.min(MISSIONS.length, m.id + 1);
  return n;
};

// ---------- game state ----------
const G = {
  mode: 'campaign',
  mission: MISSIONS[0],
  airspace: AIRSPACES.coast,
  aircraft: AIRCRAFT.find((a) => a.id === save.aircraft) || AIRCRAFT[0],
  plane: null,
  rings: [],
  currents: [],
  pickup: null,
  steps: [],
  stepIndex: 0,
  camera: 'chase',
  camHeading: 0,
  camPitch: 0,
  camRoll: 0,
  time: 0,
  missionTime: 0,
  score: 0,
  chain: 0,
  chainTimer: 0,
  inCurrent: false,
  currentBoost: 0,
  fuel: 100,
  hull: 100,
  passenger: false,
  autopilot: true,
  paused: false,
  finished: false,
  stall: false,
  shake: 0,
  damageFlash: 0,
  fovBoost: 0,
  particles: [],
  bannerUntil: 0,
  tutorialStep: 0,
  rushTimer: 0,
  rescueCount: 0,
  landingSink: null,
  windGust: 0,
  stallBeepAt: 0,
  hintAt: 0,
};

function banner(html, seconds = 3.4) {
  bannerEl.innerHTML = html;
  bannerEl.classList.remove('hidden');
  bannerEl.style.opacity = '1';
  G.bannerUntil = G.time + seconds;
}
function toast(title, body) {
  toastEl.innerHTML = `<b>${title}</b><span>${body}</span>`;
  toastEl.classList.remove('hidden');
  setTimeout(() => toastEl.classList.add('hidden'), 4200);
}
function earn(id) {
  if (save.achievements.includes(id)) return;
  save.achievements.push(id);
  persist();
  const found = ACHIEVEMENTS.find((a) => a.id === id);
  if (found && !G.suppressToasts) toast('★ TROPHY EARNED', `${found.name} — ${found.desc}`);
}

// ---------- mission construction ----------
// A ring course is a flowing line of gates; the golden current is threaded
// through the same points, so following the wind is following the course.
function ringCourse(airspace, count, seed, startZ = 2150) {
  const rings = [];
  let x = 0;
  let z = startZ;
  let heading = 0;
  for (let i = 0; i < count; i++) {
    // the first ring sits almost straight ahead, close: the opening line
    // threads it within seconds, then the course starts to wander
    const swayScale = Math.min(1, i / 2);
    const sway = (Math.sin(seed * 1.7 + i * 1.35) * 620 + Math.sin(seed + i * 0.6) * 240) * swayScale;
    x = clamp(sway, -1900, 1900);
    z -= i === 0 ? 700 : 820 + ((seed * 37 + i * 211) % 320);
    const ground = Math.max(airspace.waterLevel, terrainHeight(airspace, x, z));
    const y = i === 0
      ? RUNWAY_ALT[airspace.id] + 288
      : ground + 230 + Math.sin(seed * 2.3 + i * 1.1) * 85;
    const nextX = clamp(Math.sin(seed * 1.7 + (i + 1) * 1.35) * 620, -1900, 1900);
    heading = Math.atan2(nextX - x, 900);
    rings.push({ x, y, z, r: i === 0 ? 54 : 44, heading, state: 'todo' });
  }
  return rings;
}

function currentThrough(points, lead = null) {
  const pts = [];
  if (lead) pts.push(lead);
  for (const p of points) pts.push({ x: p.x, y: p.y, z: p.z });
  return { points: pts };
}

// Two decorative side currents so the sky always shows the wind at work,
// even away from the objective line.
function sideCurrents(airspace, seed) {
  const currents = [];
  for (const side of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const x = side * (1500 + Math.sin(seed + i * 1.2) * 420);
      const z = 1600 - i * 950;
      const ground = Math.max(airspace.waterLevel, terrainHeight(airspace, x, z));
      pts.push({ x, y: ground + 300 + Math.sin(i * 1.4 + seed) * 70, z });
    }
    currents.push({ points: pts });
  }
  return currents;
}

function spawnPlane(altitude = 300, z = 2150, x = 0, heading = 0) {
  const craft = G.aircraft;
  G.plane = {
    x, y: RUNWAY_ALT[G.airspace.id] + altitude, z,
    heading, pitch: 0.02, roll: 0, rollInput: 0, pitchInput: 0,
    speed: craft.cruise + 6, throttle: 0.74, aircraft: craft,
  };
  G.camHeading = heading;
  G.camPitch = -0.045;
  G.camRoll = 0;
  G.fuel = craft.fuel;
  G.hull = craft.hull;
  G.passenger = false;
  G.chain = 0;
  G.chainTimer = 0;
  G.inCurrent = false;
  G.currentBoost = 0;
  G.missionTime = 0;
  G.score = 0;
  G.finished = false;
  G.autopilot = true;
  G.particles = [];
  G.landingSink = null;
}

function buildCampaignMission(mission) {
  G.mode = 'campaign';
  G.mission = mission;
  G.airspace = AIRSPACES[mission.airspace];
  const air = G.airspace;
  spawnPlane();
  G.rings = [];
  G.pickup = null;
  G.steps = [];
  const seed = mission.id * 3 + 1;

  if (mission.kind === 'rings' || mission.kind === 'storm' || mission.kind === 'landing') {
    G.rings = ringCourse(air, mission.count, seed);
    for (const ring of G.rings) G.steps.push({ type: 'ring', ring });
    if (mission.kind === 'landing') G.steps.push({ type: 'land' });
    const lead = { x: G.plane.x, y: G.plane.y - 6, z: G.plane.z + 500 };
    G.currents = [currentThrough(G.rings, lead), ...sideCurrents(air, seed)];
  } else if (mission.kind === 'rescue') {
    const kinds = { coast: 'balloon', peaks: 'climber', storm: 'sailor' };
    const px = mission.id === 7 ? -900 : 650;
    const pz = -2400;
    const ground = Math.max(air.waterLevel, terrainHeight(air, px, pz));
    const py = mission.kind === 'rescue' && air.id === 'coast' ? ground + 150 : ground + 26;
    G.pickup = {
      x: px, y: py, z: pz, kind: kinds[air.id] || 'climber',
      label: air.id === 'coast' ? 'STRANDED BALLOON' : air.id === 'storm' ? 'SHIPWRECK SAILOR' : 'STRANDED CLIMBER',
    };
    G.steps = [{ type: 'pickup' }, { type: 'land' }];
    const approach = { x: px + 500, y: py + 90, z: pz + 1500 };
    const home = { x: 0, y: RUNWAY_ALT[air.id] + 190, z: 1500 };
    G.currents = [
      currentThrough([approach, G.pickup, { x: px - 400, y: py + 160, z: pz + 1400 }, home],
        { x: G.plane.x, y: G.plane.y - 6, z: G.plane.z + 500 }),
      ...sideCurrents(air, seed),
    ];
  } else if (mission.kind === 'delivery') {
    const px = air.id === 'city' ? 1300 : 900;
    const pz = -3000;
    const ground = Math.max(air.waterLevel, terrainHeight(air, px, pz));
    G.pickup = { x: px, y: ground + (air.id === 'city' ? 190 : 70), z: pz, kind: 'crate', label: 'LANTERN CRATE' };
    const drop = {
      x: air.id === 'city' ? -1200 : -700, z: -900, r: 48, heading: 0.5, state: 'todo',
      y: Math.max(air.waterLevel, terrainHeight(air, -900, -900)) + 150,
    };
    G.rings = [drop];
    G.steps = [{ type: 'pickup' }, { type: 'ring', ring: drop, drop: true }];
    G.currents = [
      currentThrough([{ x: px - 300, y: G.pickup.y + 60, z: pz + 1300 }, G.pickup,
        { x: 100, y: drop.y + 130, z: -1900 }, drop],
        { x: G.plane.x, y: G.plane.y - 6, z: G.plane.z + 500 }),
      ...sideCurrents(air, seed),
    ];
  }
  G.stepIndex = 0;
  refreshRingStates();
  G.tutorialStep = 0;
}

function buildMode(modeId, airspaceId = 'coast') {
  if (modeId === 'campaign') {
    buildCampaignMission(G.mission);
    return;
  }
  G.mode = modeId;
  G.airspace = AIRSPACES[airspaceId] || AIRSPACES.coast;
  const air = G.airspace;
  spawnPlane();
  G.pickup = null;
  G.rings = [];
  G.steps = [];
  if (modeId === 'rush') {
    G.rushTimer = 90;
    G.rings = ringCourse(air, 14, 99);
    for (const ring of G.rings) G.steps.push({ type: 'ring', ring });
    G.currents = [currentThrough(G.rings, { x: 0, y: G.plane.y - 6, z: G.plane.z + 500 }), ...sideCurrents(air, 99)];
  } else if (modeId === 'rescue') {
    G.rescueCount = 0;
    newRescueCallout();
  } else { // free flight: currents and a few sightseeing rings, no steps
    G.rings = ringCourse(air, 8, 55);
    G.currents = [currentThrough(G.rings, { x: 0, y: G.plane.y - 6, z: G.plane.z + 500 }), ...sideCurrents(air, 55)];
  }
  G.stepIndex = 0;
  refreshRingStates();
  G.tutorialStep = 0;
}

function newRescueCallout() {
  const air = G.airspace;
  const angle = Math.random() * TAU;
  const dist = 2600 + Math.random() * 1600;
  const px = clamp(Math.sin(angle) * dist, -3400, 3400);
  const pz = clamp(-Math.cos(angle) * dist - 800, -4600, 1800);
  const ground = Math.max(air.waterLevel, terrainHeight(air, px, pz));
  G.pickup = {
    x: px, y: ground + 30, z: pz, kind: air.id === 'coast' || air.id === 'storm' ? 'sailor' : 'climber',
    label: 'RESCUE CALLOUT',
  };
  G.steps = [{ type: 'pickup' }, { type: 'land' }];
  G.stepIndex = 0;
  G.rings = [];
  const home = { x: 0, y: RUNWAY_ALT[air.id] + 190, z: 1500 };
  G.currents = [
    currentThrough([{ x: px * 0.5, y: G.pickup.y + 170, z: (pz + 1500) / 2 }, G.pickup,
      { x: px * 0.4, y: G.pickup.y + 220, z: pz + 1500 }, home]),
    ...sideCurrents(air, 77),
  ];
}

function refreshRingStates() {
  const step = G.steps[G.stepIndex];
  for (const ring of G.rings) {
    if (ring.state === 'done') continue;
    ring.state = step && step.type === 'ring' && step.ring === ring ? 'next' : 'todo';
  }
}

function currentTarget() {
  const step = G.steps[G.stepIndex];
  if (!step) return null;
  if (step.type === 'ring') return step.ring;
  if (step.type === 'pickup') return G.pickup;
  if (step.type === 'land') return { x: 0, y: RUNWAY_ALT[G.airspace.id] + 40, z: RUNWAY.thresholdZ };
  return null;
}

function objectiveText() {
  const step = G.steps[G.stepIndex];
  if (G.mode === 'free') return 'Free flight — ride the currents, see the sights';
  if (G.mode === 'rush') return `Thread the rings — ${Math.ceil(G.rushTimer)}s left`;
  if (!step) return 'Sortie complete';
  if (step.type === 'ring') {
    const done = G.rings.filter((r) => r.state === 'done').length;
    return step.drop ? 'Drop the lantern crate through the ring' : `Through the golden ring — ${done + 1} of ${G.rings.length}`;
  }
  if (step.type === 'pickup') {
    return G.pickup && G.pickup.kind === 'crate'
      ? 'Collect the lantern crate — slow pass'
      : 'Slow pass (under 75 kt) to pick them up';
  }
  if (step.type === 'land') return G.passenger ? 'Passenger aboard — land gently on the lit runway' : 'Land gently on the lantern-lit runway';
  return '';
}

// ---------- particles ----------
function burst(x, y, z, color, count = 26, speed = 16) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * TAU;
    const b = Math.random() * TAU;
    G.particles.push({
      x, y, z,
      vx: Math.cos(a) * Math.cos(b) * speed,
      vy: Math.sin(b) * speed * 0.7,
      vz: Math.sin(a) * Math.cos(b) * speed,
      life: 0.9 + Math.random() * 0.7,
      maxLife: 1.6,
      color,
      size: 1.6 + Math.random() * 2.2,
    });
  }
}
function trailParticle() {
  const p = G.plane;
  const back = 14;
  for (const side of [-1, 1]) {
    const rx = Math.cos(p.heading) * side * 13;
    const rz = Math.sin(p.heading) * side * 13;
    G.particles.push({
      x: p.x - Math.sin(p.heading) * back + rx,
      y: p.y - 1,
      z: p.z + Math.cos(p.heading) * back + rz,
      vx: 0, vy: -1.2, vz: 0,
      life: 0.85, maxLife: 0.85,
      color: G.inCurrent ? '#ffd98a' : '#ffffff',
      size: G.inCurrent ? 2.6 : 1.7,
    });
  }
}

// ---------- flight model ----------
const keys = new Set();
let dragSteer = null;

function takeControl() {
  if (G.autopilot && !G.finished) {
    G.autopilot = false;
    if (G.tutorialStep === 0) {
      G.tutorialStep = 1;
      banner('Steer with <b>← →</b> roll · <b>↑</b> climb · <b>↓</b> descend<small>Shift / Ctrl throttle · drag also steers</small>', 4.2);
    }
  }
  audio.unlock();
}

function autopilotInputs(dt) {
  const target = currentTarget() || { x: 0, y: G.plane.y, z: G.plane.z - 2000 };
  const p = G.plane;
  const desired = Math.atan2(target.x - p.x, -(target.z - p.z));
  const turn = wrapAngle(desired - p.heading);
  p.rollInput = clamp(turn * 2.1, -0.85, 0.85);
  const dist = Math.hypot(target.x - p.x, target.z - p.z);
  const desiredPitch = clamp(Math.atan2(target.y - p.y, Math.max(220, dist)), -0.22, 0.26);
  p.pitchInput = clamp(desiredPitch / 0.5, -0.6, 0.6);
  p.throttle = lerp(p.throttle, 0.74, dt * 0.8);
}

function distanceToSegment(px, py, pz, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = px - a.x, apy = py - a.y, apz = pz - a.z;
  const len2 = abx * abx + aby * aby + abz * abz || 1;
  const t = clamp((apx * abx + apy * aby + apz * abz) / len2, 0, 1);
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return Math.hypot(dx, dy, dz);
}

function checkCurrent() {
  const p = G.plane;
  for (const current of G.currents) {
    const pts = current.points;
    for (let i = 0; i < pts.length - 1; i++) {
      if (distanceToSegment(p.x, p.y, p.z, pts[i], pts[i + 1]) < 46) return true;
    }
  }
  return false;
}

function updateFlight(dt) {
  const p = G.plane;
  const craft = G.aircraft;
  if (G.autopilot) autopilotInputs(dt);
  else {
    p.rollInput = 0;
    p.pitchInput = 0;
    if (keys.has('arrowleft') || keys.has('a')) p.rollInput -= 1;
    if (keys.has('arrowright') || keys.has('d')) p.rollInput += 1;
    if (keys.has('arrowup') || keys.has('w')) p.pitchInput += 1;
    if (keys.has('arrowdown') || keys.has('s')) p.pitchInput -= 1;
    if (dragSteer) {
      p.rollInput = clamp(p.rollInput + dragSteer.x, -1, 1);
      p.pitchInput = clamp(p.pitchInput - dragSteer.y, -1, 1);
    }
    if (keys.has('shift')) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
    if (keys.has('control') || keys.has('c') && keys.has('control')) p.throttle = clamp(p.throttle - dt * 0.55, 0, 1);
    if (keys.has('pageup')) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
    if (keys.has('pagedown')) p.throttle = clamp(p.throttle - dt * 0.55, 0, 1);
  }
  const braking = keys.has(' ') || touchBrake;

  // attitude: roll and pitch chase the pilot's inputs, then settle level
  const rollTarget = p.rollInput * 1.08;
  p.roll += clamp(rollTarget - p.roll, -dt * 2.6, dt * 2.6);
  if (!p.rollInput) p.roll = lerp(p.roll, 0, dt * 1.1);
  const pitchTarget = p.pitchInput * 0.52;
  p.pitch += clamp(pitchTarget - p.pitch, -dt * 1.7, dt * 1.7);
  if (!p.pitchInput) p.pitch = lerp(p.pitch, 0.015, dt * 0.7);

  // the wind current: boost, lift and a sip of fuel
  const wasInCurrent = G.inCurrent;
  G.inCurrent = checkCurrent();
  if (G.inCurrent) G.lastCurrentAt = G.time;
  // a brief slip off the ribbon's edge is the same ride, not a new link
  if (G.inCurrent && !wasInCurrent && G.time - (G.leftCurrentAt || -99) > 2.5) {
    G.chain = G.chainTimer > 0 ? Math.min(9, G.chain + 1) : 1;
    G.chainTimer = 6;
    audio.currentWhoosh();
    burst(p.x, p.y, p.z, '#ffd98a', 18, 11);
    if (G.tutorialStep <= 1) {
      G.tutorialStep = 2;
      banner('» You are riding the <b>wind current</b> — faster, lifted, sipping fuel<small>Chain currents through the rings to keep the boost</small>', 4.4);
    }
    earn('first-current');
    if (G.chain >= 3) earn('chain-3');
    if (G.chain >= 6) earn('chain-6');
  }
  if (!G.inCurrent && wasInCurrent) G.leftCurrentAt = G.time;
  if (G.chainTimer > 0) G.chainTimer -= dt;
  else if (!G.inCurrent) G.chain = 0;
  G.currentBoost = lerp(G.currentBoost, G.inCurrent ? Math.min(27, 15 + G.chain * 2.2) : 0, dt * (G.inCurrent ? 1.6 : 0.55));
  G.fovBoost = lerp(G.fovBoost, G.inCurrent ? 1 : 0, dt * 2);

  // airspeed: throttle, gravity in climbs/dives, drag, brake, current boost
  const fuelFactor = G.fuel > 0 ? 1 : 0.12;
  const targetSpeed = p.throttle * craft.maxSpeed * fuelFactor + G.currentBoost;
  p.speed += clamp(targetSpeed - p.speed, -dt * 13, dt * 9);
  p.speed -= Math.sin(p.pitch) * 10.5 * dt;
  if (braking) p.speed -= dt * 17;
  p.speed = clamp(p.speed, 9, craft.maxSpeed + 42);

  // stall: too slow and the nose drops until speed returns
  G.stall = p.speed < craft.stall;
  if (G.stall) {
    p.pitch = lerp(p.pitch, -0.34, dt * 1.5);
    if (G.time > G.stallBeepAt) {
      audio.stallWarning();
      G.stallBeepAt = G.time + 1.15;
    }
  }

  // turn comes from bank, disciplined by speed
  const turnAuthority = craft.turn * clamp(p.speed / 46, 0.45, 1.25);
  p.heading = wrapAngle(p.heading + Math.sin(p.roll) * turnAuthority * dt);

  // wind and storm gusts shove the airframe sideways
  const air = G.airspace;
  G.windGust = air.id === 'storm'
    ? Math.sin(G.time * 0.7) * 6 + Math.sin(G.time * 2.3) * 3.4
    : Math.sin(G.time * 0.4) * air.wind * 0.35;
  const windX = Math.sin(air.sunAzimuth) * (air.wind + G.windGust);
  const windZ = Math.cos(air.sunAzimuth) * (air.wind + G.windGust) * 0.6;
  if (air.id === 'storm') G.shake = Math.max(G.shake, 0.14 + Math.abs(G.windGust) * 0.012);

  const vx = Math.sin(p.heading) * Math.cos(p.pitch) * p.speed + windX;
  const vz = -Math.cos(p.heading) * Math.cos(p.pitch) * p.speed + windZ;
  let vy = Math.sin(p.pitch) * p.speed;
  if (G.inCurrent) vy += 5.5; // the current carries you up
  if (G.stall) vy -= (craft.stall - p.speed) * 0.62;
  p.x += vx * dt;
  p.z += vz * dt;
  p.y += vy * dt;
  p.vy = vy;
  p.y = Math.min(p.y, 2600);

  // fuel burns with throttle; currents sip it back
  if (!G.finished) {
    G.fuel -= Math.pow(p.throttle, 1.6) * dt * 1.05 * fuelFactor;
    if (G.inCurrent) G.fuel += dt * 0.85;
    G.fuel = clamp(G.fuel, 0, craft.fuel);
  }

  // soft world edge: a gentle turn-back warning, never a wall
  const distHome = Math.hypot(p.x, p.z);
  if (distHome > 10500 && G.time > G.hintAt) {
    banner('The lanterns end here — turn back toward the bay<small>Follow the golden current home</small>', 3);
    G.hintAt = G.time + 14;
  }

  // camera follows with lag, and never fights the pilot
  G.camHeading += wrapAngle(p.heading - G.camHeading) * Math.min(1, dt * 3.4);
  G.camPitch = lerp(G.camPitch, -0.045 + p.pitch * 0.42, Math.min(1, dt * 3));
  G.camRoll = lerp(G.camRoll, p.roll, Math.min(1, dt * 3.2));
  G.shake = Math.max(0, G.shake - dt * 1.7);
  G.damageFlash = Math.max(0, G.damageFlash - dt * 0.9);

  if (Math.abs(p.roll) > 0.5 || G.inCurrent || p.speed > craft.cruise + 14) trailParticle();

  // achievements from raw flight
  const knots = p.speed * 1.94384;
  if (knots >= 200 && G.inCurrent) earn('speed-200');
  if (p.y * 3.28084 >= 6000) earn('high-6000');
  const ground = Math.max(air.waterLevel, terrainHeight(air, p.x, p.z));
  if (air.waterLevel >= ground - 1 && (p.y - air.waterLevel) * 3.28084 < 30 && knots > 90) earn('low-pass');

  audio.updateFlight(p.throttle * fuelFactor, p.speed, G.inCurrent, !craft.prop);
  checkGroundContact(vy);
  checkObjectives(dt);
}

function checkGroundContact(vy) {
  if (G.finished) return;
  const p = G.plane;
  const air = G.airspace;
  const ground = Math.max(air.waterLevel, terrainHeight(air, p.x, p.z));
  if (p.y > ground + 3.2) return;
  const onRunway = Math.abs(p.x) < RUNWAY.width / 2 + 14 && Math.abs(p.z) < RUNWAY.length / 2 + 60;
  const headingErr = Math.min(Math.abs(wrapAngle(p.heading)), Math.abs(wrapAngle(p.heading - Math.PI)));
  const sink = -vy;
  if (onRunway && headingErr < 0.45 && sink < 7.5 && p.speed < 58) {
    G.landingSink = sink;
    p.y = ground + 3.2;
    p.pitch = lerp(p.pitch, 0, 0.6);
    p.roll = lerp(p.roll, 0, 0.6);
    p.speed = Math.max(0, p.speed - 26 * 0.016 * 8);
    audio.thud(false);
    burst(p.x, p.y, p.z, '#ffffff', 14, 7);
    const step = G.steps[G.stepIndex];
    if (step && step.type === 'land') {
      completeStep();
    } else if (G.mode === 'free') {
      banner('Touchdown. Roll out, then throttle up to fly again<small>Shift raises the throttle</small>', 3.4);
      p.throttle = Math.min(p.throttle, 0.25);
    } else {
      banner('Down on the strip — but the sortie is not finished<small>Throttle up (Shift) and climb back to the objective</small>', 3.6);
      p.throttle = Math.min(p.throttle, 0.3);
    }
    if (sink < 1.5) earn('gentle-landing');
    if (air.night > 0.5) earn('night-landing');
    return;
  }
  // rough arrival: damage and a bounce, or the end of the sortie
  const hard = sink > 11 || p.speed > 72 || Math.abs(p.roll) > 0.85;
  G.hull -= hard ? 65 : 34;
  G.damageFlash = 0.5;
  G.shake = 1.6;
  audio.thud(true);
  burst(p.x, p.y, p.z, '#c9b896', 34, 15);
  if (G.hull <= 0 || sink > 19) {
    finishSortie(false, ground <= air.waterLevel + 1 ? 'You ditched in the water.' : 'The airframe gave up on impact.');
    return;
  }
  p.y = ground + 26;
  p.pitch = Math.max(p.pitch, 0.14);
  p.speed = Math.max(G.aircraft.stall + 9, p.speed * 0.62);
  banner(`✕ Rough arrival — hull ${Math.max(0, Math.round(G.hull))}%<small>Climb away and mind the ground</small>`, 3.2);
}

function checkObjectives(dt) {
  if (G.finished) return;
  const p = G.plane;
  if (G.mode === 'rush') {
    G.rushTimer -= dt;
    if (G.rushTimer <= 0) {
      const done = G.rings.filter((r) => r.state === 'done').length;
      if (done >= 20) earn('ring-rush-20');
      finishSortie(true, `Ring Rush over: ${done} rings threaded.`);
      return;
    }
  }
  if (G.mode === 'free') {
    // sightseeing rings still chime and count
    for (const ring of G.rings) {
      if (ring.state !== 'done' && Math.hypot(p.x - ring.x, p.y - ring.y, p.z - ring.z) < ring.r) {
        ring.state = 'done';
        ringPassed(ring, false);
      }
    }
    return;
  }
  const step = G.steps[G.stepIndex];
  if (!step) return;
  if (step.type === 'ring') {
    const ring = step.ring;
    const dist = Math.hypot(p.x - ring.x, p.y - ring.y, p.z - ring.z);
    if (dist < ring.r) {
      ring.state = 'done';
      ringPassed(ring, true, step.drop);
      completeStep();
    }
  } else if (step.type === 'pickup' && G.pickup) {
    const dist = Math.hypot(p.x - G.pickup.x, p.y - G.pickup.y, p.z - G.pickup.z);
    if (dist < 58) {
      if (p.speed * 1.94384 < 78) {
        const wasCrate = G.pickup.kind === 'crate';
        burst(G.pickup.x, G.pickup.y, G.pickup.z, '#ffb59a', 30, 12);
        audio.pickupCall();
        G.pickup = null;
        G.passenger = !wasCrate;
        G.score += 400;
        banner(wasCrate ? '★ Lantern crate aboard — drop it through the ring' : '★ Passenger aboard — bring them home to the lit runway<small>Land gently: slow, lined up, sink under control</small>', 4);
        completeStep();
      } else if (G.time > G.hintAt) {
        banner('Too fast to pick up — brake with <b>Space</b>, under 75 kt<small>Circle back through the halo, slow and level</small>', 3);
        G.hintAt = G.time + 6;
      }
    }
  }
}

function ringPassed(ring, scored, drop = false) {
  const p = G.plane;
  const centreDist = Math.hypot(p.x - ring.x, p.y - ring.y, p.z - ring.z);
  const centreBonus = centreDist < 13;
  G.score += centreBonus ? 260 : 150;
  if (G.inCurrent) G.score += 40 * Math.max(1, G.chain);
  save.stats.rings += 1;
  persist();
  audio.ringChime(G.chain);
  burst(ring.x, ring.y, ring.z, centreBonus ? '#ffe9b0' : '#96f0e8', centreBonus ? 40 : 26, 17);
  earn('first-ring');
  if (save.stats.rings >= 25) earn('rings-25');
  if (save.stats.rings >= 100) earn('rings-100');
  if (centreDist < 4) earn('dead-centre');
  if (drop) banner('★ Lanterns delivered — the village lights up below', 3.4);
  else if (centreBonus) banner('◎ Dead centre! +260', 1.9);
  else if (G.tutorialStep === 2) {
    G.tutorialStep = 3;
    banner('★ Through the ring! Follow the current to the next one<small>The golden arrow and compass bug point the way</small>', 3.6);
  }
}

function completeStep() {
  G.stepIndex += 1;
  refreshRingStates();
  if (G.stepIndex >= G.steps.length) {
    if (G.mode === 'rescue') {
      G.rescueCount += 1;
      save.stats.rescues += 1;
      persist();
      earn('first-rescue');
      if (save.stats.rescues >= 5) earn('rescues-5');
      banner(`★ Rescue ${G.rescueCount} complete — next callout coming in`, 3.6);
      audio.fanfare();
      G.passenger = false;
      // climb away and take the next callout
      G.plane.y += 130;
      G.plane.speed = Math.max(G.plane.speed, G.aircraft.cruise);
      G.plane.throttle = Math.max(G.plane.throttle, 0.7);
      newRescueCallout();
      refreshRingStates();
      return;
    }
    finishSortie(true);
  }
}

function finishSortie(success, note = '') {
  if (G.finished) return;
  G.finished = true;
  const mission = G.mission;
  let stars = 0;
  if (success && G.mode === 'campaign') {
    stars = 1;
    if (G.missionTime <= mission.par) stars += 1;
    if (G.hull >= G.aircraft.hull * 0.68 && G.fuel >= G.aircraft.fuel * 0.16) stars += 1;
    const previous = save.stars[mission.id] || 0;
    if (stars > previous) save.stars[mission.id] = stars;
    save.stats.missions = Object.keys(save.stars).length;
    persist();
    if (stars === 3) earn('three-stars');
    if (totalStars() >= 24) earn('stars-24');
    if (save.stats.missions >= 6) earn('campaign-6');
    if (save.stats.missions >= 12) earn('campaign-12');
    if (G.fuel >= G.aircraft.fuel * 0.5) earn('fuel-saver');
    if (mission.airspace === 'storm') earn('storm-clear');
    if (mission.airspace === 'peaks') earn('snow-clear');
    if (mission.airspace === 'city') earn('city-clear');
    if (mission.airspace === 'canyon') earn('canyon-clear');
    if (mission.kind === 'rescue') {
      save.stats.rescues += 1;
      persist();
      earn('first-rescue');
      if (save.stats.rescues >= 5) earn('rescues-5');
    }
    audio.fanfare();
  }
  if (!success) audio.thud(true);
  showSettlement(success, stars, note);
}

// ---------- overlay: hangar, mission board, settlement ----------
function starsText(n) {
  return '★'.repeat(n) + '☆'.repeat(Math.max(0, 3 - n));
}

function showHangar() {
  G.paused = true;
  const unlocked = unlockedMission();
  const missionCards = MISSIONS.map((m) => {
    const locked = m.id > unlocked;
    const stars = save.stars[m.id] || 0;
    return `<button class="card" data-mission="${m.id}" ${locked ? 'disabled' : ''}>
      <div class="kicker">MISSION ${m.id} · ${AIRSPACES[m.airspace].name.toUpperCase()} · ${m.kind.toUpperCase()}</div>
      <div class="name">${locked ? '🔒 ' : ''}${m.name}</div>
      <div class="desc">${m.brief}</div>
      <div class="meta"><span class="stars">${starsText(stars)}</span> · par ${m.par}s</div>
    </button>`;
  }).join('');
  const aircraftCards = AIRCRAFT.map((a) => {
    const locked = totalStars() < a.starsNeeded;
    const stat = (label, v) => `<div class="statbar"><span>${label}</span><span class="track"><span class="fill" style="display:block;width:${Math.round(v * 100)}%"></span></span></div>`;
    return `<button class="card ${G.aircraft.id === a.id ? 'selected' : ''}" data-aircraft="${a.id}" ${locked ? 'disabled' : ''}>
      <div class="kicker">${a.role.toUpperCase()}</div>
      <div class="name"><span style="color:${a.paint}">✈</span> ${a.name}</div>
      <div class="desc">${a.blurb}</div>
      ${stat('SPEED', a.maxSpeed / 130)}${stat('TURN', a.turn)}${stat('TANK', a.fuel / 155)}${stat('HULL', a.hull / 145)}
      <div class="meta">${locked ? `🔒 unlocks at ${a.starsNeeded} ★ (you have ${totalStars()} ★)` : G.aircraft.id === a.id ? '✓ SELECTED' : 'Tap to select'}</div>
    </button>`;
  }).join('');
  const modeCards = MODES.map((m) => `<button class="card" data-mode="${m.id}">
      <div class="kicker">MODE</div><div class="name">${m.name}</div><div class="desc">${m.desc}</div>
    </button>`).join('');
  const achievementCards = ACHIEVEMENTS.map((a) => {
    const earned = save.achievements.includes(a.id);
    return `<div class="achievement ${earned ? 'earned' : ''}"><b>${earned ? '★' : '·'} ${a.name}</b>${a.desc}</div>`;
  }).join('');
  overlayContent.innerHTML = `
    <h1>SKYLANTERN <span class="accent">RESCUE</span></h1>
    <p class="tagline">Ride the <b>glowing wind currents</b> — they boost your speed, lift you over the ridges and sip fuel back.
    Thread rings, rescue the stranded, deliver lanterns and land on the lit strip.
    <b>12 missions · 5 airspaces · 4 aircraft · 24 trophies</b> · you hold <b>${totalStars()} ★</b> and <b>${save.achievements.length}/24</b> trophies.</p>
    <div class="big-actions">
      <button id="resume-btn">▶ ${G.finished ? 'Fly again' : 'Back to the sky'}</button>
      <button class="ghost" id="restart-btn">↺ Restart sortie</button>
    </div>
    <h2>MODES</h2><div class="grid modes">${modeCards}</div>
    <h2>CAMPAIGN — 12 MISSIONS</h2><div class="grid missions">${missionCards}</div>
    <h2>AIRCRAFT — 4 TO UNLOCK</h2><div class="grid aircraft">${aircraftCards}</div>
    <h2>TROPHIES — ${save.achievements.length} OF 24</h2><div class="achievements">${achievementCards}</div>
    <p class="controls-line"><b>←</b><b>→</b> roll &nbsp;<b>↑</b> climb &nbsp;<b>↓</b> descend &nbsp;<b>Shift</b>/<b>Ctrl</b> throttle
    &nbsp;<b>Space</b> brake &nbsp;<b>C</b> camera &nbsp;<b>M</b> mute &nbsp;<b>R</b> restart &nbsp;<b>Esc</b> hangar &nbsp;·&nbsp; drag to steer, wheel for throttle, touch works too.</p>`;
  overlayEl.classList.remove('hidden');
  overlayEl.scrollTop = 0;
  document.getElementById('resume-btn').addEventListener('click', () => {
    audio.click();
    if (G.finished) restartSortie();
    hideOverlay();
  });
  document.getElementById('restart-btn').addEventListener('click', () => {
    audio.click();
    restartSortie();
    hideOverlay();
  });
  overlayContent.querySelectorAll('[data-mission]').forEach((el) => {
    el.addEventListener('click', () => {
      const mission = MISSIONS.find((m) => m.id === Number(el.dataset.mission));
      audio.click();
      buildCampaignMission(mission);
      hideOverlay();
      announceMission();
    });
  });
  overlayContent.querySelectorAll('[data-aircraft]').forEach((el) => {
    el.addEventListener('click', () => {
      G.aircraft = AIRCRAFT.find((a) => a.id === el.dataset.aircraft);
      save.aircraft = G.aircraft.id;
      persist();
      audio.click();
      restartSortie();
      showHangar();
    });
  });
  overlayContent.querySelectorAll('[data-mode]').forEach((el) => {
    el.addEventListener('click', () => {
      audio.click();
      if (el.dataset.mode === 'campaign') buildCampaignMission(G.mission);
      else buildMode(el.dataset.mode, G.airspace.id);
      hideOverlay();
      announceMission();
    });
  });
}

function showSettlement(success, stars, note) {
  G.paused = true;
  const mission = G.mission;
  const title = G.mode === 'campaign'
    ? `${mission.name} — ${AIRSPACES[mission.airspace].name}`
    : MODES.find((m) => m.id === G.mode).name;
  const mins = Math.floor(G.missionTime / 60);
  const secs = Math.round(G.missionTime % 60);
  const next = MISSIONS.find((m) => m.id === mission.id + 1);
  overlayContent.innerHTML = `
    <div class="settlement">
      <div class="verdict">${success ? '★ SORTIE COMPLETE' : '✕ SORTIE LOST'}</div>
      <p class="tagline">${title}${note ? ` — ${note}` : ''}</p>
      ${G.mode === 'campaign' && success ? `<div class="stars-big">${starsText(stars)}</div>` : ''}
      <table>
        <tr><td>Time</td><td>${mins}:${String(secs).padStart(2, '0')}${G.mode === 'campaign' ? ` (par ${mission.par}s)` : ''}</td></tr>
        <tr><td>Score</td><td>${G.score}</td></tr>
        <tr><td>Best current chain</td><td>×${Math.max(1, G.chain)}</td></tr>
        <tr><td>Fuel remaining</td><td>${Math.round((G.fuel / G.aircraft.fuel) * 100)}%</td></tr>
        <tr><td>Hull</td><td>${Math.max(0, Math.round((G.hull / G.aircraft.hull) * 100))}%</td></tr>
        ${G.landingSink !== null ? `<tr><td>Landing sink</td><td>${G.landingSink.toFixed(1)} m/s</td></tr>` : ''}
        <tr><td>Campaign stars</td><td>${totalStars()} ★</td></tr>
      </table>
      <div class="big-actions" style="justify-content:center">
        ${success && G.mode === 'campaign' && next ? `<button id="next-btn">▶ Next: ${next.name}</button>` : ''}
        <button id="again-btn" class="${success && next ? 'ghost' : ''}">↺ Fly it again</button>
        <button id="hangar-btn" class="ghost">Hangar & missions</button>
      </div>
    </div>`;
  overlayEl.classList.remove('hidden');
  const nextBtn = document.getElementById('next-btn');
  if (nextBtn) nextBtn.addEventListener('click', () => {
    audio.click();
    buildCampaignMission(next);
    hideOverlay();
    announceMission();
  });
  document.getElementById('again-btn').addEventListener('click', () => {
    audio.click();
    restartSortie();
    hideOverlay();
    announceMission();
  });
  document.getElementById('hangar-btn').addEventListener('click', () => {
    audio.click();
    showHangar();
  });
}

function hideOverlay() {
  overlayEl.classList.add('hidden');
  G.paused = false;
}

function restartSortie() {
  if (G.mode === 'campaign') buildCampaignMission(G.mission);
  else buildMode(G.mode, G.airspace.id);
}

function announceMission() {
  if (G.mode === 'campaign') {
    banner(`★ ${G.mission.name} — ${AIRSPACES[G.mission.airspace].place}<small>${G.mission.brief}</small>`, 4.6);
  } else if (G.mode === 'rush') {
    banner('★ Ring Rush — 90 seconds<small>Ride the currents, thread every ring</small>', 3.6);
  } else if (G.mode === 'rescue') {
    banner('★ Rescue Ops — first callout is on the map<small>Slow pass to pick up, land on the lit strip</small>', 3.6);
  } else {
    banner(`★ Free Flight — ${G.airspace.name}<small>No timer. Follow the wind.</small>`, 3.6);
  }
}

// ---------- input ----------
let touchBrake = false;
window.addEventListener('resize', () => renderer.resize());
window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  if (key === 'escape') {
    if (overlayEl.classList.contains('hidden')) showHangar();
    else if (!G.finished) hideOverlay();
    return;
  }
  if (key === 'c' && !event.repeat) {
    G.camera = G.camera === 'chase' ? 'cockpit' : 'chase';
    banner(G.camera === 'cockpit' ? '✈ Cockpit view' : '✈ Chase view', 1.6);
    return;
  }
  if (key === 'm' && !event.repeat) {
    audio.setMuted(!audio.muted);
    banner(audio.muted ? '✕ Sound off' : '♪ Sound on', 1.6);
    return;
  }
  if (key === 'r' && !event.repeat && overlayEl.classList.contains('hidden')) {
    restartSortie();
    announceMission();
    return;
  }
  keys.add(key === 'shift' ? 'shift' : key === 'control' ? 'control' : key);
  takeControl();
});
window.addEventListener('keyup', (event) => {
  keys.delete(event.key.toLowerCase());
});

let dragStart = null;
canvas.addEventListener('pointerdown', (event) => {
  dragStart = { x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
  takeControl();
});
canvas.addEventListener('pointermove', (event) => {
  if (!dragStart) return;
  dragSteer = {
    x: clamp((event.clientX - dragStart.x) / 190, -1, 1),
    y: clamp((event.clientY - dragStart.y) / 190, -1, 1),
  };
});
const endDrag = () => { dragStart = null; dragSteer = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  takeControl();
  G.plane.throttle = clamp(G.plane.throttle - Math.sign(event.deltaY) * 0.07, 0, 1);
}, { passive: false });

const bindTouch = (id, on, off) => {
  const el = document.getElementById(id);
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); takeControl(); on(); });
  el.addEventListener('pointerup', off);
  el.addEventListener('pointerleave', off);
};
let touchThrottle = 0;
bindTouch('touch-throttle-up', () => { touchThrottle = 1; }, () => { touchThrottle = 0; });
bindTouch('touch-throttle-down', () => { touchThrottle = -1; }, () => { touchThrottle = 0; });
bindTouch('touch-brake', () => { touchBrake = true; }, () => { touchBrake = false; });

// ---------- staged scenes for screenshots (real renders of the real game) --
function stageScene(name) {
  G.hideAutopilotHint = true;
  G.suppressToasts = true;
  if (name === 'cover') {
    buildCampaignMission(MISSIONS[0]);
    const p = G.plane;
    p.x = -46; p.y = RUNWAY_ALT.coast + 302; p.z = 1960;
    p.heading = 0.045; p.pitch = 0.04; p.roll = -0.34; p.speed = 62; p.throttle = 0.82;
    G.camHeading = 0.03; G.camRoll = -0.24;
    G.chain = 3; G.chainTimer = 6;
    banner('» Ride the <b>wind current</b> through the golden ring<small>12 missions · 5 airspaces · 4 aircraft · rescues, storm gates, lit landings</small>', 30);
  } else if (name === 'rescue') {
    G.aircraft = AIRCRAFT[2];
    buildMode('rescue', 'city');
    const p = G.plane;
    p.x = 300; p.y = 302; p.z = -420;
    p.heading = 0.3; p.pitch = 0.02; p.roll = 0.26; p.speed = 44; p.throttle = 0.62;
    G.camHeading = 0.27; G.camRoll = 0.18;
    G.pickup = { x: 720, y: 288, z: -1180, kind: 'balloon', label: 'STRANDED BALLOON' };
    G.steps = [{ type: 'pickup' }, { type: 'land' }];
    G.stepIndex = 0;
    G.currents = [
      currentThrough([{ x: 420, y: 300, z: -620 }, G.pickup, { x: 200, y: 330, z: -1900 }, { x: -500, y: 300, z: -600 }]),
      ...sideCurrents(G.airspace, 77),
    ];
    G.chain = 2; G.chainTimer = 6;
    banner('★ Stranded balloon over Port Aurelia — slow pass to pick up<small>Under 75 kt through the halo, then home to the lantern strip</small>', 30);
  } else if (name === 'landing') {
    buildCampaignMission(MISSIONS[11]);
    G.airspace = AIRSPACES.city;
    G.steps = [{ type: 'land' }];
    G.stepIndex = 0;
    for (const ring of G.rings) ring.state = 'done';
    G.passenger = true;
    G.camera = 'cockpit';
    const p = G.plane;
    p.x = 18; p.y = RUNWAY_ALT.city + 92; p.z = 1720;
    p.heading = -0.015; p.pitch = -0.06; p.roll = 0.05; p.speed = 39; p.throttle = 0.4;
    G.camHeading = -0.02; G.camPitch = -0.075; G.camRoll = 0.04;
    G.currents = [currentThrough([{ x: 10, y: RUNWAY_ALT.city + 90, z: 1500 }, { x: 0, y: RUNWAY_ALT.city + 46, z: 700 }]),
      ...sideCurrents(G.airspace, 12)];
    banner('★ Final approach — passenger aboard<small>Line up on the lanterns, sink gently, touch down slow</small>', 30);
  } else if (name === 'hangar') {
    buildCampaignMission(MISSIONS[0]);
    showHangar();
  }
}

// ---------- main loop ----------
let lastNow = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - lastNow) / 1000, 0.001, 0.05);
  lastNow = now;
  G.time += dt;
  if (!G.paused && !G.finished) {
    G.missionTime += dt;
    if (touchThrottle) G.plane.throttle = clamp(G.plane.throttle + touchThrottle * dt * 0.6, 0, 1);
    updateFlight(dt);
  } else if (G.finished && !G.paused) {
    // settle gently behind the settlement card
    G.plane.speed = Math.max(0, G.plane.speed - dt * 9);
  }
  for (const particle of G.particles) {
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.z += particle.vz * dt;
  }
  G.particles = G.particles.filter((particle) => particle.life > 0);
  if (bannerEl && G.time > G.bannerUntil && !bannerEl.classList.contains('hidden')) {
    bannerEl.style.opacity = '0';
    setTimeout(() => bannerEl.classList.add('hidden'), 380);
    G.bannerUntil = Infinity;
  }

  const target = currentTarget();
  const targetBearing = target
    ? ((Math.atan2(target.x - G.plane.x, -(target.z - G.plane.z)) * 180) / Math.PI + 360) % 360
    : null;
  const mins = Math.floor(G.missionTime / 60);
  const secs = String(Math.floor(G.missionTime % 60)).padStart(2, '0');
  renderer.draw({
    airspace: G.airspace,
    plane: G.plane,
    camera: G.camera,
    camHeading: G.camHeading,
    camPitch: G.camPitch,
    camRoll: G.camRoll,
    time: G.time,
    rings: G.rings,
    currents: G.currents,
    pickup: G.pickup,
    particles: G.particles,
    inCurrent: G.inCurrent,
    chain: Math.max(1, G.chain),
    currentBoost: G.currentBoost * 1.94384,
    stall: G.stall && !G.finished,
    autopilot: G.autopilot && !G.finished,
    hideAutopilotHint: Boolean(G.hideAutopilotHint),
    shake: G.shake,
    damageFlash: G.damageFlash,
    fovBoost: G.fovBoost,
    passenger: G.passenger,
    fuelFrac: G.fuel / G.aircraft.fuel,
    hullFrac: G.hull / G.aircraft.hull,
    landingLights: G.steps[G.stepIndex] && G.steps[G.stepIndex].type === 'land',
    missionLine: G.mode === 'campaign'
      ? `MISSION ${G.mission.id}/12 · ${G.mission.name.toUpperCase()} · ${G.airspace.name.toUpperCase()}`
      : `${MODES.find((m) => m.id === G.mode).name.toUpperCase()} · ${G.airspace.name.toUpperCase()}`,
    objectiveLine: objectiveText(),
    progressLine: `⏱ ${mins}:${secs}   Score ${G.score}   ⛽ ${Math.round((G.fuel / G.aircraft.fuel) * 100)}%   ✈ ${G.aircraft.name}`,
    windLine: `Wind ${Math.round((G.airspace.wind + Math.abs(G.windGust)) * 1.94)} kt`,
    targetPoint: target,
    targetBearing,
  });

  // a small read-only handle so automated playtests can verify real state
  window.__skylantern = {
    state: {
      mode: G.mode,
      mission: G.mission.id,
      airspace: G.airspace.id,
      step: G.stepIndex,
      steps: G.steps.length,
      ringsDone: G.rings.filter((r) => r.state === 'done').length,
      ringsTotal: G.rings.length,
      inCurrent: G.inCurrent,
      chain: G.chain,
      speedKt: Math.round(G.plane.speed * 1.94384),
      altitudeFt: Math.round(G.plane.y * 3.28084),
      headingDeg: Math.round(((G.plane.heading * 180) / Math.PI + 360) % 360),
      fuel: Math.round(G.fuel),
      hull: Math.round(G.hull),
      autopilot: G.autopilot,
      finished: G.finished,
      paused: G.paused,
      camera: G.camera,
      passenger: G.passenger,
      score: G.score,
    },
  };
}

// ---------- boot: straight into the sky, into the first current ----------
const sceneParam = new URLSearchParams(location.search).get('scene');
if (sceneParam) {
  stageScene(sceneParam);
} else {
  buildCampaignMission(MISSIONS[0]);
  banner('★ SKYLANTERN RESCUE — ride the <b>wind current</b> through the golden ring<small>Autopilot has you for now · press any key or drag to fly</small>', 5.2);
}
requestAnimationFrame(frame);
