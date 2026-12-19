// data.js — the game's content tables: 5 airspaces, 4 aircraft, 12 campaign
// missions and 24 achievements. Pure data; world.js turns an airspace into
// terrain and game.js turns a mission into objectives.

// Each airspace is one recognisable place with its own light: sky gradient,
// sun, fog, terrain palette, water, weather and how rough the ground is.
export const AIRSPACES = {
  coast: {
    id: 'coast', name: 'Dawn Coast', place: 'Lantern Bay',
    skyTop: '#2e5f9e', skyMid: '#7fb2dd', skyLow: '#f7c98b', horizon: '#f9dcb0',
    sunAzimuth: 0.7, sunElevation: 0.16, sunColor: '#fff0c4', night: 0,
    fog: '#e8cf9f', fogNear: 2600, fogFar: 11500,
    water: '#2e7fa8', waterShine: '#bfe6f2', waterLevel: 6,
    groundLow: '#7fae5a', groundMid: '#5d8f4c', groundHigh: '#8a7a5c', rock: '#7d7468', snow: '#f4f6f8',
    relief: 340, ridge: 0.35, tree: '#2f6b3a', roof: '#b5543c', wall: '#f2e3c8',
    weather: 'clear', wind: 2.2,
  },
  canyon: {
    id: 'canyon', name: 'Ember Canyon', place: 'Redglass Gorge',
    skyTop: '#3a6db0', skyMid: '#a8c8e4', skyLow: '#f6d9a8', horizon: '#fbe3b8',
    sunAzimuth: 2.4, sunElevation: 0.62, sunColor: '#fff6da', night: 0,
    fog: '#ecd3a4', fogNear: 3200, fogFar: 13000,
    water: '#3f8fae', waterShine: '#d8f2f8', waterLevel: -40,
    groundLow: '#c98d54', groundMid: '#b06a3e', groundHigh: '#8f4c30', rock: '#7a3f2a', snow: '#f6e8d8',
    relief: 620, ridge: 0.85, tree: '#5d7a3a', roof: '#8f4c30', wall: '#eed9b8',
    weather: 'clear', wind: 3.4,
  },
  peaks: {
    id: 'peaks', name: 'Snow Peaks', place: 'White Lantern Range',
    skyTop: '#274a7d', skyMid: '#7ea6cf', skyLow: '#e9eef2', horizon: '#eef3f6',
    sunAzimuth: -0.9, sunElevation: 0.3, sunColor: '#ffffff', night: 0,
    fog: '#dde7ee', fogNear: 2000, fogFar: 9500,
    water: '#4d84a8', waterShine: '#e4f2f8', waterLevel: 2,
    groundLow: '#6d8a63', groundMid: '#5c7268', groundHigh: '#8d97a0', rock: '#6b7680', snow: '#ffffff',
    relief: 980, ridge: 0.95, tree: '#274d38', roof: '#7a4636', wall: '#efe6d4',
    weather: 'snow', wind: 4.6,
  },
  city: {
    id: 'city', name: 'Night City', place: 'Port Aurelia',
    skyTop: '#060d24', skyMid: '#12264a', skyLow: '#3d3a63', horizon: '#6b5570',
    sunAzimuth: 3.6, sunElevation: 0.5, sunColor: '#f4f0dc', night: 1,
    fog: '#2a3352', fogNear: 2200, fogFar: 10000,
    water: '#12283e', waterShine: '#ffd98a', waterLevel: 4,
    groundLow: '#2c3a34', groundMid: '#26332e', groundHigh: '#3a4148', rock: '#333a42', snow: '#cfd8e2',
    relief: 150, ridge: 0.2, tree: '#1d3527', roof: '#2c3444', wall: '#3d4658',
    weather: 'clear', wind: 1.6,
  },
  storm: {
    id: 'storm', name: 'Storm Islands', place: 'The Howling Reach',
    skyTop: '#24344c', skyMid: '#4d637e', skyLow: '#93a3ae', horizon: '#aebac0',
    sunAzimuth: 1.8, sunElevation: 0.42, sunColor: '#e8e4d2', night: 0.35,
    fog: '#8b9aa4', fogNear: 1500, fogFar: 7800,
    water: '#274b5e', waterShine: '#cfe0e4', waterLevel: 8,
    groundLow: '#5d7a52', groundMid: '#4c6a48', groundHigh: '#6d6a58', rock: '#5c6058', snow: '#eef2f2',
    relief: 430, ridge: 0.6, tree: '#2c5234', roof: '#6e4638', wall: '#e6dbc4',
    weather: 'rain', wind: 8.5,
  },
};

