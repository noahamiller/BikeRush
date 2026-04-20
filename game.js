// ====== BUILD INFO ======
const BUILD_NUMBER = 3;

// ====== DOM ELEMENTS ======
const canvas = document.getElementById("game-canvas");
const ctx = canvas.getContext("2d");

const mainMenu = document.getElementById("main-menu");
const startBtn = document.getElementById("start-btn");
const exitBtn = document.getElementById("exit-btn");
const warningText = document.getElementById("warning-text");
const hud = document.getElementById("hud");
const scoreDisplay = document.getElementById("score-display");
const buildNumber = document.getElementById("build-number");

const highScoreList = document.getElementById("high-score-list");

const initialsOverlay = document.getElementById("initials-overlay");
const initialsInput = document.getElementById("initials-input");
const initialsSubmit = document.getElementById("initials-submit");
const finalScoreText = document.getElementById("final-score-text");

// ====== CONSTANTS ======
const STORAGE_KEY = "bikeRushHighScores";
const MAX_HIGH_SCORES = 10;
const LANE_COUNT = 4;
const ROAD_WIDTH_RATIO = 0.56;
const ROAD_SHOULDER_RATIO = 0.03;
const BIKE_HALF_WIDTH = 22;
const BIKE_HALF_HEIGHT = 40;
const CAR_COLLISION_COOLDOWN = 0.3;
const POLICE_START_DELAY = 5;
const POLICE_CHASE_DURATION = 10;
const POLICE_COOLDOWN_DURATION = 10;

// ====== GAME STATE ======
let gameRunning = false;
let score = 0;
let highScores = [];

let animationId = null;
let lastTime = 0;
let spawnTimer = 0;
let npcSpawnTimer = 0;
let roadStripeOffset = 0;
let warningTimer = 0;
let elapsedRunTime = 0;
let policeActive = false;
let firestoreAvailable = false;

const keys = {
    w: false,
    a: false,
    s: false,
    d: false,
    arrowup: false,
    arrowleft: false,
    arrowdown: false,
    arrowright: false
};

const bike = {
    x: 0,
    y: 0,
    speed: 520,
    pedalPhase: 0
};

const traffic = [];
const npcBikes = [];
const explosions = [];
const police = {
    x: 0,
    y: 0,
    halfW: 24,
    halfH: 40,
    speed: 260,
    wiggleSeed: 0
};

function getFirestoreDb() {
    if (typeof window.db !== "undefined" && window.db) return window.db;
    if (typeof window.firebaseDb !== "undefined" && window.firebaseDb) return window.firebaseDb;
    return null;
}

// ====== HIGH SCORES ======
function loadLocalScores() {
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
        return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
        return [];
    }
}

function saveLocalScores(scores) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(scores));
}

async function loadHighScores() {
    const db = getFirestoreDb();
    firestoreAvailable = !!db;

    if (!firestoreAvailable) {
        highScores = loadLocalScores();
        updateHighScoresDisplay();
        return;
    }

    try {
        const snapshot = await db.collection("highscores")
            .orderBy("score", "desc")
            .limit(MAX_HIGH_SCORES)
            .get();

        highScores = [];
        snapshot.forEach((doc) => {
            highScores.push(doc.data());
        });

        saveLocalScores(highScores);
        updateHighScoresDisplay();
    } catch (err) {
        firestoreAvailable = false;
        highScores = loadLocalScores();
        updateHighScoresDisplay();
    }
}

function saveHighScores() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(highScores));
}

function updateHighScoresDisplay() {
    highScoreList.innerHTML = "";

    if (highScores.length === 0) {
        const li = document.createElement("li");
        li.textContent = "No scores yet";
        li.style.listStyle = "none";
        li.style.color = "#666";
        highScoreList.appendChild(li);
        return;
    }

    highScores.slice(0, MAX_HIGH_SCORES).forEach((entry) => {
        const li = document.createElement("li");
        const buildTag = entry.build ? " (b" + entry.build + ")" : "";
        li.textContent = entry.name + "  " + entry.score.toLocaleString() + buildTag;
        highScoreList.appendChild(li);
    });
}

function saveScoreLocally(entry) {
    highScores.push(entry);
    highScores.sort((a, b) => b.score - a.score);
    highScores = highScores.slice(0, MAX_HIGH_SCORES);
    saveLocalScores(highScores);
}

