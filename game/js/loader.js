/* loader.js —— 传统脚本加载本地素材（兼容 file://，无 fetch / 无 ES Module） */
(function () {
  "use strict";
  var Assets = { images: {}, sounds: {}, ready: false, failed: [] };
  window.Assets = Assets;

  var meta = window.SPRITE_META || { sprites: {}, background: null };
  var jobs = [];

  Object.keys(meta.sprites).forEach(function (key) {
    jobs.push({ type: "img", key: key, src: meta.sprites[key].file });
  });
  if (meta.background) jobs.push({ type: "img", key: "arena", src: meta.background.file });
  /* 2.0 四场景背景 */
  ["day", "frost", "storm", "ragnarok"].forEach(function (s) {
    jobs.push({ type: "img", key: "bg_" + s, src: "assets/backgrounds/bg_" + s + ".jpg" });
  });
  jobs.push({ type: "img", key: "portrait_sun", src: "assets/characters/portrait_sun.png" });
  jobs.push({ type: "img", key: "portrait_hades", src: "assets/characters/portrait_hades.png" });

  var sfxNames = ["start", "swing", "swing_heavy", "hit", "hit_heavy", "block", "jump",
    "dodge", "charge", "special_sun", "special_hades", "rage", "victory", "defeat",
    /* 2.0 新增音效与环境音 */
    "thunder", "hit_light", "hit_skill", "finisher", "land", "round", "final_gong",
    "env_rain", "env_downpour", "env_wind"];
  sfxNames.forEach(function (n) { jobs.push({ type: "snd", key: n, src: "assets/sounds/" + n + ".wav" }); });
  jobs.push({ type: "snd", key: "bgm", src: "assets/music/bgm.wav" });
  /* 2.0 四套场景BGM */
  ["bgm_day", "bgm_frost", "bgm_storm", "bgm_ragnarok"].forEach(function (n) {
    jobs.push({ type: "snd", key: n, src: "assets/music/" + n + ".wav" });
  });

  var done = 0, total = jobs.length;
  var fill = document.getElementById("loading-fill");

  function progress() {
    done++;
    if (fill) fill.style.width = Math.round(done / total * 100) + "%";
    if (done >= total) finish();
  }
  function finish() {
    Assets.ready = true;
    if (typeof window.onAssetsReady === "function") window.onAssetsReady();
  }

  jobs.forEach(function (job) {
    if (job.type === "img") {
      var im = new Image();
      im.onload = function () { Assets.images[job.key] = im; progress(); };
      im.onerror = function () { Assets.failed.push(job.src); progress(); };
      im.src = job.src;
    } else {
      var au = new Audio();
      au.preload = "auto";
      var settled = false;
      var ok = function () { if (!settled) { settled = true; Assets.sounds[job.key] = au; progress(); } };
      var bad = function () { if (!settled) { settled = true; Assets.failed.push(job.src); progress(); } };
      au.addEventListener("canplaythrough", ok, { once: true });
      au.addEventListener("error", bad, { once: true });
      // file:// 下部分浏览器不触发 canplaythrough，超时兜底
      setTimeout(function () { if (!settled) { if (au.readyState >= 2) ok(); else ok(); } }, 6000);
      au.src = job.src;
      au.load();
    }
  });
})();