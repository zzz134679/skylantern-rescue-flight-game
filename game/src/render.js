// render.js — the whole picture: a software-3D chase/cockpit view over
// procedural terrain, glowing wind-current ribbons, target rings, a lit
// runway, a detailed aircraft in frame, and a full instrument HUD (compass,
// speed and altitude tapes, attitude ball, gauges, minimap). Canvas 2D only,
// no images, no libraries.

import { terrainHeight, sceneryAt, landmarks, cloudAt, hash2, RUNWAY, RUNWAY_ALT } from './world.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

const rgbCache = new Map();
function rgb(hex) {
  let c = rgbCache.get(hex);
  if (!c) {
    c = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    rgbCache.set(hex, c);
  }
  return c;
}
function mixColor(a, b, t) {
  const ca = rgb(a), cb = rgb(b);
  return `rgb(${Math.round(lerp(ca[0], cb[0], t))},${Math.round(lerp(ca[1], cb[1], t))},${Math.round(lerp(ca[2], cb[2], t))})`;
}
function shade(hex, f) {
  const c = rgb(hex);
  return `rgb(${clamp(Math.round(c[0] * f), 0, 255)},${clamp(Math.round(c[1] * f), 0, 255)},${clamp(Math.round(c[2] * f), 0, 255)})`;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.w = 1280;
    this.h = 720;
    this.heightCache = new Map();
    this.colorCache = new Map();
    this.cacheAirspace = null;
    this.resize();
  }

  resize() {
    const dpr = Math.min(1.6, window.devicePixelRatio || 1);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  heightAt(airspace, ix, iz, cell) {
    const key = ix * 100000 + iz;
    let h = this.heightCache.get(key);
    if (h === undefined) {
      h = terrainHeight(airspace, ix * cell, iz * cell);
      if (this.heightCache.size > 26000) this.heightCache.clear();
      this.heightCache.set(key, h);
    }
    return h;
  }

  // Build the camera basis and a project() closure for this frame.
  makeCamera(state) {
    const p = state.plane;
    const chase = state.camera === 'chase';
    const back = chase ? 34 : 0;
    const up = chase ? 7.6 : 2.2;
    const camHeading = state.camHeading;
    const camPitch = state.camPitch;
    const fx = Math.sin(camHeading) * Math.cos(camPitch);
    const fy = Math.sin(camPitch);
    const fz = -Math.cos(camHeading) * Math.cos(camPitch);
    const rx = Math.cos(camHeading);
    const rz = Math.sin(camHeading);
    // up = right x forward
    const ux = -rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy;
    const cam = {
      x: p.x - Math.sin(p.heading) * back,
      y: p.y + up - Math.sin(p.pitch) * back * 0.55,
      z: p.z + Math.cos(p.heading) * back,
    };
    if (!chase) { cam.x = p.x; cam.y = p.y + 2.2; cam.z = p.z; }
    const shake = state.shake || 0;
    if (shake > 0) {
      cam.x += (Math.random() - 0.5) * shake;
      cam.y += (Math.random() - 0.5) * shake;
    }
    const focal = this.h * 1.02 * (1 - (state.fovBoost || 0) * 0.14);
    const rollScreen = -state.camRoll * 0.5;
    const cosR = Math.cos(rollScreen), sinR = Math.sin(rollScreen);
    const project = (x, y, z) => {
      const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
      const cx = dx * rx + dz * rz;
      const cy = dx * ux + dy * uy + dz * uz;
      const cz = dx * fx + dy * fy + dz * fz;
      if (cz < 6) return null;
      let sx = (cx / cz) * focal;
      let sy = -(cy / cz) * focal;
      const ox = sx * cosR - sy * sinR;
      const oy = sx * sinR + sy * cosR;
      return { x: this.w / 2 + ox, y: this.h / 2 + oy, depth: cz, scale: focal / cz };
    };
    return { cam, project, focal };
  }

  draw(state) {
    const { ctx, w, h } = this;
    const air = state.airspace;
    if (this.cacheAirspace !== air.id) {
      this.cacheAirspace = air.id;
      this.heightCache.clear();
      this.colorCache.clear();
    }
    const { cam, project } = this.makeCamera(state);
    this.drawSky(state, cam);
    this.drawTerrain(state, cam, project);
    this.drawRunway(state, project);
    this.drawCurrents(state, project);
    this.drawScenery(state, cam, project);
    this.drawRings(state, project);
    this.drawRescueTarget(state, project);
    this.drawClouds(state, cam, project);
    this.drawParticles(state, project);
    this.drawAircraftShadow(state, project);
    if (state.camera === 'chase') this.drawAircraft(state);
    else this.drawCockpitNose(state);
    this.drawWeather(state);
    // soft vignette so the HUD sits on the picture, not over it
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, air.night > 0.5 ? 'rgba(2,4,14,0.5)' : 'rgba(10,16,30,0.28)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
    if (state.damageFlash > 0) {
      ctx.fillStyle = `rgba(220,60,40,${Math.min(0.32, state.damageFlash)})`;
      ctx.fillRect(0, 0, w, h);
    }
    this.drawHud(state, project);
  }

  drawSky(state, cam) {
    const { ctx, w, h } = this;
    const air = state.airspace;
    const pitchShift = clamp(state.camPitch, -0.6, 0.6) * h * 0.55;
    const grad = ctx.createLinearGradient(0, -pitchShift, 0, h - pitchShift);
    grad.addColorStop(0, air.skyTop);
    grad.addColorStop(0.45, air.skyMid);
    grad.addColorStop(0.72, air.skyLow);
    grad.addColorStop(1, air.horizon);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // stars fade in with the airspace's night factor
    if (air.night > 0.05) {
      ctx.save();
      for (let i = 0; i < 170; i++) {
        const sx = hash2(i, 7, 301) * w;
        const sy = hash2(i, 8, 302) * h * 0.62;
        const tw = 0.45 + 0.55 * Math.abs(Math.sin(state.time * 1.7 + i));
        ctx.globalAlpha = air.night * tw * (1 - sy / (h * 0.7));
        ctx.fillStyle = '#eef2ff';
        const s = hash2(i, 9, 303) > 0.92 ? 2.2 : 1.2;
        ctx.fillRect(sx, sy, s, s);
      }
      ctx.restore();
    }

    // sun (or moon at night), placed by azimuth relative to the camera
    let rel = air.sunAzimuth - state.camHeading;
    while (rel > Math.PI) rel -= TAU;
    while (rel < -Math.PI) rel += TAU;
    if (Math.abs(rel) < 1.5) {
      const sx = w / 2 + Math.tan(rel) * h * 1.02;
      const sy = h / 2 - Math.tan(air.sunElevation - state.camPitch) * h * 1.02;
      const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, h * 0.42);
      glow.addColorStop(0, air.night > 0.5 ? 'rgba(230,235,255,0.5)' : 'rgba(255,214,140,0.75)');
      glow.addColorStop(0.25, air.night > 0.5 ? 'rgba(180,195,240,0.18)' : 'rgba(255,180,90,0.32)');
      glow.addColorStop(1, 'rgba(255,180,90,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.beginPath();
      ctx.arc(sx, sy, air.night > 0.5 ? 26 : 34, 0, TAU);
      ctx.fillStyle = air.sunColor;
      ctx.fill();
      if (air.night > 0.5) { // moon shadow bite
        ctx.beginPath();
        ctx.arc(sx + 13, sy - 7, 22, 0, TAU);
        ctx.fillStyle = air.skyTop;
        ctx.globalAlpha = 0.85;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    // distant ground haze below the horizon line, so the terrain mesh edge
    // melts into fog instead of ending in a hard silhouette
    const horizonY = h / 2 + Math.tan(state.camPitch) * h * 1.02;
    const haze = ctx.createLinearGradient(0, horizonY - h * 0.04, 0, h);
    haze.addColorStop(0, air.fog);
    haze.addColorStop(1, mixColor(air.fog, air.groundMid, 0.55));
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = haze;
    ctx.fillRect(0, Math.max(0, horizonY - h * 0.04), w, h);
    ctx.globalAlpha = 1;
    void cam;
  }

  quadColor(air, ix, iz, heights) {
    const key = ix * 100000 + iz;
    let color = this.colorCache.get(key);
    if (color) return color;
    const avg = (heights[0] + heights[1] + heights[2] + heights[3]) / 4;
    const slope = (Math.max(...heights) - Math.min(...heights)) / 170;
    // patchwork fields: broad blocks of slightly different greens and golds
    const field = hash2(Math.floor(ix / 3), Math.floor(iz / 3), 403);
    const grain = (0.9 + hash2(ix, iz, 401) * 0.14) * (0.88 + field * 0.3);
    if (avg <= air.waterLevel + 0.5) {
      color = shade(air.water, (0.9 + hash2(ix, iz, 402) * 0.25) * grain);
    } else if (avg > 620 || (air.id === 'peaks' && avg > 430)) {
      color = shade(air.snow, grain);
    } else if (slope > 0.75) {
      color = shade(air.rock, grain * (0.85 + clamp(slope - 0.75, 0, 0.5)));
    } else {
      const t = clamp((avg - air.waterLevel) / Math.max(120, air.relief * 0.75), 0, 1);
      const base = t < 0.5 ? mixColor(air.groundLow, air.groundMid, t * 2) : mixColor(air.groundMid, air.groundHigh, (t - 0.5) * 2);
      const c = base.match(/\d+/g).map(Number);
      color = `rgb(${Math.round(c[0] * grain)},${Math.round(c[1] * grain)},${Math.round(c[2] * grain)})`;
    }
    if (this.colorCache.size > 26000) this.colorCache.clear();
    this.colorCache.set(key, color);
    return color;
  }

  drawTerrain(state, cam, project) {
    const { ctx } = this;
    const air = state.airspace;
    const cell = 170;
    const span = 34; // 68x68 cells ≈ 11.5 km across
    const cx = Math.round(cam.x / cell);
    const cz = Math.round(cam.z / cell);
    const quads = [];
    for (let iz = cz - span; iz < cz + span; iz++) {
      for (let ix = cx - span; ix < cx + span; ix++) {
        const h00 = this.heightAt(air, ix, iz, cell);
        const h10 = this.heightAt(air, ix + 1, iz, cell);
        const h11 = this.heightAt(air, ix + 1, iz + 1, cell);
        const h01 = this.heightAt(air, ix, iz + 1, cell);
        const x0 = ix * cell, z0 = iz * cell;
        const wx = x0 + cell / 2 - cam.x;
        const wz = z0 + cell / 2 - cam.z;
        const dist2 = wx * wx + wz * wz;
        if (dist2 > 12500 * 12500) continue;
        const lift = (hh) => Math.max(hh, air.waterLevel);
        const p0 = project(x0, lift(h00), z0);
        const p1 = project(x0 + cell, lift(h10), z0);
        const p2 = project(x0 + cell, lift(h11), z0 + cell);
        const p3 = project(x0, lift(h01), z0 + cell);
        // a quad with any corner behind the camera would project as a huge
        // stray polygon across the sky; skip it whole
        if (!p0 || !p1 || !p2 || !p3) continue;
        const pts = [p0, p1, p2, p3];
        const depth = Math.sqrt(dist2);
        quads.push({ pts, depth, color: this.quadColor(air, ix, iz, [h00, h10, h11, h01]) });
      }
    }
    quads.sort((a, b) => b.depth - a.depth);
    for (const q of quads) {
      const fogT = clamp((q.depth - air.fogNear) / (air.fogFar - air.fogNear), 0, 1);
      ctx.beginPath();
      ctx.moveTo(q.pts[0].x, q.pts[0].y);
      for (let i = 1; i < q.pts.length; i++) ctx.lineTo(q.pts[i].x, q.pts[i].y);
      ctx.closePath();
      if (fogT > 0.02) {
        const c = q.color.match(/\d+/g).map(Number);
        const f = rgb(air.fog);
        ctx.fillStyle = `rgb(${Math.round(lerp(c[0], f[0], fogT))},${Math.round(lerp(c[1], f[1], fogT))},${Math.round(lerp(c[2], f[2], fogT))})`;
      } else {
        ctx.fillStyle = q.color;
      }
      ctx.fill();
      // hairline stroke hides seams between neighbouring quads
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  drawRunway(state, project) {
    const { ctx } = this;
    const air = state.airspace;
    const alt = RUNWAY_ALT[air.id] + 1.2;
    const half = RUNWAY.width / 2;
    const seg = 100;
    for (let z = -RUNWAY.length / 2; z < RUNWAY.length / 2; z += seg) {
      const corners = [
        project(-half, alt, z), project(half, alt, z),
        project(half, alt, z + seg), project(-half, alt, z + seg),
      ];
      if (corners.some((c) => !c)) continue;
      ctx.beginPath();
      corners.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
      ctx.closePath();
      ctx.fillStyle = air.night > 0.5 ? '#232a36' : '#3c434c';
      ctx.fill();
    }
    // centreline dashes, threshold bars and edge lights
    ctx.fillStyle = '#f4ecd8';
    for (let z = -RUNWAY.length / 2 + 60; z < RUNWAY.length / 2 - 40; z += 90) {
      const a = project(-1.6, alt + 0.3, z);
      const b = project(1.6, alt + 0.3, z);
      const c = project(1.6, alt + 0.3, z + 42);
      const d = project(-1.6, alt + 0.3, z + 42);
      if (!a || !b || !c || !d) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
      ctx.closePath(); ctx.fill();
    }
    for (const endZ of [-RUNWAY.length / 2 + 26, RUNWAY.length / 2 - 26]) {
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        const a = project(i * 6 - 1.8, alt + 0.3, endZ - 16);
        const b = project(i * 6 + 1.8, alt + 0.3, endZ - 16);
        const c = project(i * 6 + 1.8, alt + 0.3, endZ + 16);
        const d = project(i * 6 - 1.8, alt + 0.3, endZ + 16);
        if (!a || !b || !c || !d) continue;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
        ctx.closePath(); ctx.fill();
      }
    }
    const lit = air.night > 0.25 || state.landingLights;
    for (let z = -RUNWAY.length / 2; z <= RUNWAY.length / 2; z += 100) {
      for (const side of [-1, 1]) {
        const p = project(side * (half + 5), alt + 1.6, z);
        if (!p) continue;
        const r = clamp(2.6 * p.scale, 1.2, 7);
        if (lit) {
          const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4.2);
          glow.addColorStop(0, 'rgba(255,220,150,0.85)');
          glow.addColorStop(1, 'rgba(255,220,150,0)');
          ctx.fillStyle = glow;
          ctx.beginPath(); ctx.arc(p.x, p.y, r * 4.2, 0, TAU); ctx.fill();
        }
        ctx.fillStyle = lit ? '#ffe9b0' : '#d8dde2';
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
      }
    }
    // approach lanterns: a line of warm lights guiding the final approach
    for (let i = 1; i <= 7; i++) {
      const p = project(0, alt + 2 + i * 1.2, RUNWAY.length / 2 + i * 130);
      if (!p) continue;
      const pulse = 0.65 + 0.35 * Math.sin(state.time * 4 - i * 0.9);
      const r = clamp(3.2 * p.scale, 1.4, 8) * pulse;
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 5);
      glow.addColorStop(0, 'rgba(255,176,64,0.9)');
      glow.addColorStop(1, 'rgba(255,176,64,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 5, 0, TAU); ctx.fill();
    }
  }

  // The signature mechanic made visible: translucent golden ribbons of
  // streaming air, chevrons racing along them toward the next ring.
  drawCurrents(state, project) {
    const { ctx } = this;
    for (const current of state.currents) {
      const pts = current.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b.x - a.x, dz = b.z - a.z;
        const len = Math.hypot(dx, dz) || 1;
        const px = (-dz / len) * 47, pz = (dx / len) * 47;
        const corners = [
          project(a.x - px, a.y - 8, a.z - pz), project(a.x + px, a.y - 8, a.z + pz),
          project(b.x + px, b.y - 8, b.z + pz), project(b.x - px, b.y - 8, b.z - pz),
        ];
        if (corners.some((c) => !c)) continue;
        const depth = corners[0].depth;
        // fade the ribbon out as it passes the camera, so flying inside a
        // current never fills the screen with a solid sheet
        const nearFade = clamp((depth - 55) / 300, 0, 1);
        const alpha = clamp(1.3 - depth / 4600, 0.1, 0.78) * nearFade;
        const grad = ctx.createLinearGradient(corners[0].x, corners[0].y, corners[2].x, corners[2].y);
        grad.addColorStop(0, `rgba(255,176,64,${alpha * 0.55})`);
        grad.addColorStop(0.5, `rgba(255,214,120,${alpha})`);
        grad.addColorStop(1, `rgba(94,220,210,${alpha * 0.7})`);
        ctx.beginPath();
        corners.forEach((c, j) => (j ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
        // a second, higher sheet of air so the current has visible volume
        const upper = [
          project(a.x - px * 0.62, a.y + 13, a.z - pz * 0.62), project(a.x + px * 0.62, a.y + 13, a.z + pz * 0.62),
          project(b.x + px * 0.62, b.y + 13, b.z + pz * 0.62), project(b.x - px * 0.62, b.y + 13, b.z - pz * 0.62),
        ];
        if (!upper.some((c) => !c)) {
          ctx.beginPath();
          upper.forEach((c, j) => (j ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y)));
          ctx.closePath();
          ctx.fillStyle = `rgba(255,226,160,${alpha * 0.4})`;
          ctx.fill();
        }
        // a brighter spine down the middle of the ribbon
        const sa = project(a.x, a.y, a.z);
        const sb = project(b.x, b.y, b.z);
        if (sa && sb) {
          ctx.beginPath();
          ctx.moveTo(sa.x, sa.y);
          ctx.lineTo(sb.x, sb.y);
          ctx.strokeStyle = `rgba(255,236,180,${alpha + 0.25})`;
          ctx.lineWidth = clamp(0.55 * sa.scale, 1, 5);
          ctx.stroke();
        }
        // chevrons flowing along the segment
        const chevrons = Math.max(1, Math.floor(len / 130));
        for (let k = 0; k < chevrons; k++) {
          const t = ((k / chevrons) + (state.time * 0.55) % (1 / chevrons) * chevrons / chevrons + state.time * 0.12) % 1;
          const cx = lerp(a.x, b.x, t), cy = lerp(a.y, b.y, t), cz = lerp(a.z, b.z, t);
          const tip = project(cx + (dx / len) * 26, cy, cz + (dz / len) * 26);
          const left = project(cx - (dx / len) * 16 + px * 0.62, cy, cz - (dz / len) * 16 + pz * 0.62);
          const right = project(cx - (dx / len) * 16 - px * 0.62, cy, cz - (dz / len) * 16 - pz * 0.62);
          if (!tip || !left || !right) continue;
          ctx.beginPath();
          ctx.moveTo(left.x, left.y);
          ctx.lineTo(tip.x, tip.y);
          ctx.lineTo(right.x, right.y);
          ctx.strokeStyle = `rgba(255,244,200,${alpha + 0.3})`;
          ctx.lineWidth = clamp(0.7 * tip.scale, 1.2, 6);
          ctx.lineJoin = 'round';
          ctx.stroke();
        }
      }
    }
  }

  drawScenery(state, cam, project) {
    const air = state.airspace;
    const cell = 210;
    const span = 26;
    const cx = Math.round(cam.x / cell);
    const cz = Math.round(cam.z / cell);
    const items = [];
    for (let iz = cz - span; iz <= cz + span; iz++) {
      for (let ix = cx - span; ix <= cx + span; ix++) {
        const item = sceneryAt(air, ix, iz);
        if (!item) continue;
        const dist = Math.hypot(item.x - cam.x, item.z - cam.z);
        if (dist > 5600) continue;
        items.push({ item, dist });
      }
    }
    for (const mark of landmarks(air)) {
      const y = terrainHeight(air, mark.x, mark.z);
      const dist = Math.hypot(mark.x - cam.x, mark.z - cam.z);
      if (dist < 9000) items.push({ item: { ...mark, y, size: 30, rot: 0 }, dist });
    }
    items.sort((a, b) => b.dist - a.dist);
    for (const { item, dist } of items) {
      const fogT = clamp((dist - air.fogNear) / (air.fogFar - air.fogNear), 0, 0.92);
      this.drawSceneryItem(state, project, item, fogT);
    }
  }

  boxFaces(state, project, x, y, z, wdt, hgt, dep, rot, colors) {
    const { ctx } = this;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const corner = (lx, ly, lz) => project(
      x + lx * cos - lz * sin, y + ly, z + lx * sin + lz * cos,
    );
    const hw = wdt / 2, hd = dep / 2;
    const faces = [
      { pts: [corner(-hw, 0, hd), corner(hw, 0, hd), corner(hw, hgt, hd), corner(-hw, hgt, hd)], color: colors[0] },
      { pts: [corner(hw, 0, -hd), corner(-hw, 0, -hd), corner(-hw, hgt, -hd), corner(hw, hgt, -hd)], color: colors[1] },
      { pts: [corner(hw, 0, hd), corner(hw, 0, -hd), corner(hw, hgt, -hd), corner(hw, hgt, hd)], color: colors[2] },
      { pts: [corner(-hw, 0, -hd), corner(-hw, 0, hd), corner(-hw, hgt, hd), corner(-hw, hgt, -hd)], color: colors[3] },
      { pts: [corner(-hw, hgt, hd), corner(hw, hgt, hd), corner(hw, hgt, -hd), corner(-hw, hgt, -hd)], color: colors[4] },
    ];
    for (const face of faces) {
      if (face.pts.some((p) => !p)) continue;
      ctx.beginPath();
      face.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = face.color;
      ctx.fill();
    }
    return corner;
  }

  drawSceneryItem(state, project, item, fogT) {
    const { ctx } = this;
    const air = state.airspace;
    const fade = (hex, f = 1) => {
      const c = rgb(hex.startsWith('#') ? hex : '#888888');
      const fog = rgb(air.fog);
      return `rgb(${Math.round(lerp(c[0] * f, fog[0], fogT))},${Math.round(lerp(c[1] * f, fog[1], fogT))},${Math.round(lerp(c[2] * f, fog[2], fogT))})`;
    };
    const base = project(item.x, item.y, item.z);
    if (!base) return;
    const s = item.size;
    switch (item.kind) {
      case 'tree': {
        const top = project(item.x, item.y + s, item.z);
        if (!top) return;
        const wdt = Math.max(2, s * 0.42 * base.scale);
        ctx.fillStyle = fade('#5d4630');
        ctx.fillRect(base.x - wdt * 0.08, base.y - s * 0.3 * base.scale, wdt * 0.16, s * 0.3 * base.scale);
        for (let layer = 0; layer < 3; layer++) {
          const ly = base.y - s * (0.22 + layer * 0.26) * base.scale;
          const lw = wdt * (1 - layer * 0.26);
          ctx.beginPath();
          ctx.moveTo(base.x - lw / 2, ly);
          ctx.lineTo(base.x + lw / 2, ly);
          ctx.lineTo(base.x, ly - s * 0.42 * base.scale);
          ctx.closePath();
          ctx.fillStyle = fade(air.tree, 0.85 + layer * 0.14);
          ctx.fill();
        }
        break;
      }
      case 'house': {
        const wallH = s * 0.52;
        this.boxFaces(state, project, item.x, item.y, item.z, s, wallH, s * 0.85, item.rot,
          [fade(air.wall), fade(air.wall, 0.72), fade(air.wall, 0.86), fade(air.wall, 0.6), fade(air.roof)]);
        // pitched roof ridge
        const cos = Math.cos(item.rot), sin = Math.sin(item.rot);
        const ridge = (lx, lz, ly) => project(item.x + lx * cos - lz * sin, item.y + ly, item.z + lx * sin + lz * cos);
        const roofPts = [ridge(-s / 2, s * 0.45, wallH), ridge(s / 2, s * 0.45, wallH), ridge(0, 0, wallH + s * 0.42)];
        const roofPts2 = [ridge(s / 2, -s * 0.45, wallH), ridge(-s / 2, -s * 0.45, wallH), ridge(0, 0, wallH + s * 0.42)];
        for (const pts of [roofPts, roofPts2]) {
          if (pts.some((p) => !p)) continue;
          ctx.beginPath();
          pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
          ctx.fillStyle = fade(air.roof, 0.95);
          ctx.fill();
        }
        if (air.night > 0.3) { // one warm window
          const win = project(item.x, item.y + wallH * 0.55, item.z);
          if (win) {
            ctx.fillStyle = 'rgba(255,205,110,0.95)';
            const r = clamp(1.6 * win.scale, 1, 5);
            ctx.fillRect(win.x - r / 2, win.y - r / 2, r, r);
          }
        }
        break;
      }
      case 'tower': {
        const corner = this.boxFaces(state, project, item.x, item.y, item.z, s, item.height, s, item.rot,
          [fade(air.wall, 1.05), fade(air.wall, 0.7), fade(air.wall, 0.88), fade(air.wall, 0.58), fade(air.roof, 1.2)]);
        // lit windows: a deterministic grid on the two visible-ish faces
        if (base.scale > 0.012) {
          const cols = 5;
          const rows = Math.min(16, Math.floor(item.height / 16));
          for (let rI = 0; rI < rows; rI++) {
            for (let cI = 0; cI < cols; cI++) {
              if (hash2(item.seed + rI * 31, cI * 7, 501) > 0.55) continue;
              const p = corner(-s / 2 + (cI + 0.5) * (s / cols), 8 + rI * 16, s / 2 + 0.4);
              if (!p) continue;
              ctx.fillStyle = hash2(rI, cI + item.seed, 502) > 0.3 ? 'rgba(255,214,140,0.95)' : 'rgba(190,225,255,0.9)';
              const ww = clamp(2.4 * p.scale, 1, 7);
              ctx.fillRect(p.x - ww / 2, p.y - ww * 0.7, ww, ww * 1.4);
            }
          }
        }
        // rooftop beacon
        const beacon = project(item.x, item.y + item.height + 3, item.z);
        if (beacon && Math.sin(state.time * 2.4 + item.seed) > 0.2) {
          ctx.fillStyle = 'rgba(255,90,80,0.95)';
          ctx.beginPath(); ctx.arc(beacon.x, beacon.y, clamp(1.8 * beacon.scale, 1.2, 5), 0, TAU); ctx.fill();
        }
        break;
      }
      case 'turbine': {
        const hub = project(item.x, item.y + s, item.z);
        if (!hub) return;
        ctx.strokeStyle = fade('#e8ecf0', 0.95);
        ctx.lineWidth = clamp(1.1 * base.scale, 1, 5);
        ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(hub.x, hub.y); ctx.stroke();
        const blade = s * 0.52 * base.scale;
        const spin = state.time * 1.9 + item.rot * 7;
        ctx.lineWidth = clamp(0.8 * base.scale, 1, 4);
        for (let i = 0; i < 3; i++) {
          const a = spin + (i * TAU) / 3;
          ctx.beginPath();
          ctx.moveTo(hub.x, hub.y);
          ctx.lineTo(hub.x + Math.cos(a) * blade, hub.y + Math.sin(a) * blade);
          ctx.stroke();
        }
        break;
      }
      case 'boat': {
        const bob = Math.sin(state.time * 1.3 + item.rot * 9) * 0.7;
        this.boxFaces(state, project, item.x, item.y + bob, item.z, s * 0.42, s * 0.2, s, item.rot,
          [fade('#e8e2d2'), fade('#c9c0aa'), fade('#b5543c'), fade('#9c4630'), fade('#f4ecd8')]);
        const mastTop = project(item.x, item.y + s * 0.95 + bob, item.z);
        if (mastTop) {
          ctx.strokeStyle = fade('#6d5638');
          ctx.lineWidth = clamp(0.5 * base.scale, 1, 3);
          ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(mastTop.x, mastTop.y); ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(mastTop.x, mastTop.y);
          ctx.lineTo(base.x + s * 0.34 * base.scale, base.y - s * 0.12 * base.scale);
          ctx.lineTo(base.x, base.y - s * 0.12 * base.scale);
          ctx.closePath();
          ctx.fillStyle = fade('#fff7e0', 0.96);
          ctx.fill();
        }
        break;
      }
      case 'buoy': {
        const bob = Math.sin(state.time * 1.8 + item.x) * 0.8;
        const p = project(item.x, item.y + 2.4 + bob, item.z);
        if (!p) return;
        ctx.fillStyle = fade('#d94f3d');
        ctx.beginPath(); ctx.arc(p.x, p.y, clamp(2 * p.scale, 1.4, 6), 0, TAU); ctx.fill();
        break;
      }
      case 'rock': {
        const top = project(item.x, item.y + s * 0.7, item.z);
        if (!top) return;
        const wdt = s * base.scale;
        ctx.beginPath();
        ctx.moveTo(base.x - wdt / 2, base.y);
        ctx.lineTo(top.x - wdt * 0.12, top.y);
        ctx.lineTo(base.x + wdt / 2, base.y);
        ctx.closePath();
        ctx.fillStyle = fade(air.rock, 0.9);
        ctx.fill();
        break;
      }
      case 'lantern': {
        const post = project(item.x, item.y + s, item.z);
        if (!post) return;
        ctx.strokeStyle = fade('#4a3a28');
        ctx.lineWidth = clamp(0.5 * base.scale, 1, 3);
        ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(post.x, post.y); ctx.stroke();
        const r = clamp(1.7 * post.scale, 1.6, 7);
        const glow = ctx.createRadialGradient(post.x, post.y, 0, post.x, post.y, r * 4.5);
        glow.addColorStop(0, 'rgba(255,196,96,0.95)');
        glow.addColorStop(1, 'rgba(255,176,64,0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(post.x, post.y, r * 4.5, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffd98a';
        ctx.beginPath(); ctx.arc(post.x, post.y, r * 0.55, 0, TAU); ctx.fill();
        break;
      }
      case 'lighthouse': {
        const height = 64;
        const bands = 5;
        for (let i = 0; i < bands; i++) {
          const y0 = item.y + (height / bands) * i;
          const r0 = 7.5 - i * 0.8;
          this.boxFaces(state, project, item.x, y0, item.z, r0 * 2, height / bands, r0 * 2, 0.4,
            Array(5).fill(fade(i % 2 ? '#f4ecd8' : '#c94f3d', 0.95)));
        }
        const lamp = project(item.x, item.y + height + 5, item.z);
        if (lamp) {
          const sweep = state.time * 0.7;
          const beamEnd = project(item.x + Math.sin(sweep) * 900, item.y + height - 30, item.z - Math.cos(sweep) * 900);
          if (beamEnd) {
            const grad = ctx.createLinearGradient(lamp.x, lamp.y, beamEnd.x, beamEnd.y);
            grad.addColorStop(0, 'rgba(255,240,190,0.5)');
            grad.addColorStop(1, 'rgba(255,240,190,0)');
            ctx.strokeStyle = grad;
            ctx.lineWidth = clamp(9 * lamp.scale, 3, 26);
            ctx.beginPath(); ctx.moveTo(lamp.x, lamp.y); ctx.lineTo(beamEnd.x, beamEnd.y); ctx.stroke();
          }
          const glow = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, 42);
          glow.addColorStop(0, 'rgba(255,244,200,0.95)');
          glow.addColorStop(1, 'rgba(255,244,200,0)');
          ctx.fillStyle = glow;
          ctx.beginPath(); ctx.arc(lamp.x, lamp.y, 42, 0, TAU); ctx.fill();
        }
        break;
      }
      case 'watchtower': {
        this.boxFaces(state, project, item.x, item.y, item.z, 16, 44, 16, 0.3,
          [fade('#c9a877'), fade('#a8875c'), fade('#b89468'), fade('#96754e'), fade('#8f4c30')]);
        const lamp = project(item.x, item.y + 50, item.z);
        if (lamp) {
          ctx.fillStyle = '#ffd98a';
          ctx.beginPath(); ctx.arc(lamp.x, lamp.y, clamp(2.4 * lamp.scale, 2, 8), 0, TAU); ctx.fill();
        }
        break;
      }
      case 'summit': {
        const top = project(item.x, item.y + 26, item.z);
        if (!top) return;
        ctx.strokeStyle = fade('#5d4630');
        ctx.lineWidth = clamp(1 * base.scale, 1.4, 5);
        ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(top.x - 9 * top.scale, top.y + 8 * top.scale);
        ctx.lineTo(top.x + 9 * top.scale, top.y + 8 * top.scale);
        ctx.stroke();
        break;
      }
      default: break;
    }
  }

  drawRings(state, project) {
    const { ctx } = this;
    const rings = [...state.rings].sort((a, b) => {
      const da = Math.hypot(a.x - state.plane.x, a.z - state.plane.z);
      const db = Math.hypot(b.x - state.plane.x, b.z - state.plane.z);
      return db - da;
    });
    for (const ring of rings) {
      if (ring.state === 'done') continue;
      const isNext = ring.state === 'next';
      const pulse = isNext ? 1 + Math.sin(state.time * 4.2) * 0.045 : 1;
      const r = ring.r * pulse;
      // ring plane faces along its travel direction
      const ux = Math.cos(ring.heading), uz = Math.sin(ring.heading);
      const points = [];
      for (let i = 0; i <= 40; i++) {
        const a = (i / 40) * TAU;
        const p = project(
          ring.x + ux * Math.cos(a) * r,
          ring.y + Math.sin(a) * r,
          ring.z + uz * Math.cos(a) * r,
        );
        points.push(p);
      }
      if (points.some((p) => !p)) continue;
      const centre = project(ring.x, ring.y, ring.z);
      if (!centre) continue;
      // light pillar so the next objective reads from kilometres away
      if (isNext) {
        const groundY = Math.max(state.airspace.waterLevel, terrainHeight(state.airspace, ring.x, ring.z));
        const foot = project(ring.x, groundY, ring.z);
        if (foot) {
          const grad = ctx.createLinearGradient(centre.x, centre.y, foot.x, foot.y);
          grad.addColorStop(0, 'rgba(255,196,96,0.34)');
          grad.addColorStop(1, 'rgba(255,196,96,0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = clamp(3.2 * centre.scale, 2, 16);
          ctx.beginPath(); ctx.moveTo(centre.x, centre.y); ctx.lineTo(foot.x, foot.y); ctx.stroke();
        }
      }
      const strokeRing = (width, style) => {
        ctx.beginPath();
        points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.stroke();
      };
      const baseWidth = clamp(1.15 * centre.scale, 2, 15);
      if (isNext) {
        strokeRing(baseWidth * 3.1, 'rgba(255,176,64,0.28)');
        strokeRing(baseWidth * 1.7, 'rgba(255,205,110,0.75)');
        strokeRing(baseWidth, '#ffe9b0');
      } else {
        strokeRing(baseWidth * 2, 'rgba(94,220,210,0.2)');
        strokeRing(baseWidth, 'rgba(150,240,232,0.9)');
      }
      // lanterns studded around the rim
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + state.time * (isNext ? 0.5 : 0.15);
        const p = project(ring.x + ux * Math.cos(a) * r, ring.y + Math.sin(a) * r, ring.z + uz * Math.cos(a) * r);
        if (!p) continue;
        ctx.fillStyle = isNext ? '#ffd98a' : '#b8f2ec';
        ctx.beginPath();
        ctx.arc(p.x, p.y, clamp(1.5 * p.scale, 1.4, 6), 0, TAU);
        ctx.fill();
      }
      if (isNext) {
        const dist = Math.hypot(ring.x - state.plane.x, ring.y - state.plane.y, ring.z - state.plane.z);
        ctx.font = `800 ${clamp(15 * centre.scale + 9, 12, 24)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,247,224,0.95)';
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = 6;
        ctx.fillText(`${Math.round(dist)} m`, centre.x, centre.y - r * centre.scale - 14);
        ctx.shadowBlur = 0;
      }
    }
  }

  // The rescue pickup: a stranded balloon / climber / sailor with a pulsing
  // halo and a person waving. Slow pass within the halo to pick them up.
  drawRescueTarget(state, project) {
    const target = state.pickup;
    if (!target) return;
    const { ctx } = this;
    const bob = Math.sin(state.time * 1.6) * 2.2;
    const p = project(target.x, target.y + bob, target.z);
    if (!p) return;
    const haloR = clamp(34 * p.scale, 16, 150) * (1 + Math.sin(state.time * 3.4) * 0.08);
    ctx.beginPath();
    ctx.arc(p.x, p.y, haloR, 0, TAU);
    ctx.strokeStyle = 'rgba(255,120,90,0.75)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = -state.time * 40;
    ctx.stroke();
    ctx.setLineDash([]);
    const s = clamp(p.scale, 0.25, 3.2);
    if (target.kind === 'balloon') {
      const grad = ctx.createRadialGradient(p.x - 10 * s, p.y - 34 * s, 4, p.x, p.y - 22 * s, 30 * s);
      grad.addColorStop(0, '#ffb59a');
      grad.addColorStop(0.55, '#e05a3d');
      grad.addColorStop(1, '#a83a28');
      ctx.beginPath();
      ctx.ellipse(p.x, p.y - 24 * s, 21 * s, 26 * s, 0, 0, TAU);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,247,224,0.8)';
      ctx.lineWidth = Math.max(1, 2.4 * s);
      for (const off of [-12, 0, 12]) {
        ctx.beginPath();
        ctx.moveTo(p.x + off * s, p.y - 46 * s);
        ctx.quadraticCurveTo(p.x + off * 1.5 * s, p.y - 24 * s, p.x + off * 0.5 * s, p.y - 2 * s);
        ctx.stroke();
      }
      ctx.fillStyle = '#7a5230';
      ctx.fillRect(p.x - 8 * s, p.y, 16 * s, 11 * s);
    } else if (target.kind === 'crate') {
      ctx.fillStyle = '#c98d54';
      ctx.fillRect(p.x - 11 * s, p.y - 11 * s, 22 * s, 22 * s);
      ctx.strokeStyle = '#7a5230';
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.strokeRect(p.x - 11 * s, p.y - 11 * s, 22 * s, 22 * s);
      ctx.beginPath();
      ctx.moveTo(p.x - 11 * s, p.y - 11 * s); ctx.lineTo(p.x + 11 * s, p.y + 11 * s);
      ctx.moveTo(p.x + 11 * s, p.y - 11 * s); ctx.lineTo(p.x - 11 * s, p.y + 11 * s);
      ctx.stroke();
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 44 * s);
      glow.addColorStop(0, 'rgba(255,214,140,0.8)');
      glow.addColorStop(1, 'rgba(255,214,140,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(p.x, p.y, 44 * s, 0, TAU); ctx.fill();
    } else {
      // a person on a rock / deck / ridge, waving both arms
      ctx.strokeStyle = '#fff7e0';
      ctx.lineWidth = Math.max(1.6, 3.4 * s);
      ctx.lineCap = 'round';
      const wave = Math.sin(state.time * 7) * 6 * s;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y + 8 * s); ctx.lineTo(p.x, p.y - 8 * s); // body
      ctx.moveTo(p.x, p.y - 4 * s); ctx.lineTo(p.x - 11 * s, p.y - 14 * s + wave);
      ctx.moveTo(p.x, p.y - 4 * s); ctx.lineTo(p.x + 11 * s, p.y - 14 * s - wave);
      ctx.moveTo(p.x, p.y + 8 * s); ctx.lineTo(p.x - 7 * s, p.y + 20 * s);
      ctx.moveTo(p.x, p.y + 8 * s); ctx.lineTo(p.x + 7 * s, p.y + 20 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y - 14 * s, 5.5 * s, 0, TAU);
      ctx.fillStyle = '#ffd9b0';
      ctx.fill();
      ctx.fillStyle = '#e05a3d';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 16 * s, 5.8 * s, Math.PI, TAU);
      ctx.fill();
    }
    const dist = Math.hypot(target.x - state.plane.x, target.y - state.plane.y, target.z - state.plane.z);
    ctx.font = `800 ${clamp(14 * p.scale + 9, 12, 22)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe2d2';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 6;
    ctx.fillText(`${target.label} · ${Math.round(dist)} m`, p.x, p.y - haloR - 12);
    ctx.shadowBlur = 0;
  }

  drawClouds(state, cam, project) {
    const { ctx } = this;
    const cell = 1500;
    const cx = Math.round(cam.x / cell);
    const cz = Math.round(cam.z / cell);
    const clouds = [];
    for (let iz = cz - 5; iz <= cz + 5; iz++) {
      for (let ix = cx - 5; ix <= cx + 5; ix++) {
        const cloud = cloudAt(ix, iz);
        if (!cloud) continue;
        const drift = (state.time * 7) % cell;
        const x = cloud.x + drift;
        const dist = Math.hypot(x - cam.x, cloud.z - cam.z);
        if (dist > 9000 || dist < 780) continue;
        clouds.push({ ...cloud, x, dist });
      }
    }
    clouds.sort((a, b) => b.dist - a.dist);
    const night = state.airspace.night;
    for (const cloud of clouds) {
      const p = project(cloud.x, cloud.y, cloud.z);
      if (!p) continue;
      const wdt = Math.min(880, cloud.size * p.scale);
      if (wdt < 14) continue;
      const alpha = clamp(1.1 - cloud.dist / 8500, 0.1, night > 0.5 ? 0.5 : 0.82);
      for (let i = 0; i < 7; i++) {
        const ox = (hash2(cloud.seed, i, 601) - 0.5) * wdt * 0.95;
        const oy = (hash2(cloud.seed, i, 602) - 0.5) * wdt * 0.2;
        const r = wdt * (0.2 + hash2(cloud.seed, i, 603) * 0.2);
        const grad = ctx.createRadialGradient(p.x + ox, p.y + oy - r * 0.3, 0, p.x + ox, p.y + oy, r);
        const top = night > 0.5 ? 'rgba(120,140,190,' : 'rgba(255,252,246,';
        const bottom = night > 0.5 ? 'rgba(50,62,96,' : 'rgba(214,226,238,';
        grad.addColorStop(0, `${top}${alpha})`);
        grad.addColorStop(0.7, `${bottom}${alpha * 0.75})`);
        grad.addColorStop(1, `${bottom}0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(p.x + ox, p.y + oy, r, r * 0.52, 0, 0, TAU);
        ctx.fill();
      }
    }
  }

  drawParticles(state, project) {
    const { ctx } = this;
    for (const particle of state.particles) {
      const p = project(particle.x, particle.y, particle.z);
      if (!p) continue;
      const alpha = clamp(particle.life / particle.maxLife, 0, 1);
      ctx.globalAlpha = alpha * 0.85;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, clamp(particle.size * p.scale, 1, 16), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  drawAircraftShadow(state, project) {
    const p = state.plane;
    const groundY = Math.max(state.airspace.waterLevel, terrainHeight(state.airspace, p.x, p.z));
    const height = p.y - groundY;
    if (height > 420) return;
    const s = project(p.x, groundY + 1, p.z);
    if (!s) return;
    const { ctx } = this;
    const r = clamp(15 * s.scale * (1 - height / 700), 3, 90);
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, r, r * 0.36, -p.heading, 0, TAU);
    ctx.fillStyle = `rgba(8,14,24,${clamp(0.42 - height / 1100, 0.05, 0.42)})`;
    ctx.fill();
  }

  // The aircraft, drawn large and detailed in chase view: swept wings with
  // trim, canopy, tail feathers, spinning prop or jet flame, nav lights.
  drawAircraft(state) {
    const { ctx, w, h } = this;
    const p = state.plane;
    const craft = p.aircraft;
    const size = Math.min(w, h) * 0.46;
    const cx = w / 2 + clamp(-p.roll, -1, 1) * size * 0.1;
    const cy = h * 0.635 + clamp(p.pitch, -0.6, 0.6) * size * 0.16 + Math.sin(state.time * 2.1) * 2.2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(p.roll * 0.82);
    const bankSquash = 1 - Math.abs(Math.sin(p.roll)) * 0.34;
    ctx.scale(bankSquash, 1);
    const u = size / 100; // one unit ≈ a percent of the aircraft's span

    // wingtip vortices when pulling hard or riding a current
    if (Math.abs(p.roll) > 0.55 || state.inCurrent) {
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 2.4;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 49 * u, 2 * u);
        ctx.quadraticCurveTo(side * 56 * u, 16 * u, side * 52 * u, 34 * u);
        ctx.stroke();
      }
    }

    const wing = (side) => {
      ctx.beginPath();
      ctx.moveTo(side * 4 * u, -6 * u);
      ctx.lineTo(side * 49 * u, 3 * u);
      ctx.quadraticCurveTo(side * 51 * u, 6 * u, side * 47 * u, 8.5 * u);
      ctx.lineTo(side * 12 * u, 10 * u);
      ctx.lineTo(side * 4 * u, 7 * u);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, -8 * u, 0, 12 * u);
      grad.addColorStop(0, shade(craft.paint, 1.14));
      grad.addColorStop(0.55, craft.paint);
      grad.addColorStop(1, shade(craft.paint, 0.72));
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,26,38,0.35)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // trim stripe + roundel
      ctx.beginPath();
      ctx.moveTo(side * 30 * u, 0.4 * u);
      ctx.lineTo(side * 47.5 * u, 5.4 * u);
      ctx.lineTo(side * 46 * u, 8.2 * u);
      ctx.lineTo(side * 30 * u, 4.4 * u);
      ctx.closePath();
      ctx.fillStyle = craft.trim;
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(side * 20 * u, 3.4 * u, 4.6 * u, 2.5 * u, side * 0.12, 0, TAU);
      ctx.fillStyle = '#fff7e0';
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(side * 20 * u, 3.4 * u, 2.4 * u, 1.3 * u, side * 0.12, 0, TAU);
      ctx.fillStyle = '#ffb040';
      ctx.fill();
      // aileron deflection with roll input
      ctx.save();
      ctx.translate(side * 38 * u, 7.6 * u);
      ctx.rotate(side * clamp(p.rollInput || 0, -1, 1) * 0.16);
      ctx.fillStyle = shade(craft.paint, 0.82);
      ctx.fillRect(side > 0 ? -9 * u : 0, -1.1 * u, 9 * u, 2.4 * u);
      ctx.restore();
    };
    wing(-1);
    wing(1);

    // tailplane + fin
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 2.5 * u, 20 * u);
      ctx.lineTo(side * 19 * u, 25 * u);
      ctx.lineTo(side * 18 * u, 28.5 * u);
      ctx.lineTo(side * 3 * u, 26 * u);
      ctx.closePath();
      ctx.fillStyle = shade(craft.paint, 0.92);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,26,38,0.3)';
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-1.6 * u, 12 * u);
    ctx.quadraticCurveTo(-2 * u, 24 * u, -1.4 * u, 29 * u);
    ctx.lineTo(1.4 * u, 29 * u);
    ctx.quadraticCurveTo(2 * u, 24 * u, 1.6 * u, 12 * u);
    ctx.closePath();
    ctx.fillStyle = craft.trim;
    ctx.fill();

    // fuselage, nose away from us, tail toward us
    const fus = ctx.createLinearGradient(-7 * u, 0, 7 * u, 0);
    fus.addColorStop(0, shade(craft.paint, 0.68));
    fus.addColorStop(0.38, shade(craft.paint, 1.16));
    fus.addColorStop(0.62, craft.paint);
    fus.addColorStop(1, shade(craft.paint, 0.6));
    ctx.beginPath();
    ctx.moveTo(0, -26 * u);
    ctx.bezierCurveTo(5.4 * u, -24 * u, 7 * u, -14 * u, 6.6 * u, -4 * u);
    ctx.bezierCurveTo(6.2 * u, 8 * u, 4.6 * u, 20 * u, 2.2 * u, 29 * u);
    ctx.lineTo(-2.2 * u, 29 * u);
    ctx.bezierCurveTo(-4.6 * u, 20 * u, -6.2 * u, 8 * u, -6.6 * u, -4 * u);
    ctx.bezierCurveTo(-7 * u, -14 * u, -5.4 * u, -24 * u, 0, -26 * u);
    ctx.closePath();
    ctx.fillStyle = fus;
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,26,38,0.35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // spine stripe
    ctx.beginPath();
    ctx.moveTo(-1.5 * u, -24 * u);
    ctx.lineTo(1.5 * u, -24 * u);
    ctx.lineTo(0.9 * u, 27 * u);
    ctx.lineTo(-0.9 * u, 27 * u);
    ctx.closePath();
    ctx.fillStyle = craft.trim;
    ctx.globalAlpha = 0.85;
    ctx.fill();
    ctx.globalAlpha = 1;

    // canopy with a sky reflection and the pilot's helmet
    const canopy = ctx.createLinearGradient(-4 * u, -18 * u, 4 * u, -2 * u);
    canopy.addColorStop(0, '#eaf6ff');
    canopy.addColorStop(0.45, craft.canopy);
    canopy.addColorStop(1, '#4d7fa8');
    ctx.beginPath();
    ctx.ellipse(0, -9 * u, 4.1 * u, 9.5 * u, 0, 0, TAU);
    ctx.fillStyle = canopy;
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,40,60,0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, -5.5 * u, 2.5 * u, 3.4 * u, 0, 0, TAU);
    ctx.fillStyle = '#f2b33d';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-1.4 * u, -13 * u, 1.3 * u, 4.6 * u, 0.25, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fill();
    if (state.passenger) { // a rescued passenger waving from the back seat
      ctx.beginPath();
      ctx.ellipse(0, 2.5 * u, 2.2 * u, 2.8 * u, 0, 0, TAU);
      ctx.fillStyle = '#e05a3d';
      ctx.fill();
    }

    // propeller disc or jet flame at the nose
    if (craft.prop) {
      const spin = state.time * (14 + p.throttle * 46);
      ctx.beginPath();
      ctx.ellipse(0, -25 * u, 17 * u, 3.4 * u, 0, 0, TAU);
      ctx.fillStyle = 'rgba(30,36,48,0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,36,48,0.4)';
      ctx.lineWidth = 2.6 * u;
      for (let i = 0; i < 3; i++) {
        const a = spin + (i * TAU) / 3;
        ctx.beginPath();
        ctx.moveTo(0, -25 * u);
        ctx.lineTo(Math.cos(a) * 16.5 * u, -25 * u + Math.sin(a) * 3.2 * u);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.ellipse(0, -25.5 * u, 2.6 * u, 2 * u, 0, 0, TAU);
      ctx.fillStyle = craft.trim;
      ctx.fill();
    } else {
      const flame = (10 + p.throttle * 26 + Math.sin(state.time * 31) * 3) * u;
      const grad = ctx.createLinearGradient(0, 29 * u, 0, 29 * u + flame);
      grad.addColorStop(0, 'rgba(190,230,255,0.95)');
      grad.addColorStop(0.4, 'rgba(110,180,255,0.75)');
      grad.addColorStop(1, 'rgba(255,176,64,0)');
      ctx.beginPath();
      ctx.moveTo(-2.4 * u, 29 * u);
      ctx.lineTo(0, 29 * u + flame);
      ctx.lineTo(2.4 * u, 29 * u);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }

    // navigation lights: red left, green right, strobing white tail
    const light = (x, y, color, r) => {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 4);
      glow.addColorStop(0, color);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(x, y, r * 4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, TAU); ctx.fill();
    };
    light(-49 * u, 5 * u, 'rgba(255,70,60,0.9)', 2.6 * u);
    light(49 * u, 5 * u, 'rgba(80,255,150,0.9)', 2.6 * u);
    if (Math.sin(state.time * 5.2) > 0.72) light(0, 29 * u, 'rgba(255,255,255,0.95)', 2.2 * u);
    ctx.restore();
  }

  drawCockpitNose(state) {
    const { ctx, w, h } = this;
    const craft = state.plane.aircraft;
    const u = Math.min(w, h) / 100;
    ctx.save();
    ctx.translate(w / 2, h);
    ctx.rotate(state.plane.roll * 0.12);
    // engine cowling sweeping up from the bottom edge
    const grad = ctx.createLinearGradient(-30 * u, 0, 30 * u, 0);
    grad.addColorStop(0, shade(craft.paint, 0.55));
    grad.addColorStop(0.5, shade(craft.paint, 1.1));
    grad.addColorStop(1, shade(craft.paint, 0.5));
    ctx.beginPath();
    ctx.moveTo(-34 * u, 0);
    ctx.quadraticCurveTo(-16 * u, -30 * u, 0, -34 * u);
    ctx.quadraticCurveTo(16 * u, -30 * u, 34 * u, 0);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-3 * u, -33 * u);
    ctx.lineTo(3 * u, -33 * u);
    ctx.lineTo(9 * u, 0);
    ctx.lineTo(-9 * u, 0);
    ctx.closePath();
    ctx.fillStyle = craft.trim;
    ctx.globalAlpha = 0.9;
    ctx.fill();
    ctx.globalAlpha = 1;
    if (craft.prop) {
      const spin = state.time * (14 + state.plane.throttle * 46);
      ctx.beginPath();
      ctx.ellipse(0, -34 * u, 42 * u, 9 * u, 0, 0, TAU);
      ctx.fillStyle = 'rgba(30,36,48,0.13)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,36,48,0.35)';
      ctx.lineWidth = 3.4 * u;
      for (let i = 0; i < 3; i++) {
        const a = spin + (i * TAU) / 3;
        ctx.beginPath();
        ctx.moveTo(0, -34 * u);
        ctx.lineTo(Math.cos(a) * 41 * u, -34 * u + Math.sin(a) * 8.6 * u);
        ctx.stroke();
      }
    }
    // canopy frame pillars, slim and at the edges of vision
    ctx.strokeStyle = 'rgba(16,24,38,0.72)';
    ctx.lineWidth = 7.5 * u;
    ctx.beginPath();
    ctx.moveTo(-58 * u, 0);
    ctx.quadraticCurveTo(-52 * u, -52 * u, -38 * u, -80 * u);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(58 * u, 0);
    ctx.quadraticCurveTo(52 * u, -52 * u, 38 * u, -80 * u);
    ctx.stroke();
    ctx.restore();
  }

  drawWeather(state) {
    const { ctx, w, h } = this;
    const weather = state.airspace.weather;
    if (weather === 'rain') {
      ctx.strokeStyle = 'rgba(200,220,240,0.4)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let i = 0; i < 130; i++) {
        const x = (hash2(i, 3, 701) * w + state.time * 260) % w;
        const y = (hash2(i, 4, 702) * h + state.time * 1150) % h;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 7, y + 24);
      }
      ctx.stroke();
    } else if (weather === 'snow') {
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (let i = 0; i < 110; i++) {
        const x = (hash2(i, 5, 703) * w + Math.sin(state.time + i) * 26 + state.time * 60) % w;
        const y = (hash2(i, 6, 704) * h + state.time * 150) % h;
        ctx.beginPath();
        ctx.arc(x, y, 1.4 + hash2(i, 7, 705) * 2.2, 0, TAU);
        ctx.fill();
      }
    }
  }

  // ---------- HUD: tapes, compass, mission card, minimap, instruments ----
  drawHud(state, project) {
    const { ctx, w, h } = this;
    const p = state.plane;
    const knots = p.speed * 1.94384;
    const feet = p.y * 3.28084;
    const headingDeg = ((p.heading * 180) / Math.PI % 360 + 360) % 360;
    ctx.textBaseline = 'middle';

    this.drawCompass(state, headingDeg);
    this.drawTape(w * 0.055, h * 0.42, knots, 10, 5, 'KT', '#ffd98a');
    this.drawTape(w * 0.945, h * 0.42, feet, 200, 5, 'FT', '#bfe2f2');
    this.drawMissionCard(state);
    this.drawMinimap(state);
    this.drawInstrumentPanel(state, knots, feet, headingDeg);
    this.drawFlightPathMarker(state, project);

    // current-riding pill under the compass: the mechanic, named on screen
    if (state.inCurrent) {
      const label = `RIDING THE WIND CURRENT  ×${state.chain}   +${Math.round(state.currentBoost)} KT · FUEL SIP`;
      ctx.font = '800 15px system-ui, sans-serif';
      const tw = ctx.measureText(label).width + 34;
      this.pill(w / 2 - tw / 2, 64, tw, 30, 'rgba(64,38,4,0.72)', 'rgba(255,196,96,0.9)');
      ctx.fillStyle = '#ffe9b0';
      ctx.textAlign = 'center';
      ctx.fillText(label, w / 2, 80);
    }
    if (state.stall && Math.sin(state.time * 9) > -0.2) {
      ctx.font = '900 26px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff6a55';
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = 8;
      ctx.fillText('STALL — NOSE DOWN, ADD POWER', w / 2, h * 0.3);
      ctx.shadowBlur = 0;
    }
    if (state.autopilot && !state.hideAutopilotHint) {
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,247,224,0.92)';
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 6;
      ctx.fillText('Autopilot is flying you into the first current — press any key or drag to take control', w / 2, h - 148);
      ctx.shadowBlur = 0;
    }
    // controls in the bottom-right corner, clear of the instrument panel
    ctx.font = '600 12.5px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(240,246,255,0.82)';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 5;
    ctx.fillText('← → roll · ↑ climb · ↓ descend', w - 16, h - 40);
    ctx.fillText('Shift/Ctrl throttle · Space brake · C camera · Esc hangar', w - 16, h - 19);
    ctx.shadowBlur = 0;
  }

  pill(x, y, wdt, hgt, fill, stroke) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.roundRect(x, y, wdt, hgt, hgt / 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  drawCompass(state, headingDeg) {
    const { ctx, w } = this;
    const cw = Math.min(430, w * 0.42);
    const x0 = w / 2 - cw / 2;
    this.pill(x0, 14, cw, 38, 'rgba(8,20,38,0.62)', 'rgba(160,200,240,0.4)');
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x0 + 4, 16, cw - 8, 34, 17);
    ctx.clip();
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const pxPerDeg = cw / 90;
    const cardinals = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    for (let d = -60; d <= 60; d += 5) {
      const deg = Math.round((headingDeg + d) / 5) * 5;
      const shown = ((deg % 360) + 360) % 360;
      const x = w / 2 + (deg - headingDeg) * pxPerDeg;
      if (x < x0 + 8 || x > x0 + cw - 8) continue;
      if (shown % 45 === 0) {
        ctx.fillStyle = shown === 0 ? '#ffb040' : '#fff7e0';
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.fillText(cardinals[shown], x, 34);
      } else if (shown % 30 === 0) {
        ctx.fillStyle = 'rgba(220,235,250,0.9)';
        ctx.font = '700 12px system-ui, sans-serif';
        ctx.fillText(String(shown / 10).padStart(2, '0'), x, 34);
      } else if (shown % 15 === 0) {
        ctx.fillStyle = 'rgba(220,235,250,0.65)';
        ctx.fillRect(x - 0.8, 26, 1.6, 13);
      } else {
        ctx.fillStyle = 'rgba(200,220,245,0.5)';
        ctx.fillRect(x - 0.7, 28, 1.4, 9);
      }
    }
    // target bug on the compass
    if (state.targetBearing !== null && state.targetBearing !== undefined) {
      let rel = state.targetBearing - headingDeg;
      while (rel > 180) rel -= 360;
      while (rel < -180) rel += 360;
      const x = w / 2 + clamp(rel, -44, 44) * pxPerDeg;
      ctx.fillStyle = '#ffb040';
      ctx.beginPath();
      ctx.moveTo(x, 18);
      ctx.lineTo(x - 6, 9 + 14);
      ctx.lineTo(x + 6, 9 + 14);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // centre caret + numeric heading
    ctx.fillStyle = '#ffb040';
    ctx.beginPath();
    ctx.moveTo(w / 2, 54);
    ctx.lineTo(w / 2 - 7, 64);
    ctx.lineTo(w / 2 + 7, 64);
    ctx.closePath();
    ctx.fill();
    ctx.font = '900 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff7e0';
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 5;
    ctx.fillText(`${String(Math.round(headingDeg)).padStart(3, '0')}°`, w / 2, 78);
    ctx.shadowBlur = 0;
  }

  drawTape(cx, cy, value, step, count, unit, color) {
    const { ctx } = this;
    const tapeH = 230;
    const wdt = 74;
    ctx.beginPath();
    ctx.roundRect(cx - wdt / 2, cy - tapeH / 2, wdt, tapeH, 12);
    ctx.fillStyle = 'rgba(8,20,38,0.55)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,200,240,0.35)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cx - wdt / 2 + 2, cy - tapeH / 2 + 2, wdt - 4, tapeH - 4, 10);
    ctx.clip();
    const pxPerUnit = (tapeH / (count * 2)) / step;
    const first = Math.floor((value - step * count) / step) * step;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let v = first; v <= value + step * count; v += step) {
      if (v < 0) continue;
      const y = cy - (v - value) * pxPerUnit;
      ctx.fillStyle = 'rgba(220,235,250,0.9)';
      ctx.fillText(String(Math.round(v)), cx, y);
      ctx.fillStyle = 'rgba(200,220,245,0.45)';
      ctx.fillRect(cx - wdt / 2 + 6, y - 0.7, 9, 1.4);
      ctx.fillRect(cx + wdt / 2 - 15, y - 0.7, 9, 1.4);
    }
    ctx.restore();
    // current value box
    ctx.beginPath();
    ctx.roundRect(cx - wdt / 2 - 4, cy - 17, wdt + 8, 34, 8);
    ctx.fillStyle = 'rgba(10,26,48,0.92)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.font = '900 19px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(Math.round(value)), cx, cy + 1);
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 4;
    ctx.fillText(unit, cx, cy + tapeH / 2 + 14);
    ctx.shadowBlur = 0;
  }

  drawMissionCard(state) {
    const { ctx } = this;
    const cardW = Math.min(364, this.w * 0.36);
    const x = 16, y = 14;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, 118, 14);
    ctx.fillStyle = 'rgba(8,20,38,0.66)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,110,0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.font = '900 19px system-ui, sans-serif';
    ctx.fillStyle = '#fff3d6';
    ctx.fillText('SKYLANTERN RESCUE', x + 14, y + 24);
    ctx.font = '800 12.5px system-ui, sans-serif';
    ctx.fillStyle = '#ffd98a';
    ctx.fillText(state.missionLine, x + 14, y + 46);
    ctx.font = '600 13.5px system-ui, sans-serif';
    ctx.fillStyle = '#e6f0fa';
    const objective = state.objectiveLine;
    ctx.fillText(objective.length > 49 ? `${objective.slice(0, 48)}…` : objective, x + 14, y + 68);
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = '#9fc4e8';
    ctx.fillText(state.progressLine, x + 14, y + 90);
    ctx.font = '800 10.5px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,217,138,0.85)';
    ctx.fillText('12 MISSIONS · 5 AIRSPACES · 4 AIRCRAFT · 24 TROPHIES', x + 14, y + 108);
  }

  drawMinimap(state) {
    const { ctx, w } = this;
    const r = 64;
    const cx = w - r - 18;
    const cy = r + 18;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = 'rgba(8,20,38,0.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,200,240,0.45)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 2, 0, TAU);
    ctx.clip();
    const scale = r / 4200; // 4.2 km radius
    const toMap = (x, z) => [cx + (x - state.plane.x) * scale, cy + (z - state.plane.z) * scale];
    // runway
    const [rx1, ry1] = toMap(0, -RUNWAY.length / 2);
    const [rx2, ry2] = toMap(0, RUNWAY.length / 2);
    ctx.strokeStyle = '#f4ecd8';
    ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(rx1, ry1); ctx.lineTo(rx2, ry2); ctx.stroke();
    // current ribbons as golden threads
    ctx.strokeStyle = 'rgba(255,196,96,0.8)';
    ctx.lineWidth = 2;
    for (const current of state.currents) {
      ctx.beginPath();
      current.points.forEach((pt, i) => {
        const [mx, my] = toMap(pt.x, pt.z);
        if (i) ctx.lineTo(mx, my); else ctx.moveTo(mx, my);
      });
      ctx.stroke();
    }
    for (const ring of state.rings) {
      if (ring.state === 'done') continue;
      const [mx, my] = toMap(ring.x, ring.z);
      ctx.beginPath();
      ctx.arc(mx, my, ring.state === 'next' ? 5.4 : 3.6, 0, TAU);
      ctx.fillStyle = ring.state === 'next' ? '#ffb040' : 'rgba(150,240,232,0.9)';
      ctx.fill();
    }
    if (state.pickup) {
      const [mx, my] = toMap(state.pickup.x, state.pickup.z);
      ctx.fillStyle = '#ff7a5c';
      ctx.beginPath(); ctx.arc(mx, my, 5, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,122,92,0.7)';
      ctx.beginPath(); ctx.arc(mx, my, 9 + Math.sin(state.time * 4) * 2.4, 0, TAU); ctx.stroke();
    }
    // own aircraft arrow
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(state.plane.heading);
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(6.5, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6.5, 8);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
    ctx.restore();
    ctx.font = '900 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb040';
    ctx.fillText('N', cx, cy - r - 9);
    // wind readout under the map
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(230,240,250,0.9)';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 4;
    ctx.fillText(state.windLine, cx, cy + r + 16);
    ctx.shadowBlur = 0;
  }

  gauge(cx, cy, r, label, drawFace) {
    const { ctx } = this;
    const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.15, cx, cy, r);
    grad.addColorStop(0, '#2c3e58');
    grad.addColorStop(1, '#101c2e');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,110,0.75)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 3, 0, TAU);
    ctx.clip();
    drawFace(cx, cy, r - 3);
    ctx.restore();
    // glass highlight
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.34, cy - r * 0.44, r * 0.42, r * 0.2, -0.6, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    ctx.fill();
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd98a';
    ctx.fillText(label, cx, cy + r + 11);
  }

  needle(cx, cy, r, angle, color = '#ffb040') {
    const { ctx } = this;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(-r * 0.16, 0);
    ctx.lineTo(r * 0.78, -r * 0.05);
    ctx.lineTo(r * 0.86, 0);
    ctx.lineTo(r * 0.78, r * 0.05);
    ctx.lineTo(-r * 0.16, 0);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.11, 0, TAU);
    ctx.fillStyle = '#e8ecf0';
    ctx.fill();
  }

  dialTicks(cx, cy, r, from, to, count, labels) {
    const { ctx } = this;
    ctx.font = '700 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i <= count; i++) {
      const a = lerp(from, to, i / count);
      const x1 = cx + Math.cos(a) * r * 0.82;
      const y1 = cy + Math.sin(a) * r * 0.82;
      const x2 = cx + Math.cos(a) * r * 0.94;
      const y2 = cy + Math.sin(a) * r * 0.94;
      ctx.strokeStyle = 'rgba(240,246,255,0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (labels && labels[i] !== undefined) {
        ctx.fillStyle = 'rgba(240,246,255,0.92)';
        ctx.fillText(labels[i], cx + Math.cos(a) * r * 0.63, cy + Math.sin(a) * r * 0.63);
      }
    }
  }

  drawInstrumentPanel(state, knots, feet, headingDeg) {
    const { ctx, w, h } = this;
    const p = state.plane;
    const panelW = Math.min(560, w * 0.62);
    const panelH = state.camera === 'cockpit' ? 138 : 118;
    const x0 = w / 2 - panelW / 2;
    const y0 = h - panelH - 8;
    const grad = ctx.createLinearGradient(0, y0, 0, y0 + panelH);
    grad.addColorStop(0, 'rgba(24,36,56,0.92)');
    grad.addColorStop(1, 'rgba(10,18,32,0.95)');
    ctx.beginPath();
    ctx.roundRect(x0, y0, panelW, panelH, 18);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,110,0.55)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    // panel screws + warm backlight strip
    ctx.fillStyle = 'rgba(255,196,96,0.16)';
    ctx.fillRect(x0 + 14, y0 + 7, panelW - 28, 3);

    const r = panelH * 0.36;
    const cy = y0 + panelH * 0.46;
    const slots = [0.13, 0.36, 0.59, 0.82].map((f) => x0 + panelW * f);
    const sweepFrom = Math.PI * 0.75;
    const sweepTo = Math.PI * 2.25;

    // airspeed dial (knots)
    this.gauge(slots[0], cy, r, 'AIRSPEED KT', (cx, cyy, rr) => {
      this.dialTicks(cx, cyy, rr, sweepFrom, sweepTo, 10, ['0', '', '50', '', '100', '', '150', '', '200', '', '250']);
      const frac = clamp(knots / 250, 0, 1);
      this.needle(cx, cyy, rr, lerp(sweepFrom, sweepTo, frac));
    });
    // attitude ball
    this.gauge(slots[1], cy, r, 'ATTITUDE', (cx, cyy, rr) => {
      ctx.save();
      ctx.translate(cx, cyy);
      ctx.rotate(-p.roll);
      const pitchPx = clamp(p.pitch, -0.7, 0.7) * rr * 1.15;
      ctx.fillStyle = '#4d8fc4';
      ctx.fillRect(-rr * 1.6, -rr * 1.6 + pitchPx, rr * 3.2, rr * 1.6);
      ctx.fillStyle = '#8a6a44';
      ctx.fillRect(-rr * 1.6, pitchPx, rr * 3.2, rr * 1.6);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-rr * 1.6, pitchPx - 1.2, rr * 3.2, 2.4);
      for (const deg of [-20, -10, 10, 20]) {
        const yy = pitchPx - deg * rr * 0.028;
        ctx.fillRect(-rr * 0.3, yy - 0.8, rr * 0.6, 1.6);
      }
      ctx.restore();
      // fixed aircraft symbol
      ctx.strokeStyle = '#ffb040';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(cx - rr * 0.62, cy);
      ctx.lineTo(cx - rr * 0.2, cy);
      ctx.lineTo(cx - rr * 0.2, cy + rr * 0.16);
      ctx.moveTo(cx + rr * 0.62, cy);
      ctx.lineTo(cx + rr * 0.2, cy);
      ctx.lineTo(cx + rr * 0.2, cy + rr * 0.16);
      ctx.stroke();
      ctx.fillStyle = '#ffb040';
      ctx.beginPath(); ctx.arc(cx, cy, 3.2, 0, TAU); ctx.fill();
    });
    // altimeter (feet, long needle hundreds, short thousands)
    this.gauge(slots[2], cy, r, 'ALTIMETER FT', (cx, cyy, rr) => {
      this.dialTicks(cx, cyy, rr, -Math.PI / 2, Math.PI * 1.5, 10, ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '']);
      const hundreds = ((feet % 1000) / 1000) * TAU - Math.PI / 2;
      const thousands = ((feet % 10000) / 10000) * TAU - Math.PI / 2;
      this.needle(cx, cyy, rr * 0.62, thousands, '#e8ecf0');
      this.needle(cx, cyy, rr, hundreds);
    });
    // fuel + hull combined gauge
    this.gauge(slots[3], cy, r, 'FUEL · HULL', (cx, cyy, rr) => {
      this.dialTicks(cx, cyy, rr, sweepFrom, sweepTo, 4, ['E', '¼', '½', '¾', 'F']);
      this.needle(cx, cyy, rr, lerp(sweepFrom, sweepTo, clamp(state.fuelFrac, 0, 1)),
        state.fuelFrac < 0.18 ? '#ff6a55' : '#ffb040');
      // hull arc inside
      ctx.beginPath();
      ctx.arc(cx, cyy, rr * 0.52, sweepFrom, lerp(sweepFrom, sweepTo, clamp(state.hullFrac, 0, 1)));
      ctx.strokeStyle = state.hullFrac < 0.35 ? '#ff6a55' : '#7ee2a0';
      ctx.lineWidth = 5;
      ctx.stroke();
    });

    // throttle quadrant on the right edge of the panel
    const tx = x0 + panelW - 30;
    const ty0 = y0 + 18;
    const ty1 = y0 + panelH - 30;
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.roundRect(tx - 5, ty0, 10, ty1 - ty0, 5);
    ctx.fill();
    const thrY = lerp(ty1, ty0, clamp(p.throttle, 0, 1));
    ctx.fillStyle = '#ffb040';
    ctx.beginPath();
    ctx.roundRect(tx - 5, thrY, 10, ty1 - thrY, 5);
    ctx.fill();
    ctx.fillStyle = '#fff7e0';
    ctx.beginPath();
    ctx.roundRect(tx - 13, thrY - 7, 26, 14, 6);
    ctx.fill();
    ctx.font = '800 9.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd98a';
    ctx.fillText('THR', tx, ty1 + 15);
    void headingDeg;
  }

  drawFlightPathMarker(state, project) {
    const { ctx, w, h } = this;
    const p = state.plane;
    // velocity vector marker projected ahead of the aircraft
    const ahead = {
      x: p.x + Math.sin(p.heading) * Math.cos(p.pitch) * 700,
      y: p.y + Math.sin(p.pitch) * 700,
      z: p.z - Math.cos(p.heading) * Math.cos(p.pitch) * 700,
    };
    const marker = project(ahead.x, ahead.y, ahead.z);
    if (marker && Math.abs(marker.x - w / 2) < w * 0.42 && Math.abs(marker.y - h / 2) < h * 0.42) {
      ctx.strokeStyle = 'rgba(160,255,190,0.95)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, 11, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(marker.x - 22, marker.y); ctx.lineTo(marker.x - 12, marker.y);
      ctx.moveTo(marker.x + 12, marker.y); ctx.lineTo(marker.x + 22, marker.y);
      ctx.moveTo(marker.x, marker.y - 12); ctx.lineTo(marker.x, marker.y - 19);
      ctx.stroke();
    }
    // off-screen target arrow at the screen edge
    if (state.targetPoint) {
      const t = project(state.targetPoint.x, state.targetPoint.y, state.targetPoint.z);
      const offscreen = !t || t.x < 40 || t.x > w - 40 || t.y < 40 || t.y > h - 170;
      if (offscreen) {
        let rel = Math.atan2(
          state.targetPoint.x - p.x,
          -(state.targetPoint.z - p.z),
        ) - p.heading;
        while (rel > Math.PI) rel -= TAU;
        while (rel < -Math.PI) rel += TAU;
        const ax = w / 2 + Math.sin(rel) * w * 0.36;
        const ay = h * 0.42 - Math.cos(rel) * h * 0.2 + (Math.abs(rel) > 2.2 ? h * 0.16 : 0);
        ctx.save();
        ctx.translate(clamp(ax, 54, w - 54), clamp(ay, 110, h - 210));
        ctx.rotate(rel);
        ctx.beginPath();
        ctx.moveTo(0, -20);
        ctx.lineTo(13, 12);
        ctx.lineTo(0, 5);
        ctx.lineTo(-13, 12);
        ctx.closePath();
        ctx.fillStyle = '#ffb040';
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = 7;
        ctx.fill();
        ctx.restore();
      }
    }
  }
}
