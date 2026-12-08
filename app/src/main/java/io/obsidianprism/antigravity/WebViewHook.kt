package io.obsidianprism.antigravity

import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import de.robv.android.xposed.XC_MethodHook
import de.robv.android.xposed.XposedBridge
import de.robv.android.xposed.XposedHelpers
import java.util.Collections
import java.util.WeakHashMap
import java.util.concurrent.ConcurrentHashMap

internal object WebViewHook {
    private const val TAG = "[ObsidianPrism][WebView]"

    private val hookedWebViewClientClasses = ConcurrentHashMap.newKeySet<String>()
    private val hookedWebChromeClientClasses = ConcurrentHashMap.newKeySet<String>()
    private val seenWebViews = Collections.synchronizedSet(Collections.newSetFromMap(WeakHashMap<WebView, Boolean>()))

    fun install(classLoader: ClassLoader) {
        hookWebViewSetClient(classLoader)
        hookWebViewClientBase()
        hookWebChromeClientBase()
        hookWebViewLoadFallback(classLoader)
        XposedBridge.log("$TAG WebView hooks installed")
    }

    private fun hookWebViewSetClient(classLoader: ClassLoader) {
        try {
            XposedHelpers.findAndHookMethod(
                WebView::class.java,
                "setWebViewClient",
                WebViewClient::class.java,
                object : XC_MethodHook() {
                    override fun beforeHookedMethod(param: MethodHookParam) {
                        val webView = param.thisObject as? WebView
                        val client = param.args.firstOrNull() as? WebViewClient ?: return
                        if (webView != null && seenWebViews.add(webView)) {
                            XposedBridge.log("$TAG captured WebView@${System.identityHashCode(webView)} with client=${client.javaClass.name}")
                        }
                        hookWebViewClientSubclass(client.javaClass)
                    }
                }
            )
        } catch (t: Throwable) {
            XposedBridge.log("$TAG failed to hook WebView.setWebViewClient: ${t.message}")
            XposedBridge.log(t)
        }

        try {
            XposedHelpers.findAndHookMethod(
                WebView::class.java,
                "setWebChromeClient",
                WebChromeClient::class.java,
                object : XC_MethodHook() {
                    override fun beforeHookedMethod(param: MethodHookParam) {
                        val chromeClient = param.args.firstOrNull() as? WebChromeClient ?: return
                        hookWebChromeClientSubclass(chromeClient.javaClass)
                    }
                }
            )
        } catch (t: Throwable) {
            XposedBridge.log("$TAG failed to hook WebView.setWebChromeClient: ${t.message}")
        }
    }

    private fun hookWebViewClientBase() {
        hookWebViewClientSubclass(WebViewClient::class.java)
    }

    private fun hookWebChromeClientBase() {
        hookWebChromeClientSubclass(WebChromeClient::class.java)
    }

    private fun hookWebViewClientSubclass(clazz: Class<*>) {
        val className = clazz.name
        if (!hookedWebViewClientClasses.add(className)) return

        try {
            val method = clazz.getDeclaredMethod("onPageFinished", WebView::class.java, String::class.java)
            XposedBridge.hookMethod(
                method,
                object : XC_MethodHook() {
                    override fun afterHookedMethod(param: MethodHookParam) {
                        val webView = param.args[0] as? WebView ?: return
                        val url = param.args[1] as? String
                        injectIntoWebView(webView, url, "onPageFinished:$className")
                    }
                }
            )
            XposedBridge.log("$TAG hooked onPageFinished on $className")
        } catch (_: NoSuchMethodException) {
            // Subclass did not override onPageFinished; base class hook covers it.
        } catch (t: Throwable) {
            XposedBridge.log("$TAG failed to hook onPageFinished on $className: ${t.message}")
        }
    }

