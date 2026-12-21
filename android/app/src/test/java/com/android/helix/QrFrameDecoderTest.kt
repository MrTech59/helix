package com.android.helix

import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.nio.ByteBuffer

class QrFrameDecoderTest {
    private val payload = "https://helix.tail721264.ts.net/?pair=ABCD-1234"

    private fun renderQr(text: String): Frame {
        val matrix = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 300, 300)
        val margin = 16
        val width = matrix.width + margin * 2
        val height = matrix.height + margin * 2
        val luminance = ByteArray(width * height) { 255.toByte() }
        for (y in 0 until matrix.height) {
            for (x in 0 until matrix.width) {
                if (matrix.get(x, y)) {
                    luminance[(y + margin) * width + x + margin] = 0
                }
            }
        }
        return Frame(luminance, width, height)
    }

    private fun rotateClockwise(frame: Frame): Frame {
        val rotated = ByteArray(frame.width * frame.height)
        val newWidth = frame.height
        val newHeight = frame.width
        for (y in 0 until frame.height) {
            for (x in 0 until frame.width) {
                rotated[x * newWidth + (frame.height - 1 - y)] =
                    frame.luminance[y * frame.width + x]
            }
        }
        return Frame(rotated, newWidth, newHeight)
    }

    private data class Frame(val luminance: ByteArray, val width: Int, val height: Int)

    @Test
    fun decodesQrFromTightlyPackedLuminance() {
        val frame = renderQr(payload)
        val decoder = QrFrameDecoder()
        assertEquals(payload, decoder.decode(frame.luminance, frame.width, frame.height))
    }

    @Test
    fun decodesEveryQuarterRotation() {
        val decoder = QrFrameDecoder()
        var frame = renderQr(payload)
        repeat(4) {
            assertEquals(
                payload,
                decoder.decode(frame.luminance, frame.width, frame.height),
            )
            frame = rotateClockwise(frame)
        }
    }

    @Test
    fun decodesInvertedQrCodes() {
        val frame = renderQr(payload)
        val inverted = ByteArray(frame.luminance.size) {
            (255 - (frame.luminance[it].toInt() and 0xFF)).toByte()
        }
        val decoder = QrFrameDecoder()
        assertEquals(payload, decoder.decode(inverted, frame.width, frame.height))
    }

    @Test
    fun extractsYPlaneWithRowPaddingAndPixelStride() {
        val frame = renderQr(payload)
        val pixelStride = 2
        val rowStride = frame.width * pixelStride + 11
        val base = 7
        val buffer = ByteBuffer.allocate(base + rowStride * frame.height + 5)
        for (row in 0 until frame.height) {
            for (col in 0 until frame.width) {
                buffer.put(
                    base + row * rowStride + col * pixelStride,
                    frame.luminance[row * frame.width + col],
                )
            }
        }
        buffer.position(base)

        val extracted = QrFrameDecoder.extractLuminance(
            buffer,
            frame.width,
            frame.height,
            rowStride,
            pixelStride,
        )

        assertEquals(frame.width * frame.height, extracted?.size)
        assertEquals(
            payload,
            QrFrameDecoder().decode(extracted!!, frame.width, frame.height),
        )
    }

    @Test
    fun acceptsBufferLimitedToLastPixel() {
        val frame = renderQr(payload)
        val rowStride = frame.width + 4
        val base = 3
        val buffer = ByteBuffer.allocate(base + rowStride * frame.height)
        buffer.position(base)
        for (row in 0 until frame.height) {
            for (col in 0 until frame.width) {
                buffer.put(base + row * rowStride + col, frame.luminance[row * frame.width + col])
            }
        }
        buffer.limit(base + rowStride * (frame.height - 1) + frame.width)
        buffer.position(base)

        val extracted = QrFrameDecoder.extractLuminance(
            buffer,
            frame.width,
            frame.height,
            rowStride,
            1,
        )

        assertEquals(
            payload,
            QrFrameDecoder().decode(extracted!!, frame.width, frame.height),
        )
    }

    @Test
    fun rejectsInvalidGeometryAndBlankFrames() {
        val buffer = ByteBuffer.allocate(10)
        assertNull(QrFrameDecoder.extractLuminance(buffer, 4, 4, 4, 1))
        assertNull(QrFrameDecoder.extractLuminance(buffer, 0, 4, 4, 1))
        assertNull(QrFrameDecoder.extractLuminance(buffer, 4, 4, 0, 1))
        assertNull(QrFrameDecoder.extractLuminance(buffer, 4, 4, 4, 0))

        val decoder = QrFrameDecoder()
        assertNull(decoder.decode(ByteArray(64) { 255.toByte() }, 8, 8))
        assertNull(decoder.decode(ByteArray(4), 8, 8))
        assertNull(decoder.decode(ByteArray(0), 0, 0))
    }
}
