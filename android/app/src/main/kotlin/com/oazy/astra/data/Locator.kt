package com.oazy.astra.data

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Looper
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/** One-shot position from Android's own location service (no Google Play services needed) */
class Locator(private val context: Context) {
    private val lm = context.getSystemService(LocationManager::class.java)
    val allowed get() = PERMISSIONS.any { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

    @SuppressLint("MissingPermission")
    suspend fun locate(): Location? {
        if (!allowed) return null
        val fine = context.checkSelfPermission(PERMISSIONS[0]) == PackageManager.PERMISSION_GRANTED
        val providers = lm.getProviders(true).filter { it != LocationManager.PASSIVE_PROVIDER && (fine || it != LocationManager.GPS_PROVIDER) }
        val last = lm.getProviders(true).mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }.maxByOrNull { it.time }
        if (last != null && System.currentTimeMillis() - last.time < 30 * 60000L) return last
        val fresh = if (providers.isEmpty()) null else withTimeoutOrNull(15000) {
            suspendCancellableCoroutine<Location> { k ->
                val l = object : LocationListener {
                    override fun onLocationChanged(p: Location) { lm.removeUpdates(this); if (k.isActive) k.resume(p) }
                    override fun onProviderDisabled(provider: String) {}
                    override fun onProviderEnabled(provider: String) {}
                    @Suppress("OVERRIDE_DEPRECATION") override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) {}
                }
                providers.forEach { lm.requestLocationUpdates(it, 0L, 0f, l, Looper.getMainLooper()) }
                k.invokeOnCancellation { lm.removeUpdates(l) }
            }
        }
        return fresh ?: last
    }
    companion object { val PERMISSIONS = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION) }
}
