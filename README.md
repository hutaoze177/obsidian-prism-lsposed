# Obsidian Prism for Android Antigravity (LSPosed Module)

轻量级无桌面图标 Android LSPosed (Xposed) 模块，将桌面端 [obsidian-prism](https://github.com/RMvdesi/obsidian-prism) 的美化（主题、动效、512K 试管、像素伙伴、设置面板等）与中文汉化无侵入注入至 Android 版 Google Antigravity（`com.google.android.apps.antigravity`），不修改原版 APK 签名。

## 特性概览

- **无侵入 WebView 注入**：Hook `WebView.setWebViewClient` 与 `WebViewClient.onPageFinished`，在页面加载完成后通过 `evaluateJavascript` 注入自执行整合脚本 `assets/obsidian_prism_bundle.js`（带 `window.__PRISM_INJECTED__` 幂等防重守卫）。
- **完整中文汉化 + 防误伤过滤**：以 `obsidian-prism` 内置 `host-i18n` 为基底，合并补充 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) 词条（共 `8,103` 条精确词条 + `469` 条正则规则），跳过输入框、代码编辑器与 AI 正文 Markdown 区域。
- **外置 CSS 热更新**：每次页面加载优先检查并注入 `/sdcard/Android/media/com.google.android.apps.antigravity/custom.css`，方便在手机端直接微调小屏布局、边距与字号，无需重新编译 APK。
- **原生引导页汉化兜底**：Hook `TextView.setText(CharSequence, BufferType)`，覆盖初始化引导页与原生弹窗按钮，跳过 `EditText` 与超长文本。
- **配置持久化与日志排查**：通过 `localStorage` 垫片替代桌面端 CDP Binding，手机端设置面板修改可持久化；同时将模块加载、WebView 捕获、脚本注入及 JS 异常输出至 `XposedBridge.log`。

## 手机端使用

1. 安装编译生成的 `app-debug.apk`（无桌面图标）。
2. 在 **LSPosed Manager** 中启用本模块，确认作用域已勾选 `com.google.android.apps.antigravity`。
3. 强行停止并重新打开 Google Antigravity。
4. （可选）在手机存储创建 `/sdcard/Android/media/com.google.android.apps.antigravity/custom.css` 自定义手机端小屏样式，重新打开页面即时生效。

## 编译方式

### 方式一：GitHub Actions 云端编译（推荐）
将本工程推送至 GitHub 仓库后，在 **Actions → Build Obsidian Prism LSPosed Module** 触发构建，完成后直接下载 `obsidian-prism-lsposed-debug-apk` 产物即可。

### 方式二：本地 Android SDK 编译
需要 JDK 17、Gradle 8.11.1 及 Android SDK API 36：
```bash
gradle assembleDebug
# 产物位置: app/build/outputs/apk/debug/app-debug.apk
```

## 前端资产更新（可选）
如需基于最新上游重新生成 `app/src/main/assets/obsidian_prism_bundle.js`：
```bash
node tools/merge-i18n.mjs
node tools/build-bundle.mjs
```