async function submitScore(initialsRaw) {
    let initials = String(initialsRaw || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
    if (initials.length === 0) initials = "XX";
    if (initials.length === 1) initials += "X";

    const entry = {
        name: initials,
        score,
        build: BUILD_NUMBER,
        ts: Date.now()
    };

    if (firestoreAvailable) {
        try {
            const db = getFirestoreDb();
            await db.collection("highscores").add(entry);
            await loadHighScores();
            return;
        } catch (err) {
            firestoreAvailable = false;
        }
    }

    saveScoreLocally(entry);
    updateHighScoresDisplay();
}

// ====== LAYOUT ======
function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    if (!gameRunning) return;

    bike.x = Math.min(Math.max(bike.x, roadBounds().left + BIKE_HALF_WIDTH), roadBounds().right - BIKE_HALF_WIDTH);
    bike.y = Math.min(Math.max(bike.y, 90), canvas.height - BIKE_HALF_HEIGHT - 10);
}

function roadBounds() {
    const roadWidth = canvas.width * ROAD_WIDTH_RATIO;
    const roadLeft = (canvas.width - roadWidth) * 0.5;
    const roadRight = roadLeft + roadWidth;
    const shoulder = canvas.width * ROAD_SHOULDER_RATIO;

    return {
        left: roadLeft + shoulder,
        right: roadRight - shoulder,
        rawLeft: roadLeft,
        rawRight: roadRight
    };
}

// ====== GAME FLOW ======
function resetGameState() {
    score = 0;
    spawnTimer = 0;
    npcSpawnTimer = 0;
    roadStripeOffset = 0;
    warningTimer = 0;
    elapsedRunTime = 0;
    policeActive = false;
    traffic.length = 0;
    npcBikes.length = 0;
    explosions.length = 0;

    bike.x = canvas.width * 0.5;
    bike.y = canvas.height * 0.82;
    bike.pedalPhase = 0;

    police.x = bike.x;
    police.y = canvas.height + 120;
    police.wiggleSeed = Math.random() * Math.PI * 2;

    scoreDisplay.textContent = "0";
    warningText.style.display = "none";
}

function startGame() {
    resizeCanvas();
    resetGameState();

    gameRunning = true;
    lastTime = performance.now();

    mainMenu.style.display = "none";
    initialsOverlay.style.display = "none";
    canvas.style.display = "block";
    hud.style.display = "block";
    exitBtn.style.display = "block";

    animationId = requestAnimationFrame(gameLoop);
}

function stopLoop() {
    if (animationId !== null) {
        cancelAnimationFrame(animationId);
        animationId = null;
    }
}

function showMainMenu() {
    canvas.style.display = "none";
    hud.style.display = "none";
    exitBtn.style.display = "none";
    warningText.style.display = "none";
    mainMenu.style.display = "flex";
}

function gameOver() {
    gameRunning = false;
    stopLoop();

    finalScoreText.textContent = "Score: " + Math.floor(score).toLocaleString();
    initialsInput.value = "";
    showMainMenu();
    initialsOverlay.style.display = "flex";
    initialsInput.focus();
    initialsInput.select();
}

function exitGame() {
    if (!gameRunning) return;
    gameRunning = false;
    stopLoop();
    showMainMenu();
}

// ====== SPAWNING ======
function randomLaneX() {
    const bounds = roadBounds();
    const laneWidth = (bounds.right - bounds.left) / LANE_COUNT;
    const lane = Math.floor(Math.random() * LANE_COUNT);
    return bounds.left + laneWidth * (lane + 0.5);
}

function getLaneCenters() {
    const bounds = roadBounds();
    const laneWidth = (bounds.right - bounds.left) / LANE_COUNT;
    const centers = [];
    for (let i = 0; i < LANE_COUNT; i++) {
        centers.push(bounds.left + laneWidth * (i + 0.5));
    }
    return centers;
}

