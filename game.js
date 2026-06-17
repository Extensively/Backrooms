// ============================================================
// Backrooms – Kanye Hunt (Upgraded Game Engine)
// Full game.js — Option B UI — Drop‑in Ready
// ============================================================

import * as THREE from "three";
import { PointerLockControls } from "https://unpkg.com/three@0.164.0/examples/jsm/controls/PointerLockControls.js";

// ------------------------------------------------------------
// GLOBALS
// ------------------------------------------------------------
let camera, scene, renderer, controls, listener;
let walls = [];
let secrets = [];
let enemies = [];
let exitPortal;
let kanyeAudio;
let ceilingLights = [];
let debugOn = false;
let debugPanel = null;

let moveForward = false, moveBackward = false, moveLeft = false, moveRight = false;
let velocity = new THREE.Vector3();
let prevTime = performance.now();

let level = 1;
let totalSecretsFound = 0;
let difficulty = "normal";
let mazeSize = 20;
let cellSize = 8;

let running = false;
let initialized = false;

// Movement / physics
let isSprinting = false;
let isCrouching = false;
let canJump = true;
let verticalVelocity = 0;
const gravity = 30;

// Stamina
let stamina = 100;
const maxStamina = 100;
const staminaDrain = 35;
const staminaRegen = 20;

// Flashlight
let flashlight;
let flashlightOn = false;
let battery = 100;
const batteryDrain = 5;
const batteryRegen = 3;

// Pathfinding
let mazeGrid = null;

// UI elements
const overlay = document.getElementById("overlay");
const playButton = document.getElementById("playButton");
const difficultySelect = document.getElementById("difficultySelect");
const levelText = document.getElementById("levelText");
const secretsText = document.getElementById("secretsText");
const difficultyText = document.getElementById("difficultyText");
const flashlightText = document.getElementById("flashlightText");
const batteryText = document.getElementById("batteryText");
const enemyText = document.getElementById("enemyText");
const staminaBar = document.getElementById("staminaBar");
const minimapCanvas = document.getElementById("minimap");
const minimapCtx = minimapCanvas.getContext("2d");

// Asset loader and audio volume
const textureLoader = new THREE.TextureLoader();
let masterVolume = 0.9; // default master volume (0.0 - 1.0)
// Wall height variants (used by addWall)
const baseWallHeight = 3;
const tallWallHeight = baseWallHeight * 2.0;
const shortWallHeight = baseWallHeight * 0.7;

// ------------------------------------------------------------
// UI EVENTS
// ------------------------------------------------------------
difficultySelect.addEventListener("change", () => {
    difficulty = difficultySelect.value;
    difficultyText.textContent = difficulty;
});

playButton.addEventListener("click", () => {
    if (!initialized) {
        init();
        initialized = true;
    }
    overlay.style.display = "none";
    running = true;
    controls.lock();
});

