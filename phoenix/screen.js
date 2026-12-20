'use strict';
/*
 * Interceptor on Jibo's 1280x720 face. The rules live in game.js.
 * The sky is a grid of taps. Each tap is where a blast should open.
 */
var timers = require('timers');
var Game = require('./rules');
var drawThanks = require('./thanks');

var SKY_TOP = 64;
var COLS = 16;
var ROWS = 7;
var CELL_W = 80;
var CELL_H = 72;

var STARS = (function () {
    var list = [];
    var s = 7;
    var i;
    for (i = 0; i < 42; i++) {
        s = (s * 17 + 11) % 97;
        list.push({ x: (s * 37) % 1280, y: 72 + (s * 11) % 470, w: (s % 2) + 1 });
    }
    return list;
})();

module.exports = function createInterceptorSkill(env) {
    var BeSkill = env.BeSkill;
    var jibo = env.jibo;

    class InterceptorSkill extends BeSkill {
        constructor(config) {
            super(config);
            this.view = null;
            this.ready = false;
            this.generation = 0;
            this.closing = null;
            this.leaving = false;
            this.thanks = false;
            this.thanksUntil = 0;
            this.thanksTimer = null;
            this.unlisten = [];
            this.tickTimer = null;
            this.world = null;
            this.bestScore = 0;
            this.state = Game.createRun(Math.random);
            this.lastTick = 0;
            this.notedDeath = false;
            this.loadBests();
        }

        loadBests() {
            var saved = (env.loadState && env.loadState()) || {};
            this.bestScore = saved.bestScore > 0 ? saved.bestScore : 0;
        }

        persist() {
            if (!env.saveState) return;
            try { env.saveState({ bestScore: this.bestScore }); } catch (e) { /* storage must not break the wave */ }
        }

        say(text) {
            if (!env.speak) return;
            try { env.speak(this, text); } catch (e) { /* speech is a bonus */ }
        }

        noteBest() {
            if (this.state && this.state.score > this.bestScore) this.bestScore = this.state.score;
            this.persist();
        }

        setLabel(id, text) {
            if (!this.view) return;
            var c = this.view.getComponentById(id);
            if (c && c.text !== text) c.text = text;
        }

        setPos(id, x, y) {
            if (!this.view) return;
            var c = this.view.getComponentById(id);
            if (!c) return;
            if (typeof c.setTargetPosition === 'function') c.setTargetPosition(x, y, true);
        }

        showPart(id, x, y, on) {
            this.setPos(id, x, y);
            if (!this.view) return;
            var c = this.view.getComponentById(id);
            if (c && c.display) c.display.visible = on;
        }

        aim(col, row) {
            if (this.thanks || !this.ready || !this.state) return;
            var x = col * CELL_W + CELL_W / 2;
            var y = SKY_TOP + row * CELL_H + CELL_H / 2;
            Game.launch(this.state, x, y);
        }

        again() {
            if (this.thanks || !this.ready) return;
            this.noteBest();
            this.notedDeath = false;
            this.state = Game.createRun(Math.random);
            this.sync();
        }

        sync() {
            var state = this.state;
            if (!state || !this.view) return;
            if (this.thanks) {
                this.fillThanks();
                return;
            }
            var best = this.bestScore;
            if (state.score > best) best = state.score;
            this.setLabel('score', 'SCORE  ' + state.score);
            this.setLabel('best', 'BEST  ' + best);
            this.setLabel('wave', 'WAVE  ' + state.wave);
            var message = state.note;
            if (state.phase === 'dead') {
                if (!this.notedDeath) {
                    this.notedDeath = true;
                    this.noteBest();
                    this.say('All cities lost.');
                }
                message = state.note + '   Score ' + state.score + '.   Best ' + this.bestScore + '.   Tap Again.';
            }
            this.setLabel('message', message);
        }

        paintButtons() {
            if (!this.view || !global.PIXI) return;
            var PIXI = global.PIXI;
            var specs = [
                { id: 'again', color: 0x1B3A2A },
                { id: 'exit', color: 0x2A241C }
            ];
            var i;
            for (i = 0; i < specs.length; i++) {
                var button = this.view.getComponentById(specs[i].id);
                if (!button || !button.display) continue;
                while (button.display.children && button.display.children.length) {
                    button.display.removeChild(button.display.children[0]);
                }
                var paint = new PIXI.Graphics();
                paint.lineStyle(2, 0xD6FFB0, 1);
                paint.beginFill(specs[i].color);
                paint.drawRoundedRect(0, 0, 220, 56, 6);
                paint.endFill();
                button.display.addChild(paint);
            }
        }

        ensureArt() {
            if (!this.view || !global.PIXI || this.world) return;
            var PIXI = global.PIXI;
            var bg = new PIXI.Graphics();
            bg.beginFill(0x000000);
            bg.drawRect(0, 0, 1280, 720);
            bg.endFill();
            this.view.stage.addChildAt(bg, 0);
            this.world = new PIXI.Graphics();
            this.view.stage.addChildAt(this.world, 1);
            this.paintButtons();
        }

        draw() {
            this.ensureArt();
            if (!this.world || !this.state) return;
            var g = this.world;
            if (typeof g.clear === 'function') g.clear();
            drawField(g, this.state);
            if (this.thanks) drawThanks(g);
        }

        startTick() {
            var self = this;
            this.lastTick = Date.now();
            this.tickTimer = timers.setInterval(function () {
                if (!self.ready || !self.state) return;
                if (self.thanks) {
                    if (Date.now() >= self.thanksUntil) self.leave();
                    else {
                        self.sync();
                        self.draw();
                    }
                    return;
                }
                var now = Date.now();
                var dt = now - self.lastTick;
                self.lastTick = now;
                if (dt < 0) dt = 0;
                if (dt > 50) dt = 50;
                Game.step(self.state, dt);
                self.sync();
                self.draw();
            }, 40);
        }

        stopTick() {
            if (this.tickTimer) {
                timers.clearInterval(this.tickTimer);
                this.tickTimer = null;
            }
        }

        open() {
            if (this.view) {
                var again = this;
                this.close(function () {
                    if (!again.view) again.open();
                    else again.exit({ noElementsOfSurprise: true });
                });
                return;
            }
            this.leaving = false;
            this.thanks = false;
            this.loadBests();
            this.notedDeath = false;
            this.state = Game.createRun(Math.random);
            var self = this;
            var views = jibo.face.views;
            var generation = ++this.generation;

            function label(id, text, x, y, size, color, width) {
                return {
                    type: 'Label', id: id, text: text, position: { x: x, y: y },
                    targetAnchor: { x: 0.5, y: 0.5 }, bounds: { width: width || 400, height: Math.ceil(size * 1.4) },
                    style: {
                        fontFamily: 'Proxima Nova Soft', fontSize: size,
                        fill: color || '#FFFFFF', align: 'center', fontWeight: 'bold'
                    }
                };
            }
            function button(id, x, y, w, h, onTap) {
                return {
                    type: 'Button', id: id, assets: [], position: { x: x, y: y },
                    hitArea: { x: 0, y: 0, width: w, height: h },
                    action: {
                        type: views.ActionData.CALLBACK,
                        data: {
                            callback: function () {
                                if (!self.ready || views.currentView !== view || view.inputLocked) return;
                                onTap();
                            }
                        }
                    }
                };
            }

            var cells = [];
            var col;
            var row;
            for (row = 0; row < ROWS; row++) {
                for (col = 0; col < COLS; col++) {
                    (function (c, r) {
                        cells.push(button(
                            'c' + c + 'r' + r,
                            c * CELL_W,
                            SKY_TOP + r * CELL_H,
                            CELL_W,
                            CELL_H,
                            function () { self.aim(c, r); }
                        ));
                    })(col, row);
                }
            }

            var view = views.createView('View', {
                viewConfig: {
                    type: 'View', id: 'interceptor', category: 'gui',
                    ignoreSwipeDown: true, transitionStageOnly: true
                },
                componentConfigs: [
                    label('score', '', 200, 24, 26, '#B6FF9A', 360),
                    label('best', '', 640, 24, 26, '#F3E2B0', 360),
                    label('wave', '', 1080, 24, 26, '#FFFFFF', 320),
                    label('message', '', 640, 50, 20, '#D5D8DE', 1100),
                    label('logo1', '', 286, 900, 34, '#FFFFFF', 400),
                    label('logo2', '', 286, 900, 34, '#FFFFFF', 400),
                    label('thanksTitle', '', 900, 900, 34, '#FFFFFF', 520),
                    label('thanksBody', '', 900, 900, 24, '#E8F1FA', 520),
                    label('thanksUrl', '', 900, 900, 26, '#7FD4FF', 520),
                    label('thanksCopy', '', 620, 900, 20, '#C5D0DC', 760),
                    label('thanksHint', '', 1134, 900, 18, '#FFE082', 260)
                ].concat(cells, [
                    button('again', 36, 656, 220, 56, function () { self.again(); }),
                    label('againLabel', 'Again', 146, 684, 24, '#D6FFB0', 200),
                    button('exit', 1024, 656, 220, 56, function () { self.showThanks(); }),
                    label('exitLabel', 'Exit', 1134, 684, 24, '#D6FFB0', 200)
                ])
            });
            this.view = view;
            view.viewStateStacked = true;
            view.addAction(views.ActionData.CALLBACK, {
                callback: function () { self.leave(); }
            }, true, false, views.GESTURE.SWIPE_DOWN);

            views.changeView({
                addView: view, transitionOpen: views.TRANSITION.IN, transitionClose: views.TRANSITION.OUT
            }, function () {
                if (self.generation !== generation || self.view !== view || self.leaving) return;
                self.ready = true;
                [jibo.jetstream.events.hjHeard, jibo.system.events.touchOn].forEach(function (event) {
                    var go = function () { self.leave(); };
                    event.on(go);
                    self.unlisten.push(function () { event.off(go); });
                });
                self.startTick();
                self.sync();
                self.draw();
                self.say('Interceptor. Tap the sky ahead of the missiles.');
            }, function () {
                if (self.generation === generation && self.view === view) self.leave();
            }, function () {
                if (self.generation !== generation || self.view !== view || self.leaving) return;
                self.ensureArt();
                self.sync();
                self.draw();
            });
        }

        showThanks() {
            if (this.thanks) {
                this.leave();
                return;
            }
            if (!this.view || this.leaving || this.closing) return;
            this.thanks = true;
            this.thanksUntil = Date.now() + 20000;
            this.say('Thank you for playing.');
            this.sync();
            this.draw();
            var self = this;
            this.thanksTimer = timers.setTimeout(function () { self.leave(); }, 20000);
        }

        fillThanks() {
            var hide = ['score', 'best', 'wave', 'message', 'againLabel'];
            var i;
            for (i = 0; i < hide.length; i++) {
                this.setLabel(hide[i], '');
                this.showPart(hide[i], 640, 900, false);
            }
            this.showPart('again', 36, 900, false);
            this.showPart('againLabel', 146, 900, false);
            this.showPart('exit', 1024, 656, true);
            this.showPart('exitLabel', 1134, 684, true);
            this.setLabel('logo1', 'SOCIAL PLAY');
            this.setLabel('logo2', 'SYSTEMS');
            this.setLabel('thanksTitle', 'Thank you for playing!');
            this.setLabel('thanksBody', 'See more of our games at');
            this.setLabel('thanksUrl', 'SocialPlaySystems.com');
            this.setLabel('thanksCopy', '(c) 2026 Social Play Systems, LLC. All rights reserved.');
            this.setLabel('thanksHint', 'Tap Exit to leave');
            this.showPart('logo1', 286, 196, true);
            this.showPart('logo2', 286, 242, true);
            this.showPart('thanksTitle', 900, 118, true);
            this.showPart('thanksBody', 900, 168, true);
            this.showPart('thanksUrl', 900, 500, true);
            this.showPart('thanksCopy', 620, 568, true);
            this.showPart('thanksHint', 1134, 620, true);
        }

        leave() {
            if (this.thanksTimer) {
                timers.clearTimeout(this.thanksTimer);
                this.thanksTimer = null;
            }
            if (!this.view || this.leaving || this.closing) return;
            this.leaving = true;
            this.ready = false;
            this.noteBest();
            this.exit({ noElementsOfSurprise: true });
        }

        destroy(done) { this.close(done); }

        close(done) {
            done = done || function () {};
            if (this.closing) { this.closing.then(function () { done(); }, done); return; }
            var self = this;
            var view = this.view;
            var views = jibo.face.views;
            this.ready = false;
            this.generation++;
            this.stopTick();
            this.unlisten.splice(0).forEach(function (off) { off(); });
            this.world = null;
            var silence = (env.stopSpeech ? env.stopSpeech(this) : null) || Promise.resolve();
            this.closing = silence.then(function () {
                return new Promise(function (resolve, reject) {
                    var finished = false;
                    var event = views.events.process;
                    var timer = timers.setTimeout(function () {
                        finish(new Error('interceptor_close_timeout'));
                    }, 2500);
                    function finish(error) {
                        if (finished) return;
                        finished = true;
                        timers.clearTimeout(timer);
                        event.off(attempt);
                        if (error) reject(error); else resolve();
                    }
                    function attempt() {
                        if (finished) return;
                        if (!view || view.state === 'destroyed') { finish(); return; }
                        var process = views._viewProcess;
                        if (process && (process.active || (process.processQueue && process.processQueue.length))) return;
                        if (views.currentView !== view) { finish(new Error('interceptor_view_covered')); return; }
                        views.changeView({ remove: true, transitionClose: views.TRANSITION.NONE }, function () {
                            if (view.state !== 'destroyed') { finish(new Error('interceptor_view_retained')); return; }
                            finish();
                        }, function () { finish(new Error('interceptor_view_close_failed')); });
                    }
                    event.on(attempt);
                    attempt();
                });
            }).then(function () {
                self.view = null;
                self.closing = null;
                if (env.releaseFocus) env.releaseFocus();
            });
            this.closing.then(function () { done(); }, done);
        }
    }
    return InterceptorSkill;
};

