import type { Session } from './api'
import { counting, visit } from './count'
import { dialog, el } from './dom'
import { t } from './lang'

/** What is kept, who sees it, and how to get rid of it. Keep it true: change it together with the app. */
export function openPrivacy(session: Session) {
  const part = (title: string, ...lines: (string | Node | false)[]) =>
    el('section', {}, el('h2', {}, title), ...lines.map(l => l && el('p', {}, l)))
  const ai = !session.user || session.features?.tag || session.features?.tryon
  const contact = session.contact
  dialog(t('Privasi', 'Privacy'), el('div', { className: 'isi biasa privasi' },
    part(t('Yang disimpan', 'What is kept'),
      t('Email Anda, kata sandi dalam bentuk acak yang tidak bisa dibaca kembali, dan apa pun yang Anda masukkan: baju, outfit, catatan, foto, dan kota untuk cuaca.', 'Your email, your password in a scrambled form that cannot be read back, and whatever you put in: clothes, outfits, notes, photos and the city for the weather.'),
      t('Latar foto baju dihapus di perangkat Anda. Server hanya menerima potongan bajunya, kecuali Anda memilih memakai foto utuh.', 'The background of a clothes photo is removed on your own device. The server only gets the cut-out, unless you choose to keep the whole photo.')),
    part(t('Siapa yang bisa melihatnya', 'Who can see it'),
      t('Pengguna lain tidak bisa. Pengelola Wornbook menjalankan servernya, jadi secara teknis bisa membukanya, seperti di layanan lain yang tidak terenkripsi ujung ke ujung. Jangan simpan foto yang tidak ingin Anda titipkan.', 'No other user can. Whoever runs Wornbook runs the server, so they could technically open it, as with any service without end-to-end encryption. Do not keep photos here that you would not trust to someone.'),
      t('Data Anda tidak dijual dan tidak dipakai untuk iklan.', 'Your data is not sold and not used for ads.')),
    part(t('Yang keluar dari server', 'What leaves the server'),
      t('Alamat email Anda, ke layanan pengirim email (Brevo), hanya saat Anda meminta tautan.', 'Your email address, to the service that sends our email (Brevo), only when you ask for a link.'),
      t('Nama kota dan letaknya yang dibulatkan, ke Open-Meteo, untuk cuaca. Tidak ada data akun yang ikut.', 'The name and rounded position of your city, to Open-Meteo, for the weather. Nothing about your account goes along.'),
      t('Semua lalu lintas lewat Cloudflare, yang melindungi server ini dan secara teknis bisa melihatnya. Alamat internet (IP) Anda tercatat sementara di server untuk keamanan.', 'All traffic passes through Cloudflare, which protects this server and could technically see it. Your internet (IP) address is kept in the server logs for a while, for security.'),
      !!ai && t('Untuk akun yang punya fitur AI: potongan baju ke Anthropic untuk mengisi namanya. Foto diri dan baju di outfit itu ke Google, hanya saat Anda menekan Coba.', 'For accounts that have the AI features: the cut-out to Anthropic to fill in its name. Your own photo and the clothes of that outfit to Google, only when you press Try.')),
    part(t('Cookie dan hitungan', 'Cookies and counting'),
      t('Satu cookie, supaya Anda tetap masuk selama 30 hari. Cloudflare bisa menambah satu cookie untuk menahan bot. Tidak ada cookie iklan.', 'One cookie, to keep you logged in for 30 days. Cloudflare may add one to stop bots. No advertising cookies.'),
      counting() && t('Kami menghitung layar dan fitur mana yang dipakai, di server sendiri. Baju, foto, catatan, dan email tidak pernah ikut. Browser yang meminta tidak dilacak tidak dihitung.', 'We count which screens and features are used, on our own server. Clothes, photos, notes and emails are never part of it. A browser that asks not to be tracked is not counted.')),
    part(t('Menghapus', 'Deleting'),
      t('Menu → Hapus akun menghapus akun dan semua isinya saat itu juga. Salinan di cadangan server hilang kemudian, saat cadangan lama dihapus.', 'Menu → Delete account removes the account and everything in it at once. Copies in the server backups go later, when old backups are deleted.')),
    part(t('Foto orang lain', 'Photos of other people'),
      t('Simpan hanya foto diri Anda sendiri, atau orang yang mengizinkannya.', 'Only keep photos of yourself, or of people who agreed to it.')),
    !!contact && part(t('Pertanyaan', 'Questions'), el('a', { href: `mailto:${contact}` }, contact))))
  visit('/privacy')
}