// ------------------------------------------------------------
// INITIALIZATION
// ------------------------------------------------------------
function init() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);

    // Lighting
    // Make the environment dim so flashlight matters
    // Keep very low ambient/hemisphere so flashlight and rare ceiling lights stand out
    scene.add(new THREE.HemisphereLight(0xffffbb, 0x080820, 0.06));
    scene.add(new THREE.AmbientLight(0xffffff, 0.03));

    const dir = new THREE.DirectionalLight(0xffffff, 0.05);
    dir.position.set(5, 10, 7.5);
    scene.add(dir);

    // Camera
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 2000);
    camera.position.set(0, 2, 0);

    // Add camera to scene so children (flashlight, audio listener) are part of scene graph
    scene.add(camera);

    listener = new THREE.AudioListener();
    camera.add(listener);

    // Renderer
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    document.body.appendChild(renderer.domElement);

    // Create a simple volume slider in the overlay if present
    if (overlay) {
        const volLabel = document.createElement('label');
        volLabel.textContent = 'Volume: ';
        volLabel.style.color = '#fff';
        volLabel.style.marginLeft = '8px';

        const volSlider = document.createElement('input');
        volSlider.type = 'range';
        volSlider.min = 0;
        volSlider.max = 100;
        volSlider.value = Math.round(masterVolume * 100);
        volSlider.style.verticalAlign = 'middle';
        volSlider.addEventListener('input', (e) => {
            masterVolume = e.target.value / 100;
            // update active audios
            if (kanyeAudio) kanyeAudio.setVolume(masterVolume);
        });

        volLabel.appendChild(volSlider);
        overlay.appendChild(volLabel);
    }

    // Debug panel (hidden by default). Toggle with Backquote (`) key.
    debugPanel = document.createElement('div');
    debugPanel.id = 'debugPanel';
    debugPanel.style.position = 'fixed';
    debugPanel.style.right = '12px';
    debugPanel.style.bottom = '12px';
    debugPanel.style.padding = '8px';
    debugPanel.style.background = 'rgba(0,0,0,0.6)';
    debugPanel.style.color = '#0f0';
    debugPanel.style.fontFamily = 'monospace';
    debugPanel.style.fontSize = '12px';
    debugPanel.style.zIndex = '9999';
    debugPanel.style.display = 'none';
    document.body.appendChild(debugPanel);

    // Controls
    controls = new PointerLockControls(camera, document.body);

    // Allow clicking anywhere to (re)lock the pointer when controls exist
    document.addEventListener('click', () => {
        try {
            if (controls && !controls.isLocked) controls.lock();
        } catch (e) {
            // ignore
        }
    });

    // Flashlight
    // flashlight defaults to off; when ON it's much brighter and reaches much farther
    // color, intensity=0 (off), distance, angle, penumbra, decay
    flashlight = new THREE.SpotLight(0xffffcc, 0, 120, Math.PI / 6, 0.25, 2.0);
    flashlight.position.set(0, 2, 0);
    flashlight.target.position.set(0, 2, -1);
    camera.add(flashlight);
    camera.add(flashlight.target);

    // Events
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("resize", onWindowResize);

    generateLevel();
    animate();
}

// Window resize handler
function onWindowResize() {
    if (!camera || !renderer) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);

    // Resize minimap canvas if present
    if (minimapCanvas) {
        const dpr = window.devicePixelRatio || 1;
        const size = 180; // keep fixed CSS size
        minimapCanvas.width = Math.floor(size * dpr);
        minimapCanvas.height = Math.floor(size * dpr);
        minimapCanvas.style.width = `${size}px`;
        minimapCanvas.style.height = `${size}px`;
        minimapCtx && minimapCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
}

// ------------------------------------------------------------
// INPUT HANDLING
// ------------------------------------------------------------
function onKeyDown(e) {
    if (e.code === "KeyW") moveForward = true;
    if (e.code === "KeyS") moveBackward = true;
    if (e.code === "KeyA") moveLeft = true;
    if (e.code === "KeyD") moveRight = true;

    if (e.code === "ShiftLeft") isSprinting = true;

    if (e.code === "ControlLeft") {
        isCrouching = true;
        camera.position.y = 1.2;
    }

    if (e.code === "Space" && canJump) {
        verticalVelocity = 12;
        canJump = false;
    }

    if (e.code === "KeyF") toggleFlashlight();

    // Toggle debug panel with backquote (`) or F3
    if (e.code === 'Backquote' || e.code === 'F3') {
        debugOn = !debugOn;
        if (debugPanel) debugPanel.style.display = debugOn ? 'block' : 'none';
    }
}

function onKeyUp(e) {
    if (e.code === "KeyW") moveForward = false;
    if (e.code === "KeyS") moveBackward = false;
    if (e.code === "KeyA") moveLeft = false;
    if (e.code === "KeyD") moveRight = false;

    if (e.code === "ShiftLeft") isSprinting = false;

    if (e.code === "ControlLeft") {
        isCrouching = false;
        camera.position.y = 2;
    }
}

