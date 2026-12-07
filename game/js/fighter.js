/* fighter.js —— 角色状态机、双角色独立动作帧数据、物理与输入意图（2.0）
   保留：cancelAt/chain/bufferedAttack 三段链、防御80%、闪避无敌帧、推挤与边界
   新增：双角色MOVES、连招伤害递减、无限连防护、技能取消、空中追击/落地保护、冥界能量 */
(function () {
  "use strict";
  var GROUND_Y = 620;
  var LEFT_BOUND = 70, RIGHT_BOUND = 1210;
  var GRAV = 2600;

  /* 太阳神：快节奏灵活型（基准手感=旧版，保持已验证参数） */
  var MOVES_SUN = {
    idle: { dur: 0 }, walk: { dur: 0 }, run: { dur: 0 }, jump: { dur: 0 },
    land: { dur: 0.14 }, back: { dur: 0 },
    block: { dur: 0 },
    dodge: { dur: 0.42, invulnFrom: 0.04, invulnTo: 0.30, speed: 620 },
    hit: { dur: 0.38 }, down: { dur: 0.9 }, rage: { dur: 1.0 },
    victory: { dur: 0 }, defeat: { dur: 0 },
    atk1: { dur: 0.34, hits: [{ t0: 0.10, t1: 0.20, range: 130, dmg: 6, kb: 160, stun: 0.30, height: 150 }], cancelAt: 0.24, chain: "atk2c", skillCancel: true },
    atk2: { dur: 0.62, hits: [{ t0: 0.26, t1: 0.40, range: 165, dmg: 13, kb: 340, stun: 0.52, height: 170 }], cancelAt: 0.50, skillCancel: true },
    atk3: { dur: 0.50, hits: [{ t0: 0.14, t1: 0.24, range: 140, dmg: 7, kb: 180, stun: 0.32, height: 170 },
                             { t0: 0.30, t1: 0.40, range: 150, dmg: 9, kb: 300, stun: 0.46, height: 170 }], cancelAt: 0.42, skillCancel: true },
    atk2c: { dur: 0.40, hits: [{ t0: 0.12, t1: 0.22, range: 140, dmg: 8, kb: 220, stun: 0.36, height: 160 }], cancelAt: 0.30, chain: "atk3", skillCancel: true },
    air: { dur: 0.36, hits: [{ t0: 0.08, t1: 0.26, range: 135, dmg: 8, kb: 220, stun: 0.36, height: 190 }], cancelAt: 0.30 },
    special: { dur: 1.5, windup: 0.55, releaseAt: 0.55, recover: 0.5 }
  };

  /* 哈迪斯：重型压制节奏——前摇更长、范围更大、伤害更高、硬直更强 */
  var MOVES_HADES = {
    idle: { dur: 0 }, walk: { dur: 0 }, run: { dur: 0 }, jump: { dur: 0 },
    land: { dur: 0.16 }, back: { dur: 0 },
    block: { dur: 0 },
    dodge: { dur: 0.46, invulnFrom: 0.05, invulnTo: 0.32, speed: 560 },
    hit: { dur: 0.38 }, down: { dur: 0.9 }, rage: { dur: 1.0 },
    victory: { dur: 0 }, defeat: { dur: 0 },
    atk1: { dur: 0.40, hits: [{ t0: 0.14, t1: 0.24, range: 145, dmg: 7, kb: 190, stun: 0.34, height: 155 }], cancelAt: 0.30, chain: "atk2c", skillCancel: true },
    atk2: { dur: 0.72, hits: [{ t0: 0.32, t1: 0.46, range: 185, dmg: 15, kb: 400, stun: 0.58, height: 175 }], cancelAt: 0.58, skillCancel: true },
    atk3: { dur: 0.56, hits: [{ t0: 0.16, t1: 0.26, range: 150, dmg: 8, kb: 210, stun: 0.36, height: 170 },
                             { t0: 0.34, t1: 0.44, range: 165, dmg: 10, kb: 340, stun: 0.50, height: 175 }], cancelAt: 0.48, skillCancel: true },
    atk2c: { dur: 0.46, hits: [{ t0: 0.15, t1: 0.25, range: 155, dmg: 9, kb: 250, stun: 0.40, height: 165 }], cancelAt: 0.36, chain: "atk3", skillCancel: true },
    air: { dur: 0.40, hits: [{ t0: 0.10, t1: 0.28, range: 145, dmg: 9, kb: 250, stun: 0.40, height: 195 }], cancelAt: 0.34 },
    special: { dur: 1.6, windup: 0.62, releaseAt: 0.62, recover: 0.5 }
  };

  function movesFor(id) { return id === "hades" ? MOVES_HADES : MOVES_SUN; }

  function Fighter(opts) {
    this.id = opts.id;
    this.name = opts.name;
    this.MOVES = movesFor(this.id);
    this.x = opts.x; this.y = GROUND_Y;
    this.vx = 0; this.vy = 0;
    this.facing = opts.facing;
    this.hp = 100; this.maxHp = 100;
    this.energy = 0;                   // 双方必杀能量 0-100（哈迪斯2.0改为能量制）
    this.state = "idle";
    this.stateT = 0;
    this.animT = 0;
    this.onGround = true;
    this.move = null;
    this.hitDone = [];
    this.attackCd = 0;
    this.dodgeCd = 0;
    this.specialCd = 0;                // 哈迪斯必杀额外冷却（防连发）
    this.blockHeld = false;
    this.invuln = 0;
    this.comboCount = 0; this.comboTimer = 0;
    this.rage = false; this.rageShown = false;
    this.walkSpeed = this.id === "hades" ? 225 : 240;
    this.runSpeed = this.id === "hades" ? 400 : 430;
    this.hurtFlash = 0;
    this.ko = false;
    this.bufferedAttack = null;
    this.spriteOverride = null;
    this.lastHitLanded = false;
    this.stats = { dealt: 0, hits: 0, maxCombo: 0, specials: 0 };
    /* 2.0 受击保护 */
    this.comboProtection = 0;          // 受击方累积保护值（攻击者连击越高累积越快）
    this.airHitsTaken = 0;             // 本次浮空累计受击次数
    this.downInvuln = 0;               // 倒地/落地保护无敌
    this.counterWindow = 0;            // 反击标记窗口（AI反击成功判定用）
    this._wasAirHit = false;
    this.finishingMove = false;        // 本次special是否作为连招收尾
    this._specialFired = false;        // 必杀弹体已发射标记（回合重置防残留）
  }

  Fighter.prototype.setState = function (s) {
    if (this.state === s) return;
    this.state = s; this.stateT = 0;
    this.move = this.MOVES[s] || null;
    this.hitDone = [];
    this.spriteOverride = null;
  };

  Fighter.prototype.busy = function () {
    return this.state === "hit" || this.state === "dodge" || this.state === "rage" ||
      this.state === "down" || this.state === "land" ||
      this.state === "victory" || this.state === "defeat" || this.isAttacking();
  };
  Fighter.prototype.isAttacking = function () {
    return this.state === "atk1" || this.state === "atk2" || this.state === "atk3" ||
      this.state === "atk2c" || this.state === "air" || this.state === "special";
  };
  Fighter.prototype.canAct = function () { return !this.busy() && !this.ko; };

  Fighter.prototype.tryAttack = function (kind) {
    if (this.ko) return false;
    if (this.isAttacking() && this.state !== "special") {
      var m = this.move;
      if (m && m.cancelAt && this.stateT >= m.cancelAt * 0.6) this.bufferedAttack = kind;
      return false;
    }
    if (!this.canAct() || this.attackCd > 0) return false;
    if (!this.onGround) {
      if (kind === "atk1" || kind === "atk2") { this.setState("air"); this.attackCd = 0.12; return true; }
      return false;
    }
    if (kind === "atk1") { this.setState("atk1"); this.attackCd = 0.08; return true; }
    if (kind === "atk2") { this.setState("atk2"); this.attackCd = 0.15; return true; }
    if (kind === "atk3") { this.setState("atk3"); this.attackCd = 0.15; return true; }
    return false;
  };

  /* 2.0 普攻接技能取消：仅在 skillCancel 动作的取消窗口内、上一击命中、资源满足时 */
  Fighter.prototype.trySkillCancel = function () {
    if (this.ko || !this.isAttacking() || this.state === "special" || this.state === "air") return false;
    var m = this.move;
    if (!m || !m.skillCancel || !m.cancelAt || this.stateT < m.cancelAt) return false;
    if (!this.lastHitLanded) return false;
    if (!this.onGround) return false;
    if (!this._specialReady()) return false;
    this._consumeSpecial();
    this.finishingMove = this.comboCount >= 2;   // 连招收尾标记
    this.setState("special");
    this.stats.specials++;
    return true;
  };

  Fighter.prototype._specialReady = function () {
    if (this.id === "sun") return this.energy >= 100;
    return this.energy >= 100 && this.specialCd <= 0;
  };
  Fighter.prototype._consumeSpecial = function () {
    this.energy = 0;
    if (this.id === "hades") this.specialCd = this.rage ? 6 : 8;
  };

  Fighter.prototype.trySpecial = function () {
    if (this.ko || !this.canAct() || !this.onGround) return false;
    if (!this._specialReady()) return false;
    this._consumeSpecial();
    this.finishingMove = false;
    this.setState("special");
    this.stats.specials++;
    return true;
  };

  Fighter.prototype.tryDodge = function (dir) {
    if (this.ko || !this.canAct() || this.dodgeCd > 0 || !this.onGround) return false;
    this.setState("dodge");
    this.dodgeCd = this.id === "hades" ? 1.6 : 1.1;
    this.vx = (dir || -this.facing) * this.MOVES.dodge.speed;
    return true;
  };

  Fighter.prototype.tryJump = function () {
    if (this.ko || !this.canAct() || !this.onGround) return false;
    this.vy = -980; this.onGround = false;
    this.setState("jump");
    return true;
  };

  /* 2.0 连招伤害递减：平滑曲线，最低35%，重击权重更高衰减更慢 */
  function comboScale(comboCount, isHeavy) {
    var n = Math.max(0, comboCount - 1);
    var per = isHeavy ? 0.055 : 0.085;
    return Math.max(0.35, 1 - n * per);
  }

  Fighter.prototype.takeHit = function (dmg, kb, stun, fromDir, opts) {
    opts = opts || {};
    if (this.invuln > 0 || this.downInvuln > 0 || this.ko) return "miss";
    var blocked = this.state === "block" && this.onGround && !opts.unblockable;
    var finalDmg = blocked ? Math.max(1, Math.round(dmg * 0.2)) : dmg;
    this.hp = Math.max(0, this.hp - finalDmg);
    this.hurtFlash = 0.18;
    if (blocked) {
      this.vx = fromDir * kb * 0.4;
      if (this.id === "hades") this.energy = Math.min(100, this.energy + 4);  // 格挡攒能
      return "block";
    }
    /* 无限连防护：硬直随保护值递减；保护值满则强制脱离 */
    var protect = this.comboProtection;
    var stunScale = Math.max(0.45, 1 - protect * 0.06);
    var effStun = stun * stunScale;
    this.comboProtection = Math.min(12, protect + 1);
    var airborne = !this.onGround;
    if (airborne) {
      this.airHitsTaken++;
      /* 空中受击保护：同一次浮空最多追打3次，之后强制落地保护 */
      if (this.airHitsTaken >= 3) {
        this.vy = Math.max(this.vy, 500);   // 加速落地
        effStun = Math.min(effStun, 0.2);
      }
    }
    this.setState("hit");
    this.move = { dur: effStun };
    this.vx = fromDir * kb;
    if (opts.launch && this.onGround) { this.vy = -420; this.onGround = false; this.airHitsTaken = 0; }
    this.bufferedAttack = null;
    /* 保护值满：强制倒地脱离（带起身无敌），防止永久压制 */
    if (this.comboProtection >= 10 && this.hp > 0) {
      this.setState("down");
      this.move = { dur: this.MOVES.down.dur };
      this.downInvuln = this.MOVES.down.dur + 0.4;
      this.comboProtection = 0;
      this.vy = this.onGround ? 0 : 300;
    }
    if (this.hp <= 0) this.ko = true;
    return "hit";
  };

  Fighter.prototype.update = function (dt, intent, foe) {
    this.stateT += dt; this.animT += dt;
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.specialCd = Math.max(0, this.specialCd - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.downInvuln = Math.max(0, this.downInvuln - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this.counterWindow = Math.max(0, this.counterWindow - dt);
    this.comboTimer = Math.max(0, this.comboTimer - dt);
    if (this.comboTimer <= 0) { this.comboCount = 0; }
    /* 保护值随时间恢复（脱离战斗2秒后清零） */
    if (this.state !== "hit" && this.state !== "down") {
      this._protectRecover = (this._protectRecover || 0) + dt;
      if (this._protectRecover > 1.2) { this.comboProtection = Math.max(0, this.comboProtection - dt * 4); }
    } else this._protectRecover = 0;
    /* 太阳神能量自然增长（保留原机制） */
    if (this.id === "sun" && !this.ko) this.energy = Math.min(100, this.energy + dt * 3.2);
    /* 哈迪斯冥界能量缓慢自然积累（命中/格挡/反击为主要来源，见combat.js） */
    if (this.id === "hades" && !this.ko) {
      this.energy = Math.min(100, this.energy + dt * (this.rage ? 5 : 3));
    }

    intent = intent || {};
    var m = this.move;

    if (this.state === "dodge" && m) {
      this.invuln = (this.stateT >= m.invulnFrom && this.stateT <= m.invulnTo) ? 0.05 : this.invuln;
      if (this.stateT >= m.dur) { this.setState("idle"); this.vx = 0; }
    }

    if (this.isAttacking() && m && m.dur) {
      if (this.state !== "special" && this.stateT >= m.dur) {
        var buffered = this.bufferedAttack; this.bufferedAttack = null;
        this.setState("idle");
        if (buffered === "special") this.trySpecial();
        else if (buffered) this.tryAttack(buffered === "atk1" && m.chain ? m.chain : buffered);
      } else if (this.state === "special" && this.stateT >= m.dur) {
        this.setState("idle");
        this.finishingMove = false;
      }
      if (this.state !== "special" && this.onGround && this.stateT < (m.hits ? m.hits[0].t1 : 0.2)) {
        this.vx = this.facing * 60;
      }
    }

    if (this.state === "hit" && m && this.stateT >= m.dur) {
      if (this.ko) this.setState("defeat");
      else if (!this.onGround) { /* 空中受击结束仍滞空，等落地 */ this.setState("jump"); }
      else this.setState("idle");
    }
    if (this.state === "down" && m && this.stateT >= m.dur) {
      if (this.ko) this.setState("defeat"); else this.setState("idle");
    }
    if (this.state === "land" && m && this.stateT >= m.dur) this.setState("idle");
    if (this.state === "rage" && this.stateT >= this.MOVES.rage.dur) this.setState("idle");

    if (this.canAct()) {
      if (foe && this.onGround) this.facing = foe.x >= this.x ? 1 : -1;
      var wantBlock = intent.block && this.onGround;
      if (wantBlock) {
        if (this.state !== "block") this.setState("block");
        this.vx = 0;
      } else {
        if (this.state === "block") this.setState("idle");
        var mx = intent.moveX || 0;
        var spd = intent.run ? this.runSpeed : this.walkSpeed;
        if (this.rage) spd *= 1.18;
        if (this.onGround) {
          this.vx = mx * spd;
          if (mx !== 0) {
            var backward = (mx !== this.facing);
            this.setState(intent.run ? "run" : (backward ? "back" : "walk"));
          }
          else if (this.state === "walk" || this.state === "run" || this.state === "back") this.setState("idle");
        } else {
          this.vx += mx * 900 * dt;
          this.vx = Math.max(-this.runSpeed, Math.min(this.runSpeed, this.vx));
        }
      }
    }

    if (!this.onGround) {
      this.vy += GRAV * dt;
      this.y += this.vy * dt;
      if (this.y >= GROUND_Y) {
        this.y = GROUND_Y; this.vy = 0; this.onGround = true;
        this.airHitsTaken = 0;
        if (this.state === "jump" || this.state === "air") {
          this.setState("land");
          if (window.AudioMan) AudioMan.play("land", 0.4);
          if (window.Weather) Weather.footSplash(this.x, 1);
        } else if (this.state === "hit") {
          /* 空中受击落地：短暂落地保护 */
          this.setState("land");
          this.downInvuln = Math.max(this.downInvuln, 0.25);
        }
      }
    }
    this.x += this.vx * dt;
    if (this.state === "hit" || this.state === "down" || this.state === "defeat" || this.state === "victory") {
      this.vx *= Math.pow(0.02, dt);
    }
    if (this.x < LEFT_BOUND) { this.x = LEFT_BOUND; if (this.vx < 0) this.vx = 0; }
    if (this.x > RIGHT_BOUND) { this.x = RIGHT_BOUND; if (this.vx > 0) this.vx = 0; }
    if (foe && this.onGround && foe.onGround && !this.ko && !foe.ko && this.state !== "dodge" && foe.state !== "dodge") {
      var dx = foe.x - this.x, minDist = 78;
      if (Math.abs(dx) < minDist) {
        var push = (minDist - Math.abs(dx)) / 2 * (dx >= 0 ? -1 : 1);
        this.x += push; foe.x -= push;
        if (this.x < LEFT_BOUND) this.x = LEFT_BOUND;
        if (this.x > RIGHT_BOUND) this.x = RIGHT_BOUND;
        if (foe.x < LEFT_BOUND) foe.x = LEFT_BOUND;
        if (foe.x > RIGHT_BOUND) foe.x = RIGHT_BOUND;
      }
    }
    /* 雨天候移动水花 */
    if (this.onGround && Math.abs(this.vx) > 150 && window.Weather && Math.random() < 0.12) {
      Weather.footSplash(this.x, Math.abs(this.vx) / 300);
    }
  };

  Fighter.prototype.activeHitbox = function () {
    if (!this.isAttacking() || this.state === "special" || !this.move || !this.move.hits) return null;
    for (var i = 0; i < this.move.hits.length; i++) {
      var h = this.move.hits[i];
      if (this.stateT >= h.t0 && this.stateT <= h.t1 && !this.hitDone[i]) {
        var x0 = this.facing === 1 ? this.x + 20 : this.x - 20 - h.range;
        return { idx: i, x: x0, y: this.y - h.height - 40, w: h.range, h: h.height + 40, data: h };
      }
    }
    return null;
  };
  Fighter.prototype.hurtbox = function () {
    return { x: this.x - 42, y: this.y - 225, w: 84, h: 225 };
  };

  window.Fighter = Fighter;
  window.FIGHT_CONST = { GROUND_Y: GROUND_Y, LEFT_BOUND: LEFT_BOUND, RIGHT_BOUND: RIGHT_BOUND,
    MOVES: MOVES_SUN, MOVES_SUN: MOVES_SUN, MOVES_HADES: MOVES_HADES, comboScale: comboScale };
})();