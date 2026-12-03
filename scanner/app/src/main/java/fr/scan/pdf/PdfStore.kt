package fr.scan.pdf

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class PdfItem(val file: File, val pages: Int, val thumb: Bitmap?)

/** Stockage des PDF dans le dossier privé de l'appli (files/pdfs). */
class PdfStore(private val context: Context) {

    val dir: File = File(context.filesDir, "pdfs").apply { mkdirs() }

    fun list(): List<PdfItem> =
        (dir.listFiles { f -> f.extension.equals("pdf", true) } ?: emptyArray())
            .sortedByDescending { it.lastModified() }
            .map { f ->
                val (pages, thumb) = runCatching { inspect(f) }.getOrDefault(0 to null)
                PdfItem(f, pages, thumb)
            }

    /** Nom libre de la forme « Scan 2026-12-03 14h05 », suffixé si déjà pris. */
    fun newFile(prefix: String = "Scan"): File {
        val base = "$prefix " + SimpleDateFormat("yyyy-MM-dd HH'h'mm", Locale.FRANCE).format(Date())
        var f = File(dir, "$base.pdf")
        var i = 2
        while (f.exists()) f = File(dir, "$base ($i).pdf").also { i++ }
        return f
    }

    fun importPdf(uri: Uri): File {
        val out = newFile()
        context.contentResolver.openInputStream(uri)!!.use { input ->
            out.outputStream().use { input.copyTo(it) }
        }
        return out
    }

    fun rename(file: File, newName: String): File? {
        val clean = newName.trim().removeSuffix(".pdf").replace(Regex("[\\\\/:*?\"<>|]"), "_")
        if (clean.isEmpty()) return null
        val target = File(dir, "$clean.pdf")
        if (target.exists() && target != file) return null
        return if (file.renameTo(target)) target else null
    }

    /** Nombre de pages et miniature de la première page. */
    private fun inspect(f: File): Pair<Int, Bitmap?> {
        ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY).use { pfd ->
            PdfRenderer(pfd).use { r ->
                if (r.pageCount == 0) return 0 to null
                r.openPage(0).use { p ->
                    val w = 168
                    val h = (w * p.height.toFloat() / p.width).toInt().coerceAtLeast(1)
                    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                    bmp.eraseColor(Color.WHITE)
                    p.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    return r.pageCount to bmp
                }
            }
        }
    }

    /**
     * Assemble des photos en PDF : une photo par page A4 (portrait ou paysage selon la photo),
     * avec une petite marge blanche. Les photos sont réduites à MAX_PX pour garder un fichier léger.
     */
    fun photosToPdf(uris: List<Uri>, onProgress: (Int) -> Unit = {}): File {
        val out = newFile("Photos")
        val doc = PdfDocument()
        val paint = Paint(Paint.FILTER_BITMAP_FLAG)
        try {
            uris.forEachIndexed { index, uri ->
                val bmp = loadBitmap(uri) ?: return@forEachIndexed
                val landscape = bmp.width > bmp.height
                val pw = if (landscape) A4_H else A4_W
                val ph = if (landscape) A4_W else A4_H
                val page = doc.startPage(PdfDocument.PageInfo.Builder(pw, ph, index + 1).create())
                val avW = pw - 2 * MARGIN
                val avH = ph - 2 * MARGIN
                val scale = minOf(avW / bmp.width.toFloat(), avH / bmp.height.toFloat())
                val dx = (pw - bmp.width * scale) / 2
                val dy = (ph - bmp.height * scale) / 2
                val m = Matrix().apply { postScale(scale, scale); postTranslate(dx, dy) }
                page.canvas.drawColor(Color.WHITE)
                page.canvas.drawBitmap(bmp, m, paint)
                doc.finishPage(page)
                bmp.recycle()
                onProgress(index + 1)
            }
            out.outputStream().use { doc.writeTo(it) }
        } catch (e: Exception) {
            out.delete()
            throw e
        } finally {
            doc.close()
        }
        return out
    }

    private fun loadBitmap(uri: Uri): Bitmap? {
        val cr = context.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        cr.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0) return null
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_PX) sample *= 2
        val opts = BitmapFactory.Options().apply { inSampleSize = sample }
        var bmp = cr.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) } ?: return null

        val longSide = maxOf(bmp.width, bmp.height)
        if (longSide > MAX_PX) {
            val k = MAX_PX.toFloat() / longSide
            bmp = Bitmap.createScaledBitmap(bmp, (bmp.width * k).toInt(), (bmp.height * k).toInt(), true)
        }

        val rotation = runCatching {
            cr.openInputStream(uri)?.use { ExifInterface(it).rotationDegrees } ?: 0
        }.getOrDefault(0)
        if (rotation != 0) {
            val m = Matrix().apply { postRotate(rotation.toFloat()) }
            bmp = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
        }
        return bmp
    }

    companion object {
        // A4 en points PDF (1/72 de pouce)
        const val A4_W = 595
        const val A4_H = 842
        const val MARGIN = 18
        const val MAX_PX = 2000
    }
}
