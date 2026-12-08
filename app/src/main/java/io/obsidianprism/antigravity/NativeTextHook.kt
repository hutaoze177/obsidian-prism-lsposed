package io.obsidianprism.antigravity

import android.widget.EditText
import android.widget.TextView
import de.robv.android.xposed.XC_MethodHook
import de.robv.android.xposed.XposedBridge
import de.robv.android.xposed.XposedHelpers
import java.util.concurrent.ConcurrentHashMap

internal object NativeTextHook {
    private const val TAG = "[ObsidianPrism][NativeText]"
    private const val MAX_TRANSLATE_LENGTH = 160

    private val loggedSamples = ConcurrentHashMap.newKeySet<String>()

    private val EXACT_MAP: Map<String, String> = mapOf(
        // Onboarding / liftoff screens
        "Welcome! Let's get you ready for liftoff." to "欢迎！让我们为您做好起飞准备。",
        "Welcome! Let’s get you ready for liftoff." to "欢迎！让我们为您做好起飞准备。",
        "Setup Android Terminal" to "配置 Android 终端",
        "Set up Android Terminal" to "配置 Android 终端",
        "Create an app directory" to "创建应用目录",
        "Start Antigravity Service" to "启动 Antigravity 服务",
        "Starting Antigravity Service..." to "正在启动 Antigravity 服务...",
        "Starting Antigravity Service…" to "正在启动 Antigravity 服务…",
        "Antigravity Service is running" to "Antigravity 服务运行中",
        "Antigravity Service stopped" to "Antigravity 服务已停止",
        "Preparing environment..." to "正在准备运行环境...",
        "Preparing environment…" to "正在准备运行环境…",
        "Installing terminal environment..." to "正在安装终端环境...",
        "Checking prerequisites..." to "正在检查前置条件...",
        "All set!" to "全部就绪！",
        "You're all set!" to "已全部就绪！",
        "Get Started" to "开始使用",
        "Get started" to "开始使用",

        // Common native buttons & dialogs
        "Continue" to "继续",
        "Next" to "下一步",
        "Back" to "返回",
        "Skip" to "跳过",
        "Cancel" to "取消",
        "Confirm" to "确认",
        "OK" to "确定",
        "Done" to "完成",
        "Close" to "关闭",
        "Retry" to "重试",
        "Reload" to "重新加载",
        "Refresh" to "刷新",
        "Allow" to "允许",
        "Deny" to "拒绝",
        "Grant Permission" to "授予权限",
        "Grant permission" to "授予权限",
        "Open Settings" to "打开设置",
        "Settings" to "设置",
        "Sign in" to "登录",
        "Sign In" to "登录",
        "Sign out" to "退出登录",
        "Sign Out" to "退出登录",
        "Loading..." to "正在加载...",
        "Loading…" to "正在加载…",
        "Please wait..." to "请稍候...",
        "Please wait…" to "请稍候…",
        "Something went wrong" to "出了点问题",
        "Connection failed" to "连接失败",
        "No internet connection" to "无网络连接",
        "Storage permission required" to "需要存储权限",
        "Notification permission required" to "需要通知权限"
    )

    fun install() {
        try {
            XposedHelpers.findAndHookMethod(
                TextView::class.java,
                "setText",
                CharSequence::class.java,
                TextView.BufferType::class.java,
                object : XC_MethodHook() {
                    override fun beforeHookedMethod(param: MethodHookParam) {
                        val view = param.thisObject
                        // Never touch editable inputs
                        if (view is EditText) return

                        val raw = param.args[0] as? CharSequence ?: return
                        val len = raw.length
                        if (len == 0 || len > MAX_TRANSLATE_LENGTH) return

                        val text = raw.toString()
                        val trimmed = text.trim()
                        if (trimmed.isEmpty()) return

                        val translated = translate(trimmed) ?: return
                        if (translated != text) {
                            param.args[0] = translated
                            if (loggedSamples.size < 40 && loggedSamples.add(trimmed)) {
                                XposedBridge.log("$TAG translated native text: \"$trimmed\" -> \"$translated\"")
                            }
                        }
                    }
                }
            )
            XposedBridge.log("$TAG TextView.setText hook installed (${EXACT_MAP.size} native entries)")
        } catch (t: Throwable) {
            XposedBridge.log("$TAG failed to hook TextView.setText: ${t.message}")
            XposedBridge.log(t)
        }
    }

    private fun translate(trimmed: String): String? {
        EXACT_MAP[trimmed]?.let { return it }

        // Handle simple dynamic step indicators like "Step 1 of 3"
        if (trimmed.startsWith("Step ") && trimmed.contains(" of ")) {
            val parts = trimmed.removePrefix("Step ").split(" of ")
            if (parts.size == 2 && parts[0].all { it.isDigit() } && parts[1].all { it.isDigit() }) {
                return "第 ${parts[0]} 步 / 共 ${parts[1]} 步"
            }
        }
        return null
    }
}
