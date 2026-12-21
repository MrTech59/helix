package com.android.helix

import com.google.zxing.BarcodeFormat
import com.google.zxing.Binarizer
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.common.HybridBinarizer
import java.nio.ByteBuffer

/**
 * Decodes QR payloads from CameraX YUV_420_888 Y-plane frames.
 * Pure JVM code (no Android types) so it can be unit tested directly.
 *
 * Decoding is tiered so clean frames take a fast path and only difficult
 * frames pay for TRY_HARDER / inversion.
 */
class QrFrameDecoder {
    private val fastReader = MultiFormatReader().apply {
        setHints(
            mapOf(
                DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
            ),
        )
    }

    private val robustReader = MultiFormatReader().apply {
        setHints(
            mapOf(
                DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
                DecodeHintType.TRY_HARDER to true,
                DecodeHintType.ALSO_INVERTED to true,
            ),
        )
    }

    fun decode(luminance: ByteArray, width: Int, height: Int): String? {
        if (width <= 0 || height <= 0 || luminance.size < width * height) return null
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
        return decodeWith(fastReader, GlobalHistogramBinarizer(source))
            ?: decodeWith(fastReader, HybridBinarizer(source))
            ?: decodeWith(robustReader, HybridBinarizer(source))
    }

    private fun decodeWith(reader: MultiFormatReader, binarizer: Binarizer): String? {
        return try {
            val text = reader.decodeWithState(BinaryBitmap(binarizer)).text?.trim()
            text?.takeIf { it.isNotEmpty() }
        } catch (_: ReaderException) {
            null
        } finally {
            reader.reset()
        }
    }

    companion object {
        /**
         * Copies the Y plane into a tightly packed luminance array.
         * Returns null when the stride/buffer geometry is invalid.
         */
        fun extractLuminance(
            buffer: ByteBuffer,
            width: Int,
            height: Int,
            rowStride: Int,
            pixelStride: Int,
        ): ByteArray? {
            if (width <= 0 || height <= 0 || rowStride <= 0 || pixelStride <= 0) return null
            val base = buffer.position()
            val limit = buffer.limit()
            val lastRowStart = base + (height - 1) * rowStride
            if (lastRowStart + (width - 1) * pixelStride >= limit) return null
            val luminance = ByteArray(width * height)
            if (pixelStride == 1) {
                val view = buffer.duplicate()
                for (row in 0 until height) {
                    view.position(base + row * rowStride)
                    view.get(luminance, row * width, width)
                }
            } else {
                for (row in 0 until height) {
                    val rowStart = base + row * rowStride
                    for (col in 0 until width) {
                        luminance[row * width + col] = buffer.get(rowStart + col * pixelStride)
                    }
                }
            }
            return luminance
        }
    }
}
