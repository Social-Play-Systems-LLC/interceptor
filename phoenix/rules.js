'use strict';
/*
 * Interceptor. Tap the sky. The nearest battery with ammo throws a shot.
 * The shot blooms into a blast, and that blast is what stops a missile.
 * Six cities line the ground. A missile that reaches one destroys it.
 */
var BATTERY_X = [110, 640, 1170];
var CITY_X = [250, 370, 490, 790, 910, 1030];
var GROUND_Y = 596;
var AMMO = 10;
var BLAST_MAX = 84;
var BLAST_RATE = 0.14;
var SHOT_SPEED = 0.62;

function waveCount(wave) {
    var n = 6 + wave * 2;
    if (n > 20) n = 20;
    return n;
}

function missileSpeed(wave) {
    var speed = 0.05 + (wave - 1) * 0.014;
    if (speed > 0.2) speed = 0.2;
    return speed;
}

function spawnGap(wave) {
    var gap = 980 - (wave - 1) * 70;
    if (gap < 280) gap = 280;
    return gap;
}

function trailColor(wave) {
    var colors = [0xFF3B30, 0xFFCC00, 0x3DDC97, 0x5AC8FF];
    return colors[(wave - 1) % colors.length];
}

function createRun(random) {
    var state = {
        random: random || Math.random,
        phase: 'fight',
        wave: 1,
        score: 0,
        citiesAwarded: 0,
        cities: [1, 1, 1, 1, 1, 1],
        batteries: [],
        incoming: [],
        planes: [],
        shots: [],
        blasts: [],
        booms: [],
        toSpawn: 0,
        spawnIn: 700,
        planeIn: 5000,
        nextId: 1,
        bonusTimer: 0,
        note: 'Tap the sky. Lead the missiles.'
    };
    var i;
    for (i = 0; i < BATTERY_X.length; i++) {
        state.batteries.push({ x: BATTERY_X[i], ammo: AMMO, alive: true });
    }
    state.toSpawn = waveCount(1);
    return state;
}

function countCities(state) {
    var n = 0;
    var i;
    for (i = 0; i < state.cities.length; i++) if (state.cities[i]) n++;
    return n;
}

function countAmmo(state) {
    var n = 0;
    var i;
    for (i = 0; i < state.batteries.length; i++) {
        if (state.batteries[i].alive) n += state.batteries[i].ammo;
    }
    return n;
}

function livingTargets(state) {
    var list = [];
    var i;
    for (i = 0; i < state.cities.length; i++) {
        if (state.cities[i]) list.push({ kind: 'city', index: i, x: CITY_X[i], y: GROUND_Y });
    }
    for (i = 0; i < state.batteries.length; i++) {
        if (state.batteries[i].alive) list.push({ kind: 'battery', index: i, x: state.batteries[i].x, y: GROUND_Y });
    }
    return list;
}

function spawnMissile(state, x, y, target, speed, split) {
    state.incoming.push({
        id: state.nextId++,
        x: x,
        y: y,
        px: x,
        py: y,
        sx: x,
        sy: y,
        tx: target.x,
        ty: target.y,
        targetKind: target.kind,
        targetIndex: target.index,
        speed: speed,
        split: !!split,
        splitY: 230 + Math.floor(state.random() * 90),
        color: trailColor(state.wave),
        alive: true
    });
}

function launch(state, x, y) {
    if (!state || state.phase !== 'fight') return false;
    if (y >= GROUND_Y - 8) return false;
    var best = null;
    var bestDist = 1e9;
    var i;
    for (i = 0; i < state.batteries.length; i++) {
        var battery = state.batteries[i];
        if (!battery.alive || battery.ammo <= 0) continue;
        var dist = Math.abs(battery.x - x);
        if (dist < bestDist) {
            bestDist = dist;
            best = battery;
        }
    }
    if (!best) return false;
    best.ammo -= 1;
    var originY = GROUND_Y - 8;
    state.shots.push({
        id: state.nextId++,
        x: best.x,
        y: originY,
        px: best.x,
        py: originY,
        sx: best.x,
        sy: originY,
        tx: x,
        ty: y,
        speed: SHOT_SPEED,
        alive: true
    });
    return true;
}