// Four aircraft, unlocked with campaign stars. Stats are real flight-model
// inputs: top speed, turn authority, tank size, hull and stall behaviour.
export const AIRCRAFT = [
  {
    id: 'sparrow', name: 'Sparrow', role: 'Trainer · forgiving, honest',
    paint: '#f2b33d', trim: '#b5543c', canopy: '#bfe2f2', prop: true,
    maxSpeed: 62, cruise: 44, turn: 0.62, climb: 0.9, fuel: 100, hull: 100,
    stall: 24, starsNeeded: 0,
    blurb: 'The bay school plane. Slow enough to think, kind when you stall.',
  },
  {
    id: 'kestrel', name: 'Kestrel', role: 'Racer · fast, twitchy',
    paint: '#d94f3d', trim: '#f4ecd8', canopy: '#a8d4ec', prop: true,
    maxSpeed: 88, cruise: 64, turn: 0.85, climb: 1.15, fuel: 78, hull: 80,
    stall: 30, starsNeeded: 6,
    blurb: 'Built for ring runs. Small tank — the currents are your fuel stops.',
  },
  {
    id: 'albatross', name: 'Albatross', role: 'Rescue · steady, huge tank',
    paint: '#f4ecd8', trim: '#2e7fa8', canopy: '#bfe2f2', prop: true,
    maxSpeed: 58, cruise: 42, turn: 0.5, climb: 0.8, fuel: 150, hull: 140,
    stall: 21, starsNeeded: 14,
    blurb: 'A flying lifeboat. Slow and stable enough to pluck sailors off a deck.',
  },
  {
    id: 'comet', name: 'Comet', role: 'Jet · very fast, drinks fuel',
    paint: '#3d6db0', trim: '#ffd98a', canopy: '#8fc4e4', prop: false,
    maxSpeed: 128, cruise: 92, turn: 0.72, climb: 1.45, fuel: 92, hull: 90,
    stall: 40, starsNeeded: 24,
    blurb: 'A lantern with an afterburner. Currents turn it into a rumour.',
  },
];

// 12 campaign missions. kind decides the objective chain game.js builds:
// rings (thread every ring), rescue (pick up, then deliver to the runway),
// delivery (collect a crate, drop it through the marked ring), landing
// (touch down gently on the lit runway), storm (rings in gusting wind).
export const MISSIONS = [
  { id: 1, name: 'First Light', airspace: 'coast', kind: 'rings', count: 5, par: 95,
    brief: 'Dawn over Lantern Bay. Ride the golden current through five rings.' },
  { id: 2, name: 'Harbour Run', airspace: 'coast', kind: 'rings', count: 7, par: 120,
    brief: 'Seven rings around the harbour, the lighthouse and the fleet.' },
  { id: 3, name: 'Balloon Down', airspace: 'coast', kind: 'rescue', count: 1, par: 150,
    brief: 'A sightseeing balloon is drifting onto the rocks. Slow pass to pick up, then land at the bay strip.' },
  { id: 4, name: 'Canyon Thread', airspace: 'canyon', kind: 'rings', count: 8, par: 150,
    brief: 'Thread Redglass Gorge. The current knows the way through — follow it.' },
  { id: 5, name: 'Lantern Post', airspace: 'canyon', kind: 'delivery', count: 1, par: 160,
    brief: 'Collect the festival lanterns at the watchtower and drop them through the ring over the village.' },
  { id: 6, name: 'White Silence', airspace: 'peaks', kind: 'rings', count: 8, par: 170,
    brief: 'Eight rings over the snow line. Thin air, long glides, no mistakes.' },
  { id: 7, name: 'Climber Rescue', airspace: 'peaks', kind: 'rescue', count: 1, par: 190,
    brief: 'A climber is stranded on the ridge. Pick them up slow, carry them down to the valley strip.' },
  { id: 8, name: 'City of Lamps', airspace: 'city', kind: 'rings', count: 9, par: 160,
    brief: 'Nine rings between the towers of Port Aurelia. Mind the cranes.' },
  { id: 9, name: 'Night Ferry', airspace: 'city', kind: 'delivery', count: 1, par: 170,
    brief: 'Pick up the harbour master\'s lantern crate and drop it on the ferry deck ring.' },
  { id: 10, name: 'Howling Gates', airspace: 'storm', kind: 'storm', count: 8, par: 180,
    brief: 'Eight storm gates in the Howling Reach. Gusts shove — currents save.' },
  { id: 11, name: 'Shipwreck', airspace: 'storm', kind: 'rescue', count: 1, par: 210,
    brief: 'A trawler is breaking up in the rain. One slow pass, one passenger, one lit runway.' },
  { id: 12, name: 'The Long Lantern', airspace: 'coast', kind: 'landing', count: 6, par: 200,
    brief: 'The festival finale: six rings at dusk, then a gentle landing on the lantern-lit strip.' },
];

