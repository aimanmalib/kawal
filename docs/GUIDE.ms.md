# Kawal dalam lima langkah

Kawal menunjukkan apa sesuatu transaksi di QIE mainnet akan buat sebelum anda menandatanganinya, dan menyemak token
sebelum anda membelinya. Buka <https://kawal.sasateguh.com>. Anda tidak perlu akaun, dan dompet hanya untuk langkah 4.
English version: [GUIDE.md](GUIDE.md).

Gambar di bawah ialah laman sebenar di telefon. Ia menunjukkan dompet demo dan token ujian projek ini sendiri, bukan
milik orang lain.

## 1. Tampal apa yang anda akan tandatangani

Di laman utama, tampal alamat token, alamat dompet, data transaksi atau nama `.qie` ke dalam kotak dan tekan
**Semak**. Jika belum ada apa-apa untuk ditampal, pilih salah satu contoh di bawah kotak itu.

<img src="guide/ms-1-paste.webp" width="300" alt="Laman utama Kawal di telefon, dengan kotak untuk menampal alamat, data transaksi atau nama">

## 2. Baca pratonton

Kawal menjalankan transaksi itu pada salinan baharu QIE mainnet di blok terkini dan memberitahu anda, dalam bahasa
biasa, apa yang anda hantar, apa yang anda dapat dan apa yang anda benarkan. Setiap amaran ada tahapnya dan blok
tempat ia dibaca. Tiada apa dihantar ke rantaian sebenar. Anda boleh mengubah mana-mana medan dan menjalankannya semula.

<img src="guide/ms-2-preview.webp" width="300" alt="Pratonton kelulusan token, dengan amarannya dalam bahasa biasa">

## 3. Semak token sebelum membeli

Tampal alamat token, atau pilih satu dari papan **Token**. Kawal membeli sedikit, memindahkannya ke dompet kedua dan
menjualnya semula, semuanya pada salinan rantaian, lalu melaporkan apa yang hilang pada setiap langkah. Gambar ini
ialah token ujian Kawal sendiri, berlabel "test, do not buy": cubaan itu tidak dapat diselesaikan, jadi laporan
memberi amaran bahawa jualan nampak disekat.

<img src="guide/ms-3-token.webp" width="300" alt="Laporan token bagi token ujian Kawal, dengan amaran bahawa jualan nampak disekat">

## 4. Tukar melalui penghala terkawal (KawalRouter)

Di **Tukar**, sambung dompet anda, pilih token dan jumlah QIE, dan minta sebut harga. Kawal mencuba tukaran itu
dahulu dan menunjukkan jumlah paling sedikit yang anda akan terima. Apabila anda menandatangani, KawalRouter menyemak
had itu sekali lagi di rantaian: jika token mengambil cukai lebih, tidak boleh dijual semula, atau harganya terlalu
jauh di bawah QIE Oracle, seluruh tukaran ditolak, QIE anda kekal pada anda dan hanya gas dibayar. Tanpa dompet,
**Lihat sebut harga sebagai dompet demo** menunjukkan jawapan yang sama, untuk dibaca sahaja.

<img src="guide/ms-4-swap.webp" width="300" alt="Sebut harga tukaran terkawal yang menunjukkan apa akan tiba dan had yang dikuatkuasakan penghala">

## 5. Semak apa yang anda sudah benarkan

Buka **Kelulusan** dan tampal alamat dompet anda. Kawal menyenaraikan setiap token dan koleksi yang dompet anda masih
benarkan alamat lain belanjakan, dibaca dari rantaian sekarang. Membatalkan satu kelulusan ialah transaksi yang
ditandatangani dompet anda sendiri, dan Kawal mempratontonnya dahulu. Untuk dimaklumkan apabila sesuatu alamat
memberi kelulusan baharu, guna **Pantau**.

<img src="guide/ms-5-approvals.webp" width="300" alt="Kelulusan yang telah diberi sesuatu dompet, dengan pembelanja setiap satu">

## Seterusnya

- Membina dompet atau dApp: API HTTP, SDK dan pelayan MCP ada di halaman **Pembangun** laman ini.
- Menilai projek: **Untuk juri** di laman ini, empat cara bermula.
- Apa yang Kawal belum buat: [Had dalam README](../README.md#limitations).