function spawnTraffic() {
    const t = Math.min(score / 2500, 1);
    const width = 44 + Math.random() * 12;
    const height = 74 + Math.random() * 20;

    // Increase traffic speed and variety as score climbs.
    const speed = 210 + Math.random() * 150 + t * 220;
    const swayMag = 18 + Math.random() * 36;
    const swaySpeed = 0.6 + Math.random() * 1.4;

    const palette = ["#f39c12", "#e74c3c", "#3498db", "#9b59b6", "#2ecc71", "#ecf0f1"];

    traffic.push({
        x: randomLaneX(),
        y: -height - 30,
        width,
        height,
        speed,
        color: palette[Math.floor(Math.random() * palette.length)],
        swaySeed: Math.random() * Math.PI * 2,
        swayMag,
        swaySpeed,
        collisionCooldown: 0
    });
}

function spawnNPCBike() {
    const startX = randomLaneX();
    const topSpeed = 320 + Math.random() * 180;
    npcBikes.push({
        x: startX,
        y: canvas.height + 60,
        speed: topSpeed,
        swaySeed: Math.random() * Math.PI * 2,
        swayMag: 10 + Math.random() * 16,
        swaySpeed: 1.2 + Math.random() * 1.2,
        halfW: 14,
        halfH: 28,
        pedalPhase: Math.random() * Math.PI * 2,
        targetX: startX,
        steerSpeed: 240 + Math.random() * 120
    });
}

function addExplosion(x, y, size) {
    explosions.push({
        x,
        y,
        size,
        age: 0,
        life: 0.3 + Math.random() * 0.15
    });
}

// ====== RENDER ======
function drawBackground() {
    const skyGrad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    skyGrad.addColorStop(0, "#0a0f1d");
    skyGrad.addColorStop(0.45, "#1a2840");
    skyGrad.addColorStop(1, "#101010");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const bounds = roadBounds();

    ctx.fillStyle = "#274029";
    ctx.fillRect(0, 0, bounds.rawLeft, canvas.height);
    ctx.fillRect(bounds.rawRight, 0, canvas.width - bounds.rawRight, canvas.height);

    ctx.fillStyle = "#2f2f2f";
    ctx.fillRect(bounds.rawLeft, 0, bounds.rawRight - bounds.rawLeft, canvas.height);

    const shoulderW = canvas.width * ROAD_SHOULDER_RATIO;
    ctx.fillStyle = "#d4d4d4";
    ctx.fillRect(bounds.rawLeft, 0, shoulderW, canvas.height);
    ctx.fillRect(bounds.rawRight - shoulderW, 0, shoulderW, canvas.height);

    roadStripeOffset = (roadStripeOffset + 460 / 60) % 120;
    const laneWidth = (bounds.right - bounds.left) / LANE_COUNT;

    ctx.fillStyle = "#f8f3a2";
    for (let i = 1; i < LANE_COUNT; i++) {
        const lx = bounds.left + laneWidth * i;
        for (let y = -120 + roadStripeOffset; y < canvas.height + 120; y += 120) {
            ctx.fillRect(lx - 3, y, 6, 66);
        }
    }
}

function drawBike() {
    const x = bike.x;
    const y = bike.y;
    const crankX = 0;
    const crankY = 2;
    const crankRadius = 11;
    const pedalAngle = bike.pedalPhase;
    const leftPedalX = crankX + Math.cos(pedalAngle) * crankRadius;
    const leftPedalY = crankY + Math.sin(pedalAngle) * crankRadius;
    const rightPedalX = crankX - Math.cos(pedalAngle) * crankRadius;
    const rightPedalY = crankY - Math.sin(pedalAngle) * crankRadius;

    ctx.save();
    ctx.translate(x, y);

    // Bicycle wheels
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(-16, 18, 12, 0, Math.PI * 2);
    ctx.arc(16, 18, 12, 0, Math.PI * 2);
    ctx.stroke();

    // Bike frame
    ctx.strokeStyle = "#ff4343";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-16, 18);
    ctx.lineTo(0, 2);
    ctx.lineTo(16, 18);
    ctx.moveTo(0, 2);
    ctx.lineTo(0, -13);
    ctx.moveTo(0, -13);
    ctx.lineTo(10, -18);
    ctx.moveTo(0, -13);
    ctx.lineTo(-10, -18);
    ctx.stroke();

    // Crank and pedals
    ctx.strokeStyle = "#d6d6d6";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(crankX, crankY);
    ctx.lineTo(leftPedalX, leftPedalY);
    ctx.moveTo(crankX, crankY);
    ctx.lineTo(rightPedalX, rightPedalY);
    ctx.stroke();

    ctx.fillStyle = "#d6d6d6";
    ctx.fillRect(leftPedalX - 4, leftPedalY - 2, 8, 4);
    ctx.fillRect(rightPedalX - 4, rightPedalY - 2, 8, 4);

    // Rider torso and helmet
    ctx.fillStyle = "#2c3e50";
    ctx.fillRect(-6, -26, 12, 16);
    ctx.fillStyle = "#f1c27d";
    ctx.beginPath();
    ctx.arc(0, -30, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3498db";
    ctx.beginPath();
    ctx.arc(0, -33, 6.5, Math.PI, Math.PI * 2);
    ctx.fill();

    // Animated legs follow pedal cycle
    ctx.strokeStyle = "#f1c27d";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-3, -12);
    ctx.lineTo(leftPedalX, leftPedalY);
    ctx.moveTo(3, -12);
    ctx.lineTo(rightPedalX, rightPedalY);
    ctx.stroke();

    // Handlebar and headlight
    ctx.strokeStyle = "#bbb";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(10, -20);
    ctx.moveTo(10, -20);
    ctx.lineTo(14, -18);
    ctx.stroke();

    ctx.fillStyle = "#8fe9ff";
    ctx.beginPath();
    ctx.ellipse(14, -18, 4, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
}

