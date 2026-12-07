/* game.js —— 主循环（固定时间步60Hz）、输入、BO3阶段管理、演出调度、UI绑定（2.0）
   phase: loading | menu | controls | vs | roundIntro | fight | pause | roundEnd | end | practice */
(function () {
  "use strict";
  var canvas = document.getElementById("game");
  var ctx = canvas.getContext("2d");
  var W = 1280, H = 720;
  var STEP = 1 / 60;              // 固定逻辑步长
  var MAX_ACC = 0.12;             // 追帧上限（防死亡螺旋）

  var Game = {
    phase: "loading",
    mode: "match",                // match | practice
    sun: null, hades: null, ai: null,
    timer: 90,
    time: 0,
    hitstopT: 0,
    shakeT: 0, shakeAmp: 0,
    announceT: 0,
    winner: null,
    roundsPlayed: 0,
    /* BO3 */
    score: { sun: 0, hades: 0 },
    roundNum: 1,
    lastScene: null,
    /* 演出 */
    introT: 0, introStep: 0, introDark: 0, introZoom: 0,
    roundEndT: 0,
    practiceAI: true,
    _acc: 0
  };
  window.Game = Game;

  var stage = document.getElementById("stage");
  function fit() {
    var s = Math.min(window.innerWidth / W, window.innerHeight / H);
    stage.style.transform = "scale(" + s + ")";
  }
  window.addEventListener("resize", fit); fit();

  /* ---------- 输入（键位与旧版完全一致） ---------- */
  var keys = {};
  var lastTap = { a: 0, d: 0 };
  var runLatch = { a: false, d: false };
  window.addEventListener("keydown", function (e) {
    var k = e.key.toLowerCase();
    if (["arrowleft", "arrowright", "arrowup", "arrowdown", " "].indexOf(k) >= 0 || e.key === " ") e.preventDefault();
    if (e.repeat) return;
    keys[k] = true;
    var now = performance.now();
    if (k === "a") { runLatch.a = now - lastTap.a < 260; lastTap.a = now; }
    if (k === "d") { runLatch.d = now - lastTap.d < 260; lastTap.d = now; }
    var fighting = (Game.phase === "fight" || Game.phase === "practice");
    if (fighting && !Game.__qaManual) {
      if (k === "w") Game.sun.tryJump() && AudioMan.play("jump", 0.7);
      if (k === "j") { if (Game.sun.tryAttack("atk1")) AudioMan.play("swing", 0.7); }
      if (k === "k") { if (Game.sun.tryAttack("atk2")) AudioMan.play("swing_heavy", 0.8); }
      if (k === "l") {
        /* 2.0：优先尝试连招技能取消，失败再常规释放 */
        if (Game.sun.trySkillCancel()) AudioMan.play("charge", 0.9);
        else if (Game.sun.trySpecial()) AudioMan.play("charge", 0.9);
      }
      if (k === " ") {
        var dir = keys["a"] ? -1 : (keys["d"] ? 1 : -Game.sun.facing);
        if (Game.sun.tryDodge(dir)) { AudioMan.play("dodge", 0.8); FX.gold(Game.sun.x, Game.sun.y - 120, 10, 240); }
      }
      if (k === "p" || k === "escape") pauseGame();
      /* 练习模式快捷键 */
      if (Game.phase === "practice") {
        if (k === "r") practiceResetPos();
        if (k === "h") practiceHeal();
        if (k === "t") togglePracticeAI();
      }
    } else if (Game.phase === "pause" && (k === "p" || k === "escape")) resumeGame();
  });
  window.addEventListener("keyup", function (e) {
    var k = e.key.toLowerCase();
    keys[k] = false;
    if (k === "a") runLatch.a = false;
    if (k === "d") runLatch.d = false;
  });
  window.addEventListener("blur", function () { keys = {}; if (Game.phase === "fight" || Game.phase === "practice") pauseGame(); });
  window.__qaClearKeys = function () { keys = {}; runLatch.a = false; runLatch.d = false; };

  function playerIntent() {
    var mx = (keys["d"] ? 1 : 0) - (keys["a"] ? 1 : 0);
    var run = keys["shift"] || (mx < 0 && runLatch.a) || (mx > 0 && runLatch.d);
    return { moveX: mx, run: !!run, block: !!keys["s"] };
  }

  /* ---------- 阶段控制 ---------- */
  var screens = {
    start: document.getElementById("screen-start"),
    controls: document.getElementById("screen-controls"),
    pause: document.getElementById("screen-pause"),
    end: document.getElementById("screen-end"),
    loading: document.getElementById("screen-loading"),
    vs: document.getElementById("screen-vs")
  };
  var hud = document.getElementById("hud");
  function showScreen(name) {
    Object.keys(screens).forEach(function (k) { if (screens[k]) screens[k].classList.toggle("hidden", k !== name); });
  }

  /* 单局全量重置（保留旧newRound语义；比分不清零） */
  function newRound() {
    Game.sun = new Fighter({ id: "sun", name: "太阳神", x: 340, facing: 1 });
    Game.hades = new Fighter({ id: "hades", name: "哈迪斯", x: 940, facing: -1 });
    Game.ai = new HadesAI(Game.hades, Game.sun);
    Game.timer = 90; Game.winner = null; Game.hitstopT = 0;
    Game.shakeT = 0; Renderer.shakeX = 0; Renderer.shakeY = 0;
    Renderer.camImpact = 0;
    Game.introDark = 0; Game.introZoom = 0;
    FX.reset(); Combat.reset();
    AudioMan.setClimax(false);
  }
  Game.newRound = newRound;

  /* 场景+BGM+环境音联动 */
  function applyScene(key) {
    var def = Scenes.set(key);
    AudioMan.setBgm(def.bgm);
    AudioMan.setEnv(def.envSound);
    Game.lastScene = key;
  }
  Game.applyScene = applyScene;

  /* VS 开场 */
  function startMatch() {
    AudioMan.unlock();
    Game.__qaManual = false;
    Game.mode = "match";
    Game.score = { sun: 0, hades: 0 };
    Game.roundNum = 1;
    Game.roundsPlayed = 0;
    Game.phase = "vs";
    showScreen("vs");
    hud.classList.add("hidden");
    AudioMan.play("start", 0.9);
    Game.vsT = 2.2;
  }
  Game.startMatch = startMatch;

  /* 回合开场演出 */
  function beginRound() {
    newRound();
    Game.roundsPlayed++;
    var sceneKey = Scenes.pickForRound(Game.roundNum, Game.lastScene);
    applyScene(sceneKey);
    Game.phase = "roundIntro";
    showScreen(null);
    hud.classList.remove("hidden");
    if (Game.roundNum >= 3) {
      /* 决战7步演出：黑幕→雷鸣→闪电→登场→推镜→FINAL ROUND→开打 */
      Game.introT = 0; Game.introStep = 0;
      Game.introDark = 1;
      AudioMan.stopBgm();
    } else {
      Game.introT = 0; Game.introStep = 100;   // 普通回合简短过场
      Game.showAnnounce("ROUND " + Game.roundNum, 1.1);
      AudioMan.play("round", 0.9);
      AudioMan.playBgm();
      AudioMan.playEnv();
      Game.introDur = 1.4;
    }
  }
  Game.beginRound = beginRound;

  function updateIntro(dt) {
    Game.introT += dt;
    if (Game.roundNum >= 3) {
      var t = Game.introT;
      /* step0 0~0.8 黑幕+低频风声；step1 0.8 雷鸣；step2 1.6 闪电照亮；
         step3 2.2 角色登场（黑幕渐开）；step4 3.0 推镜；step5 3.8 FINAL ROUND；step6 4.8 开打 */
      if (Game.introStep === 0 && t >= 0.8) {
        Game.introStep = 1;
        AudioMan.play("final_gong", 1);
        AudioMan.play("thunder", 0.8);
      }
      if (Game.introStep === 1 && t >= 1.6) {
        Game.introStep = 2;
        Weather.lightning.flash = 1;
        Weather.lightning.boltX = 300 + Math.random() * 680;
        Weather.lightning.boltSeed = Math.random() * 100;
        AudioMan.play("thunder", 1);
      }
      if (Game.introStep === 2 && t >= 2.2) {
        Game.introStep = 3;
      }
      if (Game.introStep >= 3) {
        Game.introDark = Math.max(0, 1 - (t - 2.2) / 0.9);
      }
      if (Game.introStep === 3 && t >= 3.0) {
        Game.introStep = 4;
      }
      if (Game.introStep >= 4) {
        Game.introZoom = Math.max(0, 0.10 * (1 - (t - 3.0) / 1.6));
      }
      if (Game.introStep === 4 && t >= 3.8) {
        Game.introStep = 5;
        Game.showAnnounce("FINAL ROUND", 1.0);
        AudioMan.play("round", 1);
        AudioMan.playBgm();
        AudioMan.playEnv();
      }
      if (Game.introStep === 5 && t >= 4.8) {
        Game.introStep = 6;
        Game.introDark = 0; Game.introZoom = 0;
        Game.phase = "fight";
        Game.showAnnounce("FIGHT!", 0.8);
      }
    } else {
      if (Game.introT >= Game.introDur) {
        Game.phase = "fight";
        Game.showAnnounce("FIGHT!", 0.8);
      }
    }
  }

  function startFight() {
    /* 兼容旧入口（QA/再来一局）：直接开一场新BO3的第一局 */
    startMatch();
  }
  Game.startFightLegacy = function () {
    /* 跳过VS直达战斗（自动化测试用） */
    AudioMan.unlock();
    Game.__qaManual = false;
    Game.mode = "match";
    Game.score = { sun: 0, hades: 0 };
    Game.roundNum = 1;
    newRound();
    Game.roundsPlayed++;
    applyScene("day");
    Game.phase = "fight";
    showScreen(null);
    hud.classList.remove("hidden");
    AudioMan.playBgm();
    AudioMan.playEnv();
    Game.showAnnounce("FIGHT!", 1.0);
  };

  function pauseGame() {
    if (Game.phase !== "fight" && Game.phase !== "practice") return;
    Game._prePause = Game.phase;
    Game.phase = "pause";
    AudioMan.pauseBgm();
    showScreen("pause");
    syncSoundUI();
  }
  function resumeGame() {
    if (Game.phase !== "pause") return;
    Game.phase = Game._prePause || "fight";
    showScreen(null);
    AudioMan.resumeBgm();
  }
  function toMenu() {
    Game.phase = "menu";
    hud.classList.add("hidden");
    AudioMan.stopBgm();
    AudioMan.stopEnv();
    Weather.reset();
    Scenes.set("day");
    showScreen("start");
  }

  Game.showAnnounce = function (text, dur) {
    var box = document.getElementById("announce");
    document.getElementById("announce-text").textContent = text;
    box.classList.remove("hidden");
    this.announceT = dur;
  };
  Game.shake = function (amp, dur) { this.shakeAmp = Math.max(this.shakeAmp, amp); this.shakeT = Math.max(this.shakeT, dur); };
  Game.hitstop = function (t) { this.hitstopT = Math.max(this.hitstopT, t); };
  Game.cameraImpact = function (v) { Renderer.camImpact = Math.max(Renderer.camImpact, v); };

  Game.onKO = function (winner, loser) {
    if (this.phase !== "fight" && this.phase !== "practice") return;
    if (this.phase === "practice") { practiceHeal(); return; }
    this.endRound(winner === this.sun ? "win" : "lose");
  };

  /* 单局结束 → BO3推进 */
  function endRound(result) {
    Game.winner = result;
    var sun = Game.sun, hades = Game.hades;
    if (result === "win") { sun.setState("victory"); hades.ko = true; hades.setState("defeat"); Game.score.sun++; }
    else if (result === "lose") { hades.setState("victory"); sun.ko = true; sun.setState("defeat"); Game.score.hades++; }
    Game.showAnnounce(result === "draw" ? "TIME UP · DRAW" : "K.O.!", 1.2);
    AudioMan.stopBgm();
    AudioMan.stopEnv();
    AudioMan.play(result === "win" ? "victory" : "defeat", 1);
    FX.flash(result === "win" ? "#ffe9b0" : "#2a0850", 0.5, 0.5);
    Game.phase = "roundEnd";
    Game.roundEndT = 0;
    Game.roundResult = result;
  }
  Game.endRound = endRound;

  function updateRoundEnd(dt) {
    Game.roundEndT += dt;
    /* 平局：加时重赛本局（不计分），清晰不卡死 */
    if (Game.roundEndT >= 2.2) {
      var s = Game.score;
      if (Game.roundResult === "draw") {
        Game.showAnnounce("加时 · 再战本局", 1.0);
        beginRound();
        return;
      }
      if (s.sun >= 2 || s.hades >= 2) {
        showMatchEnd(s.sun >= 2 ? "win" : "lose");
      } else {
        Game.roundNum++;
        beginRound();
      }
    }
  }

  function showMatchEnd(result) {
    Game.phase = "end";
    var title = document.getElementById("end-title");
    var sub = document.getElementById("end-sub");
    var stats = document.getElementById("end-stats");
    title.className = "end-title " + (result === "win" ? "win" : "lose");
    title.textContent = result === "win" ? "YOU WIN" : "YOU LOSE";
    sub.textContent = result === "win" ? "太阳神的光辉照耀神域！MATCH OVER" : "冥界的黑暗吞噬了光明……MATCH OVER";
    var s = Game.sun.stats;
    stats.innerHTML = "最终比分 太阳神 " + Game.score.sun + " : " + Game.score.hades + " 哈迪斯<br>" +
      "总伤害 " + s.dealt + " · 命中 " + s.hits + " 次 · 最高连击 " + s.maxCombo + " · 必杀 " + s.specials + " 次";
    showScreen("end");
    hud.classList.add("hidden");
    AudioMan.stopBgm();
    AudioMan.stopEnv();
  }
  Game.showMatchEnd = showMatchEnd;

  /* ---------- 练习模式 ---------- */
  function startPractice() {
    AudioMan.unlock();
    Game.__qaManual = false;
    Game.mode = "practice";
    Game.practiceAI = true;
    newRound();
    applyScene("day");
    Game.phase = "practice";
    showScreen(null);
    hud.classList.remove("hidden");
    AudioMan.playBgm();
    Game.showAnnounce("练习模式", 1.2);
    syncPracticeUI();
  }
  Game.startPractice = startPractice;

  function practiceResetPos() {
    Game.sun.x = 340; Game.sun.y = 620; Game.sun.vx = 0; Game.sun.vy = 0; Game.sun.onGround = true;
    Game.sun.setState("idle"); Game.sun.ko = false;
    Game.hades.x = 940; Game.hades.y = 620; Game.hades.vx = 0; Game.hades.vy = 0; Game.hades.onGround = true;
    Game.hades.setState("idle"); Game.hades.ko = false;
    Game.ai.reset();
    Combat.reset();
    Game.showAnnounce("位置已重置", 0.7);
  }
  function practiceHeal() {
    Game.sun.hp = 100; Game.sun.ko = false; Game.sun.energy = 100;
    Game.sun.comboProtection = 0; Game.sun.downInvuln = 0;
    Game.hades.hp = 100; Game.hades.ko = false; Game.hades.energy = 100;
    Game.hades.comboProtection = 0; Game.hades.downInvuln = 0;
    Game.hades.rage = false; Game.ai.rageTriggered = false;
    Game.sun.specialCd = 0; Game.hades.specialCd = 0;
    Game.sun.setState("idle"); Game.hades.setState("idle");
    Game.showAnnounce("状态已恢复", 0.7);
  }
  function togglePracticeAI() {
    Game.practiceAI = !Game.practiceAI;
    Game.showAnnounce(Game.practiceAI ? "哈迪斯：行动" : "哈迪斯：木桩", 0.8);
    syncPracticeUI();
  }
  Game.practiceResetPos = practiceResetPos;
  Game.practiceHeal = practiceHeal;
  Game.togglePracticeAI = togglePracticeAI;
  function syncPracticeUI() {
    var b = document.getElementById("practice-ai-state");
    if (b) b.textContent = Game.practiceAI ? "AI:开" : "AI:关";
  }

  /* ---------- UI 绑定 ---------- */
  function bind(id, fn) { var e = document.getElementById(id); if (e) e.addEventListener("click", fn); }
  bind("btn-start", startMatch);
  bind("btn-practice", startPractice);
  bind("btn-controls", function () { Game.phase = "controls"; showScreen("controls"); });
  bind("btn-controls-back", function () { Game.phase = "menu"; showScreen("start"); });
  bind("btn-resume", resumeGame);
  bind("btn-pause-restart", function () { if (Game.mode === "practice") startPractice(); else startMatch(); });
  bind("btn-pause-menu", toMenu);
  bind("btn-rematch", startMatch);
  bind("btn-end-menu", toMenu);
  bind("btn-pr-reset", practiceResetPos);
  bind("btn-pr-heal", practiceHeal);
  bind("btn-pr-ai", togglePracticeAI);
  bind("btn-pr-exit", toMenu);

  function syncSoundUI() {
    ["btn-sound", "btn-sound-pause"].forEach(function (id) {
      var b = document.getElementById(id);
      if (!b) return;
      b.textContent = AudioMan.enabled ? "音效：开" : "音效：关";
      b.setAttribute("aria-pressed", AudioMan.enabled ? "true" : "false");
    });
    ["vol-slider", "vol-slider-pause"].forEach(function (id) {
      var e = document.getElementById(id);
      if (e) e.value = Math.round(AudioMan.volume * 100);
    });
  }
  ["btn-sound", "btn-sound-pause"].forEach(function (id) {
    bind(id, function () { AudioMan.unlock(); AudioMan.setEnabled(!AudioMan.enabled); syncSoundUI(); });
  });
  ["vol-slider", "vol-slider-pause"].forEach(function (id) {
    var e = document.getElementById(id);
    if (e) e.addEventListener("input", function (ev) { AudioMan.setVolume(ev.target.value / 100); syncSoundUI(); });
  });

  /* ---------- 固定时间步逻辑更新 ---------- */
  function logicUpdate(dt) {
    Game.time += dt;
    AudioMan.tick(dt);
    Renderer.camImpact = Math.max(0, Renderer.camImpact - dt * 2.2);

    if (Game.phase === "vs") {
      Game.vsT -= dt;
      if (Game.vsT <= 0) beginRound();
      return;
    }
    /* 练习工具条显隐 */
    var pb = document.getElementById("practice-bar");
    if (pb) pb.classList.toggle("hidden", Game.phase !== "practice");
    if (Game.phase === "roundIntro") {
      updateIntro(dt);
      Weather.update(dt);
      FX.update(dt);
      return;
    }
    if (Game.phase === "roundEnd") {
      updateRoundEnd(dt);
      if (Game.sun) { Game.sun.update(dt, {}, Game.hades); Game.hades.update(dt, {}, Game.sun); }
      Weather.update(dt);
      FX.update(dt);
      return;
    }
    if ((Game.phase === "fight" || Game.phase === "practice") && !Game.__qaManual) {
      if (Game.hitstopT > 0) {
        Game.hitstopT -= dt;
      } else {
        if (Game.phase === "fight") Game.timer -= dt;
        var pi = playerIntent();
        var aiIntent = (Game.phase === "practice" && !Game.practiceAI) ? {} : Game.ai.update(dt, Game);
        Game.sun.update(dt, pi, Game.hades);
        Game.hades.update(dt, aiIntent, Game.sun);
        Combat.update(Game, dt);
        /* 低血量音乐高潮 */
        var lowHp = Math.min(Game.sun.hp, Game.hades.hp) <= 30;
        AudioMan.setClimax(lowHp);
        if (Game.phase === "fight" && Game.timer <= 0) {
          var sp = Game.sun.hp / Game.sun.maxHp, hp = Game.hades.hp / Game.hades.maxHp;
          endRound(sp > hp ? "win" : hp > sp ? "lose" : "draw");
        }
      }
      Weather.update(dt);
      FX.update(dt);
    } else if ((Game.phase === "end" || Game.phase === "menu" || Game.phase === "controls") && !Game.__qaManual) {
      if (Game.sun) { Game.sun.update(dt, {}, Game.hades); Game.hades.update(dt, {}, Game.sun); }
      Weather.update(dt);
      FX.update(dt);
    }

    if (Game.announceT > 0) {
      Game.announceT -= dt;
      if (Game.announceT <= 0) document.getElementById("announce").classList.add("hidden");
    }
    if (Game.shakeT > 0) {
      Game.shakeT -= dt;
      var a = Game.shakeAmp * Math.max(0, Game.shakeT) * 3;
      Renderer.shakeX = (Math.random() * 2 - 1) * a;
      Renderer.shakeY = (Math.random() * 2 - 1) * a;
      if (Game.shakeT <= 0) { Game.shakeAmp = 0; Renderer.shakeX = 0; Renderer.shakeY = 0; }
    }
  }
  Game.logicUpdate = logicUpdate;   // QA可同步步进

  /* ---------- 主循环：accumulator 60Hz 逻辑 + rAF 渲染 ---------- */
  var last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    var frameDt = Math.min(MAX_ACC, (now - last) / 1000);
    last = now;
    if (!window.Assets || !Assets.ready) return;
    Weather.reportFrame(frameDt);
    Game._acc += frameDt;
    var steps = 0;
    while (Game._acc >= STEP && steps < 8) {
      logicUpdate(STEP);
      Game._acc -= STEP;
      steps++;
    }
    if (steps >= 8) Game._acc = 0;   // 追帧上限兜底

    ctx.clearRect(0, 0, W, H);
    if (Game.sun) {
      Renderer.draw(Game, ctx, Game.time);
      if (Game.phase === "fight" || Game.phase === "pause" || Game.phase === "practice" ||
          Game.phase === "roundIntro" || Game.phase === "roundEnd") Renderer.syncHUD(Game);
    } else {
      var bg = window.Scenes ? Scenes.bgImage() : Assets.images.arena;
      if (bg) {
        var scale = Math.max(W / 1600, H / 900);
        ctx.drawImage(bg, (W - 1600 * scale) / 2, H - 900 * scale, 1600 * scale, 900 * scale);
      }
      FX.drawAmbient(ctx);
    }
  }

  window.onAssetsReady = function () {
    if (Assets.failed.length) console.warn("部分素材加载失败：", Assets.failed);
    FX.reset();
    Scenes.set("day");
    newRound();
    Game.phase = "menu";
    showScreen("start");
    syncSoundUI();
  };
  requestAnimationFrame(loop);
})();