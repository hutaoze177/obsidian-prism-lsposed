package io.obsidianprism.antigravity

import de.robv.android.xposed.XposedBridge
import org.json.JSONObject
import java.io.File
import java.nio.charset.StandardCharsets
import java.util.zip.ZipFile

internal object AssetLoader {
    private const val TAG = "[ObsidianPrism]"
    private const val BUNDLE_ASSET_ENTRY = "assets/obsidian_prism_bundle.js"
    const val CUSTOM_CSS_PATH = "/sdcard/Android/media/com.google.android.apps.antigravity/custom.css"

    @Volatile
    var moduleApkPath: String? = null

    @Volatile
    private var cachedBundleJs: String? = null

    fun loadBundleJs(): String? {
        cachedBundleJs?.let { return it }
        val apkPath = moduleApkPath
        if (apkPath.isNullOrBlank()) {
            XposedBridge.log("$TAG moduleApkPath is null, cannot load $BUNDLE_ASSET_ENTRY")
            return null
        }
        return synchronized(this) {
            cachedBundleJs?.let { return@synchronized it }
            try {
                ZipFile(apkPath).use { zip ->
                    val entry = zip.getEntry(BUNDLE_ASSET_ENTRY)
                    if (entry == null) {
                        XposedBridge.log("$TAG missing $BUNDLE_ASSET_ENTRY in $apkPath")
                        return@synchronized null
                    }
                    val text = zip.getInputStream(entry).bufferedReader(StandardCharsets.UTF_8).use { it.readText() }
                    cachedBundleJs = text
                    XposedBridge.log("$TAG loaded $BUNDLE_ASSET_ENTRY (${text.length} chars)")
                    text
                }
            } catch (t: Throwable) {
                XposedBridge.log("$TAG failed to read $BUNDLE_ASSET_ENTRY: ${t.message}")
                XposedBridge.log(t)
                null
            }
        }
    }

    /**
     * Reads external hot-override CSS from `/sdcard/Android/media/com.google.android.apps.antigravity/custom.css`.
     * Read fresh on each page finish so layout/font tweaks take effect without rebuilding the APK.
     */
    fun readExternalCustomCss(): String? {
        return try {
            val file = File(CUSTOM_CSS_PATH)
            if (!file.exists() || !file.isFile || !file.canRead()) {
                return null
            }
            val css = file.readText(StandardCharsets.UTF_8)
            if (css.isBlank()) null else css
        } catch (t: Throwable) {
            XposedBridge.log("$TAG unable to read external custom.css ($CUSTOM_CSS_PATH): ${t.message}")
            null
        }
    }

    fun buildCustomCssInjectScript(css: String): String {
        val quotedCss = JSONObject.quote(css)
        return """
            (function() {
              try {
                var id = 'ag-prism-android-custom-css';
                var style = document.getElementById(id);
                if (!style) {
                  style = document.createElement('style');
                  style.id = id;
                  (document.head || document.documentElement).appendChild(style);
                }
                style.textContent = $quotedCss;
                return 'custom-css-ok:' + style.textContent.length;
              } catch (e) {
                console.error('[ObsidianPrism][custom.css]', e);
                return 'custom-css-err:' + (e && e.message ? e.message : String(e));
              }
            })();
        """.trimIndent()
    }
}
