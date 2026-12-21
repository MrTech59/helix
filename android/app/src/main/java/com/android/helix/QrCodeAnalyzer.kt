package com.android.helix

import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer

/**
 * Decodes QR codes from CameraX YUV_420_888 frames using the Y plane only.
 * Kept free of Android UI dependencies so camera lifecycle code stays separate.
 */
class QrCodeAnalyzer(private val onDecoded: (String) -> Unit) : ImageAnalysis.Analyzer {
    private val reader = MultiFormatReader().apply {
        setHints(
            mapOf(
                DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
                DecodeHintType.TRY_HARDER to true,
            ),
        )
    }

    override fun analyze(image: ImageProxy) {
        try {
            val plane = image.planes.firstOrNull() ?: return
            val width = image.width
            val height = image.height
            if (width <= 0 || height <= 0) return

            val buffer = plane.buffer
            val base = buffer.position()
            val rowStride = plane.rowStride
            val pixelStride = plane.pixelStride
            val luminance = ByteArray(width * height)
            for (row in 0 until height) {
                val rowStart = base + row * rowStride
                if (rowStart + (width - 1) * pixelStride >= buffer.limit()) return
                for (col in 0 until width) {
                    luminance[row * width + col] = buffer.get(rowStart + col * pixelStride)
                }
            }

            val source = PlanarYUVLuminanceSource(
                luminance,
                width,
                height,
                0,
                0,
                width,
                height,
                false,
            )
            val rotated = rotateForDisplay(source, image.imageInfo.rotationDegrees)
            val bitmap = BinaryBitmap(HybridBinarizer(rotated))
            val result = reader.decodeWithState(bitmap)
            val text = result.text?.trim()
            if (!text.isNullOrEmpty()) {
                onDecoded(text)
            }
        } catch (_: NotFoundException) {
            // No QR code in this frame.
        } catch (_: ReaderException) {
            // Unreadable frame.
        } catch (_: Throwable) {
            // Malformed/stale frame; keep scanning.
        } finally {
            reader.reset()
            image.close()
        }
    }

    private fun rotateForDisplay(
        source: PlanarYUVLuminanceSource,
        clockwiseRotationDegrees: Int,
    ): PlanarYUVLuminanceSource {
        var current: PlanarYUVLuminanceSource = source
        val normalized = ((clockwiseRotationDegrees % 360) + 360) % 360
        val counterClockwiseSteps = ((360 - normalized) % 360) / 90
        repeat(counterClockwiseSteps) {
            current = current.rotateCounterClockwise() as? PlanarYUVLuminanceSource ?: current
        }
        return current
    }
}