function toggleFlashlight() {
    if (battery <= 0 && !flashlightOn) return;
    flashlightOn = !flashlightOn;
    flashlight.intensity = flashlightOn ? 16.0 : 0;
    flashlightText.textContent = flashlightOn ? "ON" : "OFF";
}

// ------------------------------------------------------------
// LEVEL GENERATION
// ------------------------------------------------------------
function generateLevel() {
    clearLevel();

    if (difficulty === "easy") mazeSize = 14;
    if (difficulty === "normal") mazeSize = 20;
    if (difficulty === "hard") mazeSize = 28;

    levelText.textContent = level;
    secretsText.textContent = totalSecretsFound;

    // Floor
    const floorTex = loadTexture("backrooms_floor.jpg");
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(mazeSize, mazeSize);

    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(mazeSize * cellSize, mazeSize * cellSize),
        new THREE.MeshStandardMaterial({ map: floorTex })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    // Walls
    const wallTex = loadTexture("backrooms_wall.jpg");
    const wallMat = new THREE.MeshStandardMaterial({ map: wallTex });

    // We'll randomize wall heights: ~90% tall (2x normal), ~10% short (jumpable)
    const baseWallHeight = 3;
    const tallWallHeight = baseWallHeight * 2.0; // tall walls you cannot clear
    const shortWallHeight = baseWallHeight * 0.7; // short walls you can jump over

    const maze = generateMazeGrid(mazeSize, mazeSize);
    mazeGrid = maze;

    for (let x = 0; x < mazeSize; x++) {
        for (let y = 0; y < mazeSize; y++) {
            const cell = maze[x][y];
            const wx = (x - mazeSize / 2) * cellSize + cellSize / 2;
            const wz = (y - mazeSize / 2) * cellSize + cellSize / 2;

            // To avoid duplicate walls on shared edges, only draw the north and west walls for each cell.
            // We'll add the southern and eastern boundary walls separately after the loop.
            if (cell.north) addWall('h', wallMat, wx, wz - cellSize / 2);
            if (cell.west) addWall('v', wallMat, wx - cellSize / 2, wz);

            // Ceiling lights: very rare and dim so flashlight has a clear advantage
            // ~3% chance to place a ceiling light above the cell
            if (Math.random() < 0.03) {
                // Make ceiling lights actually light the area: stronger intensity and longer range
                const light = new THREE.PointLight(0xfff6d6, 1.2, cellSize * 2.5, 1);
                light.position.set(wx, 2.6, wz);
                scene.add(light);
                // small visible fixture with emissive material so it appears to glow
                const bulb = new THREE.Mesh(
                    new THREE.SphereGeometry(0.11, 12, 12),
                    new THREE.MeshStandardMaterial({ color: 0xfff6d6, emissive: 0xfff6d6, emissiveIntensity: 1.0 })
                );
                bulb.position.copy(light.position);
                scene.add(bulb);
                ceilingLights.push({ light, bulb });
            }
        }
    }

    // Add southern and eastern boundary walls to close the maze edges
    for (let x = 0; x < mazeSize; x++) {
        const wx = (x - mazeSize / 2) * cellSize + cellSize / 2;
        // southern boundary (y = mazeSize - 1 south edge)
        addWall('h', wallMat, wx, (mazeSize / 2) * cellSize - cellSize / 2);
    }
    for (let y = 0; y < mazeSize; y++) {
        const wz = (y - mazeSize / 2) * cellSize + cellSize / 2;
        // eastern boundary (x = mazeSize - 1 east edge)
        addWall('v', wallMat, (mazeSize / 2) * cellSize - cellSize / 2, wz);
    }

    // Player start: pick a safe carved cell (visited) so we don't spawn inside a wall
    let spawnCell = null;
    for (let sx = 0; sx < mazeSize && !spawnCell; sx++) {
        for (let sy = 0; sy < mazeSize; sy++) {
            if (maze[sx][sy] && maze[sx][sy].visited) {
                spawnCell = { x: sx, y: sy };
                break;
            }
        }
    }

    if (!spawnCell) {
        // fallback to center
        spawnCell = { x: Math.floor(mazeSize / 2), y: Math.floor(mazeSize / 2) };
    }

    const spawnX = (spawnCell.x - mazeSize / 2) * cellSize + cellSize / 2;
    const spawnZ = (spawnCell.y - mazeSize / 2) * cellSize + cellSize / 2;
    camera.position.set(spawnX, isCrouching ? 1.2 : 2, spawnZ);

    // Exit portal: place at a reachable visited cell far from the player's spawn so it's not trapped under walls
    // Find all visited cells and pick the one farthest from spawnCell
    let exitCell = null;
    const candidates = [];
    for (let x = 0; x < mazeSize; x++) {
        for (let y = 0; y < mazeSize; y++) {
            if (maze[x][y] && maze[x][y].visited) {
                const d = Math.abs(x - spawnCell.x) + Math.abs(y - spawnCell.y);
                candidates.push({ x, y, d });
            }
        }
    }
    if (candidates.length) {
        candidates.sort((a, b) => b.d - a.d);
        exitCell = candidates[0];
    } else {
        exitCell = { x: Math.floor(mazeSize / 2), y: Math.floor(mazeSize / 2) };
    }

    const exitX = (exitCell.x - mazeSize / 2) * cellSize + cellSize / 2;
    const exitZ = (exitCell.y - mazeSize / 2) * cellSize + cellSize / 2;
    exitPortal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.8, 0.8, 1.6, 16),
        new THREE.MeshStandardMaterial({ color: 0x00ffcc, emissive: 0x00ffcc })
    );
    exitPortal.position.set(exitX, 0.8, exitZ);
    scene.add(exitPortal);

    spawnSecrets();
    spawnEnemies();
}

