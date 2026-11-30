import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

window.__boyRunReady = true; // tells index.html that the script started

/* =====================================================================
   SETTINGS — change these to tune the game
   ===================================================================== */
const CONFIG = {
  modelPath: 'boy.glb',
  modelFacing: Math.PI,   // if the boy runs backwards, set this to 0 (or press F in game)
  boyHeight: 1.8,         // height of the boy in the game world
  laneWidth: 2.2,
  startSpeed: 14,
  maxSpeed: 34,
  acceleration: 0.35,     // speed gained per second
  gravity: 38,
  jumpVelocity: 15,
  slideTime: 0.7,
};

const LANES = [-1, 0, 1];
const TILE_LEN = 24;
const TILE_COUNT = 7;
const SPAWN_Z = -110;

/* =====================================================================
   DOM
   ===================================================================== */
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const hud = $('hud');
const scoreEl = $('score');
const bestEl = $('best');
const coinsEl = $('coins');
const overlay = $('overlay');
const overlayTitle = $('overlay-title');
const overlayText = $('overlay-text');
const startBtn = $('start-btn');
const loadMsg = $('load-msg');

/* =====================================================================
   SCENE
   ===================================================================== */
const SKY = 0x9bd8ff;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 45, 125);

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
camera.position.set(0, 4.4, 7.5);

scene.add(new THREE.HemisphereLight(0xffffff, 0x6a8f5a, 1.5));
const sun = new THREE.DirectionalLight(0xfff2d6, 2.4);
sun.position.set(-6, 12, 8);
scene.add(sun);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = camera.aspect < 1 ? 78 : 60;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

/* =====================================================================
   WORLD: ground tiles + trees
   ===================================================================== */
const mat = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...extra });

const M = {
  track: mat(0xf2d6a2),
  grass: mat(0x7bc47f),
  line: mat(0xffffff),
  curbA: mat(0xe4572e),
  curbB: mat(0xffffff),
  trunk: mat(0x8a5a3a),
  leaf: mat(0x3fa45b),
  leaf2: mat(0x58b86b),
  crateA: mat(0xe4572e),
  crateB: mat(0xf08a4b),
  strap: mat(0x1f2a44),
  hurdleRed: mat(0xe4572e),
  hurdleWhite: mat(0xffffff),
  beam: mat(0x2e86de),
  beamStripe: mat(0xffc83d),
  post: mat(0x1f2a44),
  coin: mat(0xffc83d, { emissive: 0xb37a00, emissiveIntensity: 0.5, roughness: 0.35, metalness: 0.3 }),
};

const TRACK_W = LANES.length * CONFIG.laneWidth + 1.2;
const tiles = [];

const treeTrunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 1.6, 8);
const treeLeafGeo = new THREE.ConeGeometry(1.5, 3.4, 8);

function makeTree() {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(treeTrunkGeo, M.trunk);
  trunk.position.y = 0.8;
  const leaf = new THREE.Mesh(treeLeafGeo, Math.random() < 0.5 ? M.leaf : M.leaf2);
  leaf.position.y = 3.1;
  g.add(trunk, leaf);
  const s = 0.8 + Math.random() * 0.7;
  g.scale.setScalar(s);
  return g;
}

function makeTile() {
  const g = new THREE.Group();

  const track = new THREE.Mesh(new THREE.BoxGeometry(TRACK_W, 0.2, TILE_LEN), M.track);
  track.position.y = -0.1;
  g.add(track);

  for (const side of [-1, 1]) {
    const grass = new THREE.Mesh(new THREE.BoxGeometry(60, 0.2, TILE_LEN), M.grass);
    grass.position.set(side * (TRACK_W / 2 + 30), -0.25, 0);
    g.add(grass);

    // alternating curb blocks
    for (let i = 0; i < 6; i++) {
      const curb = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.25, TILE_LEN / 6),
        i % 2 ? M.curbA : M.curbB
      );
      curb.position.set(side * (TRACK_W / 2 + 0.25), -0.02, -TILE_LEN / 2 + (i + 0.5) * (TILE_LEN / 6));
      g.add(curb);
    }

    // trees
    for (let i = 0; i < 3; i++) {
      const t = makeTree();
      t.position.set(
        side * (TRACK_W / 2 + 3 + Math.random() * 14),
        0,
        (Math.random() - 0.5) * TILE_LEN
      );
      g.add(t);
    }
  }

  // dashed lane lines
  for (const x of [-CONFIG.laneWidth / 2, CONFIG.laneWidth / 2]) {
    for (let i = 0; i < 4; i++) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 2.6), M.line);
      dash.position.set(x, 0.01, -TILE_LEN / 2 + 3 + i * 6);
      g.add(dash);
    }
  }
  return g;
}