function drawTrafficCar(car) {
    ctx.save();
    ctx.translate(car.x, car.y);

    ctx.fillStyle = "#111";
    ctx.fillRect(-car.width * 0.5 - 3, -car.height * 0.5, 5, car.height);
    ctx.fillRect(car.width * 0.5 - 2, -car.height * 0.5, 5, car.height);

    const carGrad = ctx.createLinearGradient(0, -car.height * 0.5, 0, car.height * 0.5);
    carGrad.addColorStop(0, "#fafafa");
    carGrad.addColorStop(0.2, car.color);
    carGrad.addColorStop(1, "#2c3e50");
    ctx.fillStyle = carGrad;
    ctx.fillRect(-car.width * 0.5, -car.height * 0.5, car.width, car.height);

    ctx.fillStyle = "rgba(180,230,255,0.7)";
    ctx.fillRect(-car.width * 0.28, -car.height * 0.3, car.width * 0.56, car.height * 0.2);

    ctx.fillStyle = "#ffef77";
    ctx.fillRect(-car.width * 0.35, -car.height * 0.5, 7, 6);
    ctx.fillRect(car.width * 0.35 - 7, -car.height * 0.5, 7, 6);

    ctx.fillStyle = "#ff5f5f";
    ctx.fillRect(-car.width * 0.35, car.height * 0.5 - 6, 7, 6);
    ctx.fillRect(car.width * 0.35 - 7, car.height * 0.5 - 6, 7, 6);

    ctx.restore();
}

function drawPolice() {
    if (!policeActive) return;

    ctx.save();
    ctx.translate(police.x, police.y);

    ctx.fillStyle = "#0b0f15";
    ctx.fillRect(-police.halfW - 2, -police.halfH, 5, police.halfH * 2);
    ctx.fillRect(police.halfW - 2, -police.halfH, 5, police.halfH * 2);

    const pg = ctx.createLinearGradient(0, -police.halfH, 0, police.halfH);
    pg.addColorStop(0, "#e4eef9");
    pg.addColorStop(0.25, "#1b3554");
    pg.addColorStop(1, "#101b2a");
    ctx.fillStyle = pg;
    ctx.fillRect(-police.halfW, -police.halfH, police.halfW * 2, police.halfH * 2);

    const flash = Math.floor(performance.now() / 120) % 2 === 0;
    ctx.fillStyle = flash ? "#ff4343" : "#4ca6ff";
    ctx.fillRect(-11, -police.halfH - 7, 9, 6);
    ctx.fillStyle = flash ? "#4ca6ff" : "#ff4343";
    ctx.fillRect(2, -police.halfH - 7, 9, 6);

    ctx.restore();
}