// ------------------------------------------------------------
// WALLS / SECRETS / ENEMIES
// ------------------------------------------------------------
function addWall(orient, mat, x, z) {
    // decide wall height randomly: mostly tall, some short
    const r = Math.random();
    const height = r < 0.9 ? tallWallHeight : shortWallHeight;

    let geo;
    if (orient === 'h') {
        geo = new THREE.BoxGeometry(cellSize, height, 0.5);
    } else {
        geo = new THREE.BoxGeometry(0.5, height, cellSize);
    }

    const w = new THREE.Mesh(geo, mat);
    w.position.set(x, height / 2, z);
    scene.add(w);
    walls.push(w);
}

function spawnSecrets() {
    const geo = new THREE.SphereGeometry(0.5, 16, 16);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffd000, emissive: 0xffd000 });

    const count = Math.floor(mazeSize / 3);

    for (let i = 0; i < count; i++) {
        const x = Math.random() * mazeSize - mazeSize / 2;
        const z = Math.random() * mazeSize - mazeSize / 2;

        const orb = new THREE.Mesh(geo, mat);
        orb.position.set(x * cellSize, 1.2, z * cellSize);
        scene.add(orb);
        secrets.push(orb);
    }
}

function spawnEnemies() {
    enemies = [];

    // Kanye
    const loader = new THREE.TextureLoader();
    loader.load(
        "kanye.png",
        tex => {
            const mat = new THREE.SpriteMaterial({ map: tex });
            const kanye = new THREE.Sprite(mat);
            kanye.scale.set(3, 3, 1);
            // place Kanye near the player (random offset) but avoid spawning inside walls
            const minDist = Math.max(4, cellSize * 0.6);
            const maxDist = Math.max(10, cellSize * 1.4);
            let placed = false;
            for (let attempt = 0; attempt < 12 && !placed; attempt++) {
                const ang = Math.random() * Math.PI * 2;
                const dist = minDist + Math.random() * (maxDist - minDist);
                const kx = camera.position.x + Math.cos(ang) * dist;
                const kz = camera.position.z + Math.sin(ang) * dist;
                const kp = new THREE.Vector3(kx, 2, kz);
                if (!collidesWithWalls(kp, 0.8)) {
                    kanye.position.copy(kp);
                    placed = true;
                }
            }
            if (!placed) {
                // fallback a few units in front of player
                kanye.position.set(camera.position.x + minDist, 2, camera.position.z);
            }
            scene.add(kanye);

            enemies.push({
                object: kanye,
                baseSpeed: 0.06,
                chaseSpeed: 0.11,
                aggroRange: 60,
                type: "kanye",
                pathCooldown: 0,
                path: null
            });

            setupAudio(kanye);
        }
    );

    // Extra enemies
    const enemyCount = difficulty === "easy" ? 1 : difficulty === "normal" ? 3 : 5;
    // Load the purple sprite once
    textureLoader.load("purple_guy.png", spriteTex => {
        for (let i = 0; i < enemyCount; i++) {
            const mat = new THREE.SpriteMaterial({ map: spriteTex.clone() });

            // Apply a random color tint
            const tint = new THREE.Color().setHSL(Math.random(), 0.6, 0.5);
            mat.color = tint;

            const spr = new THREE.Sprite(mat);
            spr.scale.set(2.2, 2.2, 1);

            const x = (Math.random() * mazeSize - mazeSize / 2) * cellSize;
            const z = (Math.random() * mazeSize - mazeSize / 2) * cellSize;
            spr.position.set(x, 1.5, z);
            scene.add(spr);

            enemies.push({
                object: spr,
                baseSpeed: 0.045 + Math.random() * 0.02,
                chaseSpeed: 0.08 + Math.random() * 0.03,
                aggroRange: 45,
                type: "stalker",
                pathCooldown: 0,
                path: null
            });
        }
    });
}

