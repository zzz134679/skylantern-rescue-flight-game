// world.js — deterministic procedural terrain for the five airspaces, the
// home runway, and hash-placed scenery (trees, houses, turbines, towers,
// boats, clouds). Same seed every flight, so a mission is always the same
// place; nothing is loaded from disk or network.
//
// Coordinates: metres, x east, y up, z south. Heading 0 faces north (-z).

export const RUNWAY = {
  x: 0, z: 0, heading: 0, length: 1500, width: 46,
  // threshold the pilot aims for when landing northbound
  thresholdZ: 620,
};

export function hash2(ix, iz, seed = 0) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(seed | 0, 974634211);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function smooth(t) { return t * t * (3 - 2 * t); }

export function valueNoise(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  const u = smooth(fx), v = smooth(fz);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, z, seed = 0, octaves = 4) {
  let sum = 0, amp = 0.55, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, z * freq, seed + i * 17);
    norm += amp;
    amp *= 0.52;
    freq *= 2.13;
  }
  return sum / norm; // 0..1
}

function ridgeNoise(x, z, seed) {
  const n = fbm(x, z, seed, 4);
  return 1 - Math.abs(2 * n - 1); // sharp crests
}

const SEEDS = { coast: 11, canyon: 23, peaks: 37, city: 41, storm: 53 };
export const RUNWAY_ALT = { coast: 16, canyon: 120, peaks: 210, city: 12, storm: 20 };

// Terrain height in metres at a point. Each airspace shapes the same noise
// differently: an island bay, a carved gorge, a high range, a flat port
// city on a shore, and a scatter of storm islands.
export function terrainHeight(airspace, x, z) {
  const seed = SEEDS[airspace.id] || 7;
  const dist = Math.hypot(x, z);
  let h;
  switch (airspace.id) {
    case 'coast': {
      const island = smooth(Math.max(0, Math.min(1, (8200 - dist) / 4200)));
      const hills = fbm(x / 2400, z / 2400, seed) ** 1.6 * airspace.relief;
      const ridge = ridgeNoise(x / 3600, z / 3600, seed + 5) * 90;
      h = -26 + island * (26 + hills + ridge);
      break;
    }
    case 'canyon': {
      const plateau = 90 + fbm(x / 3000, z / 3000, seed) * 160;
      const gorge = Math.abs(Math.sin((x + Math.sin(z / 2100) * 900) / 1500));
      const carve = Math.pow(1 - gorge, 3) * airspace.relief * 0.85;
      const mesas = ridgeNoise(x / 2600, z / 2600, seed + 9) * 300;
      h = plateau + mesas - carve;
      break;
    }
    case 'peaks': {
      const range = Math.pow(ridgeNoise(x / 3400, z / 3400, seed), 1.7) * airspace.relief;
      const foothills = fbm(x / 1800, z / 1800, seed + 3) * 190;
      const valley = smooth(Math.max(0, Math.min(1, (dist - 900) / 2600)));
      h = 60 + foothills + range * (0.25 + 0.75 * valley);
      break;
    }
    case 'city': {
      const shore = smooth(Math.max(0, Math.min(1, (x + 2600) / 2400)));
      h = -18 + shore * (26 + fbm(x / 2000, z / 2000, seed) * 46);
      break;
    }
    case 'storm': {
      const blobs = fbm(x / 2900, z / 2900, seed);
      const island = smooth(Math.max(0, Math.min(1, (blobs - 0.42) / 0.3)));
      const home = smooth(Math.max(0, Math.min(1, (5200 - dist) / 3000)));
      h = -30 + Math.max(island, home * 0.8) * (40 + Math.pow(fbm(x / 1500, z / 1500, seed + 4), 1.5) * airspace.relief);
      break;
    }
    default:
      h = fbm(x / 2400, z / 2400, seed) * airspace.relief;
  }
  // Flatten a generous apron around the home runway so every airspace has a
  // fair strip to take off from and land on.
  const runwayAlt = RUNWAY_ALT[airspace.id] ?? 16;
  const dx = Math.abs(x - RUNWAY.x);
  const dz = Math.max(0, Math.abs(z - RUNWAY.z) - RUNWAY.length / 2);
  const apron = Math.hypot(Math.max(0, dx - 130), dz);
  const blend = smooth(Math.max(0, Math.min(1, apron / 850)));
  return runwayAlt + (h - runwayAlt) * blend;
}

