package dev.wut.browser.engine

import android.content.ContentResolver
import android.graphics.BitmapFactory
import android.net.Uri
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.ReaderException
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Reads only the selected content URI. No camera, storage or network permission needed. */
internal object DirectInvitation {
    private const val MAX_FILE = 8 * 1024 * 1024
    private const val MAX_SIDE = 1440

    suspend fun scan(resolver: ContentResolver, uri: Uri): String = withContext(Dispatchers.IO) {
        require(uri.scheme == ContentResolver.SCHEME_CONTENT)
        // Do not trust a provider's advertised size, or reopen a changing stream.
        val data = requireNotNull(resolver.openInputStream(uri)).use { stream ->
            val out = java.io.ByteArrayOutputStream()
            val buffer = ByteArray(16 * 1024)
            while (true) {
                val count = stream.read(buffer)
                if (count < 0) break
                require(count > 0 && out.size() + count <= MAX_FILE)
                out.write(buffer, 0, count)
            }
            out.toByteArray()
        }
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(data, 0, data.size, options)
        require(options.outMimeType in setOf("image/jpeg", "image/png", "image/webp"))
        require(options.outWidth in 160..16384 && options.outHeight in 160..16384)
        options.inJustDecodeBounds = false
        options.inSampleSize = 1
        while (maxOf(options.outWidth, options.outHeight) > options.inSampleSize * MAX_SIDE) {
            options.inSampleSize *= 2
        }
        val bitmap = requireNotNull(BitmapFactory.decodeByteArray(data, 0, data.size, options))
        val width = bitmap.width
        val height = bitmap.height
        val pixels = try {
            require(width in 1..MAX_SIDE && height in 1..MAX_SIDE)
            IntArray(width * height).also { bitmap.getPixels(it, 0, width, 0, 0, width, height) }
        } finally { bitmap.recycle() }
        decode(width, height, pixels)
    }

    internal fun decode(width: Int, height: Int, pixels: IntArray): String {
        val binary = BinaryBitmap(HybridBinarizer(RGBLuminanceSource(width, height, pixels)))
        // Dense exported Wut invitations can confuse the finder pattern
        // detector. An axis-aligned image also permits exact module sampling.
        val value = try {
            QRCodeReader().decode(binary, mapOf(DecodeHintType.TRY_HARDER to true)).text
        } catch (_: ReaderException) {
            QRCodeReader().decode(binary, mapOf(DecodeHintType.PURE_BARCODE to true)).text
        }
        require(Regex("WUT[12]\\.[A-Za-z0-9_-]{1,1200}").matches(value))
        return value
    }
}