function setupAudio(kanyeObj) {
    kanyeAudio = new THREE.PositionalAudio(listener);
    const loader = new THREE.AudioLoader();

    loader.load(
        "all_of_the_lights.mp3",
        buffer => {
            kanyeAudio.setBuffer(buffer);
            kanyeAudio.setLoop(true);
            kanyeAudio.setRefDistance(10);
            kanyeAudio.setVolume(masterVolume);
            kanyeObj.add(kanyeAudio);
            kanyeAudio.play();
        }
    );
}

// ------------------------------------------------------------
// TEXTURE LOADER
// ------------------------------------------------------------
function loadTexture(path) {
    const loader = new THREE.TextureLoader();
    return loader.load(
        path,
        tex => {
            tex.encoding = THREE.sRGBEncoding;
            debugAsset(path);
        }
    );
}

// ------------------------------------------------------------
// CLEAR LEVEL
// ------------------------------------------------------------
function clearLevel() {
    walls.forEach(w => scene.remove(w));
    walls = [];

    secrets.forEach(s => scene.remove(s));
    secrets = [];

    enemies.forEach(e => scene.remove(e.object));
    enemies = [];

    // remove ceiling lights and bulbs
    ceilingLights.forEach(c => {
        if (c.light) scene.remove(c.light);
        if (c.bulb) scene.remove(c.bulb);
    });
    ceilingLights = [];

    if (exitPortal) scene.remove(exitPortal);

    if (kanyeAudio && kanyeAudio.isPlaying) kanyeAudio.stop();
}

// ------------------------------------------------------------
// MAZE GENERATION
// ------------------------------------------------------------
function generateMazeGrid(w, h) {
    const grid = [];
    for (let x = 0; x < w; x++) {
        grid[x] = [];
        for (let y = 0; y < h; y++) {
            grid[x][y] = {
                north: true,
                south: true,
                east: true,
                west: true,
                visited: false
            };
        }
    }

    const stack = [];
    let cx = Math.floor(w / 2);
    let cy = Math.floor(h / 2);

    grid[cx][cy].visited = true;
    stack.push({ x: cx, y: cy });

    const dirs = [
        { dx: 0, dy: -1, wall: "north", opp: "south" },
        { dx: 0, dy: 1, wall: "south", opp: "north" },
        { dx: -1, dy: 0, wall: "west", opp: "east" },
        { dx: 1, dy: 0, wall: "east", opp: "west" }
    ];

    while (stack.length) {
        const cur = stack[stack.length - 1];
        const { x, y } = cur;

        const shuffled = dirs.slice().sort(() => Math.random() - 0.5);
        let carved = false;

        for (const d of shuffled) {
            const nx = x + d.dx;
            const ny = y + d.dy;

            if (nx >= 0 && nx < w && ny >= 0 && ny < h && !grid[nx][ny].visited) {
                grid[x][y][d.wall] = false;
                grid[nx][ny][d.opp] = false;
                grid[nx][ny].visited = true;
                stack.push({ x: nx, y: ny });
                carved = true;
                break;
            }
        }

        if (!carved) stack.pop();
    }

    return grid;
}

