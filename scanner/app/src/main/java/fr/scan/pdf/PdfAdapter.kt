package fr.scan.pdf

import android.text.format.DateFormat
import android.text.format.Formatter
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView

class PdfAdapter(
    private val onOpen: (PdfItem) -> Unit,
    private val onMore: (PdfItem, View) -> Unit,
) : RecyclerView.Adapter<PdfAdapter.Holder>() {

    var items: List<PdfItem> = emptyList()
        set(value) { field = value; notifyDataSetChanged() }

    class Holder(v: View) : RecyclerView.ViewHolder(v) {
        val thumb: ImageView = v.findViewById(R.id.thumb)
        val name: TextView = v.findViewById(R.id.name)
        val info: TextView = v.findViewById(R.id.info)
        val more: ImageButton = v.findViewById(R.id.more)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int) =
        Holder(LayoutInflater.from(parent.context).inflate(R.layout.item_pdf, parent, false))

    override fun getItemCount() = items.size

    override fun onBindViewHolder(h: Holder, position: Int) {
        val item = items[position]
        val ctx = h.itemView.context
        h.name.text = item.file.nameWithoutExtension
        val date = DateFormat.format("dd/MM/yyyy HH:mm", item.file.lastModified())
        val pages = if (item.pages > 1) "${item.pages} pages" else "${item.pages} page"
        h.info.text = "$date · $pages · ${Formatter.formatShortFileSize(ctx, item.file.length())}"
        h.thumb.setImageBitmap(item.thumb)
        h.itemView.setOnClickListener { onOpen(item) }
        h.more.setOnClickListener { onMore(item, it) }
    }
}
