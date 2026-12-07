/* weather.js —— 2.0 天气系统：雨/雪/暴雨粒子 + 闪电 + 积水反射水花
   约束：全局粒子预算、对象池复用、场景切换清理、低性能自动降级 */
(function () {
  "use strict";
  var W = 1280, H = 720, GROUND = 620;

  var Weather = {
    mode: "none",          // none | snow | rain | downpour
    drops: [],             // 对象池（雨滴/雪花共用）
    splashes: [],          // 落地水花池
    poolSize: 0,
    budget: 240,           // 当前粒子预算（按模式与性能调整）
    quality: 1,            // 1 全效 / 0.5 降级
    wind: 0, windTarget: 0, windT: 0,
    lightning: { t: 0, next: 4, flash: 0, boltX: 0, boltSeed: 0 },
    puddlePhase: 0,
    _fpsAcc: 0, _fpsN: 0, _fpsTimer: 0,
    sceneDef: null
  };
  window.Weather = Weather;

  var MODE_CONF = {
    none:     { count: 0,   speed: 0,    len: 0,  drift: 0,  splash: false, lightning: 0 },
    snow:     { count: 130, speed: 90,   len: 0,  drift: 40, splash: false, lightning: 0 },
    rain:     { count: 170, speed: 900,  len: 16, drift: 60, splash: true,  lightning: 7 },
    downpour: { count: 240, speed: 1250, len: 24, drift: 110, splash: true, lightning: 3.2 }
  };

  function makeDrop(conf, randomY) {
    return {
      x: Math.random() * (W + 200) - 100,
      y: randomY ? Math.random() * H : -20 - Math.random() * 80,
      vy: conf.speed * (0.75 + Math.random() * 0.5),
      vx: 0, len: conf.len * (0.7 + Math.random() * 0.6),
      r: 1 + Math.random() * 2.2, ph: Math.random() * 6.28,
      active: true
    };
  }

  Weather.setScene = function (def) {
    this.sceneDef = def;
    this.mode = def.weather || "none";
    var conf = MODE_CONF[this.mode];
    // 清理旧粒子（对象池重置，不新建数组）
    this.drops.length = 0;
    this.splashes.length = 0;
    this.budget = Math.round(conf.count * this.quality);
    for (var i = 0; i < this.budget; i++) this.drops.push(makeDrop(conf, true));
    this.poolSize = this.drops.length;
    this.lightning.t = 0;
    this.lightning.next = conf.lightning ? 1.5 + Math.random() * conf.lightning : 1e9;
    this.lightning.flash = 0;
    this.wind = 0; this.windTarget = 0; this.windT = 0;
  };

  /* 性能监测：连续低帧率则降档（只降不升，避免抖动） */
  Weather.reportFrame = function (dt) {
    if (this.quality <= 0.5) return;
    this._fpsAcc += dt; this._fpsN++;
    this._fpsTimer += dt;
    if (this._fpsTimer >= 3) {
      var avg = this._fpsAcc / Math.max(1, this._fpsN);
      if (avg > 0.024) {   // 平均帧耗时 > 24ms（<42fps）
        this.quality = 0.5;
        var conf = MODE_CONF[this.mode];
        this.budget = Math.round(conf.count * this.quality);
        this.drops.length = Math.min(this.drops.length, this.budget);
      }
      this._fpsAcc = 0; this._fpsN = 0; this._fpsTimer = 0;
    }
  };

  Weather.update = function (dt) {
    var conf = MODE_CONF[this.mode];
    if (this.mode === "none") { this.lightning.flash = Math.max(0, this.lightning.flash - dt * 3); return; }
    this.puddlePhase += dt;
    // 风向缓变
    this.windT -= dt;
    if (this.windT <= 0) {
      this.windT = 2 + Math.random() * 3;
      this.windTarget = (Math.random() * 2 - 1) * conf.drift;
    }
    this.wind += (this.windTarget - this.wind) * Math.min(1, dt * 0.8);

    var i, p;
    for (i = 0; i < this.drops.length; i++) {
      p = this.drops[i];
      if (this.mode === "snow") {
        p.ph += dt * 2;
        p.x += (this.wind * 0.6 + Math.sin(p.ph) * 22) * dt;
        p.y += p.vy * dt;
      } else {
        p.x += this.wind * dt;
        p.y += p.vy * dt;
      }
      var floor = GROUND + 8 + (p.x % 40);
      if (p.y >= floor) {
        if (conf.splash && this.splashes.length < 60 && Math.random() < 0.4) {
          this.splashes.push({ x: p.x, y: floor, t: 0, life: 0.28, r: 2 + Math.random() * 3 });
        }
        // 对象复用：重置到顶部
        var np = makeDrop(conf, false);
        p.x = np.x; p.y = np.y; p.vy = np.vy; p.len = np.len; p.r = np.r; p.ph = np.ph;
      }
      if (p.x < -120) p.x += W + 220;
      if (p.x > W + 120) p.x -= W + 220;
    }
    for (i = this.splashes.length - 1; i >= 0; i--) {
      p = this.splashes[i]; p.t += dt;
      if (p.t >= p.life) this.splashes.splice(i, 1);
    }
    // 闪电调度
    var L = this.lightning;
    L.flash = Math.max(0, L.flash - dt * 2.6);
    if (conf.lightning) {
      L.t += dt;
      if (L.t >= L.next) {
        L.t = 0;
        L.next = conf.lightning * (0.6 + Math.random() * 1.1);
        L.flash = 0.75 + Math.random() * 0.25;
        L.boltX = 120 + Math.random() * (W - 240);
        L.boltSeed = Math.random() * 100;
        if (window.AudioMan && window.Game && Game.phase === "fight") {
          AudioMan.play("thunder", 0.5 + Math.random() * 0.3);
        }
      }
    }
  };

  /* 角色脚下水花（移动/落地时由 renderer 调用） */
  Weather.footSplash = function (x, strength) {
    if (!MODE_CONF[this.mode].splash) return;
    if (this.splashes.length >= 60) return;
    var n = Math.min(3, 1 + Math.floor(strength));
    for (var i = 0; i < n; i++) {
      this.splashes.push({ x: x + (Math.random() * 36 - 18), y: GROUND + 10 + Math.random() * 8, t: 0, life: 0.3, r: 2.5 + Math.random() * 3.5 });
    }
  };

  /* 背景层之后、角色之前：远景闪电枝 */
  Weather.drawSky = function (ctx) {
    var L = this.lightning;
    if (L.flash <= 0.05 || !MODE_CONF[this.mode].lightning) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, L.flash) * 0.9;
    ctx.strokeStyle = this.mode === "downpour" ? "#e8d8ff" : "#dfe8ff";
    ctx.lineWidth = 2.5;
    ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 14;
    // 伪随机折线闪电（用 seed 保证同一帧稳定）
    var x = L.boltX, y = 30, s = L.boltSeed;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (var i = 0; i < 7; i++) {
      s = (s * 9301 + 49297) % 233280;
      x += (s / 233280 - 0.5) * 90;
      y += 45 + (s / 233280) * 30;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  };

  /* 环境亮度闪光（画在场景最上层，角色也受光） */
  Weather.drawFlash = function (ctx) {
    var L = this.lightning;
    if (L.flash <= 0.02) return;
    ctx.save();
    ctx.globalAlpha = L.flash * (this.mode === "downpour" ? 0.34 : 0.26);
    ctx.fillStyle = this.mode === "downpour" ? "#cdb8ff" : "#e8f0ff";
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  };

  /* 地面积水反光带（角色之前绘制） */
  Weather.drawGround = function (ctx) {
    if (this.mode !== "rain" && this.mode !== "downpour") return;
    var heavy = this.mode === "downpour";
    ctx.save();
    // 湿地面整体反光
    var g = ctx.createLinearGradient(0, GROUND, 0, H);
    g.addColorStop(0, heavy ? "rgba(120,80,190,0.20)" : "rgba(120,140,190,0.14)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, GROUND, W, H - GROUND);
    // 积水洼高光（缓慢闪动）
    ctx.globalCompositeOperation = "lighter";
    var n = heavy ? 7 : 4;
    for (var i = 0; i < n; i++) {
      var px = 140 + i * (W - 280) / (n - 1);
      var a = 0.05 + 0.04 * Math.sin(this.puddlePhase * 1.3 + i * 1.7);
      ctx.globalAlpha = a + this.lightning.flash * 0.12;
      ctx.fillStyle = heavy ? "#b090e8" : "#9ab0d8";
      ctx.beginPath();
      ctx.ellipse(px, GROUND + 34 + (i % 3) * 16, 70 + (i % 2) * 30, 7, 0, 0, 6.283);
      ctx.fill();
    }
    ctx.restore();
  };

  /* 降水粒子本体（角色之后绘制，形成前景遮挡感） */
  Weather.draw = function (ctx) {
    if (this.mode === "none") return;
    var i, p;
    ctx.save();
    if (this.mode === "snow") {
      ctx.fillStyle = "#eef4ff";
      for (i = 0; i < this.drops.length; i++) {
        p = this.drops[i];
        ctx.globalAlpha = 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(p.ph));
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      }
      // 冰雾薄纱
      ctx.globalAlpha = 0.06;
      var fog = ctx.createLinearGradient(0, GROUND - 120, 0, GROUND + 40);
      fog.addColorStop(0, "rgba(190,215,255,0)");
      fog.addColorStop(1, "rgba(190,215,255,1)");
      ctx.fillStyle = fog;
      ctx.fillRect(0, GROUND - 120, W, 160);
    } else {
      var heavy = this.mode === "downpour";
      ctx.strokeStyle = heavy ? "rgba(190,175,235,0.5)" : "rgba(170,190,225,0.42)";
      ctx.lineWidth = heavy ? 1.6 : 1.2;
      ctx.beginPath();
      var wx = this.wind * 0.018;
      for (i = 0; i < this.drops.length; i++) {
        p = this.drops[i];
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - wx * p.len, p.y - p.len);
      }
      ctx.stroke();
      // 水花
      ctx.strokeStyle = heavy ? "rgba(200,185,240,0.55)" : "rgba(180,200,235,0.45)";
      ctx.lineWidth = 1.2;
      for (i = 0; i < this.splashes.length; i++) {
        p = this.splashes[i];
        var k = p.t / p.life;
        ctx.globalAlpha = (1 - k) * 0.8;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.r * (0.5 + k * 1.6), p.r * 0.35 * (0.5 + k), 0, 0, 6.283);
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  Weather.reset = function () {
    this.drops.length = 0; this.splashes.length = 0;
    this.lightning.flash = 0; this.mode = "none";
  };
})();