package com.example.wassalk_app

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import android.content.Intent
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import android.print.PageRange
import java.io.FileOutputStream
import java.io.IOException
import java.io.ByteArrayOutputStream

class MainActivity : FlutterActivity() {
    private var pendingImage: MethodChannel.Result? = null
    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != 4701) { super.onActivityResult(requestCode, resultCode, data); return }
        val result = pendingImage ?: return
        pendingImage = null
        val uri = data?.data
        if (resultCode != Activity.RESULT_OK || uri == null) { result.success(null); return }
        Thread {
            try {
                val bytes = contentResolver.openInputStream(uri)?.use { input ->
                    val output = ByteArrayOutputStream()
                    val buffer = ByteArray(65536)
                    while (output.size() <= 5 * 1024 * 1024) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        output.write(buffer, 0, count)
                    }
                    output.toByteArray()
                }
                runOnUiThread {
                    if (bytes == null || bytes.isEmpty() || bytes.size > 5 * 1024 * 1024) result.error("IMAGE_SIZE", "الصورة كبيرة جدًا.", null)
                    else result.success(bytes)
                }
            } catch (_: Exception) { runOnUiThread { result.error("IMAGE_READ", "تعذر قراءة الصورة.", null) } }
        }.start()
    }
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        if (applicationContext.packageName != "shop.wassla.business") return
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "shop.wassla.business/media")
            .setMethodCallHandler { call, result ->
                if (call.method != "pickImage") { result.notImplemented(); return@setMethodCallHandler }
                if (pendingImage != null) { result.error("BUSY", "اختر الصورة أولًا.", null); return@setMethodCallHandler }
                pendingImage = result
                try { startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply { type = "image/*"; addCategory(Intent.CATEGORY_OPENABLE) }, 4701) }
                catch (_: ActivityNotFoundException) { pendingImage = null; result.error("UNAVAILABLE", "اختيار الصور غير متاح.", null) }
            }
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "shop.wassla.business/printing")
            .setMethodCallHandler { call, result ->
                if (call.method != "printPdf") { result.notImplemented(); return@setMethodCallHandler }
                val bytes = call.argument<ByteArray>("bytes")
                if (bytes == null || bytes.size < 5 || bytes.size > 8 * 1024 * 1024 || !bytes.copyOfRange(0, 5).contentEquals("%PDF-".toByteArray())) {
                    result.error("INVALID_PDF", "ملف البوليصة غير صالح", null)
                    return@setMethodCallHandler
                }
                val manager = getSystemService(Context.PRINT_SERVICE) as? PrintManager
                if (manager == null) { result.error("UNAVAILABLE", "الطباعة غير متاحة على هذا الجهاز", null); return@setMethodCallHandler }
                try {
                    manager.print("WASLA carrier waybill", object : PrintDocumentAdapter() {
                        override fun onLayout(oldAttributes: PrintAttributes?, newAttributes: PrintAttributes?, signal: CancellationSignal?, callback: LayoutResultCallback?, extras: Bundle?) {
                            if (signal?.isCanceled == true) { callback?.onLayoutCancelled(); return }
                            callback?.onLayoutFinished(PrintDocumentInfo.Builder("WASLA-waybill.pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN).build(), false)
                        }
                        override fun onWrite(pages: Array<out PageRange>?, destination: ParcelFileDescriptor?, signal: CancellationSignal?, callback: WriteResultCallback?) {
                            if (signal?.isCanceled == true) { callback?.onWriteCancelled(); return }
                            if (destination == null) { callback?.onWriteFailed("تعذر فتح ملف الطباعة"); return }
                            Thread {
                                try {
                                    // The spooler receives the company's original PDF bytes.
                                    FileOutputStream(destination.fileDescriptor).use { stream ->
                                        var offset = 0
                                        while (offset < bytes.size) {
                                            if (signal?.isCanceled == true) { callback?.onWriteCancelled(); return@Thread }
                                            val length = minOf(65536, bytes.size - offset)
                                            stream.write(bytes, offset, length)
                                            offset += length
                                        }
                                    }
                                    callback?.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
                                } catch (_: IOException) { callback?.onWriteFailed("تعذر إرسال البوليصة للطباعة") }
                            }.start()
                        }
                    }, null)
                    result.success(null)
                } catch (_: IllegalStateException) { result.error("UNAVAILABLE", "افتح التطبيق وحاول الطباعة مجددًا", null) }
            }
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "shop.wassla.business/share")
            .setMethodCallHandler { call, result ->
                if (call.method == "openLink") {
                    val raw = call.argument<String>("url")
                    val uri = raw?.let { Uri.parse(it) }
                    val allowed = uri?.scheme == "https" && uri.userInfo == null && uri.fragment == null &&
                        (uri.host == "wassla-sd.shop" && (uri.path in setOf("/privacy", "/account-deletion", "/forgot-password", "/dashboard/delivery/partners", "/dashboard/staff", "/dashboard/subscription", "/dashboard/affiliates", "/dashboard/storefront/customize") || uri.path?.matches(Regex("/store/[a-zA-Z0-9_%.-]+")) == true) || uri.host == "wa.me" && uri.path == "/249915970000")
                    if (!allowed || raw == null || raw.length > 2048) { result.error("INVALID_LINK", "رابط غير مسموح", null); return@setMethodCallHandler }
                    try { startActivity(Intent(Intent.ACTION_VIEW, uri)); result.success(null) }
                    catch (_: ActivityNotFoundException) { result.error("UNAVAILABLE", "لا يوجد تطبيق متاح لفتح الرابط", null) }
                    return@setMethodCallHandler
                }
                if (call.method != "shareText") { result.notImplemented(); return@setMethodCallHandler }
                val text = call.argument<String>("text")
                if (text.isNullOrBlank() || text.length > 4000) {
                    result.error("INVALID_TEXT", "رسالة المشاركة غير صالحة", null)
                    return@setMethodCallHandler
                }
                try {
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_TEXT, text)
                    }
                    startActivity(Intent.createChooser(intent, "إرسال عرض العميل"))
                    result.success(null)
                } catch (_: ActivityNotFoundException) {
                    result.error("UNAVAILABLE", "لا يوجد تطبيق متاح للمشاركة", null)
                }
            }
    }
}