function drawField(g, state) {
    var i;
    g.beginFill(0xC9D4C4);
    for (i = 0; i < STARS.length; i++) {
        g.drawRect(STARS[i].x, STARS[i].y, STARS[i].w, STARS[i].w);
    }
    g.endFill();

    g.beginFill(0x07140C);
    g.drawRect(0, 618, 1280, 100);
    g.endFill();
    g.beginFill(0x163222);
    g.drawRect(0, 612, 1280, 8);
    g.endFill();

    for (i = 0; i < state.cities.length; i++) drawCity(g, Game.CITY_X[i], 632, !!state.cities[i], i);
    for (i = 0; i < state.batteries.length; i++) drawBattery(g, state.batteries[i]);

    for (i = 0; i < state.incoming.length; i++) {
        var missile = state.incoming[i];
        trace(g, missile.sx, missile.sy, missile.x, missile.y, missile.color, 3);
        g.lineStyle(0);
        g.beginFill(0xFFFFFF);
        g.drawCircle(missile.x, missile.y, 3);
        g.endFill();
    }

    for (i = 0; i < state.planes.length; i++) drawPlane(g, state.planes[i]);

    for (i = 0; i < state.shots.length; i++) {
        var shot = state.shots[i];
        trace(g, shot.sx, shot.sy, shot.x, shot.y, 0xE8FFF4, 2);
        g.lineStyle(0);
        g.beginFill(0xFFFFFF);
        g.drawCircle(shot.x, shot.y, 3);
        g.endFill();
        drawMark(g, shot.tx, shot.ty);
    }

    for (i = 0; i < state.booms.length; i++) {
        var boom = state.booms[i];
        var boomR = 10 + (1 - boom.life / boom.max) * 28;
        g.lineStyle(3, 0xFF5A36, 1);
        g.drawCircle(boom.x, boom.y, boomR);
        g.lineStyle(0);
    }

    for (i = 0; i < state.blasts.length; i++) {
        var blast = state.blasts[i];
        g.lineStyle(3, 0xFFF4CC, 1);
        g.drawCircle(blast.x, blast.y, Math.max(2, blast.r));
        if (blast.r > 16) {
            g.lineStyle(2, 0xFF9A3C, 1);
            g.drawCircle(blast.x, blast.y, blast.r * 0.62);
        }
        g.lineStyle(0);
    }
}

