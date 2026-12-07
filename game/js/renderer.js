/* renderer.js —— 场景视差、天气分层、角色精灵动画（关键姿势+程序化补间）、HUD同步（2.0） */
(function () {
  "use strict";
  var META = window.SPRITE_META;
  var W = 1280, H = 720;

  var Renderer = { shakeX: 0, shakeY: 0, camImpact: 0, camZoom: 1 };
  window.Renderer = Renderer;

  function spriteFor(f) {
    var id = f.id, s = f.state;
    if (s === "walk") {
      var ph = Math.floor(f.animT * 5.2) % 2;
      return id + (ph === 0 ? "_walk_a" : "_walk_b");
    }
    if (s === "back") {
      /* 后退专用姿势：有专用帧用专用帧，否则镜像行走B帧+后倾补间 */
      if (META.sprites[id + "_back"]) return id + "_back";
      var pb = Math.floor(f.animT * 4.6) % 2;
      return id + (pb === 0 ? "_walk_b" : "_walk_a");
    }
    if (s === "run") return id + "_run";
    if (s === "jump" || s === "air") {
      if (s === "air") return id + "_atk3";
      return META.sprites[id + "_jump"] ? id + "_jump" : id + "_atk3";
    }
    if (s === "land") return META.sprites[id + "_land"] ? id + "_land" : id + "_block";
    if (s === "atk1") {
      /* 多段攻击关键姿势：前摇用旧帧、判定窗用新帧（若有） */
      if (META.sprites[id + "_atk1b"] && f.move && f.move.hits && f.stateT >= f.move.hits[0].t0) return id + "_atk1b";
      return id + "_atk1";
    }
    if (s === "atk2") {
      if (META.sprites[id + "_atk2b"] && f.move && f.move.hits && f.stateT >= f.move.hits[0].t0) return id + "_atk2b";
      return id + "_atk2";
    }
    if (s === "atk2c") return id + "_atk1";
    if (s === "atk3") {
      /* 三段终结：第二判定窗用终结帧（若有） */
      if (META.sprites[id + "_atk3b"] && f.move && f.move.hits && f.move.hits.length > 1 && f.stateT >= f.move.hits[1].t0) return id + "_atk3b";
      return id + "_atk3";
    }
    if (s === "block") return id + "_block";
    if (s === "hit") return id + "_hit";
    if (s === "down") return META.sprites[id + "_down"] ? id + "_down" : id + "_defeat";
    if (s === "special") return id + "_special";
    if (s === "victory") return id + "_victory";
    if (s === "defeat") return id + "_defeat";
    if (s === "rage") return id + "_rage";
    if (s === "dodge") {
      if (META.sprites[id + "_dodge"]) return id + "_dodge";
      return id + "_run";
    }
    return id + "_idle";
  }

  function poseTransform(f, time) {
    var t = f.stateT, s = f.state;
    var dx = 0, dy = 0, rot = 0, sx = 1, sy = 1, alpha = 1;
    if (s === "idle" || s === "block" || s === "victory") {
      var br = Math.sin(time * 2.4 + (f.id === "sun" ? 0 : 1.7));
      sy = 1 + br * 0.012; sx = 1 - br * 0.006;
      dy = br * 1.5;
    } else if (s === "walk") {
      dy = -Math.abs(Math.sin(f.animT * 8)) * 5;
      rot = Math.sin(f.animT * 8) * 0.02;
    } else if (s === "back") {
      dy = -Math.abs(Math.sin(f.animT * 7)) * 4;
      rot = -0.05;   // 后倾
    } else if (s === "run") {
      dy = -Math.abs(Math.sin(f.animT * 11)) * 8;
      rot = 0.07 * (f.vx * f.facing >= 0 ? 1 : -0.5);
    } else if (s === "atk1" || s === "atk2c") {
      var k = Math.min(1, t / 0.1);
      dx = f.facing * 26 * Math.sin(Math.min(1, t / 0.34) * Math.PI);
      rot = f.facing * 0.05 * k;
    } else if (s === "atk2") {
      var wind = Math.min(1, t / 0.26);
      var strike = Math.max(0, Math.min(1, (t - 0.26) / 0.14));
      dx = f.facing * (-14 * wind + 46 * strike);
      rot = f.facing * (-0.08 * wind + 0.14 * strike);
      dy = -8 * wind + 10 * strike;
    } else if (s === "atk3") {
      rot = f.facing * 0.1 * Math.sin(Math.min(1, t / 0.5) * Math.PI * 2);
      dx = f.facing * 30 * Math.sin(Math.min(1, t / 0.5) * Math.PI);
    } else if (s === "air") {
      rot = f.facing * 0.12;
    } else if (s === "hit") {
      rot = -f.facing * 0.1 * Math.max(0, 1 - t / 0.3);
      dx = -f.facing * 6 * Math.max(0, 1 - t / 0.25);
    } else if (s === "down") {
      rot = -f.facing * 0.22;
      dy = 6;
      alpha = f.downInvuln > 0 && Math.floor(time * 20) % 2 === 0 ? 0.6 : 1;
    } else if (s === "land") {
      var lk = Math.min(1, t / 0.14);
      sy = 0.92 + 0.08 * lk; sx = 1.06 - 0.06 * lk;
      dy = 4 * (1 - lk);
    } else if (s === "special") {
      var charge = Math.min(1, t / 0.55);
      var after = Math.max(0, t - 0.55);
      dx = f.facing * (-10 * charge + 34 * Math.min(1, after / 0.2));
      var glow = 1 + 0.03 * Math.sin(time * 30) * charge;
      sx = glow; sy = glow;
      rot = f.facing * (-0.04 * charge + 0.08 * Math.min(1, after / 0.2));
    } else if (s === "dodge") {
      alpha = 0.55 + 0.25 * Math.sin(time * 40);
      rot = -f.facing * 0.12;
    } else if (s === "rage") {
      var shake = Math.sin(time * 50) * 2.5;
      dx = shake; sy = 1 + 0.04 * Math.sin(time * 14);
    } else if (s === "defeat") {
      dy = 2; rot = -f.facing * 0.03;
    } else if (s === "jump") {
      rot = f.facing * 0.04 * Math.max(-1, Math.min(1, f.vy / 700));
    }
    return { dx: dx, dy: dy, rot: rot, sx: sx, sy: sy, alpha: alpha };
  }

  function drawFighter(ctx, f, time) {
    var key = spriteFor(f);
    var info = META.sprites[key], img = window.Assets.images[key];
    if (!img || !info) return;
    var rel = info.relScale || 1;
    var scale = (250 / META.targetH) * rel;
    var dw = info.w * scale, dh = info.h * scale;
    var pt = poseTransform(f, time);
    var anchorX = info.anchorX * scale;

    ctx.save();
    var shAlpha = 0.35 * Math.max(0.25, 1 - (window.FIGHT_CONST.GROUND_Y - f.y) / 400);
    ctx.globalAlpha = shAlpha;
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.ellipse(f.x, window.FIGHT_CONST.GROUND_Y + 10, 60 * rel + 14, 12, 0, 0, 6.283);
    ctx.fill();
    ctx.restore();

    /* 雨天地面倒影（简化镜像淡影） */
    if (window.Weather && (Weather.mode === "rain" || Weather.mode === "downpour")) {
      ctx.save();
      ctx.translate(f.x + pt.dx, window.FIGHT_CONST.GROUND_Y + 12);
      ctx.scale(f.facing, -0.35);
      ctx.globalAlpha = Weather.mode === "downpour" ? 0.14 : 0.09;
      ctx.drawImage(img, -anchorX, -dh, dw, dh);
      ctx.restore();
    }

    ctx.save();
    ctx.translate(f.x + pt.dx, f.y + pt.dy);
    ctx.scale(f.facing, 1);
    ctx.rotate(pt.rot * f.facing);
    ctx.scale(pt.sx, pt.sy);
    ctx.globalAlpha = pt.alpha;

    if (f.hurtFlash > 0) ctx.filter = "brightness(2.1) saturate(0.6)";
    else if ((f.invuln > 0 || f.downInvuln > 0) && Math.floor(time * 30) % 2 === 0) ctx.globalAlpha *= 0.55;

    var auraR = 110 * rel + 8 * Math.sin(time * 3);
    var g = ctx.createRadialGradient(0, -dh * 0.5, 10, 0, -dh * 0.5, auraR);
    if (f.id === "sun") {
      g.addColorStop(0, "rgba(255,205,90," + (0.16 + 0.05 * Math.sin(time * 2.2)) + ")");
      g.addColorStop(1, "rgba(255,180,60,0)");
    } else {
      var base = f.rage ? 0.30 : 0.16;
      g.addColorStop(0, "rgba(150,60,230," + (base + 0.07 * Math.sin(time * 3.1)) + ")");
      g.addColorStop(1, "rgba(90,20,160,0)");
    }
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, -dh * 0.5, auraR, 0, 6.283); ctx.fill();
    ctx.restore();

    ctx.drawImage(img, -anchorX, -dh, dw, dh);
    ctx.filter = "none";
    ctx.restore();

    if (Math.random() < (f.id === "hades" && f.rage ? 0.5 : 0.16)) {
      var px = f.x + (Math.random() * 90 - 45), py = f.y - Math.random() * 220 * rel;
      if (f.id === "sun") FX.trail(px, py, ["#ffe9a0", "#ffcf5e"]);
      else FX.trail(px, py, f.rage ? ["#e2a6ff", "#c26bff", "#8a2fd6"] : ["#8a2fd6", "#5e1f8a"]);
    }
    if (f.state === "special" && f.stateT < 0.55) {
      var cx = f.x + f.facing * 70, cy = f.y - 150;
      for (var i = 0; i < 3; i++) {
        var a = Math.random() * 6.283, r = 90 + Math.random() * 60;
        FX.particles.push({
          x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r,
          vx: -Math.cos(a) * r * 2.4, vy: -Math.sin(a) * r * 2.4,
          life: 0.32, t: 0, r: 3, color: f.id === "sun" ? "#ffcf5e" : "#c26bff", grav: 0, glow: true
        });
      }
    }
  }

  Renderer.draw = function (game, ctx, time) {
    var camX = (game.sun.x + game.hades.x) / 2 - W / 2;
    camX = Math.max(-60, Math.min(60, camX * 0.12));
    var sx = this.shakeX, sy = this.shakeY;
    var sceneDef = window.Scenes ? Scenes.def() : null;

    /* Camera Impact：短暂推镜 */
    var zoom = 1 + this.camImpact * 0.06 + (game.introZoom || 0);
    ctx.save();
    if (zoom !== 1) {
      ctx.translate(W / 2, H * 0.62);
      ctx.scale(zoom, zoom);
      ctx.translate(-W / 2, -H * 0.62);
    }

    // 远景背景（视差 0.3）
    var bg = window.Scenes ? Scenes.bgImage() : window.Assets.images.arena;
    ctx.save();
    ctx.translate(sx * 0.4, sy * 0.4);
    if (bg) {
      var bw = 1600, bh = 900;
      var scale = Math.max(W / bw, H / bh) * 1.06;
      var dw = bw * scale, dh = bh * scale;
      ctx.drawImage(bg, (W - dw) / 2 - camX * 0.3, H - dh, dw, dh);
    } else {
      ctx.fillStyle = "#1a1026"; ctx.fillRect(0, 0, W, H);
    }
    /* 场景色调层 */
    if (sceneDef && sceneDef.tint) {
      ctx.fillStyle = sceneDef.tint;
      ctx.fillRect(0, 0, W, H);
    }
    /* 远景闪电枝 */
    if (window.Weather) Weather.drawSky(ctx);
    ctx.restore();

    // 中景程序化装饰：两侧能量光柱（视差 0.6；寒霜/雷雨/决战换色）
    ctx.save();
    ctx.translate(-camX * 0.6 + sx * 0.7, sy * 0.7);
    ctx.globalCompositeOperation = "lighter";
    var pulse = 0.5 + 0.5 * Math.sin(time * 1.4);
    var leftCol = "255,200,80", rightCol = "140,60,220";
    if (sceneDef) {
      if (Scenes.current === "frost") { leftCol = "150,200,255"; rightCol = "100,150,255"; }
      else if (Scenes.current === "storm") { leftCol = "120,140,200"; rightCol = "90,110,190"; }
      else if (Scenes.current === "ragnarok") { leftCol = "180,80,220"; rightCol = "120,30,180"; }
    }
    var gl = ctx.createLinearGradient(0, 120, 0, 640);
    gl.addColorStop(0, "rgba(" + leftCol + ",0)");
    gl.addColorStop(1, "rgba(" + leftCol + "," + (0.10 + 0.06 * pulse) + ")");
    ctx.fillStyle = gl; ctx.fillRect(60, 120, 130, 520);
    var gr = ctx.createLinearGradient(0, 120, 0, 640);
    gr.addColorStop(0, "rgba(" + rightCol + ",0)");
    gr.addColorStop(1, "rgba(" + rightCol + "," + (0.12 + 0.07 * (1 - pulse)) + ")");
    ctx.fillStyle = gr; ctx.fillRect(1090, 120, 130, 520);
    ctx.restore();

    // 环境浮尘 + 地面积水 + 魔法阵
    ctx.save(); ctx.translate(sx, sy);
    if (!sceneDef || sceneDef.ambient === "gold" || sceneDef.ambient === "dim") FX.drawAmbient(ctx);
    if (window.Weather) Weather.drawGround(ctx);
    FX.drawGround(ctx);

    var order = game.sun.y <= game.hades.y ? [game.hades, game.sun] : [game.sun, game.hades];
    drawFighter(ctx, order[0], time);
    drawFighter(ctx, order[1], time);

    Combat.drawProjectiles(ctx, time);
    FX.draw(ctx);
    /* 降水前景层 */
    if (window.Weather) Weather.draw(ctx);
    ctx.restore();

    // 前景暗角
    var vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, Scenes.current === "ragnarok" ? "rgba(8,2,16,.62)" : "rgba(5,2,10,.5)");
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);

    // 地面基准线微光（按场景换色）
    ctx.save();
    ctx.globalAlpha = 0.25;
    var fl = ctx.createLinearGradient(0, 628, 0, 660);
    fl.addColorStop(0, sceneDef ? sceneDef.groundGlow : "rgba(255,220,140,.35)");
    fl.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fl; ctx.fillRect(0, 628, W, 32);
    ctx.restore();

    /* 闪电环境亮度（最上层） */
    if (window.Weather) Weather.drawFlash(ctx);

    /* 决战开场黑幕 */
    if (game.introDark > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, game.introDark);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    ctx.restore(); // zoom
  };

  /* HUD 同步 */
  var el = {};
  ["hp-sun", "hp-hades", "hp-sun-lag", "hp-hades-lag", "energy-sun", "energy-hades", "timer", "ai-state",
   "combo-box", "combo-num", "special-hint", "special-status", "rage-tag", "low-hp-vignette",
   "energy-label", "score-sun", "score-hades", "round-label", "scene-label"].forEach(function (id) { el[id] = document.getElementById(id); });
  var lastCombo = 0;

  Renderer.syncHUD = function (game) {
    var sun = game.sun, hades = game.hades;
    var sp = Math.max(0, sun.hp / sun.maxHp * 100), hp = Math.max(0, hades.hp / hades.maxHp * 100);
    el["hp-sun"].style.width = sp + "%";
    el["hp-hades"].style.width = hp + "%";
    el["hp-sun-lag"].style.width = sp + "%";
    el["hp-hades-lag"].style.width = hp + "%";
    el["hp-sun"].parentElement.classList.toggle("low", sp <= 30);
    el["hp-hades"].parentElement.classList.toggle("low", hp <= 30);
    el["energy-sun"].style.width = sun.energy + "%";
    el["energy-sun"].parentElement.classList.toggle("full", sun.energy >= 100);
    if (el["energy-hades"]) {
      el["energy-hades"].style.width = hades.energy + "%";
      el["energy-hades"].parentElement.classList.toggle("full", hades.energy >= 100 && hades.specialCd <= 0);
    }
    var t = Math.ceil(game.timer);
    el["timer"].textContent = t;
    el["timer"].classList.toggle("urgent", t <= 15);
    el["ai-state"].textContent = game.ai.label;
    el["rage-tag"].classList.toggle("hidden", !hades.rage);
    if (sun.comboCount >= 2) {
      el["combo-box"].classList.remove("hidden");
      if (sun.comboCount !== lastCombo) {
        el["combo-num"].textContent = sun.comboCount;
        el["combo-box"].classList.remove("pop");
        void el["combo-box"].offsetWidth;
        el["combo-box"].classList.add("pop");
      }
    } else el["combo-box"].classList.add("hidden");
    lastCombo = sun.comboCount;
    var ready = sun.energy >= 100;
    el["special-hint"].classList.toggle("ready", ready);
    el["special-status"].textContent = ready ? "太阳审判 就绪！" : "神力 " + Math.floor(sun.energy) + "%";
    el["low-hp-vignette"].classList.toggle("hidden", !(sp <= 25 && game.phase === "fight"));
    /* BO3 比分与局数 */
    if (el["score-sun"]) el["score-sun"].textContent = game.score ? game.score.sun : 0;
    if (el["score-hades"]) el["score-hades"].textContent = game.score ? game.score.hades : 0;
    if (el["round-label"]) {
      el["round-label"].textContent = game.mode === "practice" ? "练习模式" :
        ("ROUND " + (game.roundNum || 1) + (game.roundNum >= 3 ? " · FINAL" : ""));
    }
    if (el["scene-label"] && window.Scenes) el["scene-label"].textContent = Scenes.def().name;
  };
})();