function drawNPCBike(npc) {
    const crankRadius = 8;
    const leftX = Math.cos(npc.pedalPhase) * crankRadius;
    const leftY = 3 + Math.sin(npc.pedalPhase) * crankRadius;
    const rightX = -leftX;
    const rightY = 6 - leftY;

    ctx.save();
    ctx.translate(npc.x, npc.y);

    ctx.strokeStyle = "#111";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(-10, 16, 8, 0, Math.PI * 2);
    ctx.arc(10, 16, 8, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "#44d97b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-10, 16);
    ctx.lineTo(0, 3);
    ctx.lineTo(10, 16);
    ctx.moveTo(0, 3);
    ctx.lineTo(0, -10);
    ctx.stroke();

    ctx.strokeStyle = "#ddd";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 3);
    ctx.lineTo(leftX, leftY);
    ctx.moveTo(0, 3);
    ctx.lineTo(rightX, rightY);
    ctx.stroke();

    ctx.restore();
}

function drawExplosions() {
    for (let i = 0; i < explosions.length; i++) {
        const e = explosions[i];
        const t = e.age / e.life;
        const radius = e.size * (0.4 + t * 1.2);
        const alpha = Math.max(0, 1 - t);

        ctx.fillStyle = "rgba(255,120,40," + (alpha * 0.9) + ")";
        ctx.beginPath();
        ctx.arc(e.x, e.y, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "rgba(255,220,90," + (alpha * 0.8) + ")";
        ctx.beginPath();
        ctx.arc(e.x, e.y, radius * 0.5, 0, Math.PI * 2);
        ctx.fill();
    }
}

// ====== UPDATE ======
function isCollidingAABB(a, b) {
    return (
        Math.abs(a.x - b.x) < (a.halfW + b.halfW) &&
        Math.abs(a.y - b.y) < (a.halfH + b.halfH)
    );
}

function updateBike(dt) {
    let dx = 0;
    let dy = 0;

    if (keys.a || keys.arrowleft) dx -= 1;
    if (keys.d || keys.arrowright) dx += 1;
    if (keys.w || keys.arrowup) dy -= 1;
    if (keys.s || keys.arrowdown) dy += 1;

    if (dx !== 0 && dy !== 0) {
        const len = Math.sqrt(dx * dx + dy * dy);
        dx /= len;
        dy /= len;
    }

    bike.x += dx * bike.speed * dt;
    bike.y += dy * bike.speed * dt;

    const moving = dx !== 0 || dy !== 0;
    bike.pedalPhase += dt * (moving ? 10 : 3);

    const bounds = roadBounds();
    bike.x = Math.min(Math.max(bike.x, bounds.left + BIKE_HALF_WIDTH), bounds.right - BIKE_HALF_WIDTH);
    bike.y = Math.min(Math.max(bike.y, 90), canvas.height - BIKE_HALF_HEIGHT - 10);
}

function updateTraffic(dt, totalTime) {
    warningTimer = Math.max(0, warningTimer - dt);

    for (let i = traffic.length - 1; i >= 0; i--) {
        const car = traffic[i];

        car.collisionCooldown = Math.max(0, car.collisionCooldown - dt);

        car.y += car.speed * dt;
        car.x += Math.sin(totalTime * car.swaySpeed + car.swaySeed) * car.swayMag * dt;

        const bounds = roadBounds();
        car.x = Math.min(Math.max(car.x, bounds.left + car.width * 0.5), bounds.right - car.width * 0.5);

        if (car.y - car.height * 0.5 > canvas.height + 30) {
            traffic.splice(i, 1);
            continue;
        }

        const bikeBox = {
            x: bike.x,
            y: bike.y,
            halfW: BIKE_HALF_WIDTH,
            halfH: BIKE_HALF_HEIGHT
        };

        const carBox = {
            x: car.x,
            y: car.y,
            halfW: car.width * 0.5,
            halfH: car.height * 0.5
        };

        if (isCollidingAABB(bikeBox, carBox)) {
            gameOver();
            return;
        }

        const nearX = Math.abs(bike.x - car.x) < (bikeBox.halfW + carBox.halfW + 18);
        const nearY = Math.abs(bike.y - car.y) < (bikeBox.halfH + carBox.halfH + 56);
        if (nearX && nearY) {
            warningTimer = Math.max(warningTimer, 0.22);
        }

        for (let n = npcBikes.length - 1; n >= 0; n--) {
            const npc = npcBikes[n];
            const npcBox = {
                x: npc.x,
                y: npc.y,
                halfW: npc.halfW,
                halfH: npc.halfH
            };
            if (isCollidingAABB(npcBox, carBox)) {
                addExplosion((npc.x + car.x) * 0.5, (npc.y + car.y) * 0.5, 16);
                npcBikes.splice(n, 1);
                car.speed *= 0.95;
            }
        }
    }

    for (let i = 0; i < traffic.length; i++) {
        for (let j = i + 1; j < traffic.length; j++) {
            const a = traffic[i];
            const b = traffic[j];
            const aBox = { x: a.x, y: a.y, halfW: a.width * 0.5, halfH: a.height * 0.5 };
            const bBox = { x: b.x, y: b.y, halfW: b.width * 0.5, halfH: b.height * 0.5 };

            if (isCollidingAABB(aBox, bBox)) {
                if (a.collisionCooldown <= 0 && b.collisionCooldown <= 0) {
                    addExplosion((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, 14);
                    a.collisionCooldown = CAR_COLLISION_COOLDOWN;
                    b.collisionCooldown = CAR_COLLISION_COOLDOWN;
                }

                const push = (a.height * 0.5 + b.height * 0.5) - Math.abs(a.y - b.y);
                if (push > 0) {
                    const dir = a.y < b.y ? -1 : 1;
                    a.y += dir * 0.5 * push;
                    b.y -= dir * 0.5 * push;
                }

                const temp = a.speed;
                a.speed = b.speed;
                b.speed = temp;
            }
        }
    }
}

function updateNPCBikes(dt, totalTime) {
    const laneCenters = getLaneCenters();

    for (let i = npcBikes.length - 1; i >= 0; i--) {
        const npc = npcBikes[i];
        const threatRange = 210;
        let threatCar = null;

        for (let j = 0; j < traffic.length; j++) {
            const car = traffic[j];
            const ahead = car.y < npc.y;
            const closeY = npc.y - car.y < threatRange;
            const overlapX = Math.abs(npc.x - car.x) < (npc.halfW + car.width * 0.5 + 8);
            if (ahead && closeY && overlapX) {
                if (!threatCar || car.y > threatCar.y) {
                    threatCar = car;
                }
            }
        }

        if (threatCar) {
            let bestLaneX = npc.x;
            let bestLaneScore = -Infinity;

            for (let l = 0; l < laneCenters.length; l++) {
                const laneX = laneCenters[l];
                let minDist = Infinity;
                for (let c = 0; c < traffic.length; c++) {
                    const car = traffic[c];
                    if (Math.abs(car.y - npc.y) > 250) continue;
                    const laneDist = Math.abs(laneX - car.x);
                    const yPenalty = Math.max(0, 1 - Math.abs(car.y - npc.y) / 250);
                    const distScore = laneDist - yPenalty * 28;
                    minDist = Math.min(minDist, distScore);
                }

                if (minDist > bestLaneScore) {
                    bestLaneScore = minDist;
                    bestLaneX = laneX;
                }
            }

            npc.targetX = bestLaneX;
        }

        const steerDir = Math.sign(npc.targetX - npc.x);
        npc.x += steerDir * npc.steerSpeed * dt;
        npc.y -= npc.speed * dt;
        npc.x += Math.sin(totalTime * npc.swaySpeed + npc.swaySeed) * npc.swayMag * dt;
        npc.pedalPhase += dt * 14;

        const bounds = roadBounds();
        npc.x = Math.min(Math.max(npc.x, bounds.left + npc.halfW), bounds.right - npc.halfW);

        if (npc.y < -60) {
            npcBikes.splice(i, 1);
        }
    }
}

function updatePolice(dt, totalTime) {
    if (!policeActive) return;

    const bounds = roadBounds();
    const targetX = bike.x + Math.sin(totalTime * 3.2 + police.wiggleSeed) * 6;
    const targetY = bike.y + 145;

    const followLerp = Math.min(1, dt * 1.35);
    const catchupLerp = Math.min(1, dt * (police.speed / 220));
    police.x += (targetX - police.x) * followLerp;
    police.y += (targetY - police.y) * catchupLerp;
    police.x = Math.min(Math.max(police.x, bounds.left + police.halfW), bounds.right - police.halfW);

    const bikeBox = {
        x: bike.x,
        y: bike.y,
        halfW: BIKE_HALF_WIDTH,
        halfH: BIKE_HALF_HEIGHT
    };
    const policeBox = {
        x: police.x,
        y: police.y,
        halfW: police.halfW,
        halfH: police.halfH
    };

    if (isCollidingAABB(bikeBox, policeBox)) {
        addExplosion((bike.x + police.x) * 0.5, (bike.y + police.y) * 0.5, 22);
        gameOver();
    }
}

function updateSpawning(dt) {
    const intensity = Math.min(score / 3000, 1);
    const spawnEvery = 0.95 - intensity * 0.52;
    const npcSpawnEvery = 1.1 - intensity * 0.35;

    spawnTimer += dt;
    npcSpawnTimer += dt;

    if (spawnTimer >= spawnEvery) {
        spawnTimer = 0;
        spawnTraffic();

        if (Math.random() < intensity * 0.45) {
            spawnTraffic();
        }
    }

    if (npcSpawnTimer >= npcSpawnEvery) {
        npcSpawnTimer = 0;
        if (Math.random() < 0.8) {
            spawnNPCBike();
        }
    }
}

function updateExplosions(dt) {
    for (let i = explosions.length - 1; i >= 0; i--) {
        const e = explosions[i];
        e.age += dt;
        if (e.age >= e.life) {
            explosions.splice(i, 1);
        }
    }
}

function updateScore(dt) {
    score += 80 * dt + (traffic.length * 5 * dt);
    scoreDisplay.textContent = Math.floor(score).toLocaleString();
}

function drawWarning() {
    if (warningTimer > 0) {
        warningText.style.display = "block";
        warningText.textContent = "TRAFFIC!";
    } else if (policeActive) {
        warningText.style.display = "block";
        warningText.textContent = "POLICE CHASE";
    } else {
        warningText.style.display = "none";
    }
}

// ====== LOOP ======
function gameLoop(now) {
    if (!gameRunning) return;

    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    elapsedRunTime += dt;

    const wasPoliceActive = policeActive;
    if (elapsedRunTime < POLICE_START_DELAY) {
        policeActive = false;
    } else {
        const cycleDuration = POLICE_CHASE_DURATION + POLICE_COOLDOWN_DURATION;
        const cycleTime = (elapsedRunTime - POLICE_START_DELAY) % cycleDuration;
        policeActive = cycleTime < POLICE_CHASE_DURATION;
    }

    if (policeActive && !wasPoliceActive) {
        police.x = bike.x;
        police.y = canvas.height + 80;
    }
    if (!policeActive && wasPoliceActive) {
        police.y = canvas.height + 120;
    }

    updateBike(dt);
    updateSpawning(dt);
    updateNPCBikes(dt, now / 1000);
    updateTraffic(dt, now / 1000);
    updatePolice(dt, now / 1000);
    updateExplosions(dt);

    if (!gameRunning) return;

    updateScore(dt);

    drawBackground();

    for (let i = 0; i < traffic.length; i++) {
        drawTrafficCar(traffic[i]);
    }
    for (let i = 0; i < npcBikes.length; i++) {
        drawNPCBike(npcBikes[i]);
    }
    drawPolice();
    drawBike();
    drawExplosions();
    drawWarning();

    animationId = requestAnimationFrame(gameLoop);
}

// ====== EVENTS ======
function onKeyChange(e, isDown) {
    const key = e.key.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(keys, key)) {
        keys[key] = isDown;
        e.preventDefault();
    }
}

window.addEventListener("keydown", (e) => onKeyChange(e, true));
window.addEventListener("keyup", (e) => onKeyChange(e, false));
window.addEventListener("resize", resizeCanvas);

startBtn.addEventListener("click", startGame);
exitBtn.addEventListener("click", exitGame);

initialsSubmit.addEventListener("click", () => {
    void submitScore(initialsInput.value);
    initialsOverlay.style.display = "none";
    updateHighScoresDisplay();
});

initialsInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        void submitScore(initialsInput.value);
        initialsOverlay.style.display = "none";
        updateHighScoresDisplay();
    }
});

// ====== INIT ======
buildNumber.textContent = "Build " + BUILD_NUMBER;
resizeCanvas();
loadHighScores();
showMainMenu();