function moveToward(obj, dt) {
    obj.px = obj.x;
    obj.py = obj.y;
    var dx = obj.tx - obj.x;
    var dy = obj.ty - obj.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 0.001) {
        obj.x = obj.tx;
        obj.y = obj.ty;
        return true;
    }
    var step = obj.speed * dt;
    if (step >= dist) {
        obj.x = obj.tx;
        obj.y = obj.ty;
        return true;
    }
    obj.x += dx / dist * step;
    obj.y += dy / dist * step;
    return false;
}

function pointSegDist(px, py, x0, y0, x1, y1) {
    var dx = x1 - x0;
    var dy = y1 - y0;
    var len2 = dx * dx + dy * dy;
    var t = 0;
    if (len2 > 0) {
        t = ((px - x0) * dx + (py - y0) * dy) / len2;
        if (t < 0) t = 0;
        if (t > 1) t = 1;
    }
    var cx = x0 + dx * t;
    var cy = y0 + dy * t;
    var ex = px - cx;
    var ey = py - cy;
    return Math.sqrt(ex * ex + ey * ey);
}

function addBlast(state, x, y) {
    state.blasts.push({ x: x, y: y, r: 8, max: BLAST_MAX, dir: 1 });
}

function addBoom(state, x, y) {
    state.booms.push({ x: x, y: y, life: 420, max: 420 });
}

function hitByBlast(state, x0, y0, x1, y1) {
    var i;
    for (i = 0; i < state.blasts.length; i++) {
        var blast = state.blasts[i];
        if (pointSegDist(blast.x, blast.y, x0, y0, x1, y1) <= blast.r + 3) return true;
    }
    return false;
}

function checkBonusCity(state) {
    var should = Math.floor(state.score / 10000);
    while (state.citiesAwarded < should) {
        state.citiesAwarded += 1;
        var i;
        var restored = false;
        for (i = 0; i < state.cities.length; i++) {
            if (!state.cities[i]) {
                state.cities[i] = 1;
                restored = true;
                break;
            }
        }
        if (!restored) {
            state.citiesAwarded = should;
            break;
        }
    }
}

function impact(state, missile) {
    missile.alive = false;
    addBoom(state, missile.tx, missile.ty);
    if (missile.targetKind === 'city') {
        if (state.cities[missile.targetIndex]) {
            state.cities[missile.targetIndex] = 0;
            if (countCities(state) <= 0) {
                state.phase = 'dead';
                state.note = 'All cities lost.';
            }
        }
    } else if (missile.targetKind === 'battery') {
        var battery = state.batteries[missile.targetIndex];
        if (battery && battery.alive) {
            battery.alive = false;
            battery.ammo = 0;
        }
    }
}

function splitMissile(state, missile) {
    missile.alive = false;
    var targets = livingTargets(state);
    if (!targets.length) return;
    var n;
    for (n = 0; n < 3; n++) {
        var target = targets[Math.floor(state.random() * targets.length)];
        spawnMissile(state, missile.x, missile.y, target, missile.speed * 1.05, false);
    }
}

function stepBlasts(state, dt) {
    var next = [];
    var i;
    for (i = 0; i < state.blasts.length; i++) {
        var blast = state.blasts[i];
        blast.r += blast.dir * BLAST_RATE * dt;
        if (blast.r >= blast.max) {
            blast.r = blast.max;
            blast.dir = -1;
        }
        if (blast.r > 0) next.push(blast);
    }
    state.blasts = next;
    var booms = [];
    for (i = 0; i < state.booms.length; i++) {
        state.booms[i].life -= dt;
        if (state.booms[i].life > 0) booms.push(state.booms[i]);
    }
    state.booms = booms;
}

function stepShots(state, dt) {
    var next = [];
    var i;
    for (i = 0; i < state.shots.length; i++) {
        var shot = state.shots[i];
        if (moveToward(shot, dt)) addBlast(state, shot.tx, shot.ty);
        else next.push(shot);
    }
    state.shots = next;
}

function stepIncoming(state, dt) {
    var count = state.incoming.length;
    var i;
    for (i = 0; i < count; i++) {
        var missile = state.incoming[i];
        if (!missile.alive || state.phase === 'dead') continue;
        var arrived = moveToward(missile, dt);
        if (hitByBlast(state, missile.px, missile.py, missile.x, missile.y)) {
            missile.alive = false;
            state.score += 25;
            checkBonusCity(state);
            continue;
        }
        if (missile.split && missile.y >= missile.splitY) {
            splitMissile(state, missile);
            continue;
        }
        if (arrived) impact(state, missile);
    }
    var next = [];
    for (i = 0; i < state.incoming.length; i++) {
        if (state.incoming[i].alive) next.push(state.incoming[i]);
    }
    state.incoming = next;
}

