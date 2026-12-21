package com.android.helix

import android.util.Log
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy

/**
 * Decodes QR codes from CameraX YUV_420_888 frames using the Y plane only.
 * Kept free of Android UI dependencies so camera lifecycle code stays separate.
 *
 * ZXing's QR detector is rotation invariant, so frames are decoded in sensor
 * orientation without rotating the luminance plane (PlanarYUVLuminanceSource
 * does not support rotateCounterClockwise()).
 */
class QrCodeAnalyzer(private val onDecoded: (String) -> Unit) : ImageAnalysis.Analyzer {
    private val decoder = QrFrameDecoder()

    override fun analyze(image: ImageProxy) {
        try {
            val plane = image.planes.firstOrNull() ?: return
            val luminance = QrFrameDecoder.extractLuminance(
                plane.buffer,
                image.width,
                image.height,
                plane.rowStride,
                plane.pixelStride,
            ) ?: return
            val text = decoder.decode(luminance, image.width, image.height) ?: return
            onDecoded(text)
        } catch (t: Throwable) {
            Log.w(TAG, "QR frame analysis failed", t)
        } finally {
            image.close()
        }
    }

    private companion object {
        const val TAG = "HelixQrScanner"
    }
}