// ------------------------------------------------------------
// COLLISION
// ------------------------------------------------------------
function collidesWithWalls(pos, radius = 0.6) {
    for (const w of walls) {
        const box = new THREE.Box3().setFromObject(w);
        box.expandByScalar(radius);
        if (box.containsPoint(pos)) return true;
    }
    return false;
}

// ------------------------------------------------------------
// PATHFINDING (A*)
// ------------------------------------------------------------
function findPath(start, end) {
    if (!mazeGrid) return null;

    const open = [];
    const closed = new Set();

    function key(x, y) { return `${x},${y}`; }

    open.push({
        x: start.x, y: start.y,
        g: 0,
        h: Math.abs(end.x - start.x) + Math.abs(end.y - start.y),
        parent: null
    });

    while (open.length > 0) {
        open.sort((a, b) => (a.g + a.h) - (b.g + b.h));
        const cur = open.shift();
        const k = key(cur.x, cur.y);

        if (cur.x === end.x && cur.y === end.y) {
            const path = [];
            let c = cur;
            while (c) { path.push(c); c = c.parent; }
            return path.reverse();
        }

        closed.add(k);

        const dirs = [
            { dx: 0, dy: -1, wall: "north" },
            { dx: 0, dy: 1, wall: "south" },
            { dx: -1, dy: 0, wall: "west" },
            { dx: 1, dy: 0, wall: "east" }
        ];

        for (const d of dirs) {
            if (mazeGrid[cur.x][cur.y][d.wall]) continue;

            const nx = cur.x + d.dx;
            const ny = cur.y + d.dy;

            if (nx < 0 || ny < 0 || nx >= mazeSize || ny >= mazeSize) continue;

            const nk = key(nx, ny);
            if (closed.has(nk)) continue;

            open.push({
                x: nx, y: ny,
                g: cur.g + 1,
                h: Math.abs(end.x - nx) + Math.abs(end.y - ny),
                parent: cur
            });
        }
    }

    return null;
}

