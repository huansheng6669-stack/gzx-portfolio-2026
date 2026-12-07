/* ai.js —— 哈迪斯有限状态机 + Utility行为评分层（2.0 增量增强，保留原FSM与参数）
   原状态：IDLE观察 APPROACH接近 PROBE试探 ATTACK进攻 COMBO连招 BLOCK防御
           DODGE闪避 COUNTER反击 SPECIAL必杀 RAGE狂暴
   2.0新增：KEEP距离保持 RETREAT后撤拉扯 PRESS前进压制 ESCAPE角落突围（显式可观测）
   原则：固定间隔决策(0.18~0.32s)+反应延迟；不读未来输入；有概率不完美 */
(function () {
  "use strict";
  function HadesAI(fighter, foe) {
    this.f = fighter; this.p = foe;
    this.state = "IDLE";
    this.stateT = 0;
    this.decisionTimer = 1.2;
    this.intent = { moveX: 0, run: false, block: false };
    this.blockUntil = 0; this.blockCd = 0;
    this.dodgeCd = 0;
    this.comboChance = 0; this.comboLeft = 0;
    this.attackWish = null; this.attackDelay = 0;
    this.probeDir = 1; this.probeT = 0;
    this.reactionSeen = null;
    this.simT = 0;
    this._threatAt = 0; this._threat = null; this._threatPending = false;
    this.rageTriggered = false;
    this.label = "观察中";
    this.difficulty = {
      decisionMin: 0.18, decisionMax: 0.32,
      reaction: 0.16,
      blockProb: 0.42, dodgeProb: 0.45, counterProb: 0.55,
      comboProb: 0.5, specialProb: 0.42, aggression: 0.55
    };
    /* 2.0 玩家行为倾向统计（滑动窗口） */
    this.playerAggro = 0;      // 近期玩家攻击频率倾向 0~1
    this._pAtkSeen = 0; this._pWindow = 0;
    this.utilityScores = null; // 最近一次评分（调试/验收观测）
    this.defensive = false;    // 50%防守档标记
  }

  var LABELS = {
    IDLE: "观察中", APPROACH: "逼近", PROBE: "试探", ATTACK: "进攻",
    COMBO: "连招", BLOCK: "防御", DODGE: "闪避", COUNTER: "反击",
    SPECIAL: "冥界审判", RAGE: "狂暴觉醒",
    KEEP: "保持距离", RETREAT: "后撤拉扯", PRESS: "前进压制", ESCAPE: "角落突围"
  };

  HadesAI.prototype.reset = function () {
    this.state = "IDLE"; this.stateT = 0; this.decisionTimer = 1.2;
    this.simT = 0;
    this.counterCd = 0;
    this.intent = { moveX: 0, run: false, block: false };
    this.blockUntil = 0; this.blockCd = 0; this.dodgeCd = 0;
    this.comboLeft = 0; this.attackWish = null; this.attackDelay = 0;
    this.reactionSeen = null; this.rageTriggered = false;
    this._threatAt = 0; this._threat = null; this._threatPending = false;
    this.playerAggro = 0; this._pAtkSeen = 0; this._pWindow = 0;
    this.utilityScores = null; this.defensive = false;
    this.label = LABELS.IDLE;
  };

  HadesAI.prototype.setState = function (s) {
    this.state = s; this.stateT = 0; this.label = LABELS[s] || s;
  };

  /* ---- 2.0 Utility 行为评分：输入全部为当前可观测信息，不读未来 ---- */
  HadesAI.prototype.scoreActions = function (dist, dir, rage, D) {
    var f = this.f, p = this.p;
    var B = window.FIGHT_CONST;
    var edgeDist = Math.min(f.x - B.LEFT_BOUND, B.RIGHT_BOUND - f.x);
    var cornered = edgeDist < 130 && dist < 260;
    var pHpR = p.hp / p.maxHp, fHpR = f.hp / f.maxHp;
    var defensive = fHpR < 0.5 && !rage;      // 50%防守档（狂暴优先，避免冲突）
    this.defensive = defensive;
    var pAttacking = p.isAttacking();
    var pWindup = pAttacking && p.move && p.move.hits && p.stateT < p.move.hits[0].t0;
    var pRecover = pAttacking && p.move && p.move.dur && p.stateT > p.move.dur * 0.7;
    var specialReady = f.energy >= 100 && f.specialCd <= 0;
    var aggro = this.playerAggro;

    var s = {};
    // 接近：远距离且玩家不在蓄力时收益高
    s.APPROACH = (dist > 300 ? 0.75 : dist > 185 ? 0.45 : 0.1)
      + (specialReady && dist > 400 ? 0.15 : 0) - (pWindup ? 0.3 : 0) - (defensive ? 0.15 : 0);
    // 保持距离：中距离+防守档/玩家高频进攻时收益高
    s.KEEP = (dist >= 185 && dist <= 330 ? 0.45 : 0.08)
      + (defensive ? 0.3 : 0) + (aggro > 0.5 ? 0.2 : 0) - (rage ? 0.25 : 0);
    // 试探：中距离基础行为
    s.PROBE = (dist >= 110 && dist <= 330 ? 0.5 : 0.15) + (defensive ? 0.1 : 0);
    // 进攻：近距离+冷却完毕；狂暴加成；防守档减成
    s.ATTACK = (dist < 185 ? 0.6 : dist < 260 ? 0.25 : 0.02)
      + (f.attackCd <= 0 ? 0.15 : -0.4) + (rage ? 0.3 : 0)
      + (pRecover ? 0.25 : 0) - (defensive ? 0.2 : 0) - (pWindup ? 0.25 : 0);
    // 前进压制：血量优势或狂暴时的近中距压迫
    s.PRESS = (dist < 330 ? 0.3 : 0.05) + (rage ? 0.35 : 0)
      + (fHpR > pHpR + 0.2 ? 0.2 : 0) - (defensive ? 0.3 : 0);
    // 后撤拉扯：贴脸+防守档/进攻刚失败
    s.RETREAT = (dist < 110 ? 0.4 : 0.05) + (defensive ? 0.3 : 0)
      + (this._lastAttackMissed ? 0.25 : 0) + (aggro > 0.6 ? 0.15 : 0) - (rage ? 0.3 : 0);
    // 格挡：玩家攻击中+近距离（概率门控在威胁反应层，这里影响倾向）
    s.BLOCK = (pAttacking && dist < 230 ? 0.5 : 0.05) + (defensive ? 0.2 : 0) + (aggro > 0.5 ? 0.1 : 0);
    // 闪避：玩家重击/必杀前摇
    s.DODGE = (pWindup && (p.state === "atk2" || p.state === "special") ? 0.6 : 0.05)
      + (defensive ? 0.15 : 0) - (this.dodgeCd > 0 ? 0.5 : 0);
    // 反击：玩家后摇窗口
    s.COUNTER = (pRecover && dist < 220 ? 0.7 : 0.05) + (defensive ? 0.15 : 0)
      - (this.counterCd > 0 ? 0.5 : 0);
    // 远程技能：能量满+中远距离
    s.SPECIAL = (specialReady ? 0.5 : -1) + (dist > 260 ? 0.25 : 0) + (rage ? 0.15 : 0)
      + (cornered ? 0.2 : 0);
    // 角落突围：被压边时最高优先级之一
    s.ESCAPE = cornered ? 0.85 + (defensive ? 0.15 : 0) : -1;

    // 随机扰动（±0.08，不覆盖基本战术判断）
    var keys = Object.keys(s);
    for (var i = 0; i < keys.length; i++) s[keys[i]] += (Math.random() - 0.5) * 0.16;
    this.utilityScores = s;
    return s;
  };

  HadesAI.prototype.update = function (dt, game) {
    var f = this.f, p = this.p;
    this.stateT += dt;
    this.simT += dt;
    this.blockCd = Math.max(0, this.blockCd - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.counterCd = Math.max(0, this.counterCd - dt);
    this.intent.moveX = 0; this.intent.run = false; this.intent.block = false;

    if (f.ko || p.ko || (game.phase !== "fight" && game.phase !== "practice")) return this.intent;

    var dist = Math.abs(p.x - f.x);
    var dir = p.x >= f.x ? 1 : -1;
    var rage = f.rage;
    var D = this.difficulty;

    /* 玩家行为倾向统计：4秒滑窗攻击频率 */
    this._pWindow += dt;
    if (p.isAttacking() && p.stateT < dt * 1.5) this._pAtkSeen++;
    if (this._pWindow >= 4) {
      this.playerAggro = Math.min(1, this._pAtkSeen / 6);
      this._pAtkSeen = 0; this._pWindow = 0;
    }

    // ---- 狂暴触发（血量<30%，一次性觉醒动作，优先于防守档）----
    if (!this.rageTriggered && f.hp <= 30 && f.hp > 0) {
      this.rageTriggered = true;
      f.rage = true;
      if (f.canAct()) {
        f.setState("rage");
        this.setState("RAGE");
        AudioMan.play("rage", 1);
        FX.dark(f.x, f.y - 140, 50, 500, { life: 1 });
        FX.magicCircle(f.x, f.y + 6, "hades", 1.2, 170);
        game.showAnnounce("冥 王 狂 暴", 0.9);
        game.shake(8, 0.5);
      }
      return this.intent;
    }
    if (this.state === "RAGE") {
      if (f.state !== "rage") this.setState("IDLE");
      return this.intent;
    }

    // ---- 硬直/动作中：不决策，但保留连招意愿；威胁标记仍然记录 ----
    if (f.busy()) {
      this.decisionTimer -= dt;
      var th = p.state === "special" ? "special" : (p.state === "atk2" ? "heavy" : (p.isAttacking() ? "light" : null));
      if (th && (this.reactionSeen == null || p.stateT < this.reactionSeen)) {
        this.reactionSeen = p.stateT;
        this._threatAt = this.simT; this._threat = th; this._threatPending = true;
      } else if (th) this.reactionSeen = p.stateT;
      if (!p.isAttacking()) this.reactionSeen = null;
      if (f.isAttacking() && f.state !== "special" && this.comboLeft > 0 && f.move && f.move.cancelAt && f.stateT >= f.move.cancelAt) {
        if (dist < 190) {
          this.comboLeft--;
          /* 2.0 AI也会用技能取消收尾（能量满且连招中） */
          if (this.comboLeft === 0 && f.energy >= 100 && f.specialCd <= 0 && Math.random() < 0.35 && f.trySkillCancel()) {
            this.setState("SPECIAL");
            AudioMan.play("charge", 0.9);
          } else {
            f.bufferedAttack = this.comboLeft > 0 ? "atk1" : "atk3";
            this.setState("COMBO");
          }
        } else this.comboLeft = 0;
      }
      return this.intent;
    }

    // ---- 防御维持 ----
    if (this.state === "BLOCK") {
      if (this.stateT < this.blockUntil) { this.intent.block = true; return this.intent; }
      this.blockCd = rage ? 0.8 : 1.3;
      this.setState("PROBE");
    }

    // ---- 威胁反应（带延迟，且只反应一次；50%防守档提高概率）----
    var defBoost = this.defensive ? 0.18 : 0;
    var threat = null;
    if (p.state === "special") threat = "special";
    else if (p.state === "atk2") threat = "heavy";
    else if (p.isAttacking()) threat = "light";
    if (threat && this.reactionSeen !== p.stateT) {
      if (this.reactionSeen == null || p.stateT < this.reactionSeen) {
        this.reactionSeen = p.stateT;
        this._threatAt = this.simT; this._threat = threat; this._threatPending = true;
      } else {
        this.reactionSeen = p.stateT;
      }
    }
    if (!p.isAttacking()) this.reactionSeen = null;
    if (this._threatPending && this.simT - this._threatAt >= D.reaction) {
      this._threatPending = false;
      var t = this._threat;
      if (!p.isAttacking()) { /* 玩家攻击已结束，良机上位 */ }
      else if ((t === "special" || t === "heavy") && this.dodgeCd <= 0 && Math.random() < (rage ? D.dodgeProb + 0.15 : D.dodgeProb + defBoost)) {
        if (f.tryDodge(-dir)) {
          this.dodgeCd = rage ? 1.4 : 2.2;
          this.setState("DODGE");
          AudioMan.play("dodge", 0.8);
          FX.dark(f.x, f.y - 120, 12, 260);
          return this.intent;
        }
      } else if (t === "light" && this.blockCd <= 0 && dist < 230 && Math.random() < (rage ? D.blockProb * 0.7 : D.blockProb + defBoost)) {
        this.blockUntil = 0.35 + Math.random() * 0.35;
        this.setState("BLOCK");
        this.intent.block = true;
        return this.intent;
      }
    }
    if (this.state === "DODGE") {
      if (f.state !== "dodge") { this.setState("COUNTER"); f.counterWindow = 0.9; }
      return this.intent;
    }

    // ---- 必杀施法意愿：最高优先级，持续尝试直到成功或超时 ----
    if (this.attackWish === "special") {
      this._wishAge = (this._wishAge || 0) + dt;
      if (f.trySpecial()) {
        this.attackWish = null; this._wishAge = 0;
        this.setState("SPECIAL"); AudioMan.play("charge", 0.9); FX.dark(f.x, f.y - 150, 20, 200, { up: 60 });
      } else if (this._wishAge > 2.5) {
        this.attackWish = null; this._wishAge = 0;
      } else if (dist < 170) {
        this.intent.moveX = -dir;
      }
      return this.intent;
    }

    // ---- 反击窗口：玩家攻击落空/收招硬直（有冷却；2.0收紧触发条件防止COUNTER独占）----
    var pRecovering = p.isAttacking() && p.move && p.move.dur && p.stateT > p.move.dur * 0.7;
    /* COUNTER 仅在自身攻击动作中或玩家仍在后摇时维持；否则立即让位 */
    if (this.state === "COUNTER" && !f.isAttacking() && !pRecovering) {
      this.setState("PROBE"); this.counterCd = Math.max(this.counterCd, 0.6);
    }
    if (this.state === "COUNTER" || (this.counterCd <= 0 && pRecovering && dist < 200)) {
      var cProb = D.counterProb + (this.defensive ? 0.15 : 0);
      if (this.state === "COUNTER" || Math.random() < cProb) {
        if (dist < 175 && f.attackCd <= 0) {
          f.counterWindow = 0.9;   // 2.0 反击标记：命中额外攒能
          f.tryAttack(Math.random() < 0.5 ? "atk2" : "atk1");
          this.setState("COUNTER");
          this.counterCd = 1.6;
          this.attackWish = null;
          AudioMan.play("swing", 0.7);
          return this.intent;
        }
        if (dist >= 175 && this.state !== "COUNTER") { this.setState("APPROACH"); this.counterCd = 0.8; }
        if (dist >= 175 && this.state === "COUNTER") { this.intent.moveX = dir; this.intent.run = dist > 220; return this.intent; }
      } else {
        this.counterCd = 1.0;
        if (this.state === "COUNTER") this.setState("PROBE");
      }
      if (this.state === "COUNTER" && this.stateT > 0.8) { this.setState("PROBE"); this.counterCd = 1.2; }
    }

    // ---- 延迟攻击意图执行（普攻）----
    if (this.attackWish) {
      this.attackDelay -= dt;
      if (this.attackDelay <= 0) {
        var kind = this.attackWish;
        if (dist < 185 && f.tryAttack(kind)) {
          this.attackWish = null;
          this._lastAttackMissed = false;
          this.setState("ATTACK");
          this.comboLeft = Math.random() < (rage ? D.comboProb + 0.25 : D.comboProb) ? (rage && Math.random() < 0.5 ? 2 : 1) : 0;
          AudioMan.play(kind === "atk2" ? "swing_heavy" : "swing", 0.7);
          return this.intent;
        } else if (dist >= 185) {
          this._wishAge = (this._wishAge || 0) + dt;
          this.intent.moveX = dir; this.intent.run = dist > 300;
          if (this._wishAge > 0.9) { this.attackWish = null; this._wishAge = 0; this._lastAttackMissed = true; }
          return this.intent;
        } else {
          this.attackWish = null;
        }
      } else {
        if (dist > 150 && this.attackWish !== "special") this.intent.moveX = dir;
        return this.intent;
      }
    }
    if (this.state === "SPECIAL" || this.state === "ATTACK" || this.state === "COMBO") {
      if (!f.isAttacking()) {
        /* 2.0 进攻结束后按防守档决定后撤还是继续试探 */
        this.setState(this.defensive && dist < 150 ? "RETREAT" : "PROBE");
      }
      return this.intent;
    }

    // ---- 周期决策（Utility评分驱动）----
    this.decisionTimer -= dt;
    if (this.decisionTimer <= 0 && !this.attackWish) {
      var lo = D.decisionMin * (rage ? 0.7 : 1), hi = D.decisionMax * (rage ? 0.7 : 1);
      this.decisionTimer = lo + Math.random() * (hi - lo);
      this.decide(dist, dir, rage, D);
    }

    // ---- 状态行为执行 ----
    switch (this.state) {
      case "APPROACH":
        this.intent.moveX = dir;
        this.intent.run = dist > 330;
        if (dist < 210) this.setState("PROBE");
        break;
      case "PRESS":
        this.intent.moveX = dir;
        this.intent.run = dist > 260;
        if (dist < 120) this.setState("PROBE");
        if (this.stateT > 1.6) this.setState("PROBE");
        break;
      case "KEEP":
        /* 保持在 200~300 区间：太近退、太远进 */
        this.intent.moveX = dist < 200 ? -dir : (dist > 300 ? dir : 0);
        if (this.stateT > 1.4) this.setState("PROBE");
        break;
      case "RETREAT":
        this.intent.moveX = -dir;
        this.intent.run = dist < 100;
        if (dist > 260 || this.stateT > 1.1) this.setState("PROBE");
        break;
      case "ESCAPE":
        /* 角落突围：向场地中心方向移动，必要时闪避穿过压力（不瞬移） */
        var B = window.FIGHT_CONST;
        var toCenter = f.x < (B.LEFT_BOUND + B.RIGHT_BOUND) / 2 ? 1 : -1;
        this.intent.moveX = toCenter;
        this.intent.run = true;
        if (dist < 130 && this.dodgeCd <= 0 && f.dodgeCd <= 0 && Math.random() < 0.02) {
          if (f.tryDodge(toCenter)) { this.dodgeCd = 2.0; this.setState("DODGE"); AudioMan.play("dodge", 0.8); }
        }
        var edgeNow = Math.min(f.x - B.LEFT_BOUND, B.RIGHT_BOUND - f.x);
        if (edgeNow > 200 || this.stateT > 1.8) this.setState("PROBE");
        break;
      case "PROBE":
        this.probeT -= dt;
        if (this.probeT <= 0) {
          this.probeT = 0.25 + Math.random() * 0.4;
          var r = Math.random();
          this.probeDir = r < 0.55 ? dir : (r < 0.8 ? -dir : 0);
        }
        this.intent.moveX = dist > 240 ? dir : (dist < 110 ? -dir : this.probeDir);
        break;
      case "IDLE":
      default:
        if (this.stateT > 0.6) this.setState(dist > 260 ? "APPROACH" : "PROBE");
        break;
    }
    return this.intent;
  };

  /* 2.0 决策：Utility评分选择行为倾向，再映射到原FSM状态与攻击意愿 */
  HadesAI.prototype.decide = function (dist, dir, rage, D) {
    var f = this.f, p = this.p;
    var scores = this.scoreActions(dist, dir, rage, D);

    // 角落突围最优先（分数达标即执行）
    if (scores.ESCAPE > 0.8) { this.setState("ESCAPE"); return; }

    // 必杀意愿：评分达标 + 原有概率门控（开局5秒内不放）
    if (!this.attackWish && scores.SPECIAL > 0.55 && f.energy >= 100 && f.specialCd <= 0 && this.simT > 5 &&
        Math.random() < (rage ? 0.6 : 0.45)) {
      this.attackWish = "special"; this.attackDelay = 0; this._wishAge = 0;
      return;
    }

    // 近距离进攻：评分 vs 原aggression概率双重门控（保留原手感）
    if (dist < 185) {
      var aggr = D.aggression + (rage ? 0.2 : 0) + (f.hp < p.hp ? 0.08 : 0) - (this.defensive ? 0.15 : 0);
      if (scores.ATTACK > 0.5 && Math.random() < aggr && f.attackCd <= 0) {
        var roll = Math.random();
        this.attackWish = roll < 0.45 ? "atk1" : (roll < 0.75 ? "atk2" : "atk3");
        this.attackDelay = 0.15 + Math.random() * 0.3;
      } else {
        /* 进攻未成立：按评分选后撤/保持/试探 */
        var best = "PROBE", bv = scores.PROBE;
        if (scores.RETREAT > bv) { best = "RETREAT"; bv = scores.RETREAT; }
        if (scores.KEEP > bv) { best = "KEEP"; bv = scores.KEEP; }
        this.setState(best);
      }
      return;
    }

    // 中远距离：评分最高的移动类行为
    var cands = ["APPROACH", "KEEP", "PROBE", "PRESS", "RETREAT"];
    var top = "APPROACH", tv = -9;
    for (var i = 0; i < cands.length; i++) {
      if (scores[cands[i]] > tv) { tv = scores[cands[i]]; top = cands[i]; }
    }
    // 不允许无脑直线冲锋：远距离APPROACH需通过评分（含玩家前摇惩罚）
    this.setState(top);
  };

  window.HadesAI = HadesAI;
})();