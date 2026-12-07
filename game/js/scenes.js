/* scenes.js —— 2.0 场景定义与切换（四场景：白昼/寒霜/雷雨/暴雨决战）
   职责：场景元数据、按局选择、背景图键映射；天气参数交给 weather.js */
(function () {
  "use strict";
  var Scenes = {
    current: "day",
    defs: {
      day: {
        name: "神域白昼竞技场", bgKey: "bg_day",
        weather: "none", ambient: "gold",
        tint: null, groundGlow: "rgba(255,220,140,.35)",
        bgm: "bgm_day", envSound: null
      },
      frost: {
        name: "寒霜竞技场", bgKey: "bg_frost",
        weather: "snow", ambient: "ice",
        tint: "rgba(140,180,255,0.07)", groundGlow: "rgba(170,210,255,.30)",
        bgm: "bgm_frost", envSound: "env_wind"
      },
      storm: {
        name: "雷雨竞技场", bgKey: "bg_storm",
        weather: "rain", ambient: "dim",
        tint: "rgba(20,30,60,0.16)", groundGlow: "rgba(150,170,220,.22)",
        bgm: "bgm_storm", envSound: "env_rain"
      },
      ragnarok: {
        name: "诸神黄昏·暴雨决战", bgKey: "bg_ragnarok",
        weather: "downpour", ambient: "dark",
        tint: "rgba(30,5,50,0.22)", groundGlow: "rgba(160,90,220,.25)",
        bgm: "bgm_ragnarok", envSound: "env_downpour"
      }
    },
    /* BO3 选景：第1局白昼，第2局寒霜或雷雨（随机），第3局强制暴雨决战 */
    pickForRound: function (roundNum, prevScene) {
      if (roundNum >= 3) return "ragnarok";
      if (roundNum === 1) return "day";
      var pool = ["frost", "storm"].filter(function (s) { return s !== prevScene; });
      return pool[Math.floor(Math.random() * pool.length)] || "frost";
    },
    set: function (key) {
      if (!this.defs[key]) key = "day";
      this.current = key;
      if (window.Weather) Weather.setScene(this.defs[key]);
      return this.defs[key];
    },
    def: function () { return this.defs[this.current]; },
    bgImage: function () {
      var d = this.def();
      return window.Assets && (Assets.images[d.bgKey] || Assets.images.arena);
    }
  };
  window.Scenes = Scenes;
})();