# Obsidian Prism for Android Antigravity (LSPosed Module)

> [!WARNING]
> **当前状态：概念验证 / 未经真机实测（Untested on Real Device）**
>
> 由于作者当前设备内核不支持 **AVF（Android Virtualization Framework / pKVM）**，无法在真机上完整启动 Android 版 Google Antigravity 进行实机联调与界面验证。
>
> 本项目目前仅通过了 **Node.js 前端脚本语法校验** 与 **GitHub Actions Android APK 编译验证（`assembleDebug`）**，**尚未在真机环境验证实际注入渲染与交互效果**。如计划试用，请务必做好随时在 LSPosed 中禁用本模块的准备。

> [!CAUTION]
> **风险提示与免责声明**
>
> 1. **非官方衍生移植**：本项目为个人/社区非官方 Android LSPosed 移植作品，与原项目 [Obsidian Prism](https://github.com/RMvdesi/obsidian-prism) 作者 `RMvdesi` 及 Google 无任何官方关联，亦非官方发行版。
> 2. **兼容性与稳定性风险**：通过 Xposed Hook 拦截 `WebView` / `TextView` 并注入外部前端脚本，可能因目标 App 版本升级、WebView 内核差异或移动端视口尺寸限制导致**页面排版错位、白屏、卡顿、功能异常或应用闪退**。
> 3. **无侵入与回滚**：本模块不修改原版 APK 文件与签名；如遇异常，直接在 LSPosed Manager 中取消勾选本模块并强行停止重启目标 App 即可完全恢复原状。
> 4. **使用责任**：本项目仅供技术学习与个人体验，使用过程中产生的一切风险与后果由使用者自行承担。

---

## 项目简介

轻量级无桌面图标 Android LSPosed (Xposed) 模块，尝试将桌面端 [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) 的纯前端美化（主题、4 级弹簧动效、512K 物理试管、像素伙伴与羁绊图鉴、推理力度滑块、设置面板等）与中文汉化无侵入注入至 Android 版 Google Antigravity（包名：`com.google.android.apps.antigravity`）。

### 核心特性
- **无侵入 WebView 注入**：Hook `WebView.setWebViewClient`、`WebViewClient.onPageFinished` 与 `WebChromeClient.onConsoleMessage`，页面加载完成后通过 `evaluateJavascript` 注入自执行脚本 `assets/obsidian_prism_bundle.js`（带 `window.__PRISM_INJECTED__` 幂等防重守卫），并将 JS 异常同步输出至 `XposedBridge.log`。
- **合并中文汉化 + 防误伤过滤**：以 `obsidian-prism` 内置 `host-i18n` 为基底，补充合并 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) 词条（共 `8,103` 条精确词条 + `469` 条正则规则），保留对输入框、代码编辑器与 AI 正文 Markdown 区域的防误伤隔离。
- **外置 CSS 热更新**：页面加载完成时优先读取 `/sdcard/Android/media/com.google.android.apps.antigravity/custom.css`，便于在手机端手动微调小屏布局与字号，无需重新编译 APK。
- **原生控件汉化兜底**：Hook `TextView.setText(CharSequence, BufferType)` 覆盖初始化引导页与原生弹窗按钮，跳过 `EditText` 与超长文本。
- **WebView 配置持久化**：通过 `tools/webview-shim.js` 将桌面端 CDP 配置写回桥替换为标准 `localStorage` 持久化方案。

---

## 运行环境前提

1. **硬件与内核要求**：设备需支持 **AVF（Android Virtualization Framework / pKVM）** 虚拟化以正常运行 Android 版 Google Antigravity 底层终端服务。
2. **系统与框架**：Android 12+（`minSdk = 31`），已 Root 并激活 **LSPosed**（现代 Xposed API）。
3. **目标应用**：已安装 Android 版 Google Antigravity（`com.google.android.apps.antigravity`）。

## 安装与使用

1. 前往 [Releases](https://github.com/hutaoze177/obsidian-prism-lsposed/releases) 下载最新 Debug APK 并安装（无桌面图标）。
2. 在 **LSPosed Manager** 中启用本模块，确认作用域已勾选 `com.google.android.apps.antigravity`。
3. 强行停止并重新打开 Google Antigravity；如出现异常，可在 LSPosed 日志中搜索 `[ObsidianPrism]` 排查，或直接关闭模块恢复。
4. （可选）在手机存储创建 `/sdcard/Android/media/com.google.android.apps.antigravity/custom.css` 自定义手机端样式，重新打开页面即可热生效。

---

## 编译与构建

### 方式一：GitHub Actions 云端编译（推荐）
推送到 GitHub 后自动触发 [.github/workflows/build.yml](.github/workflows/build.yml)（JDK 17 + Android SDK API 36 + Gradle 8.11.1），在 Actions 产物区下载 Debug APK。

### 方式二：本地 Android SDK 编译
需要 JDK 17、Gradle 8.11.1 及 Android SDK API 36：
```bash
gradle assembleDebug
# 产物位置: app/build/outputs/apk/debug/app-debug.apk
```

### 重新打包前端资产（可选）
```bash
node tools/merge-i18n.mjs
node tools/build-bundle.mjs
```

---

## 开源协议与上游致谢

本项目整体遵循 **GNU General Public License v3.0 (`GPL-3.0-only`)** 协议开源，详见根目录 [LICENSE](LICENSE)、[NOTICE](NOTICE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

衷心感谢以下上游开源项目：
- **[Obsidian Prism](https://github.com/RMvdesi/obsidian-prism)** by `RMvdesi` — 原始光学 UI、阻尼弹簧编排、512K 试管、像素伙伴与前端运行时（`GPL-3.0-only`）
- **[Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)** by `aabbWei` & `antigravity-cn-community` — 补充中文汉化词条来源（`MIT License`）
