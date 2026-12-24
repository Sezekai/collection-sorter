package com.sezekai.collectionsorter

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.core.content.FileProvider
import com.google.zxing.integration.android.IntentIntegrator
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.ConnectException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.SocketTimeoutException
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors

/**
 * Collection Sorter for Android: finds the PC on the home Wi-Fi, pairs with it once, then shows the PC app's
 * phone screens (served by the PC) full-screen. Everything the app does happens on the PC; this is the window.
 *  - Pairing: the QR code or the 6-digit code from the PC's Settings → Phone. The phone keeps its key here.
 *  - Finding the PC: the address it had last time, else a broadcast on the Wi-Fi (the PC answers with its name).
 *  - When the PC can't be reached it says why (no Wi-Fi, the app isn't running, the PC is asleep or off), with Retry.
 */
class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var root: FrameLayout
    private val prefs by lazy { getSharedPreferences("cs", Context.MODE_PRIVATE) }
    private val io = Executors.newCachedThreadPool()
    private val ui = Handler(Looper.getMainLooper())
    private var onPc = false
    private var pcBase = ""
    private var fullView: View? = null
    private var fullCb: WebChromeClient.CustomViewCallback? = null
    private var connecting = false
    private var immersive = false
    private var insetsJs = ""

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this)
        web = WebView(this)
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        WebView.setWebContentsDebuggingEnabled(true)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            setSupportZoom(false)
            builtInZoomControls = false
            textZoom = 100
            allowFileAccess = true
        }
        web.setBackgroundColor(Color.parseColor("#0A0A0B"))
        CookieManager.getInstance().setAcceptCookie(true)
        web.addJavascriptInterface(Bridge(), "CSPhone")
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                val u = req.url
                if (u.scheme == "csorter") { handleLink(u); return true }
                if (u.scheme == "file" || (pcBase.isNotEmpty() && u.toString().startsWith(pcBase))) return false
                try { startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (_: ActivityNotFoundException) { }
                return true
            }
            override fun onPageFinished(view: WebView, url: String) { if (insetsJs.isNotEmpty()) view.evaluateJavascript(insetsJs, null) }
            override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) {
                if (req.isForMainFrame && onPc) { onPc = false; connect() }
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            // full-screen videos
            override fun onShowCustomView(view: View, callback: CustomViewCallback) {
                fullView = view; fullCb = callback
                root.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                web.visibility = View.GONE
                val was = immersive; goImmersive(true); immersive = was
            }
            override fun onHideCustomView() { leaveFull() }
        }
        edgeToEdge()
        val link = intent?.data
        if (link != null && link.scheme == "csorter") handleLink(link) else start()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.data?.let { if (it.scheme == "csorter") handleLink(it) }
    }

    override fun onResume() {
        super.onResume()
        if (onPc) web.evaluateJavascript("window.refreshState && refreshState()", null)
        else if (key().isNotEmpty() && !connecting && web.url?.contains("#offline") == true) connect()
    }

    // ---------------- drawing behind the status bar, the navigation bar and the camera cut-out ----------------
    // The pages pad themselves with the sizes sent here (--sat/--sab/--sal/--sar, in CSS pixels), so a picture in
    // the viewer can fill the whole screen, notch included, while buttons stay clear of it.
    @Suppress("DEPRECATION")
    private fun edgeToEdge() {
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS)
        window.statusBarColor = Color.TRANSPARENT; window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 29) { window.isNavigationBarContrastEnforced = false; window.isStatusBarContrastEnforced = false }
        if (Build.VERSION.SDK_INT >= 28) window.attributes = window.attributes.apply {
            layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= 30) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false)
        else window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        root.setOnApplyWindowInsetsListener { v, ins ->
            val d = resources.displayMetrics.density
            var t: Int; var b: Int; var l: Int; var r: Int
            if (Build.VERSION.SDK_INT >= 30) {
                val i = ins.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                t = i.top; b = i.bottom; l = i.left; r = i.right
            } else { t = ins.systemWindowInsetTop; b = ins.systemWindowInsetBottom; l = ins.systemWindowInsetLeft; r = ins.systemWindowInsetRight }
            // the on-screen keyboard is not a bar: the page is resized for it instead
            if (Build.VERSION.SDK_INT >= 30) { val ime = ins.getInsets(WindowInsets.Type.ime()).bottom; if (ime > 0) { b = 0; v.setPadding(0, 0, 0, ime) } else v.setPadding(0, 0, 0, 0) }
            insetsJs = "(function(s){s.setProperty('--sat','${t / d}px');s.setProperty('--sab','${b / d}px');s.setProperty('--sal','${l / d}px');s.setProperty('--sar','${r / d}px');document.documentElement.classList.add('insets')})(document.documentElement.style)"
            web.evaluateJavascript(insetsJs, null)
            ins
        }
    }

    /** Full screen: the status and navigation bars hide (a swipe from the edge brings them back for a moment). */
    @Suppress("DEPRECATION")
    private fun goImmersive(on: Boolean) {
        immersive = on
        if (Build.VERSION.SDK_INT >= 30) {
            val c = window.insetsController ?: return
            if (on) { c.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE; c.hide(WindowInsets.Type.systemBars()) } else c.show(WindowInsets.Type.systemBars())
        } else {
            val base = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            window.decorView.systemUiVisibility = if (on) base or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY else base
        }
    }

    private fun leaveFull() {
        val v = fullView ?: return
        root.removeView(v); fullView = null; web.visibility = View.VISIBLE
        goImmersive(immersive)
        fullCb?.onCustomViewHidden(); fullCb = null
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (fullView != null) { leaveFull(); return }
        // the page closes what is open (a sheet, the viewer, the menu, the selection) or goes back to Art first
        web.evaluateJavascript("(function(){try{return (window.mBack&&mBack())?'1':'0'}catch(e){return '0'}})()") { r ->
            if (r == null || !r.contains("1")) moveTaskToBack(true)
        }
    }

    // ---------------- where the PC is ----------------
    private fun key() = prefs.getString("key", "") ?: ""
    private fun port() = prefs.getInt("port", 47815)
    private fun hosts() = (prefs.getString("hosts", "") ?: "").split(",").filter { it.isNotBlank() }

    private fun start() { if (key().isEmpty()) showLocal("setup") else connect() }

    private fun showLocal(screen: String, info: JSONObject = JSONObject()) {
        ui.post {
            onPc = false; pcBase = ""
            setBars("#0A0A0B"); goImmersive(false)
            info.put("pc", prefs.getString("pcName", "") ?: "")
            web.loadUrl("file:///android_asset/setup.html#" + screen + ":" + Uri.encode(info.toString()))
        }
    }

    private class Hello(val ok: Boolean, val paired: Boolean, val refused: Boolean, val json: JSONObject?)

    private fun hello(host: String, port: Int, timeout: Int = 2500): Hello {
        return try {
            val c = URL("http://$host:$port/phone/hello").openConnection() as HttpURLConnection
            c.connectTimeout = timeout; c.readTimeout = timeout + 1500
            if (key().isNotEmpty()) c.setRequestProperty("x-device", key())
            val body = c.inputStream.bufferedReader().readText(); c.disconnect()
            val j = JSONObject(body)
            if (j.optString("app") != "collection-sorter") Hello(false, false, false, null) else Hello(true, j.optBoolean("paired"), false, j)
        } catch (e: ConnectException) { Hello(false, false, true, null) } catch (e: Exception) { Hello(false, false, false, null) }
    }

    private fun onWifi(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    }

    /** Try the addresses the PC had before; if none answers, look for it on the Wi-Fi (its address may have changed). */
    private fun connect() {
        if (connecting) return
        connecting = true
        showLocal("connecting")
        io.execute {
            try {
                var refused = false
                for (h in hosts()) {
                    val r = hello(h, port())
                    if (r.ok) { if (r.paired) { openPc(h, port()); return@execute } else { removed(); return@execute } }
                    if (r.refused) refused = true
                }
                val pcId = prefs.getString("pcId", "") ?: ""
                for (d in discover(1800)) {
                    if (pcId.isNotEmpty() && d.optString("id") != pcId) continue
                    val h = d.getString("host"); val p = d.optInt("port", port())
                    val r = hello(h, p)
                    if (r.ok && r.paired) { prefs.edit().putString("hosts", (listOf(h) + hosts().filter { it != h }).take(4).joinToString(",")).putInt("port", p).apply(); openPc(h, p); return@execute }
                    if (r.ok && !r.paired) { removed(); return@execute }
                }
                val why = when { !onWifi() -> "nowifi"; refused -> "notrunning"; else -> "unreachable" }
                showLocal("offline", JSONObject().put("why", why))
            } finally { connecting = false }
        }
    }

    private fun removed() {
        prefs.edit().remove("key").apply()
        showLocal("setup", JSONObject().put("removed", true))
    }

    private fun openPc(host: String, port: Int) {
        val base = "http://$host:$port"
        ui.post {
            val cm = CookieManager.getInstance()
            cm.setCookie(base, "csd=${key()}; Path=/; Max-Age=315360000")
            cm.flush()
            pcBase = base; onPc = true
            web.loadUrl("$base/m.html")
        }
    }

    // ---------------- finding PCs on the Wi-Fi ----------------
    private fun discover(ms: Int): List<JSONObject> {
        val found = LinkedHashMap<String, JSONObject>()
        val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        val lock = wifi.createMulticastLock("cs-discovery")
        try {
            lock.setReferenceCounted(false); lock.acquire()
            DatagramSocket().use { s ->
                s.broadcast = true; s.soTimeout = 300
                val msg = "CSDISCOVER1".toByteArray()
                val targets = mutableListOf(InetAddress.getByName("255.255.255.255"))
                try {
                    @Suppress("DEPRECATION") val d = wifi.dhcpInfo
                    if (d != null && d.ipAddress != 0) {
                        val bc = (d.ipAddress and d.netmask) or d.netmask.inv()
                        targets.add(InetAddress.getByAddress(byteArrayOf((bc and 0xff).toByte(), (bc shr 8 and 0xff).toByte(), (bc shr 16 and 0xff).toByte(), (bc shr 24 and 0xff).toByte())))
                    }
                } catch (_: Exception) { }
                val end = System.currentTimeMillis() + ms
                var sent = 0L
                val buf = ByteArray(2048)
                while (System.currentTimeMillis() < end) {
                    if (System.currentTimeMillis() - sent > 600) { sent = System.currentTimeMillis(); for (t in targets) try { s.send(DatagramPacket(msg, msg.size, t, 47816)) } catch (_: Exception) { } }
                    try {
                        val p = DatagramPacket(buf, buf.size); s.receive(p)
                        val j = JSONObject(String(p.data, 0, p.length))
                        if (j.optString("app") == "collection-sorter") { j.put("host", p.address.hostAddress); found[j.optString("id") + "@" + p.address.hostAddress] = j }
                    } catch (_: SocketTimeoutException) { } catch (_: Exception) { }
                }
            }
        } catch (_: Exception) { } finally { try { lock.release() } catch (_: Exception) { } }
        // one entry per PC (it may answer on more than one address)
        return found.values.groupBy { it.optString("id") }.map { it.value.first() }
    }

    // ---------------- pairing ----------------
    private fun pair(hostsIn: List<String>, port: Int, code: String, name: String, cb: (String?) -> Unit) {
        io.execute {
            var err: String? = "Couldn't reach the PC at ${hostsIn.joinToString(" or ")}. Is this phone on the same Wi-Fi?"
            for (h in hostsIn) {
                try {
                    val c = URL("http://$h:$port/phone/pair").openConnection() as HttpURLConnection
                    c.connectTimeout = 3000; c.readTimeout = 6000; c.requestMethod = "POST"; c.doOutput = true
                    c.setRequestProperty("content-type", "application/json")
                    c.outputStream.use { it.write(JSONObject().put("code", code).put("name", name).toString().toByteArray()) }
                    val ok = c.responseCode in 200..299
                    val body = (if (ok) c.inputStream else c.errorStream).bufferedReader().readText()
                    val j = try { JSONObject(body) } catch (_: Exception) { JSONObject() }
                    if (!ok) { err = j.optString("error", "The PC said no (${c.responseCode})."); if (c.responseCode != 404) break else continue }
                    val info = hello(h, port)
                    prefs.edit().putString("key", j.getString("key")).putString("hosts", h).putInt("port", port)
                        .putString("pcName", info.json?.optString("name") ?: h).putString("pcId", info.json?.optString("id") ?: "").apply()
                    err = null
                    break
                } catch (e: Exception) { /* try the next address */ }
            }
            ui.post { cb(err) }
            if (err == null) connect()
        }
    }

    private fun handleLink(u: Uri) {
        val hs = (u.getQueryParameter("h") ?: "").split(",").filter { it.isNotBlank() }
        val p = u.getQueryParameter("p")?.toIntOrNull() ?: 47815
        val code = u.getQueryParameter("c") ?: ""
        if (hs.isEmpty() || code.isEmpty()) { showLocal("setup", JSONObject().put("error", "That QR code isn't a Collection Sorter pairing code.")); return }
        showLocal("pairing", JSONObject().put("name", u.getQueryParameter("n") ?: ""))
        pair(hs, p, code, phoneName()) { e -> if (e != null) showLocal("setup", JSONObject().put("error", e)) }
    }

    private fun phoneName(): String {
        val n = try { Settings.Global.getString(contentResolver, "device_name") } catch (_: Exception) { null }
        return if (!n.isNullOrBlank()) n else "${Build.MANUFACTURER} ${Build.MODEL}".trim()
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        val r = IntentIntegrator.parseActivityResult(requestCode, resultCode, data)
        if (r != null) { r.contents?.let { handleLink(Uri.parse(it)) }; return }
        @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
    }

    private fun setBars(color: String) {
        try {
            val c = Color.parseColor(color)
            val light = (0.299 * Color.red(c) + 0.587 * Color.green(c) + 0.114 * Color.blue(c)) > 150
            root.setBackgroundColor(c); web.setBackgroundColor(c)
            if (Build.VERSION.SDK_INT >= 30) {
                val f = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                window.insetsController?.setSystemBarsAppearance(if (light) f else 0, f)
            }
        } catch (_: Exception) { }
    }

    // ---------------- updating this app (app-standards updates/UPDATES.md) ----------------
    // The page asks (Settings → About, or the start-up message); this downloads the APK from GitHub, checks its size
    // and SHA-256 against GitHub's, and opens Android's installer. Progress goes to the page: bar, %, MB, speed,
    // time taken and left, and Stop. The first time, Android asks to allow installing from this app.
    @Volatile private var apkStop = false
    @Volatile private var apkBusy = false
    private var apkFile: File? = null
    private fun apkReport(o: JSONObject) { ui.post { web.evaluateJavascript("window.apkProgress && apkProgress(${JSONObject.quote(o.toString())})", null) } }
    private fun apkDownload(url: String, size: Long, sha256: String, version: String) {
        if (apkBusy) return
        if (!url.startsWith("https://")) { apkReport(JSONObject().put("state", "error").put("message", "The download address isn't a GitHub one, so it wasn't used.")); return }
        apkBusy = true; apkStop = false; apkFile = null
        io.execute {
            val dir = File(cacheDir, "update"); dir.deleteRecursively(); dir.mkdirs()
            val file = File(dir, "CollectionSorter-v$version-android.apk")
            val t0 = System.currentTimeMillis(); var got = 0L; var last = 0L
            val samples = ArrayDeque<Pair<Long, Long>>()
            try {
                var u = URL(url); var conn: HttpURLConnection
                var hops = 0
                while (true) {   // GitHub sends the file from another address
                    conn = u.openConnection() as HttpURLConnection
                    conn.instanceFollowRedirects = false; conn.connectTimeout = 15000; conn.readTimeout = 30000
                    conn.setRequestProperty("User-Agent", "Collection Sorter Android")
                    val code = conn.responseCode
                    if (code in 300..399 && hops < 6) { u = URL(u, conn.getHeaderField("Location")); conn.disconnect(); hops++; continue }
                    if (code != 200) throw Exception("GitHub replied $code")
                    break
                }
                val total = if (size > 0) size else conn.contentLengthLong
                val md = MessageDigest.getInstance("SHA-256")
                conn.inputStream.use { inp ->
                    FileOutputStream(file).use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            if (apkStop) throw InterruptedException()
                            val n = inp.read(buf); if (n < 0) break
                            out.write(buf, 0, n); md.update(buf, 0, n); got += n
                            val now = System.currentTimeMillis()
                            if (now - last >= 250) {
                                last = now; samples.addLast(now to got); while (samples.size > 2 && now - samples.first().first > 5000) samples.removeFirst()
                                val sp = if (samples.size >= 2) (samples.last().second - samples.first().second) * 1000.0 / maxOf(1L, samples.last().first - samples.first().first) else 0.0
                                val o = JSONObject().put("state", "downloading").put("got", got).put("total", total).put("elapsedMs", now - t0).put("bytesPerSec", sp)
                                if (sp > 0 && total > 0) o.put("leftMs", ((total - got) / sp * 1000).toLong())
                                apkReport(o)
                            }
                        }
                    }
                }
                if (size > 0 && file.length() != size) throw Exception("the download is ${file.length()} bytes but should be $size, so it's incomplete")
                val hex = md.digest().joinToString("") { "%02x".format(it) }
                if (sha256.isNotEmpty() && !hex.equals(sha256, ignoreCase = true)) throw Exception("the download doesn't match GitHub's fingerprint for it (it was damaged on the way)")
                apkFile = file
                apkReport(JSONObject().put("state", "ready").put("got", got).put("total", total).put("elapsedMs", System.currentTimeMillis() - t0))
            } catch (e: InterruptedException) {
                file.delete(); apkReport(JSONObject().put("state", "cancelled").put("message", "Stopped. Nothing was changed."))
            } catch (e: Exception) {
                file.delete(); apkReport(JSONObject().put("state", "error").put("message", "The update couldn't be downloaded: ${e.message ?: e.javaClass.simpleName}. Nothing was changed."))
            } finally { apkBusy = false }
        }
    }
    private fun apkInstall(): String {
        val f = apkFile ?: return "Nothing has been downloaded yet."
        if (!f.exists()) return "The download is gone; press Update again."
        if (!packageManager.canRequestPackageInstalls()) {
            try { startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { }
            return "permission"
        }
        return try {
            val uri = FileProvider.getUriForFile(this, "$packageName.updates", f)
            startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
            "ok"
        } catch (e: Exception) { "Android's installer couldn't be opened: ${e.message}" }
    }

    // ---------------- what the pages can ask for ----------------
    inner class Bridge {
        @JavascriptInterface fun haptic() {
            val v = getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            try { if (Build.VERSION.SDK_INT >= 29) v.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK)) else v.vibrate(VibrationEffect.createOneShot(12, 80)) } catch (_: Exception) { }
        }
        @JavascriptInterface fun setBars(color: String) { ui.post { this@MainActivity.setBars(color) } }
        @JavascriptInterface fun immersive(on: Boolean) { ui.post { goImmersive(on) } }
        @JavascriptInterface fun repair() { prefs.edit().remove("key").apply(); showLocal("setup", JSONObject().put("removed", true)) }
        @JavascriptInterface fun phoneName(): String = this@MainActivity.phoneName()
        @JavascriptInterface fun retry() { ui.post { connect() } }
        @JavascriptInterface fun scan() {
            ui.post {
                IntentIntegrator(this@MainActivity).setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
                    .setPrompt("Point at the QR code in the PC's Settings → Phone").setBeepEnabled(false).setOrientationLocked(false).initiateScan()
            }
        }
        @JavascriptInterface fun discover() {
            io.execute {
                val list = JSONArray(); for (d in discover(2200)) list.put(d)
                ui.post { web.evaluateJavascript("window.found && found(${JSONObject.quote(list.toString())})", null) }
            }
        }
        @JavascriptInterface fun pair(host: String, port: Int, code: String, name: String) {
            pair(listOf(host.trim()), port, code.filter { it.isDigit() }, name.ifBlank { phoneName() }) { e ->
                web.evaluateJavascript("window.pairDone && pairDone(${JSONObject.quote(e ?: "")})", null)
            }
        }
        // this app's version (the PC's Settings → Version & updates compares it with the newest release)
        @JavascriptInterface fun appVersion(): String = try { packageManager.getPackageInfo(packageName, 0).versionName ?: "" } catch (_: Exception) { "" }
        // open a web page (the download page) in the phone's browser
        @JavascriptInterface fun openUrl(url: String) {
            if (!url.startsWith("https://")) return
            ui.post { try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { } }
        }
        @JavascriptInterface fun apkDownload(url: String, size: Long, sha256: String, version: String) = this@MainActivity.apkDownload(url, size, sha256, version)
        @JavascriptInterface fun apkCancel() { apkStop = true }
        @JavascriptInterface fun apkInstall(): String = this@MainActivity.apkInstall()
        @JavascriptInterface fun forgetPc() { prefs.edit().clear().apply(); showLocal("setup") }
    }
}
