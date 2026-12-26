"""Messages are written in English in the code and looked up here for Indonesian."""

from contextvars import ContextVar

lang: ContextVar[str] = ContextVar("lang", default="id")

ID = {
    "{name} is not a type this tool can open.": "{name} bukan jenis file yang bisa dibuka alat ini.",
    "Those files add up to more than {mb} MB, the limit for one job.": "Total ukuran file melebihi {mb} MB, batas untuk sekali proses.",
    "This tool takes up to {n} files at a time.": "Alat ini menerima paling banyak {n} file sekaligus.",
    "Some of the settings are not valid. Check them and try again.": "Ada pengaturan yang tidak valid. Periksa lalu coba lagi.",
    "There is no such tool.": "Alat ini tidak ada.",
    "Something went wrong with this file. It may use a feature we can't handle.": "Terjadi masalah pada file ini. Mungkin ada fitur di dalamnya yang belum didukung.",
    "Add at least two files to merge.": "Tambahkan minimal dua file untuk digabung.",
    "Select the pages you want to keep.": "Pilih halaman yang ingin disimpan.",
    "Keep at least one page.": "Sisakan minimal satu halaman.",
    "The page list doesn't match this document.": "Daftar halaman tidak cocok dengan dokumen ini.",
    "Place your signature on a page first.": "Letakkan tanda tangan di halaman terlebih dahulu.",
    "A signature is on a page that doesn't exist.": "Ada tanda tangan di halaman yang tidak ada.",
    "Mark at least one area to redact.": "Tandai minimal satu area untuk disensor.",
    "An area is on a page that doesn't exist.": "Ada area di halaman yang tidak ada.",
    "Type the text to stamp on each page.": "Ketik teks untuk tanda air.",
    "Choose a password.": "Buat kata sandi.",
    "{name} could not be read. It may be damaged or not a PDF.": "{name} tidak bisa dibaca. File mungkin rusak atau bukan PDF.",
    "{name} opens without a password, so there is nothing to unlock.": "{name} bisa dibuka tanpa kata sandi, jadi tidak ada yang perlu dibuka.",
    "That password doesn't open this file.": "Kata sandi itu tidak bisa membuka file ini.",
    "{name} is password protected. Unlock it first, then try again.": "{name} dilindungi kata sandi. Buka kuncinya dulu, lalu coba lagi.",
    "{name} has no pages.": "{name} tidak punya halaman.",
    "“{part}” is not a page range. Use numbers such as 1-3, 5, 8-.": "“{part}” bukan rentang halaman. Gunakan angka seperti 1-3, 5, 8-.",
    "“{part}” is outside this document, which has {pages} pages.": "“{part}” di luar dokumen ini, yang punya {pages} halaman.",
    "Enter at least one page or range, such as 1-3.": "Isi minimal satu halaman atau rentang, misalnya 1-3.",
    "LibreOffice is not installed on the server, so Office files can't be converted.": "LibreOffice belum terpasang di server, jadi file Office tidak bisa dikonversi.",
    "{name} took too long to convert.": "{name} terlalu lama dikonversi.",
    "{name} could not be converted. Check that it opens normally.": "{name} tidak bisa dikonversi. Pastikan file bisa dibuka seperti biasa.",
    "{name} is too large to place on a page.": "{name} terlalu besar untuk ditempatkan di halaman.",
    "{name} could not be read as an image.": "{name} tidak bisa dibaca sebagai gambar.",
    "{name} has a layout that could not be turned into a Word document.": "Tata letak {name} tidak bisa diubah menjadi dokumen Word.",
    "{name} has no text in it. It looks like a scan, which can't become a spreadsheet.": "{name} tidak berisi teks. Sepertinya hasil pindai, jadi tidak bisa dijadikan spreadsheet.",
    "This PDF has no text layer, it is probably a scan, so its pages came through as pictures.": "PDF ini tidak punya lapisan teks, kemungkinan hasil pindai, jadi halamannya tetap berupa gambar.",
    "No tables were found, so the text was laid out in rows instead.": "Tidak ada tabel yang ditemukan, jadi teks disusun dalam baris.",
    "This PDF is already as small as it gets, so it was left unchanged.": "Ukuran PDF ini sudah sekecil mungkin, jadi tidak diubah.",
    "{n} of {total} files were already as small as they get and were left unchanged.": "{n} dari {total} file sudah sekecil mungkin dan tidak diubah.",
    "Page {n}": "Halaman {n}",
    "Page {n} table {table}": "Halaman {n} tabel {table}",
    "Redacted": "Disensor",
}


def t(text: str, **values) -> str:
    return (ID[text] if lang.get() == "id" else text).format(**values)