    private fun hookWebChromeClientSubclass(clazz: Class<*>) {
        val className = clazz.name
        if (!hookedWebChromeClientClasses.add(className)) return

        try {
            val method = clazz.getDeclaredMethod("onConsoleMessage", ConsoleMessage::class.java)
            XposedBridge.hookMethod(
                method,
                object : XC_MethodHook() {
                    override fun beforeHookedMethod(param: MethodHookParam) {
                        val msg = param.args[0] as? ConsoleMessage ?: return
                        val text = msg.message() ?: return
                        val level = msg.messageLevel()
                        if (level == ConsoleMessage.MessageLevel.ERROR || text.contains("[ObsidianPrism]")) {
                            XposedBridge.log("$TAG [JS:${level.name}] $text (${msg.sourceId()}:${msg.lineNumber()})")
                        }
                    }
                }
            )
        } catch (_: NoSuchMethodException) {
            // Subclass did not override onConsoleMessage; base class hook covers it.
        } catch (t: Throwable) {
            XposedBridge.log("$TAG failed to hook onConsoleMessage on $className: ${t.message}")
        }
    }

    private fun hookWebViewLoadFallback(classLoader: ClassLoader) {
        try {
            XposedHelpers.findAndHookMethod(
                WebView::class.java,
                "loadUrl",
                String::class.java,
                object : XC_MethodHook() {
                    override fun afterHookedMethod(param: MethodHookParam) {
                        val webView = param.thisObject as? WebView ?: return
                        val url = param.args[0] as? String
                        if (seenWebViews.add(webView)) {
                            XposedBridge.log("$TAG captured WebView@${System.identityHashCode(webView)} via loadUrl($url)")
                        }
                    }
                }
            )
        } catch (t: Throwable) {
            XposedBridge.log("$TAG failed to hook WebView.loadUrl: ${t.message}")
        }
    }

    private fun shouldSkipUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return true
        val lower = url.lowercase()
        return lower == "about:blank" ||
            lower.startsWith("javascript:") ||
            lower.startsWith("data:") ||
            lower.startsWith("blob:")
    }

    private fun injectIntoWebView(webView: WebView, url: String?, trigger: String) {
        if (shouldSkipUrl(url)) return

        webView.post {
            try {
                // 1. Prioritize external hot-override CSS if present on device storage
                val externalCss = AssetLoader.readExternalCustomCss()
                if (externalCss != null) {
                    val cssScript = AssetLoader.buildCustomCssInjectScript(externalCss)
                    webView.evaluateJavascript(cssScript) { result ->
                        XposedBridge.log("$TAG external custom.css injected ($trigger, url=$url) => $result")
                    }
                }

                // 2. Inject bundled Obsidian Prism + merged zh-CN i18n script (idempotent via window.__PRISM_INJECTED__)
                val bundleJs = AssetLoader.loadBundleJs()
                if (bundleJs.isNullOrEmpty()) {
                    XposedBridge.log("$TAG bundle JS unavailable, skipping injection for url=$url")
                    return@post
                }

                val wrappedBundle = """
                    (function() {
                      try {
                        if (window.__PRISM_INJECTED__) return 'already-injected';
                        $bundleJs
                        return window.__PRISM_INJECTED__ ? 'injected-ok' : 'executed-no-flag';
                      } catch (e) {
                        console.error('[ObsidianPrism][EvalError]', e);
                        return 'eval-error:' + (e && e.stack ? e.stack : String(e));
                      }
                    })();
                """.trimIndent()

                webView.evaluateJavascript(wrappedBundle) { result ->
                    if (result != null && result.contains("eval-error")) {
                        XposedBridge.log("$TAG JS injection ERROR ($trigger, url=$url) => $result")
                    } else {
                        XposedBridge.log("$TAG bundle evaluated ($trigger, url=$url) => $result")
                    }
                }
            } catch (t: Throwable) {
                XposedBridge.log("$TAG exception during evaluateJavascript ($trigger, url=$url): ${t.message}")
                XposedBridge.log(t)
            }
        }
    }
}
