/* combat.js —— 命中判定、伤害结算（连招递减）、必杀弹体、终结演出、连击统计（2.0） */
(function () {
  "use strict";
  var Combat = { projectiles: [] };
  window.Combat = Combat;

  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  Combat.reset = function () { this.projectiles.length = 0; };

  function applyDamage(game, attacker, defender, dmg, kb, stun, opts) {
    opts = opts || {};
    var dir = defender.x >= attacker.x ? 1 : -1;
    /* 2.0 连招伤害递减（首击全额；HUD连击数仍按真实命中计） */
    var isHeavy = !!opts.big;
    var scale = window.FIGHT_CONST.comboScale(attacker.comboCount + 1, isHeavy);
    var scaledDmg = Math.max(1, Math.round(dmg * scale));
    var res = defender.takeHit(scaledDmg, kb, stun, dir, opts);
    var hx = defender.x - dir * 30, hy = defender.y - 150;
    if (res === "hit") {
      attacker.stats.dealt += scaledDmg; attacker.stats.hits++;
      attacker.comboCount++; attacker.comboTimer = 1.6;
      attacker.stats.maxCombo = Math.max(attacker.stats.maxCombo, attacker.comboCount);
      attacker.lastHitLanded = true;
      /* 能量：太阳神命中攒能（保留）；哈迪斯命中/反击攒冥界能量（2.0新增） */
      if (attacker.id === "sun") attacker.energy = Math.min(100, attacker.energy + scaledDmg * 1.15);
      else {
        var gain = scaledDmg * 1.0;
        if (attacker.counterWindow > 0) gain += 8;   // 反击成功额外能量
        if (attacker.rage) gain *= 1.25;
        attacker.energy = Math.min(100, attacker.energy + gain);
      }
      var gold = attacker.id === "sun";
      if (gold) { FX.gold(hx, hy, opts.big ? 34 : 16, opts.big ? 460 : 300); FX.ring(hx, hy, "#ffcf5e", opts.big ? 170 : 90); }
      else { FX.dark(hx, hy, opts.big ? 34 : 16, opts.big ? 460 : 300); FX.ring(hx, hy, "#a44fe0", opts.big ? 170 : 90); }
      FX.floatText(hx, hy - 60, "-" + scaledDmg, gold ? "#ffd977" : "#cf9bff", opts.big ? 34 : 26);
      /* 2.0 音效层次：技能命中/重击/轻击分开 */
      if (opts.skill) AudioMan.play("hit_skill", 1);
      else AudioMan.play(opts.big ? "hit_heavy" : (dmg <= 7 ? "hit_light" : "hit"), opts.big ? 1 : 0.85);
      game.shake(opts.big ? 10 : 5, opts.big ? 0.3 : 0.16);
      game.hitstop(opts.big ? 0.09 : 0.045);
      /* 2.0 Camera Impact：终结技命中镜头冲击 */
      if (opts.finisher) {
        game.cameraImpact(0.9);
        game.hitstop(0.16);
        game.shake(14, 0.45);
        FX.flash(gold ? "#fff2c8" : "#e0c8ff", 0.35, 0.55);
        FX.floatText(hx, hy - 110, gold ? "太阳终结！" : "冥界终结！", gold ? "#ffe9a0" : "#d9b0ff", 40);
        AudioMan.play("finisher", 1);
        AudioMan.duck(1.4);
      }
      /* 强制倒地脱离提示 */
      if (defender.state === "down") {
        FX.floatText(defender.x, defender.y - 260, "脱离！", "#9fe8ff", 24);
      }
    } else if (res === "block") {
      FX.ring(hx, hy, defender.id === "sun" ? "#ffe9a0" : "#b06ae0", 70, 0.3);
      FX.floatText(hx, hy - 50, "格挡", "#cfc4e6", 20);
      AudioMan.play("block", 0.9);
      attacker.lastHitLanded = false;
      game.shake(2, 0.1);
    } else {
      attacker.lastHitLanded = false;
    }
    if (defender.ko) game.onKO(attacker, defender);
    return res;
  }
  Combat.applyDamage = applyDamage;

  function spawnSpecial(game, f) {
    var gold = f.id === "sun";
    var px = f.x + f.facing * 90;
    Combat.projectiles.push({
      owner: f, x: px, y: f.y - 150, vx: f.facing * 760,
      w: gold ? 150 : 160, h: gold ? 170 : 180,
      dmg: gold ? 26 : 24, kb: 520, stun: 0.75,
      gold: gold, t: 0, life: 1.6, hit: false,
      rage: f.rage, finisher: !!f.finishingMove
    });
    FX.magicCircle(f.x, f.y + 6, gold ? "sun" : "hades", 1.5, 190);
    FX.flash(gold ? "#ffe9b0" : "#3a1060", 0.3, gold ? 0.4 : 0.5);
    FX.ring(px, f.y - 150, gold ? "#ffcf5e" : "#a44fe0", 200, 0.5);
    AudioMan.play(gold ? "special_sun" : "special_hades", 1);
    AudioMan.duck(1.2);                       // 2.0 必杀 ducking
    game.shake(9, 0.4);
    game.showAnnounce(gold ? "太 阳 审 判" : "冥 界 审 判", 0.8);
  }
  Combat.spawnSpecial = spawnSpecial;

  Combat.update = function (game, dt) {
    var sun = game.sun, hades = game.hades;
    [[sun, hades], [hades, sun]].forEach(function (pair) {
      var atk = pair[0], def = pair[1];
      var hb = atk.activeHitbox();
      if (!hb) return;
      if (overlap(hb, def.hurtbox())) {
        atk.hitDone[hb.idx] = true;
        var big = atk.state === "atk2" || hb.data.dmg >= 9;
        applyDamage(game, atk, def, hb.data.dmg, hb.data.kb, hb.data.stun, { big: big });
      }
    });
    [sun, hades].forEach(function (f) {
      if (f.state === "special" && f.move && !f._specialFired && f.stateT >= f.move.releaseAt) {
        f._specialFired = true;
        spawnSpecial(game, f);
      }
      if (f.state !== "special") f._specialFired = false;
    });
    for (var i = this.projectiles.length - 1; i >= 0; i--) {
      var p = this.projectiles[i];
      p.t += dt; p.x += p.vx * dt;
      var target = p.owner === sun ? hades : sun;
      if (p.gold) FX.trail(p.x - Math.sign(p.vx) * 40, p.y + (Math.random() * 60 - 30), ["#ffe9a0", "#ffcf5e", "#ff9d2e"]);
      else FX.trail(p.x - Math.sign(p.vx) * 40, p.y + (Math.random() * 60 - 30), ["#c26bff", "#8a2fd6", "#e2a6ff"]);
      var box = { x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h };
      if (!p.hit && overlap(box, target.hurtbox())) {
        p.hit = true;
        var dmg = p.dmg + (p.rage ? 6 : 0);
        var res = applyDamage(game, p.owner, target, dmg, p.kb, p.stun,
          { big: true, launch: true, skill: true, finisher: p.finisher });
        if (p.gold) { FX.gold(p.x, p.y, 60, 620, { life: 1 }); FX.flash("#ffe9b0", 0.25, 0.45); }
        else { FX.dark(p.x, p.y, 60, 620, { life: 1 }); FX.flash("#2a0850", 0.3, 0.5); }
        FX.ring(p.x, p.y, p.gold ? "#ffcf5e" : "#a44fe0", 260, 0.6);
        if (res === "hit") { this.projectiles.splice(i, 1); continue; }
      }
      if (p.t > p.life || p.x < -120 || p.x > 1400) this.projectiles.splice(i, 1);
    }
  };

  Combat.drawProjectiles = function (ctx, time) {
    for (var i = 0; i < this.projectiles.length; i++) {
      var p = this.projectiles[i];
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.globalCompositeOperation = "lighter";
      var pulse = 1 + 0.12 * Math.sin(time * 22);
      var R = (p.gold ? 78 : 84) * pulse * (p.finisher ? 1.18 : 1);
      var g = ctx.createRadialGradient(0, 0, 4, 0, 0, R);
      if (p.gold) {
        g.addColorStop(0, "rgba(255,250,220,.98)");
        g.addColorStop(0.35, "rgba(255,205,90,.9)");
        g.addColorStop(0.75, "rgba(255,140,30,.45)");
        g.addColorStop(1, "rgba(255,120,20,0)");
      } else {
        g.addColorStop(0, "rgba(240,210,255,.95)");
        g.addColorStop(0.35, "rgba(160,70,230,.9)");
        g.addColorStop(0.75, "rgba(80,20,140,.5)");
        g.addColorStop(1, "rgba(40,5,80,0)");
      }
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.283); ctx.fill();
      var spikes = p.gold ? 10 : 7;
      ctx.strokeStyle = p.gold ? "rgba(255,220,120,.8)" : "rgba(190,110,255,.8)";
      ctx.lineWidth = 3;
      for (var s = 0; s < spikes; s++) {
        var a = time * (p.gold ? 4 : -5) + s / spikes * 6.283;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * R * 0.5, Math.sin(a) * R * 0.5);
        ctx.lineTo(Math.cos(a) * R * 1.15, Math.sin(a) * R * 1.15);
        ctx.stroke();
      }
      ctx.restore();
    }
  };
})();