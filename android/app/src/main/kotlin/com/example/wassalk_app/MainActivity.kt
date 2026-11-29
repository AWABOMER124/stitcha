package com.example.wassalk_app

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import android.content.Intent
import android.content.ActivityNotFoundException

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        if (applicationContext.packageName != "shop.wassla.business") return
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "shop.wassla.business/share")
            .setMethodCallHandler { call, result ->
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
