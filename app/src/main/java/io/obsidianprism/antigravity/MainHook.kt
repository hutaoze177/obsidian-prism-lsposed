package io.obsidianprism.antigravity

import de.robv.android.xposed.IXposedHookLoadPackage
import de.robv.android.xposed.IXposedHookZygoteInit
import de.robv.android.xposed.XposedBridge
import de.robv.android.xposed.callbacks.XC_LoadPackage

class MainHook : IXposedHookZygoteInit, IXposedHookLoadPackage {

    companion object {
        private const val TAG = "[ObsidianPrism]"
        private const val TARGET_PACKAGE = "com.google.android.apps.antigravity"
    }

    override fun initZygote(startupParam: IXposedHookZygoteInit.StartupParam) {
        AssetLoader.moduleApkPath = startupParam.modulePath
        XposedBridge.log("$TAG initZygote: modulePath=${startupParam.modulePath}")
    }

    override fun handleLoadPackage(lpparam: XC_LoadPackage.LoadPackageParam) {
        if (lpparam.packageName != TARGET_PACKAGE) return

        XposedBridge.log(
            "$TAG loaded in target package=${lpparam.packageName}, process=${lpparam.processName}"
        )

        try {
            NativeTextHook.install()
        } catch (t: Throwable) {
            XposedBridge.log("$TAG NativeTextHook install failed: ${t.message}")
            XposedBridge.log(t)
        }

        try {
            WebViewHook.install(lpparam.classLoader)
        } catch (t: Throwable) {
            XposedBridge.log("$TAG WebViewHook install failed: ${t.message}")
            XposedBridge.log(t)
        }
    }
}
