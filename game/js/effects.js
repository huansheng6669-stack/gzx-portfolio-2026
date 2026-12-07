/* effects.js —— 粒子 / 冲击波 / 魔法阵 / 环境特效（Canvas 2D 程序化渲染） */
(function () {
  "use strict";
  var FX = { particles: [], rings: [], circles: [], floats: [], flashes: [], ambient: [], time: 0 };
  window.FX = FX;

  var GOLD = ["#ffe9a0", "#ffcf5e", "#ff9d2e", "#fff6d8"];
  var DARK = ["#c26bff", "#8a2fd6", "#5e1f8a", "#e2a6ff"];

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }

  FX.reset = function () {
    this.particles.length = 0; this.rings.length = 0; this.circles.length = 0;
    this.floats.length = 0; this.flashes.length = 0; this.time = 0;
    this.ambient.length = 0;
    for (var i = 0; i < 46; i++) {
      var gold = i < 24;
      this.ambient.push({
        x: gold ? rnd(0, 660) : rnd(620, 1280),
        y: rnd(60, 690), r: rnd(1.2, 3.4),
        vy: rnd(-14, -4), vx: rnd(-6, 6),
        gold: gold, ph: rnd(0, 6.28), sp: rnd(0.6, 1.6)
      });
    }
  };

  FX.burst = function (x, y, palette, n, speed, opts) {
    opts = opts || {};
    for (var i = 0; i < n; i++) {
      var ang = opts.angle != null ? opts.angle + rnd(-opts.spread || -0.6, opts.spread || 0.6) : rnd(0, Math.PI * 2);
      var sp = rnd(speed * 0.35, speed);
      this.particles.push({
        x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - (opts.up || 0),
        life: rnd(0.25, opts.life || 0.7), t: 0,
        r: rnd(2, opts.size || 6), color: pick(palette),
        grav: opts.grav == null ? 320 : opts.grav, glow: true
      });
    }
  };
  FX.gold = function (x, y, n, speed, opts) { this.burst(x, y, GOLD, n, speed, opts); };
  FX.dark = function (x, y, n, speed, opts) { this.burst(x, y, DARK, n, speed, opts); };

  FX.trail = function (x, y, palette) {
    this.particles.push({
      x: x + rnd(-8, 8), y: y + rnd(-8, 8), vx: rnd(-25, 25), vy: rnd(-55, -12),
      life: rnd(0.3, 0.65), t: 0, r: rnd(1.5, 4), color: pick(palette), grav: -40, glow: true
    });
  };

  FX.ring = function (x, y, color, maxR, life) {
    this.rings.push({ x: x, y: y, color: color, maxR: maxR || 120, life: life || 0.45, t: 0 });
  };

  /* 地面魔法阵：sun=太阳神纹 / hades=冥界法阵 */
  FX.magicCircle = function (x, y, kind, life, maxR) {
    this.circles.push({ x: x, y: y, kind: kind, life: life || 1.4, t: 0, maxR: maxR || 150 });
  };

  FX.flash = function (color, life, alpha) {
    this.flashes.push({ color: color, life: life || 0.22, t: 0, alpha: alpha || 0.5 });
  };

  FX.floatText = function (x, y, text, color, size) {
    this.floats.push({ x: x, y: y, text: text, color: color, size: size || 26, life: 0.9, t: 0 });
  };

  FX.update = function (dt) {
    this.time += dt;
    var i, p;
    for (i = this.particles.length - 1; i >= 0; i--) {
      p = this.particles[i]; p.t += dt;
      if (p.t >= p.life) { this.particles.splice(i, 1); continue; }
      p.vy += p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    }
    for (i = this.rings.length - 1; i >= 0; i--) { p = this.rings[i]; p.t += dt; if (p.t >= p.life) this.rings.splice(i, 1); }
    for (i = this.circles.length - 1; i >= 0; i--) { p = this.circles[i]; p.t += dt; if (p.t >= p.life) this.circles.splice(i, 1); }
    for (i = this.floats.length - 1; i >= 0; i--) { p = this.floats[i]; p.t += dt; p.y -= 46 * dt; if (p.t >= p.life) this.floats.splice(i, 1); }
    for (i = this.flashes.length - 1; i >= 0; i--) { p = this.flashes[i]; p.t += dt; if (p.t >= p.life) this.flashes.splice(i, 1); }
    for (i = 0; i < this.ambient.length; i++) {
      p = this.ambient[i];
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.y < 40) { p.y = 700; p.x = p.gold ? rnd(0, 660) : rnd(620, 1280); }
      if (p.x < -10) p.x = 1290; if (p.x > 1290) p.x = -10;
    }
  };

  FX.drawAmbient = function (ctx) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (var i = 0; i < this.ambient.length; i++) {
      var p = this.ambient[i];
      var a = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(this.time * p.sp + p.ph));
      ctx.globalAlpha = a;
      ctx.fillStyle = p.gold ? "#ffd977" : "#b06ae0";
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  };

  FX.drawGround = function (ctx) {
    // 魔法阵画在角色脚下（角色之前）
    for (var i = 0; i < this.circles.length; i++) {
      var c = this.circles[i];
      var k = c.t / c.life;
      var r = c.maxR * Math.min(1, k * 3);
      var alpha = k < 0.8 ? 0.85 : 0.85 * (1 - (k - 0.8) / 0.2);
      var gold = c.kind === "sun";
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(1, 0.32); // 透视压扁
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = gold ? "#ffcf5e" : "#a44fe0";
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.283); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, 6.283); ctx.stroke();
      ctx.lineWidth = 1.6;
      var rot = this.time * (gold ? 1.2 : -1.5);
      var n = gold ? 12 : 7;
      for (var s = 0; s < n; s++) {
        var a1 = rot + s / n * 6.283;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a1) * r * 0.72, Math.sin(a1) * r * 0.72);
        ctx.lineTo(Math.cos(a1) * r, Math.sin(a1) * r);
        ctx.stroke();
      }
      // 内接多边形
      ctx.beginPath();
      var m = gold ? 8 : 5;
      for (var v = 0; v <= m; v++) {
        var av = -rot * 0.7 + v / m * 6.283;
        var px = Math.cos(av) * r * 0.72, py = Math.sin(av) * r * 0.72;
        if (v === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      var g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, gold ? "rgba(255,210,110,.5)" : "rgba(160,70,230,.5)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.283); ctx.fill();
      ctx.restore();
    }
  };

  FX.draw = function (ctx) {
    var i, p, k;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (i = 0; i < this.particles.length; i++) {
      p = this.particles[i]; k = 1 - p.t / p.life;
      ctx.globalAlpha = Math.max(0, k);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.5 + 0.5 * k), 0, 6.283); ctx.fill();
    }
    for (i = 0; i < this.rings.length; i++) {
      p = this.rings[i]; k = p.t / p.life;
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.strokeStyle = p.color; ctx.lineWidth = 5 * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.maxR * k, 0, 6.283); ctx.stroke();
    }
    ctx.restore();
    // 浮动文字（伤害数字）
    for (i = 0; i < this.floats.length; i++) {
      p = this.floats[i]; k = 1 - p.t / p.life;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, k * 1.6));
      ctx.font = "900 " + p.size + "px 'Microsoft YaHei', sans-serif";
      ctx.textAlign = "center";
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,.75)";
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }
    // 全屏闪光
    for (i = 0; i < this.flashes.length; i++) {
      p = this.flashes[i]; k = 1 - p.t / p.life;
      ctx.save(); ctx.globalAlpha = p.alpha * k; ctx.fillStyle = p.color;
      ctx.fillRect(0, 0, 1280, 720); ctx.restore();
    }
  };
})();