for (let i = 0; i < TILE_COUNT; i++) {
  const t = makeTile();
  t.position.z = 20 - i * TILE_LEN;
  scene.add(t);
  tiles.push(t);
}

/* =====================================================================
   PLAYER
   ===================================================================== */
const player = new THREE.Group();   // position (x = lane, y = jump height)
const visual = new THREE.Group();   // rotation / squash animation
player.add(visual);
scene.add(player);

// placeholder shown until boy.glb is loaded (or if it fails to load)
const placeholder = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.3, 1.0, 4, 10),
  mat(0x2e86de)
);
placeholder.position.y = 0.9;
visual.add(placeholder);

const blob = new THREE.Mesh(
  new THREE.CircleGeometry(0.5, 20),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25 })
);
blob.rotation.x = -Math.PI / 2;
blob.position.y = 0.02;
scene.add(blob);

let modelHolder = null;

const loader = new GLTFLoader();
loader.load(
  CONFIG.modelPath,
  (gltf) => {
    const m = gltf.scene;

    // auto-scale to CONFIG.boyHeight, put feet on the ground, centre on x/z
    const box = new THREE.Box3().setFromObject(m);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const s = CONFIG.boyHeight / size.y;
    m.scale.setScalar(s);
    m.position.set(-center.x * s, -box.min.y * s, -center.z * s);

    // keep textures looking natural under our lights
    m.traverse((o) => {
      if (o.isMesh) {
        o.frustumCulled = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((mm) => {
          if (mm.metalness !== undefined) mm.metalness = Math.min(mm.metalness, 0.1);
          if (mm.roughness !== undefined) mm.roughness = Math.max(mm.roughness, 0.6);
        });
      }
    });

    modelHolder = new THREE.Group();
    modelHolder.add(m);
    modelHolder.rotation.y = CONFIG.modelFacing;

    visual.remove(placeholder);
    visual.add(modelHolder);

    startBtn.disabled = false;
    startBtn.textContent = 'Start';
  },
  (xhr) => {
    if (xhr.lengthComputable) {
      startBtn.textContent = 'Loading ' + Math.round((xhr.loaded / xhr.total) * 100) + '%';
    }
  },
  (err) => {
    console.error('Could not load boy.glb', err);
    loadMsg.hidden = false;
    loadMsg.textContent =
      'Could not load boy.glb. Keep boy.glb in the same folder as index.html and open the game with the Live Server extension (not by double-clicking the file). You can still play with a placeholder character.';
    startBtn.disabled = false;
    startBtn.textContent = 'Start anyway';
  }
);

/* =====================================================================
   OBSTACLES & COINS
   ===================================================================== */
const obstacles = [];
const coins = [];
const LW = CONFIG.laneWidth;

function box(w, h, d, material, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}

function addObstacle(group, lane, z, hx, hy, hz, cy, type) {
  group.position.set(lane * LW, 0, z);
  scene.add(group);
  obstacles.push({ group, type, hx, hy, hz, cy });
}

