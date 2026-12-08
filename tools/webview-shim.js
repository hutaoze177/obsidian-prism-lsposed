// Android WebView compatibility shim & localStorage persistence bridge for Obsidian Prism
(function () {
  'use strict';
  var W = typeof window !== 'undefined' ? window : globalThis;
  var STORAGE_KEY = 'ag_prism_android_config_v1';

  // Safe browser-side defaults tailored for Android WebView
  var DEFAULT_MOBILE_CFG = {
    language: 'zh-CN',
    lang: 'zh-CN',
    hostLocalization: 'on',
    palette: 'obsidian',
    lightPreset: 'crystal',
    themeOverride: 'auto',
    motionLevel: 'standard',
    performanceMode: 'balanced',
    mascot: 'crab',
    telemetryModule: 'auto',
    effortSliderModule: 'auto',
    workbenchEnhancer: 'on',
    contextMenu: 'on',
    visualAccents: 'on',
    hostPerf: 'on',
    // Explicitly disable desktop daemon / local FS / Windows wallpaper channels
    omniModule: 'off',
    sidebarStudio: 'off',
    thoughtTranslate: 'off',
    inlineDiff: 'off',
    projectPartitions: 'off',
    composerDrafts: 'off',
    promptEnhancer: 'off',
    periodicModelPicker: 'off',
    features: {
      wallpaper: false,
      mascot: true,
      ai: false
    }
  };

  function readStoredConfig() {
    try {
      var raw = W.localStorage && W.localStorage.getItem(STORAGE_KEY);
      if (!raw) return Object.assign({}, DEFAULT_MOBILE_CFG);
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return Object.assign({}, DEFAULT_MOBILE_CFG);
      }
      return Object.assign({}, DEFAULT_MOBILE_CFG, parsed, {
        features: Object.assign({}, DEFAULT_MOBILE_CFG.features, parsed.features || {})
      });
    } catch (e) {
      return Object.assign({}, DEFAULT_MOBILE_CFG);
    }
  }

  function writeStoredConfig(nextCfg) {
    try {
      if (W.localStorage) {
        W.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextCfg));
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function applyConfigPatch(patchObj) {
    if (!patchObj || typeof patchObj !== 'object' || Array.isArray(patchObj)) return false;
    var cur = readStoredConfig();
    var next = Object.assign({}, cur, patchObj);
    if (patchObj.language && !patchObj.lang) next.lang = patchObj.language;
    if (patchObj.lang && !patchObj.language) next.language = patchObj.lang;
    writeStoredConfig(next);
    W.__AG_PRISM_ANDROID_CFG__ = next;
    try {
      var api = W.__agPrism || W.__agClaudeStyle;
      if (api && typeof api.refreshConfig === 'function') {
        api.refreshConfig(next);
      }
    } catch (e) {}
    return true;
  }

  // Expose live config getter/setter for bundle bootstrap & settings panel
  W.__AG_PRISM_ANDROID_CFG__ = readStoredConfig();
  W.__agPrismAndroidStorage = {
    key: STORAGE_KEY,
    read: readStoredConfig,
    write: writeStoredConfig,
    patch: applyConfigPatch
  };

  // Replace desktop CDP Runtime.addBinding("__agPrismSetting") with localStorage persistence
  var settingBindingHandler = function (payload) {
    try {
      var parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (!parsed || typeof parsed !== 'object') return;
      if (parsed.batch && typeof parsed.batch === 'object') {
        applyConfigPatch(parsed.batch);
      } else if (parsed.entries && typeof parsed.entries === 'object') {
        applyConfigPatch(parsed.entries);
      } else if (typeof parsed.key === 'string') {
        var one = {};
        one[parsed.key] = parsed.value;
        applyConfigPatch(one);
      } else {
        applyConfigPatch(parsed);
      }
    } catch (e) {
      try { console.warn('[ObsidianPrism][AndroidShim] setting write failed:', e); } catch (_) {}
    }
  };

  if (typeof W.__agPrismSetting !== 'function') {
    W.__agPrismSetting = settingBindingHandler;
  }
  if (typeof W.__agClaudeStyleSetting !== 'function') {
    W.__agClaudeStyleSetting = settingBindingHandler;
  }

  // Safe process shim for any browser bundle snippet that reads process.env without typeof guard
  if (typeof W.process === 'undefined') {
    W.process = { env: {}, platform: 'android', versions: {} };
  }
})();
