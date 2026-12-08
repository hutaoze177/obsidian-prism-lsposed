#!/usr/bin/env node
/**
 * build-bundle.mjs — 把 Obsidian Prism 的纯前端通道编译成 Android WebView 可注入的单文件 bundle
 *
 * 设计要点（全部经实测验证，见 tools/out/.probe-*.cjs 探测记录）：
 *   1. 绝不写入 `_upstream/` —— builder 统一传 `{ noDiskCache: true }`；
 *      host-guard 替换通过 `require.cache` 预注入完成（纯内存，不落盘）。
 *   2. host-guard 原生只放行 file:/about: 与 localhost 的 http(s)；
 *      Android WebView 若加载 https 远端或局域网 http，Ch4/Ch13/Ch14/Ch15 会被
 *      `skipped-non-host` 拦掉（实测：https 下 4 个通道全灭，即使页面有宿主 DOM 标记）。
 *      本脚本用「移动端放行版」guard 替换：保留子帧拦截、devtools/data/chrome-extension
 *      等黑名单协议、/viewer|sandbox|stream|api 路径拦截，仅放开主机白名单判定。
 *      注意：不能对产物做文本正则替换 —— 压缩器会做字符串池化，原文形态已不存在。
 *   3. Ch4 汉化用 `tools/out/merged-zh-CN.json`（8103 条 exact + 469 条 patterns），
 *      通过上游真实的 `__agPrismHostI18nFactory.mountHostI18n({root, doc, mode, dict})`
 *      挂载（`window.__agPrismHostI18n` 是挂载后的实例，不是工厂，不能直接调 mount）。
 *   4. 每个通道独立 try/catch 隔离，互不阻断。
 *   5. 顶部幂等防重保护；最先内联 webview-shim.js。
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const UPSTREAM = path.join(ROOT, '_upstream', 'obsidian-prism');
const GUARD_PATH = path.join(UPSTREAM, 'src', 'channels', 'host-guard.cjs');
const SHIM_PATH = path.join(HERE, 'webview-shim.js');
const MERGED_DICT_PATH = path.join(HERE, 'out', 'merged-zh-CN.json');
const OUT_PATH = path.join(ROOT, 'app', 'src', 'main', 'assets', 'obsidian_prism_bundle.js');

const I18N_RUNTIME_PATH = path.join(UPSTREAM, 'vendor', 'host-i18n', 'host-i18n-runtime.js');
const I18N_REVERSE_PATH = path.join(UPSTREAM, 'vendor', 'host-i18n', 'reverse-patterns.js');

// ═══════════════════════════════════════════════════════════════════
// 0. 前置校验
// ═══════════════════════════════════════════════════════════════════
const REQUIRED = [
  ['webview-shim.js', SHIM_PATH],
  ['merged-zh-CN.json', MERGED_DICT_PATH],
  ['host-i18n-runtime.js', I18N_RUNTIME_PATH],
  ['reverse-patterns.js', I18N_REVERSE_PATH],
  ['cdp.js', path.join(UPSTREAM, 'cdp.js')],
  ['host-guard.cjs', GUARD_PATH],
];
for (const [label, p] of REQUIRED) {
  if (!fs.existsSync(p)) {
    console.error(`[fatal] 缺少必需文件：${label} -> ${p}`);
    process.exit(1);
  }
}

// ═══════════════════════════════════════════════════════════════════
// 1. 移动端放行版 host-guard（纯内存替换）
// ═══════════════════════════════════════════════════════════════════
// 保留的防误伤保护（与上游逐项对齐）：
//   · 子帧拦截 window.self !== window.top
//   · 黑名单协议 devtools:/data:/chrome:/chrome-extension:/edge:/blob:/plugin:
//   · vscode-file:/app:/about: 下的 launchpad / untitled 特殊页
//   · /viewer /sandbox /stream /api 路径拦截
// 放开的部分：
//   · http(s) 主机白名单（原本只允许 127.0.0.1 / localhost / [::1]）
//   · DOM 标记与 title 含 antigravity 的兜底判定
const MOBILE_MAIN_FRAME_HOST_GUARD = `    try {
      if (window.self !== window.top) return { ok: false, status: 'skipped-subframe' };
    } catch {
      return { ok: false, status: 'skipped-subframe' };
    }
    const hasDomMarker = () => {
      try {
        if (
          document.body &&
          document.body.classList &&
          (document.body.classList.contains('theme-standalone') || document.body.classList.contains('monaco-workbench'))
        ) {
          return true;
        }
        return Boolean(
          typeof document.querySelector === 'function' &&
            document.querySelector(
              '.agy-shell, .agy-home, [data-testid="aux-pane-split"], [data-testid="conversation-view"], [data-testid="agent-input-box"], [data-testid="model-selector-trigger"], .monaco-workbench'
            )
        );
      } catch {
        return false;
      }
    };
    let needDomMarkerOnReady = false;
    let isPlainHttpLocalhost = false;
    try {
      const loc = typeof window !== 'undefined' && window.location;
      const href = loc && typeof loc.href === 'string' ? loc.href : '';
      if (href) {
        const low = href.toLowerCase();
        if (low.startsWith('devtools://') || low.startsWith('data:') || low.startsWith('chrome:') || low.startsWith('chrome-extension:') || low.startsWith('edge:') || low.startsWith('blob:') || low.startsWith('plugin:')) {
          return { ok: false, status: 'skipped-non-host' };
        }
        if (low.startsWith('vscode-file://') || low.startsWith('app://') || low.startsWith('about:')) {
          const ttl = String(document.title || '').trim();
          if (/^(?:untitled|launchpad)$/i.test(ttl) || /\\/launchpad(?:\\.html)?(?:[?#]|$)/i.test(low)) {
            return { ok: false, status: 'skipped-non-host' };
          }
        }
        if (low.startsWith('http:') || low.startsWith('https:')) {
          let pathname = '/';
          try {
            pathname = String(new URL(href).pathname || '/').toLowerCase();
          } catch {
            pathname = '/';
          }
          if (/^\\/(?:viewer(?:\\/|$)|sandbox(?:\\/|$)|stream(?:\\/|$)|api(?:\\/|$))/.test(pathname)) {
            return { ok: false, status: 'skipped-non-host' };
          }
        }
      }
    } catch {}`;

const MOBILE_OMNI_SIDEBAR_HOST_GUARD = `    try {
      const loc = typeof window !== 'undefined' && window.location;
      const href = loc && typeof loc.href === 'string' ? loc.href : '';
      if (href) {
        const low = href.toLowerCase();
        if (low.startsWith('devtools://') || low.startsWith('data:') || low.startsWith('chrome:') || low.startsWith('chrome-extension:') || low.startsWith('edge:') || low.startsWith('blob:') || low.startsWith('plugin:')) {
          return { ok: false, status: 'skipped-non-host' };
        }
        if (low.startsWith('vscode-file://') || low.startsWith('app://') || low.startsWith('about:')) {
          const ttl = String(document.title || '').trim();
          if (/^(?:untitled|launchpad)$/i.test(ttl) || /\\/launchpad(?:\\.html)?(?:[?#]|$)/i.test(low)) {
            return { ok: false, status: 'skipped-non-host' };
          }
        }
        if (low.startsWith('http:') || low.startsWith('https:')) {
          let pathname = '/';
          try {
            pathname = String(new URL(href).pathname || '/').toLowerCase();
          } catch {
            pathname = '/';
          }
          if (/^\\/(?:viewer(?:\\/|$)|sandbox(?:\\/|$)|stream(?:\\/|$)|api(?:\\/|$))/.test(pathname)) {
            return { ok: false, status: 'skipped-non-host' };
          }
        }
      }
    } catch {}`;

// 必须在 require cdp.js 之前预填模块缓存
require.cache[GUARD_PATH] = {
  id: GUARD_PATH,
  filename: GUARD_PATH,
  loaded: true,
  children: [],
  paths: [],
  exports: {
    CHANNEL_MAIN_FRAME_HOST_GUARD: MOBILE_MAIN_FRAME_HOST_GUARD,
    CHANNEL_OMNI_SIDEBAR_HOST_GUARD: MOBILE_OMNI_SIDEBAR_HOST_GUARD,
  },
};

const cdp = require(path.join(UPSTREAM, 'cdp.js'));
const { minifySingleSource } = require(path.join(UPSTREAM, 'src', 'compiler', 'js-string-pool.cjs'));
const { packTextJsExpr } = require(path.join(UPSTREAM, 'src', 'compiler', 'js-serializer.cjs'));
const { computeHash, serializeJsonForEval } = require(path.join(UPSTREAM, 'src', 'utils', 'fs-safe.cjs'));

// ═══════════════════════════════════════════════════════════════════
// 2. 移动端默认配置
// ═══════════════════════════════════════════════════════════════════
// 与 tools/webview-shim.js 的 DEFAULT_MOBILE_CFG 保持一致；
// 额外补 userBubbleStyle / permissionIconTone —— Ch22 的真实开关是这两个键，
// 上游没有 visualAccents 这个配置项（传 visualAccents 会让 Ch22 输出 0 字节）。
const MOBILE_CFG = {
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
  // 桌面端通道一律关闭
  omniModule: 'off',
  sidebarStudio: 'off',
  thoughtTranslate: 'off',
  inlineDiff: 'off',
  projectPartitions: 'off',
  composerDrafts: 'off',
  promptEnhancer: 'off',
  periodicModelPicker: 'off',
  // Ch22 视觉强调的真实开关
  userBubbleStyle: 'prism',
  permissionIconTone: 'duotone',
  features: { wallpaper: false, mascot: true, ai: false },
};

const BUILD_OPTS = { noDiskCache: true };

// ═══════════════════════════════════════════════════════════════════
// 2b. Ch1 内部宿主门控补丁
// ═══════════════════════════════════════════════════════════════════
// 关键：Ch1 主包**不读** host-guard.cjs，它自带一份硬编码门控（源码见
// `src/compiler/ch1-templates.cjs` 的 `h()`），核心那一行是：
//     const z = /^(https?):\/\/(127\.0\.0\.1|localhost|\[::1\]).../.exec(l);
//     if (!z) return /^https?:/.test(l) ? 'reject' : 'ok';
// 也就是 https 非 localhost 一律 reject，并且 reject 会触发 teardown `s()`，
// 把 __agPrism 及所有子通道一并清掉 —— 实测在 https 页面 Ch1 完全不挂载。
// 压缩后该行的形态固定为：if(!z)return/^https?:/[<pool>](<href>)?<reject>:<ok>
// 这里把它换成「保留 /viewer|sandbox|stream|api 路径拦截，放开主机白名单」。
const CH1_GATE_RE = /if\(!z\)return\/\^https\?:\/\[(\w+)\]\((\w+)\)\?(\w+):(\w+)/;

function patchCh1HostGate(code, channelId) {
  const src = String(code || '');
  const m = CH1_GATE_RE.exec(src);
  if (!m) {
    console.warn(`[warn] ${channelId}: 未匹配到 Ch1 内部宿主门控，保持原样（https 页面可能不挂载）`);
    return src;
  }
  const [, , hrefVar, rejectVar, okVar] = m;
  const replacement =
    `if(!z){` +
    `if(!/^https?:/.test(${hrefVar}))return ${okVar};` +
    `var __mp=(${hrefVar}.match(/^https?:\\/\\/[^\\/?#]*(\\/[^?#]*)?/)||[])[1]||'/';` +
    `return /^\\/(?:viewer|sandbox|stream|api)(?:\\/|$)/.test(__mp.toLowerCase())?${rejectVar}:${okVar}` +
    `}`;
  return src.slice(0, m.index) + replacement + src.slice(m.index + m[0].length);
}

// ═══════════════════════════════════════════════════════════════════
// 3. Ch4 汉化通道：用合并词典替换上游 zh-CN.json
// ═══════════════════════════════════════════════════════════════════
function buildMobileHostI18nExpression(config) {
  const minRev = minifySingleSource(fs.readFileSync(I18N_REVERSE_PATH, 'utf8'), { allowMemberProps: false });
  const minRt = minifySingleSource(fs.readFileSync(I18N_RUNTIME_PATH, 'utf8'), { allowMemberProps: false });
  const minRuntime = minRev ? `${minRev};\n${minRt}` : minRt;

  const dict = JSON.parse(fs.readFileSync(MERGED_DICT_PATH, 'utf8'));
  const plainJson = JSON.stringify(dict).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const dictRaw = `JSON.parse(${packTextJsExpr(plainJson, 5600)})`;

  const codeHash = computeHash(`${minRuntime}:${dictRaw}`);

  const mode = config.hostLocalization === 'off' ? 'off' : config.hostLocalization === 'on' ? 'on' : 'auto';
  const modeJson = serializeJsonForEval(mode);
  const hashJson = serializeJsonForEval(codeHash);

  return `(() => {
  try {
${MOBILE_MAIN_FRAME_HOST_GUARD}

    let targetMode = ${modeJson};
    try {
      const liveCfg = window.__agPrism?.getState?.()?.cfg;
      if (liveCfg && typeof liveCfg === 'object') {
        if (liveCfg.hostLocalization === 'off') {
          targetMode = 'off';
        } else {
          targetMode = liveCfg.hostLocalization === 'on' ? 'on' : 'auto';
          const liveLang = liveCfg.language || liveCfg.lang || '';
          const navLang = (!liveLang || liveLang === 'auto')
            ? String((typeof navigator !== 'undefined' && ((navigator.languages && navigator.languages[0]) || navigator.language)) || '')
                .trim().split(/[.@]/)[0].toLowerCase().replace(/_/g, '-')
            : '';
          const invalidExplicit = liveLang && liveLang !== 'zh-CN' && liveLang !== 'auto';
          const invalidAuto = (!liveLang || liveLang === 'auto') && navLang && navLang !== 'zh' && !/^zh-(?:cn|hans|sg)(?:-|$)/.test(navLang);
          if (invalidExplicit || invalidAuto) {
            try { window.__agPrismHostI18n?.destroy?.(); document.documentElement?.removeAttribute?.('data-ag-prism-host-i18n'); } catch {}
            return { ok: true, status: 'off', skippedByLiveCfg: true };
          }
        }
      }
    } catch {}

    const targetHash = ${hashJson};
    const mountOrReuse = () => {
      if (needDomMarkerOnReady && !hasDomMarker() && (isPlainHttpLocalhost || !/\\bantigravity\\b/i.test(String(document.title || '')))) {
        return { ok: false, status: 'skipped-non-host' };
      }
      const existing = window.__agPrismHostI18n;
      if (existing && existing.__prismCodeHash === targetHash && typeof existing.getStatus === 'function') {
        const st = existing.getStatus();
        const isHealthyForTarget =
          st &&
          st.mode === targetMode &&
          (targetMode === 'off'
            ? st.status === 'off-enforced' || st.status === 'off-blocked'
            : st.status === 'active' || st.status === 'yielded');
        if (isHealthyForTarget) {
          return { ok: true, reused: true, codeHash: targetHash, ...st };
        }
        if (typeof existing.setMode === 'function') {
          const switched = existing.setMode(targetMode);
          try { (window.__agPrism || window.__agClaudeStyle)?.sync?.(); } catch {}
          return { ok: true, modeSwitched: true, codeHash: targetHash, ...switched };
        }
      }
      try { existing?.destroy?.(); } catch {}

      ${minRuntime};
      const factory = window.__agPrismHostI18nFactory || globalThis.__agPrismHostI18nFactory;
      if (!factory || typeof factory.mountHostI18n !== 'function') {
        return { ok: false, status: 'factory-missing' };
      }
      const inst = factory.mountHostI18n({
        root: window,
        doc: document,
        mode: targetMode,
        dict: ${dictRaw},
      });
      if (inst && typeof inst === 'object') {
        inst.__prismCodeHash = targetHash;
      }
      const cur = inst && typeof inst.getStatus === 'function' ? inst.getStatus() : { status: 'active' };
      try { (window.__agPrism || window.__agClaudeStyle)?.sync?.(); } catch {}
      return { ok: true, codeHash: targetHash, ...cur };
    };

    if (needDomMarkerOnReady && typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', () => { try { mountOrReuse(); } catch {} }, { once: true });
      return { ok: true, status: 'deferred', codeHash: targetHash };
    }
    return mountOrReuse();
  } catch (err) {
    return { ok: false, status: 'error', channel: 'hostI18n', error: String(err && err.message || err).slice(0, 300), stack: String(err && err.stack || '').slice(0, 600) };
  }
  })()`;
}

// ═══════════════════════════════════════════════════════════════════
// 4. 通道清单
// ═══════════════════════════════════════════════════════════════════
const CHANNELS = [
  {
    id: 'ch1-main',
    label: 'Ch1 主包(样式+RUNTIME_PARTS)',
    build: () => patchCh1HostGate(cdp.buildInjectExpression(MOBILE_CFG, BUILD_OPTS), 'ch1-main'),
  },
  {
    id: 'ch4-host-i18n',
    label: 'Ch4 宿主汉化(8103+469)',
    build: () => buildMobileHostI18nExpression(MOBILE_CFG),
  },
  {
    id: 'ch9-settings',
    label: 'Ch9 设置面板',
    build: () => cdp.buildSettingsChannelExpression(MOBILE_CFG, BUILD_OPTS),
  },
  {
    id: 'ch10-mascot',
    label: 'Ch10 像素伙伴',
    build: () => cdp.buildMascotChannelExpression(MOBILE_CFG, BUILD_OPTS),
  },
  {
    id: 'ch10.5-mascot-bond',
    label: 'Ch10.5 羁绊系统',
    build: () => cdp.buildMascotBondChannelExpression(MOBILE_CFG, BUILD_OPTS),
  },
  {
    id: 'ch13-telemetry',
    label: 'Ch13 512K 物理试管',
    build: () => cdp.buildTelemetryChannelExpression(MOBILE_CFG, BUILD_OPTS),
  },
  {
    id: 'ch14-effort-slider',
    label: 'Ch14 推理力度滑块',
    build: () => cdp.buildEffortSliderChannelExpression(MOBILE_CFG, BUILD_OPTS),
  },
  {
    id: 'ch15-workbench',
    label: 'Ch15 工作台增强',
    build: () => cdp.buildWorkbenchEnhancerChannelExpression(MOBILE_CFG, BUILD_OPTS),
  },
  {
    id: 'ch22-visual-accents',
    label: 'Ch22 视觉强调',
    build: () => cdp.buildVisualAccentsExpression(MOBILE_CFG, BUILD_OPTS),
  },
  {
    id: 'ch26-host-perf',
    label: 'Ch26 宿主性能加速',
    build: () => cdp.buildHostPerfChannel(MOBILE_CFG, BUILD_OPTS),
  },
];

// ═══════════════════════════════════════════════════════════════════
// 5. 组装
// ═══════════════════════════════════════════════════════════════════
function buildBundle() {
  const shimSource = fs.readFileSync(SHIM_PATH, 'utf8');
  const cfgJson = JSON.stringify(MOBILE_CFG);

  const parts = [];
  const stats = [];
  const skipped = [];

  parts.push('/* Obsidian Prism · Android WebView bundle — generated by tools/build-bundle.mjs */');
  parts.push('(function () {');
  parts.push("  'use strict';");
  parts.push('  if (typeof window === "undefined") return;');
  parts.push('  // —— 幂等防重保护 ——');
  parts.push('  if (window.__PRISM_INJECTED__) return;');
  parts.push('  window.__PRISM_INJECTED__ = true;');
  parts.push('');
  parts.push('  // —— 移动端默认配置（webview-shim 会与 localStorage 中的用户配置合并）——');
  parts.push(`  try { if (!window.__AG_PRISM_ANDROID_CFG__) window.__AG_PRISM_ANDROID_CFG__ = ${cfgJson}; } catch (e) { window.__AG_PRISM_ANDROID_CFG__ = ${cfgJson}; }`);
  parts.push('');

  parts.push('  // ─────────────────────────────────────────────────────────────');
  parts.push('  // 0) WebView 兼容 shim（最先执行）');
  parts.push('  // ─────────────────────────────────────────────────────────────');
  parts.push('  try {');
  // 原样内联，绝不缩进：缩进会改动源码里多行模板字符串的语义
  parts.push(shimSource);
  parts.push("  } catch (e) { console.error('[ObsidianPrism][shim]', e); }");
  parts.push('');

  for (const ch of CHANNELS) {
    let expr = '';
    let err = null;
    const t0 = Date.now();
    try {
      expr = String(ch.build() || '');
    } catch (e) {
      err = e;
    }
    const ms = Date.now() - t0;

    if (err) {
      console.error(`[warn] ${ch.id} 构建失败：${err && err.message}`);
      stats.push({ id: ch.id, label: ch.label, bytes: 0, ms, status: 'BUILD-FAILED' });
      continue;
    }
    if (!expr.trim()) {
      console.warn(`[warn] ${ch.id} 输出为空（通道未启用），已跳过`);
      skipped.push(ch.id);
      stats.push({ id: ch.id, label: ch.label, bytes: 0, ms, status: 'EMPTY' });
      continue;
    }

    parts.push('  // ─────────────────────────────────────────────────────────────');
    parts.push(`  // ${ch.label}`);
    parts.push('  // ─────────────────────────────────────────────────────────────');
    parts.push('  try {');
    // 通道产物可能是「表达式」也可能是「语句序列」（如 'use strict';const __W=...），
    // 原样内联进 try 块执行，不加缩进、不加赋值前缀。
    parts.push(expr);
    parts.push(`  } catch (e) { console.error('[ObsidianPrism][${ch.id}]', e); }`);
    parts.push('');

    stats.push({ id: ch.id, label: ch.label, bytes: Buffer.byteLength(expr, 'utf8'), ms, status: 'OK' });
  }

  // Ch1 初始化之后，让 localStorage 中的移动端用户配置立即生效
  parts.push('  // ─────────────────────────────────────────────────────────────');
  parts.push('  // 应用 localStorage 中的移动端用户配置（Ch1 初始化之后）');
  parts.push('  // ─────────────────────────────────────────────────────────────');
  parts.push('  try {');
  parts.push('    window.__agPrism?.refreshConfig?.(window.__AG_PRISM_ANDROID_CFG__);');
  parts.push("  } catch (e) { console.error('[ObsidianPrism][refreshConfig]', e); }");
  parts.push('');
  parts.push('  try { console.log("[ObsidianPrism] Android bundle ready"); } catch (e) {}');
  parts.push('})();');
  parts.push('');

  return { source: parts.join('\n'), stats, skipped };
}