// tall stacked crates: change lane
function spawnCrate(lane, z) {
  const g = new THREE.Group();
  g.add(box(1.7, 1.5, 1.7, M.crateA, 0, 0.75, 0));
  g.add(box(1.7, 1.5, 1.7, M.crateB, 0, 2.25, 0));
  g.add(box(1.76, 0.18, 1.76, M.strap, 0, 0.75, 0));
  g.add(box(1.76, 0.18, 1.76, M.strap, 0, 2.25, 0));
  addObstacle(g, lane, z, 0.85, 1.5, 0.85, 1.5, 'crate');
}

// low hurdle: jump
function spawnHurdle(lane, z) {
  const g = new THREE.Group();
  g.add(box(0.15, 0.8, 0.15, M.post, -0.85, 0.4, 0));
  g.add(box(0.15, 0.8, 0.15, M.post, 0.85, 0.4, 0));
  g.add(box(1.9, 0.22, 0.2, M.hurdleRed, 0, 0.65, 0));
  g.add(box(0.5, 0.22, 0.22, M.hurdleWhite, -0.5, 0.65, 0));
  g.add(box(0.5, 0.22, 0.22, M.hurdleWhite, 0.5, 0.65, 0));
  g.add(box(1.9, 0.18, 0.2, M.hurdleWhite, 0, 0.35, 0));
  addObstacle(g, lane, z, 0.95, 0.4, 0.25, 0.4, 'hurdle');
}

// high beam: slide
function spawnBeam(lane, z) {
  const g = new THREE.Group();
  g.add(box(0.15, 1.6, 0.15, M.post, -0.95, 0.8, 0));
  g.add(box(0.15, 1.6, 0.15, M.post, 0.95, 0.8, 0));
  g.add(box(2.0, 0.5, 0.3, M.beam, 0, 1.35, 0));
  for (let i = -1; i <= 1; i++) g.add(box(0.3, 0.52, 0.32, M.beamStripe, i * 0.6, 1.35, 0));
  addObstacle(g, lane, z, 1.0, 0.25, 0.2, 1.35, 'beam');
}

const coinGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.1, 20).rotateX(Math.PI / 2);
function spawnCoin(lane, y, z) {
  const c = new THREE.Mesh(coinGeo, M.coin);
  c.position.set(lane * LW, y, z);
  scene.add(c);
  coins.push(c);
}

function coinLine(lane, z, n = 5, y = 1.0) {
  for (let i = 0; i < n; i++) spawnCoin(lane, y, z - i * 2);
}

function shuffled(a) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function spawnRow(z) {
  const r = Math.random();
  if (r < 0.25) {
    // just coins
    coinLine(LANES[Math.floor(Math.random() * 3)], z);
  } else if (r < 0.55) {
    // crates in one or two lanes, coins in the free one
    const l = shuffled(LANES);
    const n = Math.random() < 0.5 ? 1 : 2;
    for (let i = 0; i < n; i++) spawnCrate(l[i], z);
    if (n === 2) coinLine(l[2], z + 2, 6);
  } else if (r < 0.8) {
    // hurdles across the track, coins in the air above the middle
    for (const l of LANES) spawnHurdle(l, z);
    spawnCoin(0, 2.0, z + 1.8);
    spawnCoin(0, 2.4, z);
    spawnCoin(0, 2.0, z - 1.8);
  } else {
    // beams across the track: slide
    for (const l of LANES) spawnBeam(l, z);
    coinLine(0, z + 3, 3, 0.5);
  }
}

function removeAt(list, i) {
  const o = list[i];
  scene.remove(o.group || o);
  list.splice(i, 1);
}

/* =====================================================================
   GAME STATE
   ===================================================================== */
let state = 'ready'; // 'ready' | 'playing' | 'over'
let speed = 7;
let time = 0;
let distance = 0;
let coinCount = 0;
let sinceSpawn = 0;
let nextGap = 30;
let best = 0;
try { best = Number(localStorage.getItem('boyrun-best')) || 0; } catch (e) {}

let lane = 0;
let vy = 0;
let onGround = true;
let slideLeft = 0;
let phase = 0;
let fallT = 0;
let jumpBuffer = 0;

function score() { return Math.floor(distance) + coinCount * 10; }