function trace(g, x0, y0, x1, y1, color, width) {
    if (typeof g.lineStyle !== 'function') return;
    g.lineStyle(width, color, 1);
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
}

function drawMark(g, x, y) {
    g.beginFill(0xE8FFF4);
    g.drawRect(x - 7, y - 1, 14, 2);
    g.drawRect(x - 1, y - 7, 2, 14);
    g.endFill();
}

var CITY_BLOCKS = [
    [[-44, 18, 28, 0], [-24, 22, 50, 0], [0, 16, 36, 1], [18, 22, 24, 1], [-16, 4, 64, 0]],
    [[-46, 12, 34, 0], [-32, 14, 56, 0], [-16, 14, 42, 1], [0, 16, 70, 0], [18, 14, 38, 1], [34, 12, 26, 0], [6, 3, 84, 0]],
    [[-44, 26, 24, 0], [-16, 32, 32, 0], [18, 24, 20, 1]],
    [[-46, 42, 22, 1], [-2, 22, 32, 0], [22, 22, 18, 1], [-34, 5, 46, 0], [-22, 4, 40, 0]],
    [[-42, 18, 30, 0], [-22, 24, 52, 1], [4, 18, 36, 0], [24, 16, 24, 1], [-14, 3, 76, 0]],
    [[-44, 14, 22, 0], [-28, 16, 36, 1], [-10, 20, 54, 0], [12, 16, 34, 1], [30, 14, 20, 0], [-4, 8, 66, 0]]
];

