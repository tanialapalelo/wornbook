package httpapi

import "net/http"

// inLanguage notes which language the page asked for. writeError reads it back
// from the response header; Indonesian is what the messages are written in.
func inLanguage(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Accept-Language") == "en" { // exactly what the web app sends
			w.Header().Set("Content-Language", "en")
		}
		next.ServeHTTP(w, r)
	})
}

// english has every message a user can see. A test keeps it complete.
var english = map[string]string{
	"Terlalu banyak percobaan. Coba lagi 10 menit lagi.":            "Too many tries. Try again in 10 minutes.",
	"Kode undangan salah.":                                          "That invitation code is wrong.",
	"Alamat email ini tidak benar.":                                 "That is not a valid email address.",
	"Kata sandi harus 10 sampai 128 karakter.":                      "The password needs 10 to 128 characters.",
	"Email ini sudah punya akun. Masuk saja.":                       "This email already has an account. Log in instead.",
	"Email atau kata sandi salah.":                                  "Wrong email or password.",
	"Kata sandi yang sekarang salah.":                               "The current password is wrong.",
	"Kata sandi barunya masih sama dengan yang lama.":               "The new password is the same as the old one.",
	"Tautan ini sudah dipakai atau kedaluwarsa. Minta yang baru.":   "This link was used already or is too old. Ask for a new one.",
	"Belum ada tempat untuk akun baru. Coba lagi nanti.":            "There is no room for new accounts right now. Try again later.",
	"Kotak email ini sudah punya akun dengan alamat lain.":          "This mailbox already has an account with another address.",
	"Sedang ramai. Coba lagi sebentar lagi.":                        "It is busy right now. Try again in a moment.",
	"Pemeriksaan browser gagal. Coba lagi.":                         "The browser check failed. Try again.",
	"Terlalu banyak permintaan. Coba lagi satu jam lagi.":           "Too many requests. Try again in an hour.",
	"Hari ini tidak bisa mengirim email lagi. Coba lagi besok.":     "No more emails can be sent today. Try again tomorrow.",
	"Wornbook sedang kehabisan tempat untuk foto. Coba lagi nanti.": "Wornbook has no room for more photos right now. Try again later.",
	"Masuk dulu.":                                             "Log in first.",
	"Isian tidak bisa dibaca.":                                "The form could not be read.",
	"Fotonya belum ada.":                                      "The photo is missing.",
	"Pengenalan otomatis belum dinyalakan.":                   "Recognising clothes is not switched on.",
	"Baju ini tidak berhasil dikenali. Isi sendiri, ya.":      "This one was not recognised. Please fill it in yourself.",
	"Fitur ini belum dinyalakan.":                             "This feature is not switched on.",
	"Tambahkan foto Anda dulu.":                               "Add a photo of yourself first.",
	"Gambarnya tidak berhasil dibuat. Coba lagi.":             "The picture could not be made. Try again.",
	"Alamat ini tidak ada.":                                   "This address does not exist.",
	"Foto ini tidak bisa dibaca. Pakai JPEG atau PNG.":        "This photo could not be read. Use a JPEG or PNG.",
	"Tidak ditemukan.":                                        "Not found.",
	"Lemari sudah penuh. Hapus baju yang tidak dipakai dulu.": "The wardrobe is full. Remove clothes you no longer wear first.",
	"Catatan ini sudah diubah di perangkat lain.":             "This note was changed on another device.",
	"Tanggal ini sudah punya outfit.":                         "This date already has an outfit.",
	"Jatah hari ini sudah habis. Coba lagi besok.":            "Today's limit is used up. Try again tomorrow.",
	"Ada yang salah di server. Coba lagi.":                    "Something went wrong on the server. Try again.",
	"Foto terlalu besar, paling besar 10 MB.":                 "The photo is too big, 10 MB at most.",
	"Foto tidak terkirim utuh.":                               "The photo did not arrive in one piece.",

	"Kotanya tidak bisa dicari sekarang. Coba lagi nanti.": "Cities can't be looked up right now. Try again later.",
	"paling banyak 200 outfit favorit":                     "200 favourite outfits at most.",
	"catatan paling panjang 500 huruf":                     "A note can be 500 characters at most.",
	"foto hanya untuk hari ini atau sebelumnya":            "Photos are only for today or earlier.",
	"tempat untuk foto harian sudah penuh":                 "There is no room left for photos of the day.",
	"kota tidak dikenal":                                   "Unknown city.",
	"tanggal tidak dikenal":                                "Unknown date.",
	"nama harus 1 sampai 60 huruf":                         "The name needs 1 to 60 characters.",
	"terlalu banyak warna":                                 "Too many colours.",
	"nama atau warna berisi huruf yang tidak dikenal":      "The name or colour has unknown characters.",
	"jenis baju tidak dikenal":                             "Unknown type of clothing.",
	"ukuran tidak dikenal":                                 "Unknown fit.",
	"paling banyak 12 acara":                               "12 occasions at most.",
	"nama acara harus 1 sampai 24 huruf":                   "The name of an occasion needs 1 to 24 characters.",
	"nama acara berisi huruf yang tidak dikenal":           "The name of the occasion has unknown characters.",
	"nama acara harus berisi huruf":                        "The name of an occasion needs letters.",
	`"Semua" sudah dipakai, pilih nama lain`:               "That name is taken, choose another one.",
	"terlalu banyak baju":                                  "Too many clothes.",
	"rentang tanggal paling panjang dua bulan":             "Two months at a time at most.",
	"seminggu ada tujuh hari":                              "A week has seven days.",
	"satu outfit paling banyak tiga belas barang":          "An outfit has thirteen pieces at most.",
	"tanggal ini terlalu jauh":                             "That date is too far away.",
	"pilih satu sampai tiga belas barang":                  "Choose one to thirteen pieces.",
}