// 24 achievements, checked against flight statistics in game.js.
export const ACHIEVEMENTS = [
  { id: 'first-current', name: 'Wind Rider', desc: 'Ride your first wind current' },
  { id: 'chain-3', name: 'Three in a Row', desc: 'Chain 3 currents without leaving the wind' },
  { id: 'chain-6', name: 'River of Air', desc: 'Chain 6 currents in one ride' },
  { id: 'first-ring', name: 'Thread the Needle', desc: 'Fly through your first ring' },
  { id: 'rings-25', name: 'Ring Keeper', desc: 'Fly through 25 rings in all' },
  { id: 'rings-100', name: 'Hundred Rings', desc: 'Fly through 100 rings in all' },
  { id: 'dead-centre', name: 'Dead Centre', desc: 'Pass within 4 m of a ring centre' },
  { id: 'first-rescue', name: 'Guardian', desc: 'Complete your first rescue' },
  { id: 'rescues-5', name: 'Lifeboat Wings', desc: 'Complete 5 rescues' },
  { id: 'gentle-landing', name: 'Feather Touch', desc: 'Land with a sink rate under 1.5 m/s' },
  { id: 'night-landing', name: 'Lantern Strip', desc: 'Land at night on the lit runway' },
  { id: 'storm-clear', name: 'Storm Petrel', desc: 'Finish a mission in the Storm Islands' },
  { id: 'snow-clear', name: 'Snow Lantern', desc: 'Finish a mission in the Snow Peaks' },
  { id: 'city-clear', name: 'Night Owl', desc: 'Finish a mission over Night City' },
  { id: 'canyon-clear', name: 'Gorge Runner', desc: 'Finish a mission in Ember Canyon' },
  { id: 'campaign-6', name: 'Half the Sky', desc: 'Finish 6 campaign missions' },
  { id: 'campaign-12', name: 'Keeper of Lanterns', desc: 'Finish all 12 campaign missions' },
  { id: 'three-stars', name: 'Perfect Sortie', desc: 'Earn 3 stars on any mission' },
  { id: 'stars-24', name: 'Constellation', desc: 'Collect 24 campaign stars' },
  { id: 'speed-200', name: 'Two Hundred', desc: 'Reach 200 knots in a current' },
  { id: 'high-6000', name: 'Thin Air', desc: 'Climb above 6,000 feet' },
  { id: 'low-pass', name: 'Wave Topper', desc: 'Fly under 30 feet over water at speed' },
  { id: 'fuel-saver', name: 'Sipping Fuel', desc: 'Finish a mission with over half a tank' },
  { id: 'ring-rush-20', name: 'Rush Hour', desc: 'Score 20 rings in one Ring Rush' },
];

export const MODES = [
  { id: 'campaign', name: 'Campaign', desc: '12 missions across 5 airspaces — rings, rescues, deliveries, storm gates and landings.' },
  { id: 'rush', name: 'Ring Rush', desc: '90 seconds, endless rings, currents everywhere. How many can you thread?' },
  { id: 'rescue', name: 'Rescue Ops', desc: 'Endless callouts: pick up the stranded, deliver them to the lit strip, repeat.' },
  { id: 'free', name: 'Free Flight', desc: 'No timer, no score. Pick an airspace and go sightseeing on the wind.' },
];