function stepPlanes(state, dt) {
    if (state.phase !== 'fight') return;
    var next = [];
    var i;
    for (i = 0; i < state.planes.length; i++) {
        var plane = state.planes[i];
        plane.px = plane.x;
        plane.x += plane.vx * dt;
        if (hitByBlast(state, plane.px, plane.y, plane.x, plane.y)) {
            state.score += 100;
            checkBonusCity(state);
            continue;
        }
        if (!plane.dropped && ((plane.vx > 0 && plane.x >= plane.dropX) || (plane.vx < 0 && plane.x <= plane.dropX))) {
            plane.dropped = true;
            var targets = livingTargets(state);
            if (targets.length) {
                var target = targets[Math.floor(state.random() * targets.length)];
                spawnMissile(state, plane.x, plane.y, target, missileSpeed(state.wave) * 1.15, false);
            }
        }
        if (plane.x > -50 && plane.x < 1330) next.push(plane);
    }
    state.planes = next;
    if (state.wave < 4 || state.planes.length) return;
    state.planeIn -= dt;
    if (state.planeIn > 0) return;
    var fromLeft = state.random() < 0.5;
    state.planes.push({
        x: fromLeft ? -20 : 1300,
        px: fromLeft ? -20 : 1300,
        y: 118,
        vx: fromLeft ? 0.09 : -0.09,
        dropX: 420 + state.random() * 440,
        dropped: false
    });
    state.planeIn = 9000;
}

function stepSpawn(state, dt) {
    if (state.phase !== 'fight' || state.toSpawn <= 0) return;
    state.spawnIn -= dt;
    if (state.spawnIn > 0) return;
    var targets = livingTargets(state);
    if (!targets.length) return;
    var target = targets[Math.floor(state.random() * targets.length)];
    var fromX = 30 + state.random() * 1220;
    if (fromX < 24) fromX = 24;
    if (fromX > 1256) fromX = 1256;
    var split = state.wave >= 3 && state.random() < 0.38;
    spawnMissile(state, fromX, 76, target, missileSpeed(state.wave), split);
    state.toSpawn -= 1;
    state.spawnIn = spawnGap(state.wave);
}

function skyClear(state) {
    return state.toSpawn <= 0 &&
        state.incoming.length === 0 &&
        state.shots.length === 0 &&
        state.blasts.length === 0 &&
        state.planes.length === 0;
}

function beginBonus(state) {
    var cities = countCities(state);
    var before = cities;
    var bonus = cities * 100 + countAmmo(state) * 5;
    state.score += bonus;
    checkBonusCity(state);
    state.phase = 'bonus';
    state.bonusTimer = 1800;
    state.note = 'Wave cleared.  +' + bonus;
    if (countCities(state) > before) state.note += '   City restored.';
}

function startNextWave(state) {
    state.wave += 1;
    state.toSpawn = waveCount(state.wave);
    state.spawnIn = 600;
    state.planeIn = 4500;
    var i;
    for (i = 0; i < state.batteries.length; i++) {
        state.batteries[i].alive = true;
        state.batteries[i].ammo = AMMO;
    }
    state.phase = 'fight';
    state.note = 'Wave ' + state.wave + '.';
}

function step(state, dt) {
    if (!state || !dt || dt < 0) return state;
    if (state.phase === 'dead') return state;
    if (state.phase === 'bonus') {
        state.bonusTimer -= dt;
        if (state.bonusTimer <= 0) startNextWave(state);
        return state;
    }
    stepBlasts(state, dt);
    stepShots(state, dt);
    stepIncoming(state, dt);
    if (state.phase === 'dead') return state;
    stepPlanes(state, dt);
    if (state.phase === 'dead') return state;
    stepSpawn(state, dt);
    if (state.phase === 'fight' && countCities(state) > 0 && skyClear(state)) beginBonus(state);
    return state;
}

var Interceptor = {
    BATTERY_X: BATTERY_X,
    CITY_X: CITY_X,
    GROUND_Y: GROUND_Y,
    AMMO: AMMO,
    createRun: createRun,
    step: step,
    launch: launch,
    spawnMissile: spawnMissile
};

if (typeof module !== 'undefined') module.exports = Interceptor;