function drawCity(g, x, base, alive, index) {
    var blocks = CITY_BLOCKS[index] || CITY_BLOCKS[0];
    var i;
    if (index === 2) {
        g.beginFill(alive ? 0xF6E7BC : 0x3A3228);
        g.drawCircle(x, base - 40, 15);
        g.endFill();
    }
    for (i = 0; i < blocks.length; i++) {
        var block = blocks[i];
        var shade = !alive ? 0x322A22 : (block[3] ? 0xE4D09A : 0xF6E7BC);
        g.beginFill(shade);
        g.drawRect(x + block[0], base - block[2], block[1], block[2]);
        g.endFill();
        if (alive && block[1] >= 12 && block[2] >= 18) {
            drawWindows(g, x + block[0], base - block[2], block[1], block[2]);
        }
    }
}

function drawWindows(g, left, top, width, height) {
    g.beginFill(0x1C140C);
    var x;
    var y;
    for (y = top + 5; y < top + height - 7; y += 8) {
        for (x = left + 3; x < left + width - 5; x += 7) {
            g.drawRect(x, y, 3, 4);
        }
    }
    g.endFill();
}

function drawBattery(g, battery) {
    var color = 0xC5CED6;
    if (!battery.alive) color = 0x4A2424;
    else if (battery.ammo <= 0) color = 0x5C656C;
    g.beginFill(color);
    g.drawRect(battery.x - 32, 600, 64, 26);
    g.drawRect(battery.x - 10, 590, 20, 12);
    g.endFill();
    if (!battery.alive) return;
    var row;
    var col;
    var n = 0;
    for (row = 0; row < 2; row++) {
        for (col = 0; col < 5; col++) {
            g.beginFill(n < battery.ammo ? 0x9CFF8A : 0x1B2820);
            g.drawRect(battery.x - 20 + col * 8, 578 + row * 7, 6, 4);
            g.endFill();
            n++;
        }
    }
}

function drawPlane(g, plane) {
    g.beginFill(0xE6E8EC);
    g.drawRect(plane.x - 18, plane.y - 3, 36, 6);
    g.drawRect(plane.x - 4, plane.y - 12, 8, 24);
    g.endFill();
}