export function terrainSlope(airspace, x, z) {
  const e = 26;
  const dx = terrainHeight(airspace, x + e, z) - terrainHeight(airspace, x - e, z);
  const dz = terrainHeight(airspace, x, z + e) - terrainHeight(airspace, x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

// One scenery item per hash cell, or null. render.js asks for the cells
// around the camera each frame; the answer never changes between frames.
export function sceneryAt(airspace, cellX, cellZ) {
  const cell = 210;
  const roll = hash2(cellX, cellZ, 101);
  const jx = (hash2(cellX, cellZ, 102) - 0.5) * cell * 0.8;
  const jz = (hash2(cellX, cellZ, 103) - 0.5) * cell * 0.8;
  const x = cellX * cell + jx;
  const z = cellZ * cell + jz;
  if (Math.abs(x) < 190 && Math.abs(z) < 1150) return null; // keep the strip clear
  if (Math.abs(x) < 270 && z > -1400 && z < 3700) return null; // and the approach corridor
  const h = terrainHeight(airspace, x, z);
  const seedPick = hash2(cellX, cellZ, 104);

  if (h <= airspace.waterLevel + 1) {
    // On the water: boats near shore, buoys further out.
    if (roll < 0.1) return { kind: 'boat', x, z, y: airspace.waterLevel, rot: seedPick * 6.28, size: 14 + seedPick * 16 };
    if (roll < 0.16) return { kind: 'buoy', x, z, y: airspace.waterLevel, rot: 0, size: 4 };
    return null;
  }
  const slope = terrainSlope(airspace, x, z);
  if (airspace.id === 'city') {
    if (roll < 0.62 && slope < 0.5) {
      const downtown = Math.max(0, 1 - Math.hypot(x - 1500, z + 600) / 3600);
      return {
        kind: 'tower', x, z, y: h, rot: Math.round(seedPick * 3) * Math.PI / 2,
        size: 34 + seedPick * 30, height: 36 + downtown * 210 * (0.35 + seedPick),
        seed: Math.floor(seedPick * 1e6),
      };
    }
    if (roll < 0.7) return { kind: 'tree', x, z, y: h, rot: seedPick * 6.28, size: 9 + seedPick * 7 };
    return null;
  }
  if (slope > 0.85) return roll < 0.3 ? { kind: 'rock', x, z, y: h, rot: seedPick * 6.28, size: 8 + seedPick * 14 } : null;
  if (roll < 0.34) return { kind: 'tree', x, z, y: h, rot: seedPick * 6.28, size: 10 + seedPick * 13 };
  if (roll < 0.42) return { kind: 'house', x, z, y: h, rot: Math.floor(seedPick * 8) * Math.PI / 4, size: 13 + seedPick * 12, seed: Math.floor(seedPick * 1e6) };
  if (roll < 0.455 && h > airspace.waterLevel + 26) {
    return { kind: 'turbine', x, z, y: h, rot: seedPick * 6.28, size: 46 + seedPick * 22 };
  }
  if (roll < 0.47) return { kind: 'lantern', x, z, y: h, rot: 0, size: 7 };
  return null;
}

// Landmarks the briefs name: one lighthouse per coastal airspace, a
// watchtower in the canyon, a summit cross in the peaks.
export function landmarks(airspace) {
  switch (airspace.id) {
    case 'coast': return [{ kind: 'lighthouse', x: -1750, z: -2600 }, { kind: 'lighthouse', x: 2300, z: 1900 }];
    case 'canyon': return [{ kind: 'watchtower', x: 900, z: -3200 }];
    case 'peaks': return [{ kind: 'summit', x: -1400, z: -3600 }];
    case 'city': return [{ kind: 'lighthouse', x: -2100, z: -1500 }];
    case 'storm': return [{ kind: 'lighthouse', x: 1500, z: -2400 }, { kind: 'lighthouse', x: -2600, z: 1200 }];
    default: return [];
  }
}

// Clouds drift slowly; positions come from a coarse hash grid so the sky is
// populated everywhere without storing a list.
export function cloudAt(cellX, cellZ) {
  const cell = 1500;
  const roll = hash2(cellX, cellZ, 201);
  if (roll > 0.52) return null;
  return {
    x: cellX * cell + (hash2(cellX, cellZ, 202) - 0.5) * cell,
    z: cellZ * cell + (hash2(cellX, cellZ, 203) - 0.5) * cell,
    y: 620 + hash2(cellX, cellZ, 204) * 520,
    size: 260 + hash2(cellX, cellZ, 205) * 420,
    seed: Math.floor(roll * 1e6),
  };
}
