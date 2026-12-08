#!/usr/bin/env node
/**
 * merge-i18n.mjs — 合并汉化词典
 *
 * 基底：_upstream/obsidian-prism/vendor/host-i18n/zh-CN.json
 *        结构 = { exact: { "英文": "中文", ... }, patterns: [ { regex, replacement } ] }
 * 补充：_upstream/Antigravity-Chinese-Localization/src/dictionary.js
 *        结构 = CommonJS 导出 { dictionary: {...}, coreWords: {...} }
 *
 * 规则：
 *   1. 以 Prism 的 exact 表为基底，原有 key 一个不动、顺序不变（原优先级最高）。
 *   2. 社区词典里 Prism 尚未收录的键，按「先 dictionary、后 coreWords」顺序补入。
 *   3. 空字符串、纯空白、非字符串值一律跳过；危险键（__proto__ 等）过滤。
 *   4. patterns 数组原样保留。
 *   5. 输出紧凑 JSON（无缩进），减小移动端体积。
 *
 * 只读取 _upstream，绝不写入。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const PRISM_FILE = path.join(ROOT, '_upstream', 'obsidian-prism', 'vendor', 'host-i18n', 'zh-CN.json');
const COMMUNITY_FILE = path.join(ROOT, '_upstream', 'Antigravity-Chinese-Localization', 'src', 'dictionary.js');
const OUT_DIR = path.join(HERE, 'out');
const OUT_FILE = path.join(OUT_DIR, 'merged-zh-CN.json');

/** 会污染原型链的键，永不写入结果 */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** 词条是否可用：键和值都得是非空白字符串，且不是危险键 */
function isUsable(key, value) {
  return (
    typeof key === 'string' &&
    key.trim() !== '' &&
    typeof value === 'string' &&
    value.trim() !== '' &&
    !UNSAFE_KEYS.has(key)
  );
}

/** 读取并校验 Prism 基底 */
function readPrism() {
  const raw = fs.readFileSync(PRISM_FILE, 'utf8');
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Prism 词典顶层不是对象：${PRISM_FILE}`);
  }
  if (!parsed.exact || typeof parsed.exact !== 'object' || Array.isArray(parsed.exact)) {
    throw new Error(`Prism 词典缺少合法的 exact 表：${PRISM_FILE}`);
  }
  if (!Array.isArray(parsed.patterns)) {
    throw new Error(`Prism 词典缺少合法的 patterns 数组：${PRISM_FILE}`);
  }
  return parsed;
}

/** 读取社区词典（CJS 模块，用 createRequire 加载） */
function readCommunity() {
  const require = createRequire(import.meta.url);
  const mod = require(COMMUNITY_FILE);
  if (!mod || typeof mod !== 'object') {
    throw new Error(`社区词典导出无效：${COMMUNITY_FILE}`);
  }
  const dictionary = mod.dictionary && typeof mod.dictionary === 'object' ? mod.dictionary : {};
  const coreWords = mod.coreWords && typeof mod.coreWords === 'object' ? mod.coreWords : {};
  return { dictionary, coreWords };
}

function main() {
  const prism = readPrism();
  const { dictionary, coreWords } = readCommunity();

  // ---- 1. 基底复制：保留 Prism 原有键与顺序 ----
  const mergedExact = {};
  for (const [key, value] of Object.entries(prism.exact)) {
    if (isUsable(key, value)) mergedExact[key] = value;
  }
  const prismCount = Object.keys(mergedExact).length;

  // ---- 2. 按顺序补入社区词条，只补缺失 ----
  const sources = [
    { name: 'dictionary', entries: dictionary },
    { name: 'coreWords', entries: coreWords },
  ];

  const addedBySource = {};
  let addedTotal = 0;

  for (const { name, entries } of sources) {
    let added = 0;
    for (const [key, value] of Object.entries(entries)) {
      if (!isUsable(key, value)) continue;
      if (Object.hasOwn(mergedExact, key)) continue; // 已有词条优先级更高，不覆盖
      mergedExact[key] = value;
      added += 1;
    }
    addedBySource[name] = added;
    addedTotal += added;
  }

  // ---- 3. 组装并写出紧凑 JSON ----
  const merged = {
    exact: mergedExact,
    patterns: prism.patterns,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const output = JSON.stringify(merged);
  fs.writeFileSync(OUT_FILE, output, 'utf8');

  const mergedCount = Object.keys(mergedExact).length;
  const sizeKB = Buffer.byteLength(output, 'utf8') / 1024;
  const communityCount = Object.keys(dictionary).length + Object.keys(coreWords).length;

  // ---- 4. 统计输出 ----
  const lines = [
    '── 汉化词典合并结果 ─────────────────────────────',
    `  Prism 原词条数      : ${prismCount}`,
    `  社区词典词条数      : ${communityCount}` +
      `  (dictionary ${Object.keys(dictionary).length} + coreWords ${Object.keys(coreWords).length})`,
    `  本次新增补全词条数  : ${addedTotal}` +
      `  (dictionary ${addedBySource.dictionary} + coreWords ${addedBySource.coreWords})`,
    `  合并后总词条数      : ${mergedCount}`,
    `  patterns 规则数     : ${prism.patterns.length}`,
    `  输出文件大小        : ${sizeKB.toFixed(2)} KB`,
    `  输出路径            : ${path.relative(ROOT, OUT_FILE).replace(/\\/g, '/')}`,
    '────────────────────────────────────────────────',
  ];
  console.log(lines.join('\n'));

  return { prismCount, communityCount, addedTotal, mergedCount, sizeKB };
}

main();