// ------------------------------------------------------------
// MAIN LOOP
// ------------------------------------------------------------
function animate() {
    requestAnimationFrame(animate);

    const time = performance.now();
    const delta = (time - prevTime) / 1000;

    if (controls.isLocked && running) {
        // Dampen velocity
        velocity.x -= velocity.x * 10 * delta;
        velocity.z -= velocity.z * 10 * delta;

    // Speed (increased for more arcade-y movement)
    let speed = 80; // base walk speed (was 25)
    if (isCrouching) speed = 36; // crouch speed (was 12)

        // Sprinting
        const canUseStamina = stamina > 0.1;
        if (isSprinting && !isCrouching && canUseStamina) {
            speed = 128; // sprint speed (was 40)
            stamina -= staminaDrain * delta;
            if (stamina < 0) stamina = 0;
        } else {
            stamina += staminaRegen * delta;
            if (stamina > maxStamina) stamina = maxStamina;
        }

                // Movement input (use same convention as PointerLockControls examples)
                if (moveForward) velocity.z -= speed * delta;
                if (moveBackward) velocity.z += speed * delta;
                if (moveLeft) velocity.x -= speed * delta;
                if (moveRight) velocity.x += speed * delta;

        const oldPos = camera.position.clone();

    // Apply horizontal movement: ensure A strafes left and D strafes right
    controls.moveRight(velocity.x * delta);
    controls.moveForward(-velocity.z * delta);

        // Vertical movement (jump / gravity)
        verticalVelocity -= gravity * delta;
        camera.position.y += verticalVelocity * delta;

        const targetHeight = isCrouching ? 1.2 : 2;
        if (camera.position.y <= targetHeight) {
            camera.position.y = targetHeight;
            verticalVelocity = 0;
            canJump = true;
        }

        // Wall collision — try to nudge out instead of hard revert
        const newPos = camera.position.clone();
        if (collidesWithWalls(newPos, 0.6)) {
            // try stepping back along the velocity vector in small increments
            const tryDir = new THREE.Vector3(-velocity.x, 0, -velocity.z);
            if (tryDir.length() < 1e-4) tryDir.set(0, 0, -1); // fallback
            tryDir.normalize();

            let freed = false;
            const step = 0.15;
            for (let i = 1; i <= 8; i++) {
                const attempt = oldPos.clone().addScaledVector(tryDir, step * i);
                if (!collidesWithWalls(attempt, 0.6)) {
                    camera.position.copy(attempt);
                    freed = true;
                    break;
                }
            }
            if (!freed) {
                // last resort, revert to old position
                camera.position.copy(oldPos);
            }
        }

        // Secret collection
        for (let i = secrets.length - 1; i >= 0; i--) {
            if (secrets[i].position.distanceTo(camera.position) < 1.5) {
                scene.remove(secrets[i]);
                secrets.splice(i, 1);
                totalSecretsFound++;
                secretsText.textContent = totalSecretsFound;
            }
        }

        // Exit reached
        if (exitPortal && exitPortal.position.distanceTo(camera.position) < 2) {
            level++;
            generateLevel();
        }

        // Flashlight battery
        if (flashlightOn) {
            battery -= batteryDrain * delta;
            if (battery <= 0) {
                battery = 0;
                flashlightOn = false;
                flashlight.intensity = 0;
                flashlightText.textContent = "OFF";
            }
        } else {
            battery += batteryRegen * delta;
            if (battery > 100) battery = 100;
        }
        batteryText.textContent = `${battery.toFixed(0)}%`;

        // Update stamina bar
        staminaBar.style.width = `${(stamina / maxStamina) * 100}%`;

        // Enemy AI
        updateEnemies(delta);

        // Minimap
        drawMinimap();
        // Update debug panel if visible
        if (debugOn && debugPanel) {
            const fps = Math.round(1000 / (time - prevTime));
            const px = camera.position.x.toFixed(2);
            const py = camera.position.y.toFixed(2);
            const pz = camera.position.z.toFixed(2);
            const cellX = Math.floor((camera.position.x / cellSize) + mazeSize / 2);
            const cellY = Math.floor((camera.position.z / cellSize) + mazeSize / 2);
            debugPanel.innerHTML = `FPS: ${fps}<br>Pos: ${px}, ${py}, ${pz}<br>Cell: ${cellX}, ${cellY}<br>Enemies: ${enemies.length}`;
        }
    }

    prevTime = time;
    renderer.render(scene, camera);
}
function updateEnemies(delta) {
    if (!mazeGrid) return;

    let nearbyCount = 0;

    const playerCell = {
        x: Math.floor((camera.position.x / cellSize) + mazeSize / 2),
        y: Math.floor((camera.position.z / cellSize) + mazeSize / 2)
    };

    for (const enemy of enemies) {
        const obj = enemy.object;
        const enemyCell = {
            x: Math.floor((obj.position.x / cellSize) + mazeSize / 2),
            y: Math.floor((obj.position.z / cellSize) + mazeSize / 2)
        };

        const dist = obj.position.distanceTo(camera.position);
        if (dist < 20) nearbyCount++;

        const isPlayerLoud = isSprinting && dist < enemy.aggroRange;
        const speed = isPlayerLoud ? enemy.chaseSpeed : enemy.baseSpeed;

        enemy.pathCooldown -= delta;
        if (enemy.pathCooldown <= 0 || !enemy.path) {
            enemy.path = findPath(enemyCell, playerCell);
            enemy.pathCooldown = 0.4 + Math.random() * 0.3;
        }

        if (enemy.path && enemy.path.length > 1) {
            const next = enemy.path[1];
            const targetX = (next.x - mazeSize / 2) * cellSize + cellSize / 2;
            const targetZ = (next.y - mazeSize / 2) * cellSize + cellSize / 2;

            const dir = new THREE.Vector3(
                targetX - obj.position.x,
                0,
                targetZ - obj.position.z
            );
            const len = dir.length();
            if (len > 0.01) {
                dir.normalize();
                obj.position.addScaledVector(dir, speed);
            }

            if (enemy.type === "kanye") {
                obj.lookAt(camera.position);
            }
        }

        if (dist < 1.5) {
            level = 1;
            totalSecretsFound = 0;
            generateLevel();
            break;
        }
    }

    enemyText.textContent = nearbyCount;
}

