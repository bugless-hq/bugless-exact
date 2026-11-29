package dev.zerobugs.exact

import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import dev.exact.canvas.ExactExtension
import dev.exact.canvas.ExtensionContext
import org.json.JSONObject

/** Bridges Android's event-only screenshot callback to a demand-driven Exact source. */
class ScreenshotExtension(context: ExtensionContext) : ExactExtension(context) {
    private var registration: Registration? = null

    override fun later(name: String, args: JSONObject, reply: (JSONObject) -> Unit) {
        val supported = Build.VERSION.SDK_INT >= 34 &&
            context.application.checkSelfPermission("android.permission.DETECT_SCREEN_CAPTURE") ==
            PackageManager.PERMISSION_GRANTED
        if (name == "screenshotCapability") {
            reply(JSONObject().put("available", supported))
            return
        }

        val activation = args.optDouble("activation")
        val activity = context.activity
        if (supported && activation.isFinite() && activity != null &&
            context.foreground && context.resumed) {
            if (registration?.activation != activation || registration?.activity != activity) {
                stop()
                registration = Registration(activity, activation)
            }
        } else {
            stop()
        }
        val captured = registration?.takeIf { it.activation == activation }?.consume() ?: false
        reply(JSONObject().put("activation", activation.takeIf { it.isFinite() } ?: 0).put("captured", captured))
    }

    override fun release(name: String) {
        if (name == "screenshotSignal") stop()
    }

    override fun release(name: String, args: JSONObject) {
        if (name == "screenshotSignal" && registration?.activation == args.optDouble("activation")) stop()
    }

    override fun foreground(shown: Boolean) {
        if (!shown) stop()
    }

    override fun paused() = stop()

    private fun stop() {
        registration?.close()
        registration = null
    }

    @android.annotation.TargetApi(34)
    private class Registration(val activity: Activity, val activation: Double) {
        private var active = true
        private var captured = false
        private val callback = Activity.ScreenCaptureCallback {
            if (active) captured = true
        }

        init {
            activity.registerScreenCaptureCallback(activity.mainExecutor, callback)
        }

        fun consume(): Boolean {
            val event = captured
            captured = false
            return event
        }

        fun close() {
            active = false
            captured = false
            activity.unregisterScreenCaptureCallback(callback)
        }
    }
}