function updateHud() {
  scoreEl.textContent = score();
  bestEl.textContent = 'Best ' + best;
  coinsEl.textContent = coinCount;
}

function resetGame() {
  while (obstacles.length) removeAt(obstacles, 0);
  while (coins.length) removeAt(coins, 0);
  time = 0; distance = 0; coinCount = 0;
  sinceSpawn = 0; nextGap = 30;
  lane = 0; vy = 0; onGround = true; slideLeft = 0; fallT = 0;
  player.position.set(0, 0, 0);
  speed = CONFIG.startSpeed;
  updateHud();
}

function startGame() {
  if (state === 'playing') return;
  resetGame();
  state = 'playing';
  overlay.hidden = true;
  hud.hidden = false;
}

function gameOver() {
  state = 'over';
  const s = score();
  if (s > best) {
    best = s;
    try { localStorage.setItem('boyrun-best', String(best)); } catch (e) {}
  }
  updateHud();
  setTimeout(() => {
    overlayTitle.textContent = 'Ouch!';
    overlayText.textContent = `You scored ${s}. Best is ${best}.`;
    startBtn.textContent = 'Run again';
    overlay.hidden = false;
  }, 650);
}

/* =====================================================================
   INPUT
   ===================================================================== */
function moveLane(dir) {
  if (state !== 'playing') return;
  lane = Math.max(-1, Math.min(1, lane + dir));
}
function jump() {
  if (state !== 'playing') return;
  if (onGround) {
    vy = CONFIG.jumpVelocity;
    onGround = false;
    slideLeft = 0;
  } else {
    jumpBuffer = 0.12;
  }
}
function slide() {
  if (state !== 'playing') return;
  if (!onGround) vy = -22; // dive down fast
  slideLeft = CONFIG.slideTime;
}

window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;

  if (state !== 'playing') {
    if ((k === 'Enter' || k === ' ') && !startBtn.disabled && !overlay.hidden) startGame();
  } else {
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') moveLane(-1);
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') moveLane(1);
    else if (k === 'ArrowUp' || k === 'w' || k === 'W' || k === ' ') jump();
    else if (k === 'ArrowDown' || k === 's' || k === 'S') slide();
  }

  // flip the character if he runs backwards
  if ((k === 'f' || k === 'F') && modelHolder) {
    modelHolder.rotation.y += Math.PI;
  }
});

startBtn.addEventListener('click', startGame);

let touchStart = null;
window.addEventListener('touchstart', (e) => {
  const t = e.changedTouches[0];
  touchStart = { x: t.clientX, y: t.clientY };
}, { passive: true });
window.addEventListener('touchend', (e) => {
  if (!touchStart) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStart.x;
  const dy = t.clientY - touchStart.y;
  touchStart = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 30) return;
  if (Math.abs(dx) > Math.abs(dy)) moveLane(dx > 0 ? 1 : -1);
  else if (dy < 0) jump();
  else slide();
}, { passive: true });

/* =====================================================================
   UPDATE LOOP
   ===================================================================== */
const clock = new THREE.Clock();

function hitTest() {
  const px = player.position.x;
  const bottom = player.position.y;
  const top = player.position.y + (slideLeft > 0 ? 0.55 : 1.6);
  for (const o of obstacles) {
    const p = o.group.position;
    if (Math.abs(p.z) > o.hz * 0.9 + 0.3) continue;
    if (Math.abs(p.x - px) > o.hx * 0.9 + 0.3) continue;
    if (bottom < o.cy + o.hy && top > o.cy - o.hy) return true;
  }
  return false;
}

