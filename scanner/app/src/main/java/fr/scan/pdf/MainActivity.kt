package fr.scan.pdf

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.PopupMenu
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.button.MaterialButton
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.progressindicator.LinearProgressIndicator
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

class MainActivity : AppCompatActivity() {

    private lateinit var store: PdfStore
    private lateinit var adapter: PdfAdapter
    private lateinit var progress: LinearProgressIndicator
    private lateinit var emptyView: View
    private lateinit var btnScan: MaterialButton
    private lateinit var btnPhotos: MaterialButton

    /** PDF en attente d'export via « Enregistrer dans… ». */
    private var pendingExport: File? = null

    private val scanLauncher =
        registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { res ->
            if (res.resultCode != RESULT_OK) return@registerForActivityResult
            val pdf = GmsDocumentScanningResult.fromActivityResultIntent(res.data)?.pdf
                ?: return@registerForActivityResult toast("Aucune page scannée")
            runWork("PDF créé") { store.importPdf(pdf.uri) }
        }

    private val photoPicker =
        registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(100)) { uris ->
            if (uris.isEmpty()) return@registerForActivityResult
            runWork("PDF créé (${uris.size} photo${if (uris.size > 1) "s" else ""})") {
                store.photosToPdf(uris)
            }
        }

    private val exportLauncher =
        registerForActivityResult(ActivityResultContracts.CreateDocument("application/pdf")) { uri ->
            val src = pendingExport ?: return@registerForActivityResult
            pendingExport = null
            if (uri == null) return@registerForActivityResult
            lifecycleScope.launch {
                val ok = withContext(Dispatchers.IO) {
                    runCatching {
                        contentResolver.openOutputStream(uri)!!.use { out ->
                            src.inputStream().use { it.copyTo(out) }
                        }
                    }.isSuccess
                }
                toast(if (ok) "PDF enregistré" else "Échec de l'enregistrement")
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root)) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.updatePadding(top = bars.top, bottom = bars.bottom, left = bars.left, right = bars.right)
            insets
        }

        store = PdfStore(this)
        progress = findViewById(R.id.progress)
        emptyView = findViewById(R.id.empty)
        btnScan = findViewById(R.id.btnScan)
        btnPhotos = findViewById(R.id.btnPhotos)

        adapter = PdfAdapter(onOpen = ::openPdf, onMore = ::showMenu)
        findViewById<RecyclerView>(R.id.list).apply {
            layoutManager = LinearLayoutManager(this@MainActivity)
            adapter = this@MainActivity.adapter
        }

        btnScan.setOnClickListener { startScan() }
        btnPhotos.setOnClickListener {
            photoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
        }

        refresh()
    }

    private fun startScan() {
        val options = GmsDocumentScannerOptions.Builder()
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .setGalleryImportAllowed(true)
            .setPageLimit(100)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_PDF)
            .build()
        setBusy(true)
        GmsDocumentScanning.getClient(options).getStartScanIntent(this)
            .addOnSuccessListener { sender ->
                setBusy(false)
                scanLauncher.launch(IntentSenderRequest.Builder(sender).build())
            }
            .addOnFailureListener { e ->
                setBusy(false)
                MaterialAlertDialogBuilder(this)
                    .setTitle("Scanner indisponible")
                    .setMessage(
                        "Le scanner Google n'a pas pu démarrer (${e.localizedMessage}).\n\n" +
                            "Vérifiez que les services Google Play sont à jour et que le téléphone est " +
                            "connecté à Internet (le module se télécharge à la première utilisation).\n\n" +
                            "En attendant, utilisez « Photos → PDF »."
                    )
                    .setPositiveButton(R.string.ok, null)
                    .show()
            }
    }

    private fun runWork(success: String, work: () -> File) {
        setBusy(true)
        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) { runCatching(work) }
            setBusy(false)
            result.onSuccess { toast(success); refresh() }
                .onFailure { toast("Erreur : ${it.localizedMessage}") }
        }
    }

    private fun refresh() {
        lifecycleScope.launch {
            val items = withContext(Dispatchers.IO) { store.list() }
            adapter.items = items
            emptyView.isVisible = items.isEmpty()
        }
    }

    private fun setBusy(busy: Boolean) {
        progress.visibility = if (busy) View.VISIBLE else View.INVISIBLE
        btnScan.isEnabled = !busy
        btnPhotos.isEnabled = !busy
    }

    private fun uriFor(f: File): Uri = FileProvider.getUriForFile(this, "$packageName.files", f)

    private fun openPdf(item: PdfItem) {
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uriFor(item.file), "application/pdf")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try {
            startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            toast("Aucune appli pour lire les PDF : utilisez « Partager »")
        }
    }

    private fun sharePdf(item: PdfItem) {
        val intent = Intent(Intent.ACTION_SEND)
            .setType("application/pdf")
            .putExtra(Intent.EXTRA_STREAM, uriFor(item.file))
            .putExtra(Intent.EXTRA_SUBJECT, item.file.nameWithoutExtension)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        startActivity(Intent.createChooser(intent, getString(R.string.share)))
    }

    private fun showMenu(item: PdfItem, anchor: View) {
        PopupMenu(this, anchor).apply {
            menuInflater.inflate(R.menu.item_menu, menu)
            setOnMenuItemClickListener { mi ->
                when (mi.itemId) {
                    R.id.action_open -> openPdf(item)
                    R.id.action_share -> sharePdf(item)
                    R.id.action_save -> {
                        pendingExport = item.file
                        exportLauncher.launch(item.file.name)
                    }
                    R.id.action_rename -> rename(item)
                    R.id.action_delete -> delete(item)
                }
                true
            }
            show()
        }
    }

    private fun rename(item: PdfItem) {
        val input = EditText(this).apply {
            setText(item.file.nameWithoutExtension)
            setSelectAllOnFocus(true)
            isSingleLine = true
        }
        val box = FrameLayout(this).apply {
            val pad = (20 * resources.displayMetrics.density).toInt()
            setPadding(pad, pad / 2, pad, 0)
            addView(input)
        }
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.rename)
            .setView(box)
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.ok) { _, _ ->
                if (store.rename(item.file, input.text.toString()) == null) {
                    toast("Nom invalide ou déjà utilisé")
                }
                refresh()
            }
            .show()
        input.requestFocus()
    }

    private fun delete(item: PdfItem) {
        MaterialAlertDialogBuilder(this)
            .setTitle("Supprimer « ${item.file.nameWithoutExtension} » ?")
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.delete) { _, _ ->
                item.file.delete()
                refresh()
            }
            .show()
    }

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
}