// ═══════════════════════════════════════════════════════════════════
// 6. 主流程
// ═══════════════════════════════════════════════════════════════════
function main() {
  const t0 = Date.now();
  const { source, stats, skipped } = buildBundle();

  // 语法自检：new Function 只解析不执行
  try {
    new Function(source);
  } catch (e) {
    console.error('[fatal] 生成的 bundle 语法校验失败：', e && e.message);
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, source, 'utf8');

  const totalBytes = Buffer.byteLength(source, 'utf8');
  const elapsed = Date.now() - t0;

  const pad = (s, n) => {
    const w = [...String(s)].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0);
    return String(s) + ' '.repeat(Math.max(0, n - w));
  };
  const kb = (b) => (b / 1024).toFixed(1) + ' KB';

  const lines = [];
  lines.push('');
  lines.push('══ Obsidian Prism · Android Bundle 构建报告 ══════════════════');
  lines.push(pad('通道', 30) + pad('体积', 12) + pad('耗时', 10) + '状态');
  lines.push('─'.repeat(70));
  for (const s of stats) {
    lines.push(pad(s.label, 30) + pad(s.bytes ? kb(s.bytes) : '—', 12) + pad(s.ms + ' ms', 10) + s.status);
  }
  lines.push('─'.repeat(70));
  const chanBytes = stats.reduce((a, s) => a + s.bytes, 0);
  lines.push(pad('通道合计', 30) + pad(kb(chanBytes), 12));
  lines.push(pad('最终 bundle', 30) + pad(kb(totalBytes), 12) + pad(elapsed + ' ms', 10) + 'OK');
  lines.push('─'.repeat(70));
  lines.push(`输出路径：${path.relative(ROOT, OUT_PATH).replace(/\\/g, '/')}`);
  if (skipped.length) lines.push(`未启用通道：${skipped.join(', ')}`);
  lines.push('══════════════════════════════════════════════════════════════');
  console.log(lines.join('\n'));
}

main();