function update(dt) {
  // ---- speed
  if (state === 'playing') {
    time += dt;
    speed = Math.min(CONFIG.maxSpeed, CONFIG.startSpeed + time * CONFIG.acceleration);
  } else if (state === 'ready') {
    speed = 7;
  } else {
    speed = Math.max(0, speed - 70 * dt);
  }
  const dz = speed * dt;

  // ---- scroll world
  for (const t of tiles) {
    t.position.z += dz;
    if (t.position.z > TILE_LEN * 1.3) t.position.z -= TILE_COUNT * TILE_LEN;
  }
  for (let i = obstacles.length - 1; i >= 0; i--) {
    obstacles[i].group.position.z += dz;
    if (obstacles[i].group.position.z > 12) removeAt(obstacles, i);
  }
  for (let i = coins.length - 1; i >= 0; i--) {
    coins[i].position.z += dz;
    coins[i].rotation.y += dt * 4;
    if (coins[i].position.z > 12) removeAt(coins, i);
  }

  // ---- spawn
  if (state === 'playing') {
    sinceSpawn += dz;
    distance += dz * 0.5;
    if (sinceSpawn >= nextGap) {
      sinceSpawn = 0;
      nextGap = 18 + Math.random() * 10 + speed * 0.5;
      spawnRow(SPAWN_Z);
    }
  }

  // ---- player physics
  if (state !== 'over') {
    player.position.x += (lane * LW - player.position.x) * Math.min(1, dt * 14);
  }
  if (!onGround) {
    player.position.y += vy * dt;
    vy -= CONFIG.gravity * dt;
    if (player.position.y <= 0) {
      player.position.y = 0;
      vy = 0;
      onGround = true;
      if (jumpBuffer > 0) { jumpBuffer = 0; jump(); }
    }
  }
  if (jumpBuffer > 0) jumpBuffer -= dt;
  if (slideLeft > 0) slideLeft -= dt;

  // ---- coins
  if (state === 'playing') {
    for (let i = coins.length - 1; i >= 0; i--) {
      const c = coins[i];
      if (
        Math.abs(c.position.x - player.position.x) < 0.9 &&
        Math.abs(c.position.z) < 0.8 &&
        Math.abs(c.position.y - (player.position.y + (slideLeft > 0 ? 0.4 : 0.9))) < 1.1
      ) {
        removeAt(coins, i);
        coinCount++;
        updateHud();
      }
    }
    if (hitTest()) gameOver();
  }

  // ---- character animation (the model has no skeleton, so we animate the whole body)
  phase += dt * (3 + speed * 0.45);
  const dx = lane * LW - player.position.x;
  let rotX, rotY = 0, rotZ, posY = 0, scaleY = 1;

  if (state === 'over') {
    fallT = Math.min(1, fallT + dt * 3);
    rotX = 1.45 * fallT;
    rotZ = 0;
    posY = 0.1 * fallT;
  } else if (slideLeft > 0) {
    rotX = 1.3;               // lean back, feet first
    rotZ = -dx * 0.1;
    posY = 0.14;
  } else if (!onGround) {
    rotX = -0.25 + Math.max(-0.4, Math.min(0.4, -vy * 0.02)) * 0.5;
    rotZ = -dx * 0.12;
    scaleY = 1 + Math.min(0.06, Math.abs(vy) * 0.004);
  } else {
    const s = Math.sin(phase);
    posY = Math.abs(s) * 0.14;                 // bounce with each step
    rotX = -0.14;                               // lean forward
    rotY = s * 0.1;                             // shoulders twist
    rotZ = s * 0.07 - dx * 0.12;                // sway + lean into lane changes
    scaleY = 1 + Math.cos(phase * 2) * 0.025;   // squash and stretch
  }

  visual.rotation.set(rotX, rotY, rotZ);
  visual.position.y = posY;
  visual.scale.set(1 / Math.sqrt(scaleY), scaleY, 1 / Math.sqrt(scaleY));

  blob.position.x = player.position.x;
  const bs = 1 / (1 + player.position.y * 0.6);
  blob.scale.set(bs, bs, bs);
  blob.material.opacity = 0.28 * bs;

  // ---- camera
  camera.position.x += (player.position.x * 0.5 - camera.position.x) * Math.min(1, dt * 5);
  camera.lookAt(player.position.x * 0.35, 1.3, -8);
}

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

updateHud();
frame();