function drawMinimap() {
    if (!mazeGrid) return;

    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    minimapCtx.clearRect(0, 0, w, h);

    minimapCtx.save();

    // scale in canvas pixels
    const scale = Math.min(w, h) / (mazeSize * 1.4);

    // Center the map on the player: compute player world offset
    const offsetX = camera.position.x;
    const offsetZ = camera.position.z;

    // Draw walls relative to player so player remains centered
    minimapCtx.translate(w / 2, h / 2);
    minimapCtx.strokeStyle = "#ffffaa";
    minimapCtx.lineWidth = 1;

    for (let x = 0; x < mazeSize; x++) {
        for (let y = 0; y < mazeSize; y++) {
            const cell = mazeGrid[x][y];
            // Use same cell-center formula as level generation
            const worldX = (x - mazeSize / 2) * cellSize + cellSize / 2;
            const worldZ = (y - mazeSize / 2) * cellSize + cellSize / 2;
            const cx = (worldX - offsetX) * scale;
            const cy = (worldZ - offsetZ) * scale;
            const half = (cellSize / 2) * scale;

            minimapCtx.beginPath();
            if (cell.north) {
                minimapCtx.moveTo(cx - half, cy - half);
                minimapCtx.lineTo(cx + half, cy - half);
            }
            if (cell.south) {
                minimapCtx.moveTo(cx - half, cy + half);
                minimapCtx.lineTo(cx + half, cy + half);
            }
            if (cell.west) {
                minimapCtx.moveTo(cx - half, cy - half);
                minimapCtx.lineTo(cx - half, cy + half);
            }
            if (cell.east) {
                minimapCtx.moveTo(cx + half, cy - half);
                minimapCtx.lineTo(cx + half, cy + half);
            }
            minimapCtx.stroke();
        }
    }

    // Player at center
    minimapCtx.fillStyle = "#00ff00";
    minimapCtx.beginPath();
    minimapCtx.arc(0, 0, 4, 0, Math.PI * 2);
    minimapCtx.fill();

    // Enemies relative to player
    minimapCtx.fillStyle = "#ff4444";
    for (const enemy of enemies) {
        const ex = (enemy.object.position.x - offsetX) * scale;
        const ey = (enemy.object.position.z - offsetZ) * scale;
        minimapCtx.beginPath();
        minimapCtx.arc(ex, ey, 3, 0, Math.PI * 2);
        minimapCtx.fill();
    }

    // Exit
    if (exitPortal) {
        const ex = (exitPortal.position.x - offsetX) * scale;
        const ey = (exitPortal.position.z - offsetZ) * scale;
        minimapCtx.fillStyle = "#00ffff";
        minimapCtx.beginPath();
        minimapCtx.arc(ex, ey, 3, 0, Math.PI * 2);
        minimapCtx.fill();
    }

    minimapCtx.restore();
}
