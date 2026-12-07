/* audio.js —— 本地音频管理：音效池 + 场景BGM切换 + 环境音层 + ducking + 音量/静音 */
(function () {
  "use strict";
  var AudioMan = {
    enabled: true,
    volume: 0.8,
    unlocked: false,
    bgmEl: null,
    bgmKey: null,
    envEl: null,
    envKey: null,
    _pools: {},
    _duckT: 0,
    _climax: false,
    _bgmBase: 0.55,
    unlock: function () {
      this.unlocked = true;
      this.applyVolume();
    },
    setEnabled: function (on) {
      this.enabled = on;
      if (!on) { this.stopBgm(); this.stopEnv(); }
      else { if (this._bgmWanted) this.playBgm(); if (this._envWanted) this.playEnv(); }
      this.applyVolume();
    },
    setVolume: function (v) {
      this.volume = Math.max(0, Math.min(1, v));
      this.applyVolume();
    },
    applyVolume: function () {
      var duck = this._duckT > 0 ? 0.35 : 1;
      if (this.bgmEl) this.bgmEl.volume = this.enabled ? this.volume * this._bgmBase * duck : 0;
      if (this.envEl) this.envEl.volume = this.enabled ? this.volume * 0.4 : 0;
    },
    /* 每逻辑帧调用：ducking 衰减恢复 */
    tick: function (dt) {
      if (this._duckT > 0) {
        this._duckT -= dt;
        if (this._duckT <= 0) this.applyVolume();
      }
    },
    duck: function (dur) {
      this._duckT = Math.max(this._duckT, dur || 1.2);
      this.applyVolume();
    },
    /* 低血量高潮：提高BGM存在感（音量+可选高潮轨） */
    setClimax: function (on) {
      if (this._climax === on) return;
      this._climax = on;
      this._bgmBase = on ? 0.72 : 0.55;
      this.applyVolume();
    },
    _bgmWanted: false,
    /* 场景BGM：key 如 bgm_day；平滑切换（旧轨淡出由新轨直接替换，file://下简单可靠） */
    setBgm: function (key) {
      if (this.bgmKey === key) return;
      var src = window.Assets && Assets.sounds[key];
      if (!src) { key = "bgm"; src = window.Assets && Assets.sounds.bgm; }
      if (!src) return;
      if (this.bgmEl) { this.bgmEl.pause(); this.bgmEl.currentTime = 0; }
      this.bgmKey = key;
      this.bgmEl = src;
      this.bgmEl.loop = true;
      this.applyVolume();
      if (this._bgmWanted) this.playBgm();
    },
    playBgm: function () {
      this._bgmWanted = true;
      if (!this.bgmEl) this.setBgm(this.bgmKey || "bgm");
      if (!this.unlocked || !this.enabled || !this.bgmEl) return;
      var p = this.bgmEl.play();
      if (p && p.catch) p.catch(function () {});
    },
    stopBgm: function () {
      this._bgmWanted = false;
      if (this.bgmEl) { this.bgmEl.pause(); this.bgmEl.currentTime = 0; }
    },
    pauseBgm: function () { if (this.bgmEl) this.bgmEl.pause(); this.pauseEnv(); },
    resumeBgm: function () {
      if (this._bgmWanted && this.enabled && this.unlocked && this.bgmEl) { var p = this.bgmEl.play(); if (p && p.catch) p.catch(function () {}); }
      if (this._envWanted) this.playEnv();
    },
    /* 环境音层：雨/暴雨/风雪，独立于BGM循环 */
    _envWanted: false,
    setEnv: function (key) {
      if (this.envKey === key) return;
      if (this.envEl) { this.envEl.pause(); this.envEl.currentTime = 0; }
      this.envKey = key;
      this.envEl = key && window.Assets ? Assets.sounds[key] : null;
      if (this.envEl) { this.envEl.loop = true; this.applyVolume(); }
      if (this._envWanted) this.playEnv();
    },
    playEnv: function () {
      this._envWanted = true;
      if (!this.unlocked || !this.enabled || !this.envEl) return;
      var p = this.envEl.play();
      if (p && p.catch) p.catch(function () {});
    },
    stopEnv: function () {
      this._envWanted = false;
      if (this.envEl) { this.envEl.pause(); this.envEl.currentTime = 0; }
    },
    pauseEnv: function () { if (this.envEl) this.envEl.pause(); },
    play: function (name, volScale) {
      if (!this.unlocked || !this.enabled) return;
      var src = window.Assets && Assets.sounds[name];
      if (!src) return;
      var pool = this._pools[name] || (this._pools[name] = []);
      var el = null;
      for (var i = 0; i < pool.length; i++) {
        if (pool[i].paused || pool[i].ended) { el = pool[i]; break; }
      }
      if (!el) {
        if (pool.length >= 6) { el = pool[0]; } else { el = src.cloneNode(); pool.push(el); }
      }
      el.volume = Math.max(0, Math.min(1, this.volume * (volScale == null ? 1 : volScale)));
      el.currentTime = 0;
      var p = el.play();
      if (p && p.catch) p.catch(function () {});
    }
  };
  window.AudioMan = AudioMan;
})();