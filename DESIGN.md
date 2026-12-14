---
name: Hosting Support Toolkit
description: Chrome extension diagnostik hosting — Liquid Glass console untuk teknisi support
colors:
  tahoe-ash-deep: "#111315"
  tahoe-ash-surface: "#171a20"
  tahoe-ash-border: "#2a2e37"
  tahoe-ash-muted: "#7f8590"
  tahoe-ash-secondary: "#a7abb5"
  tahoe-ash-primary: "#f5f5f7"
  tahoe-ash-bright: "#fbfbfd"
  apple-blue: "#0a84ff"
  apple-blue-light: "#3b9cff"
  apple-green: "#30d158"
  apple-red: "#ff453a"
  apple-yellow: "#ffd60a"
typography:
  display:
    fontFamily: '"SF Pro Display", "SF Pro Text", -apple-system, BlinkMacSystemFont, ui-sans-serif, system-ui, sans-serif'
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.022em"
  body:
    fontFamily: '"SF Pro Text", "SF Pro Display", -apple-system, BlinkMacSystemFont, ui-sans-serif, system-ui, sans-serif'
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "-0.006em"
  label:
    fontFamily: '"SF Pro Text", -apple-system, BlinkMacSystemFont, ui-sans-serif, sans-serif'
    fontSize: "11px"
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: "0.02em"
  caption:
    fontFamily: '"SF Pro Text", -apple-system, BlinkMacSystemFont, ui-sans-serif, sans-serif'
    fontSize: "10px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "normal"
  mono:
    fontFamily: '"SF Mono", ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, monospace'
    fontSize: "11px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: "8px"
  md: "12px"
  lg: "14px"
  xl: "18px"
  2xl: "24px"
  3xl: "30px"
spacing:
  1: "4px"
  1.5: "6px"
  2: "8px"
  2.5: "10px"
  3: "12px"
  3.5: "14px"
  4: "16px"
  5: "20px"
components:
  button-primary:
    backgroundColor: "{colors.apple-blue}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "8px 14px"
  button-primary-hover:
    backgroundColor: "{colors.apple-blue-light}"
    textColor: "#ffffff"
    rounded: "{rounded.md}"
    padding: "8px 14px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.tahoe-ash-secondary}"
    rounded: "{rounded.sm}"
    padding: "4px 10px"
  button-ghost-hover:
    backgroundColor: "rgba(255,255,255,0.07)"
    textColor: "{colors.tahoe-ash-primary}"
    rounded: "{rounded.sm}"
    padding: "4px 10px"
  input-base:
    backgroundColor: "rgba(255,255,255,0.04)"
    textColor: "{colors.tahoe-ash-primary}"
    rounded: "{rounded.xl}"
    padding: "8px 12px"
  input-base-focus:
    backgroundColor: "rgba(10,132,255,0.06)"
    textColor: "{colors.tahoe-ash-primary}"
    rounded: "{rounded.xl}"
    padding: "8px 12px"
  card-glass:
    backgroundColor: "rgba(22,25,32,0.58)"
    textColor: "{colors.tahoe-ash-primary}"
    rounded: "{rounded.2xl}"
  card-inset:
    backgroundColor: "rgba(8,10,14,0.55)"
    textColor: "{colors.tahoe-ash-primary}"
    rounded: "{rounded.md}"
---

# Design System: Hosting Support Toolkit

## Overview

**Creative North Star: "The Liquid Glass Console"**

Hosting Support Toolkit adalah konsol diagnostik yang terasa seperti aplikasi native macOS — bukan sekadar extension Chrome. Antarmuka gelap tenang dibangun di atas material kaca berlapis (Liquid Glass), dengan aksen biru Apple yang tajam untuk aksi dan fokus. Setiap efek visual memiliki fungsi: blur menandakan lapisan konteks, bayangan terstruktur memberi hierarki ruang, gradien tombol memberi umpan balik taktil. Tidak ada dekorasi kosong. Tool presisi untuk teknisi yang menghargai kecepatan baca dan akurasi informasi.

Palet Tahoe Ash — abu-abu netral hangat-sedikit-dingin — diambil dari Apple HIG dan dikalibrasi untuk latar gelap (dark UI first). Tipografi SF Pro eksklusif dengan optical sizing dan stylistic sets memberikan kejernihan teks level OS tanpa perlu font eksternal. Ikon stroke tipis 1.6px di grid 24px meniru SF Symbols, menjauhkan dari emoji dan "AI slop."

**Key Characteristics:**
- Dark-first UI dengan palet Tahoe Ash 9-langkah (background → text)
- Liquid Glass: material kaca berlapis dengan blur 28px, noise halus, dan highlight pantulan
- Aksen Apple Blue tunggal (#0a84ff) hanya untuk aksi primer dan fokus
- Tombol taktil dengan gradien dan lift-on-hover
- Input menyatu dengan latar, hanya munculkan border saat fokus
- SF Pro native — CSP-safe, tanpa font eksternal
- Ikon stroke monokrom currentColor, bukan emoji
- Type scale disiplin: 15/12/11/10/11 — tanpa ukuran di luar ini

## Colors

Palet monokromatik dominan dengan satu aksen biru Apple dan tiga warna semantik (hijau sukses, merah bahaya, kuning peringatan). Semua warna dikalibrasi untuk readability tinggi di latar gelap.

### Primary
- **Apple Blue** (#0a84ff): Aksi primer (tombol utama), fokus input, tautan, aksen kartu AI. Hadir maksimal ~10% dari permukaan layar. Kekuatannya berasal dari kelangkaan.
- **Apple Blue Light** (#3b9cff): Awal gradien tombol primer (atas). Tidak dipakai sendiri; selalu berpasangan dengan Apple Blue di gradien 180deg.

### Neutral
- **Tahoe Ash Deep** (#111315): Background utama. Inilah "kanvas gelap" yang menjadi panggung bagi semua lapisan kaca.
- **Tahoe Ash Surface** (#171a20): Permukaan solid (fallback kaca saat reduced transparency). Juga dipakai sebagai latar inset gelap sekunder.
- **Tahoe Ash Border** (#2a2e37): Garis pemisah antar seksi, border tabel, pembatas halus.
- **Tahoe Ash Muted** (#7f8590): Teks tersier, placeholder, ikon nonaktif. Tidak menarik perhatian.
- **Tahoe Ash Secondary** (#a7abb5): Teks sekunder, label, meta informasi.
- **Tahoe Ash Primary** (#f5f5f7): Teks utama — hampir putih, tapi tidak pernah putih murni.
- **Tahoe Ash Bright** (#fbfbfd): Reserved. Hanya untuk highlight paling tinggi (belum dipakai di komponen).

### Secondary
- **Apple Green** (#30d158): Status sukses/OK, badge "Aktif", centang propagasi DNS.
- **Apple Red** (#ff453a): Status error/masalah, badge "Expired"/"Hold", silang propagasi, teks peringatan kritis.
- **Apple Yellow** (#ffd60a): Status perhatian/warning, badge "Segera expired", indikator propagasi parsial.

### Named Rules
**The One Accent Rule.** Apple Blue hanya dipakai pada ≤10% dari setiap layar. Kehadirannya menandakan aksi atau fokus — bukan dekorasi. Tombol sekunder, ghost button, dan elemen non-interaktif tidak pernah memakai biru.

## Typography

**Display Font:** SF Pro Display (dengan fallback SF Pro Text → -apple-system → BlinkMacSystemFont)
**Body Font:** SF Pro Text (dengan fallback -apple-system → BlinkMacSystemFont)
**Label/Mono Font:** SF Mono, ui-monospace, Cascadia Code, Source Code Pro, Menlo, Consolas

**Character:** Pasangan native Apple yang presisi. SF Pro Display untuk judul memberi otoritas ringan; SF Pro Text untuk body mengutamakan readability di ukuran kecil (12px ke bawah). Optical sizing aktif (`font-optical-sizing: auto`) sehingga proporsi glyph menyesuaikan ukuran. Stylistic sets `ss01` (alternate a, l, y) dan `cv01` (alternate 1) diaktifkan untuk karakter yang lebih bersih di konteks teknis.

**Disiplin type scale:** Hanya 5 ukuran yang diizinkan. Tidak ada ukuran di luar daftar ini:
- `15px` → Display (judul aplikasi, header halaman)
- `12px` (`text-xs`) → Body, teks konten utama, label form
- `11px` (`text-[11px]`) → Label sekunder, teks tombol ghost, caption panjang
- `10px` (`text-[10px]`) → Caption, timestamp, sumber data, info tambahan
- `11px mono` (`text-[11px] font-mono`) → Semua data teknis: IP, DNS, header, token

### Hierarchy
- **Display** (600, 15px, 1.3): Judul aplikasi, header halaman. Muncul hanya sekali per layar — di header sticky.
- **Headline** (600, 12px, 1.3, letter-spacing 0.05em, UPPERCASE): Judul modul/kartu (DNS, HTTP, SSL, dll). Huruf kapital + tracking lebar membuatnya terbaca sebagai label struktural, bukan dekorasi.
- **Body** (400, 12px, 1.5): Teks utama — ringkasan hasil scan, deskripsi, label form.
- **Label** (600, 11px, 1.4, letter-spacing 0.02em): Label field, key di key-value pair, teks tombol sekunder.
- **Caption** (400, 10px, 1.4): Timestamp, sumber data, info tambahan, versi.
- **Mono** (400, 11px, 1.5): Data teknis — record DNS, IP address, header HTTP, token status WHOIS. Dipakai eksklusif untuk data mentah agar kontras dengan teks naratif.

## Layout

Layout berpusat pada viewport tetap 760px lebar (ukuran maksimal popup Chrome extension). Tidak ada responsive breakpoint selain adaptasi untuk jendela mandiri PiP (width: 100%).

### Dashboard Frame Reference

Shell utama mengikuti dashboard Ticket yang disetujui pada 2026-10-01:

- Body memiliki ambient navy background dan inset frame tipis dengan traffic lights macOS.
- Topbar satu baris berisi logo, product name, domain badge, versi, transparency toggle, dan PiP control.
- Navigasi memakai enam tab berikon berbentuk rectangular, bukan capsule. Tab aktif memiliki blue-tinted fill dan underline biru menyala.
- Main content memakai padding rapat; semua tab memakai kartu radius 10px, border biru tipis, shadow restrained, inner surface radius 7px, dan header berikon kotak biru bila kartu memiliki judul.
- Neutral surface di dalam kartu memakai tingkat navy yang sama dengan Ticket; jangan memakai panel abu-abu dari `bg-slate-*`, `bg-black/*`, atau `bg-white/*`. Abu-abu tetap boleh untuk teks sekunder, sedangkan rose/amber/emerald tetap dipakai sebagai warna status.
- Theme toggle memakai `ui:theme` dengan dark sebagai default. Light mode mengikuti palet macOS: `#f5f5f7` canvas, white surface, `#1d1d1f` primary text, `#6e6e73` secondary text, dan Apple blue `#0071e3`; semua card/input/nav/status harus tetap terbaca pada kedua tema.
- Dark mode mengikuti graphite macOS Settings: `#1c1c1e` canvas, `#2c2c2e` card, `#3a3a3c` field, `#f5f5f7` primary text, `#a1a1a6` secondary text, `#8e8e93` muted text, dan `#0a84ff` active blue. Hindari navy gradient sebagai warna dasar dark mode.
- Transcript textarea memakai outline biru permanen, radius 7px, dan batas 10.000 karakter.
- Ticket Preview selalu terlihat; subject dan body dipisahkan setelah generate, dengan aksi copy masing-masing.

Aturan frame ini lebih tinggi prioritasnya daripada deskripsi lama tentang segmented capsule navigation atau radius 24px. Scan, Inspect, Ticket, Translate, Reference, dan Tools memakai contract visual dashboard yang sama; variasi hanya mengikuti kebutuhan konten.

**Grid:** Single-column dengan padding horizontal 16px (p-4) di main. Header sticky di atas dengan padding 20px horizontal, 12px vertikal.

**Navigation:** Enam tab rectangular berikon di bawah header: Scan, Inspect, Ticket, Translate, Reference, dan Tools. Tab aktif memakai selected material netral seperti toolbar macOS; Apple Blue hanya muncul pada ikon aktif. Jangan gunakan blue fill, gradient, glow, atau underline neon.

**Sub-navigation:** Di dalam Reference tab dan DNS ModuleCard, mini-tab bar horizontal di dalam glass-item memakai tombol compact radius 5-6px dengan active state biru, bukan capsule.

**Spacing rhythm:** Gap antar elemen konsisten mengikuti kelipatan 4px (Tailwind spacing scale): gap-1 (4px) antar chip/chip-group, gap-1.5 (6px) antar toolbar items, gap-2 (8px) antar baris konten, gap-2.5 (10px) antar seksi, gap-3 (12px) antar kartu di grid.

**Density:** Informasi padat — kartu hasil scan menampilkan puluhan baris data dalam ruang vertikal terbatas. Font 10-12px dan padding minimal (8-12px) membuat konten tetap terbaca tanpa scroll berlebihan.

## Elevation & Depth

Sistem ini memakai bayangan struktural berlapis (layered structural depth) — bukan sekadar dekorasi. Bayangan hanya muncul sebagai respons terhadap state: hover, elevation, atau fokus.

Latar dasar Tahoe Ash Deep adalah "kanvas gelap." Di atasnya, kartu kaca (glass-card) melayang dengan:
- Bayangan ganda: diffuse glow dekat (6px blur, 24px spread) + ambient jauh (18px blur, 60px spread)
- Highlight inset tipis (1px, putih 7% opacity) di batas atas — simulasi pantulan kaca
- Noise tekstur SVG (fractal turbulence, opacity 3%) — memberi kesan frosted glass

Kartu tidak pernah bertumpuk kaca di atas kaca. Bila konten perlu latar kontras (teks/kode), dipakai glass-inset: solid gelap tanpa blur.

**The Flat-By-Default Corollary.** Elemen tidak interaktif tidak memiliki bayangan. Hanya kartu dan tombol (dalam state hover/active) yang terangkat.

### Shadow Vocabulary
- **Card ambient** (`0 6px 24px rgba(0,0,0,0.18), 0 18px 60px rgba(0,0,0,0.28)`): Bayangan default kartu kaca — memberi kesan melayang di atas kanvas.
- **Button primary rest** (`0 4px 14px -3px rgba(10,132,255,0.5)`): Glow biru di bawah tombol primer — membuatnya terasa "menyala" dan clickable.
- **Button primary hover** (`0 8px 22px -4px rgba(10,132,255,0.55)`): Glow membesar saat hover — umpan balik elevasi.
- **Tab active** (`0 2px 8px -2px rgba(0,0,0,0.4)`): Bayangan ringan di bawah tab aktif — menekankan state terpilih.
- **Inset highlight** (semua glass-card): `inset 0 1px 0 0 rgba(255,255,255,0.07)` — garis tipis putih di atas sebagai pantulan kaca.

### Named Rules
**The No Plain Glass Rule.** Kaca hanya bermakna bila ada konten di belakangnya (kanvas gelap dengan ambient gradient). Jangan tumpuk blur di atas blur — itu menghasilkan fog, bukan depth. Glass-inset (solid, tanpa blur) selalu dipakai untuk area teks/kode mono yang butuh kontras maksimal.

## Shapes

**Corner language:** Semua elemen memakai radius Apple HIG. Tidak ada sudut tajam — semuanya melengkung dengan hirarki yang konsisten:
- 8px (sm): Tombol kecil, chip, tag, input kecil
- 12px (md): Tombol primer, tombol sekunder
- 14px (lg): Chip filter, baris editor
- 18px (xl): Input field
- 24px (2xl): Kartu, container utama
- 30px (3xl): Dialog/modal

**Border strategy:** Border dipakai sebagai hairline transparan, bukan solid. Ketebalan selalu 1px dengan opacity sangat rendah. Standar: `rgba(255,255,255,0.06)` untuk pemisah antar seksi dan tepi kontainer, `rgba(255,255,255,0.05)` untuk pemisah internal (antar baris tabel, antar sub-section). Tidak pernah menggunakan `border-slate-*` di manapun — semua border harus berbasis putih transparan untuk menjaga kohesi material kaca.

**Form language:** Lingkaran penuh (rounded-full) untuk badge status, indikator, dan avatar kecil. Pill (rounded-full) untuk chip domain aktif di header dan tombol tab navigasi.

## Components

### Buttons

**Character:** Tactile dan presisi. Tombol primer punya gradien vertikal (terang di atas → solid di bawah), shadow glow biru, dan inset highlight putih. Hover mengangkat tombol 1px + glow membesar. Active menekan tombol ke bawah. Setiap state punya transisi 160-180ms dengan easing Apple. Design system menyediakan 6 varian yang semuanya dipakai secara konsisten — tidak ada tombol custom inline di luar class ini.

#### `btn-primary` — CTA utama
- **Shape:** Radius 12px (md), padding 8px vertikal × 14px horizontal
- **Style:** Gradien 180deg dari Apple Blue Light → Apple Blue. Teks putih 12px, semibold. Shadow: `0 4px 14px -3px rgba(10,132,255,0.5)`, inset `0 1px 0 0 rgba(255,255,255,0.28)`
- **Hover:** Brightness 108%, translateY -1px, shadow membesar
- **Active:** Brightness 95%, translateY 0
- **Disabled:** Opacity 50%, cursor not-allowed
- **Pakai di:** Tombol utama — Scan, Generate, Save, Send

#### `btn-primary-sm` — CTA kecil (inline)
- **Shape:** Radius 10px, padding 6px vertikal × 12px horizontal
- **Style:** Gradien biru sama dengan btn-primary, shadow lebih ringan (`0 3px 10px -2px`), inset highlight dikurangi
- **Hover/Active/Disabled:** Perilaku identik dengan btn-primary
- **Pakai di:** Tombol di dalam toolbar/card — Cek, Kirim, Jalankan, Simpan (inline)

#### `btn-secondary` — Aksi kedua
- **Shape:** Radius 12px (md), padding 8px vertikal × 14px horizontal
- **Style:** Border `rgba(255,255,255,0.08)`, latar `rgba(255,255,255,0.04)`, teks Tahoe Ash Primary 12px
- **Hover:** Latar naik ke `rgba(255,255,255,0.08)`, border `rgba(255,255,255,0.12)`
- **Active:** Latar turun ke `rgba(255,255,255,0.02)`
- **Pakai di:** Import, Export, tindakan kedua di samping CTA utama

#### `btn-ghost` — Aksi tersier
- **Shape:** Radius 10px (lg), padding 4px vertikal × 10px horizontal
- **Style:** Transparan, teks Tahoe Ash Secondary 11px
- **Hover:** Latar putih 7% opacity, teks Tahoe Ash Primary
- **Pakai di:** Edit, Copy, Retry, Cancel, Batal, Selesai, Pilih

#### `btn-danger` — Aksi destruktif solid
- **Shape:** Radius 12px (md), padding 8px vertikal × 14px horizontal
- **Style:** Latar Apple Red solid (`#e63c32`), teks putih 12px semibold, shadow `0 3px 10px -2px rgba(255,69,58,0.35)`, inset highlight putih 20%
- **Hover:** Brightness 110%, translateY -1px, shadow membesar
- **Active:** Brightness 95%, translateY 0
- **Pakai di:** Hapus, Kosongkan, Clear All — hanya saat konfirmasi

#### `btn-danger-ghost` — Aksi destruktif ringan
- **Shape:** Radius 10px (lg), padding 4px vertikal × 10px horizontal
- **Style:** Transparan, teks Apple Red light (`#ff8a82`) 11px
- **Hover:** Latar `rgba(255,69,58,0.12)`, teks `#ff8a82`
- **Pakai di:** "Hapus terpilih" (sebelum konfirmasi), "Kosongkan" di toolbar

#### `btn-seg` — Segmented toggle
- **Shape:** Radius 14px (lg), padding 4px vertikal × 10px horizontal
- **Style (inactive):** Transparan, border transparan, teks Tahoe Ash Muted 11px, medium
- **Style (active):** Border `rgba(10,132,255,0.3)`, latar `rgba(10,132,255,0.15)`, teks sky-300
- **Hover (inactive):** Latar putih 5%, teks Tahoe Ash Primary
- **Pakai di:** Tool toggle (rect/arrow di ScreenshotTool), filter group selector

#### Aturan konsistensi
Semua `<button>` di aplikasi HARUS memakai salah satu dari 6 class di atas. Tidak boleh ada tombol dengan `bg-sky-*`, `bg-rose-*`, `border-sky-*`, atau `border-rose-*` inline — semua sudah ditangani oleh class design system.

### Chips / Tags

- **Style:** Border 1px putih opacity 0.08, latar putih opacity 0.04, teks Tahoe Ash Primary, padding 4px vertikal × 6px horizontal
- **Version suffix:** Font mono, Tahoe Ash Muted
- **Domain active chip:** Capsule penuh (rounded-full), border putih 0.08, latar putih 0.06, teks Tahoe Ash Secondary 12px, backdrop-blur-md

### Cards / Containers

**Character:** Berlapis kaca dengan depth terstruktur.

- **Glass Card:** Radius 24px (2xl). Fill `rgba(22,25,32,0.58)`, backdrop-blur 28px saturate(180%). Border 1px Tahoe Ash hairline (putih 6% opacity). Bayangan ganda (ambient + diffuse). Pseudo-element `::before` untuk highlight pantulan gradien (putih 14% → transparan). Pseudo-element `::after` untuk noise tekstur (SVG turbulence, opacity 3%, mix-blend-mode overlay). Konten anak selalu `position: relative; z-index: 2` — di atas lapisan noise.
- **Glass Item:** Untuk baris/editor. Radius 14px (lg). Fill `rgba(28,32,40,0.5)`, blur 18px saturate(160%). Border hairline. Inset highlight 1px putih 5%.
- **Glass Inset:** SOLID, tanpa blur. Radius 12px (md). Fill `rgba(8,10,14,0.55)`, border 1px putih 5%. Dipakai untuk area teks/kode kontras tinggi.
- **Glass Accent:** Varian kartu dengan aksen biru. Border biru 24% opacity, gradien latar dari biru 12% di kiri atas → transparan. Untuk kartu hasil AI.

### Inputs / Fields

**Character:** Menyatu dengan latar saat idle, baru munculkan identitas saat fokus — menghindari kebisingan visual.

- **Style:** Radius 18px (xl). Latar putih 4% opacity saat idle. Tanpa border (transparan). Placeholder Tahoe Ash Muted.
- **Hover:** Latar putih 6% — perubahan sangat subtle.
- **Focus:** Border Apple Blue 90% opacity, latar Apple Blue 6%, box-shadow `0 0 0 4px rgba(10,132,255,0.16)` (glow ring). Semua transisi 180ms Apple ease.
- **Inset variant:** Latar hitam 25% (lebih gelap), radius 12px. Dipakai di toolbar propagasi DNS dan IP checker.

### Navigation

- **Segmented Control (top-level):** 5 tab capsule di bawah header: Scan, Inspect, Ticket, Reference, Tools. Reference mengkonsolidasi Cheat Sheet + Glossary + Macros dengan sub-navigation internal.
- **Sub-navigation:** Mini-tab bar horizontal di dalam glass-item container. Tombol capsule kecil (10px, px-2.5 py-1, rounded-full) dengan active state mengikuti pola segmented control utama (border putih 12%, latar 10%, teks putih, shadow). Inactive: border transparan, teks Tahoe Ash Secondary, hover ke latar 5%.
- **Header:** Sticky di atas (z-20), latar `rgba(17,19,21,0.55)` dengan backdrop-blur-2xl, border-bottom 1px putih 6%.

### Status Badges

- **Shape:** Pill (rounded-full), padding 2px vertikal × 10px horizontal
- **OK (emerald):** Border dan teks Apple Green 15% opacity bg
- **Warning (amber):** Border dan teks Apple Yellow 15% bg
- **Error (rose):** Border dan teks Apple Red 15% bg
- **Running (slate):** Latar Tahoe Ash 60%, teks Tahoe Ash Secondary, animasi pulse
- **Verdict Banner:** Versi badge besar dengan border lebih tebal (30% opacity), latar lebih solid (40% opacity), padding 8px. Dipakai di WHOIS verdict dan HTTP status.

### Segmented Control Tabs

- **Active:** Rounded-full, border `rgba(255,255,255,0.12)`, bg `rgba(255,255,255,0.1)`, text white, shadow `0 2px 8px -2px rgba(0,0,0,0.4)`, inset highlight, backdrop-blur-md
- **Inactive:** Border transparent, text `tahoe-ash-secondary`, hover bg `rgba(255,255,255,0.05)` → text white
- **Typography:** 12px, font-medium

### Data Display (Table / Key-Value)

- **Row:** Flex horizontal, gap 8px. Label di kiri (width 112px, shrink-0, font-semibold, Tahoe Ash Muted). Nilai di kanan (flex-1, min-width 0, break-words, Tahoe Ash Primary).
- **DNS Records Table:** Tabel tanpa border luar. Baris dipisahkan border-top Tahoe Ash Border 50% opacity. Kolom: tipe (width 56px, semibold), data (break-all, mono), TTL (width 96px, right-align, muted).
- **Status Token:** Mono 10px, border 1px (merah bila hold/redemption, netral otherwise), latar 4-10% opacity, padding 2px × 6px, radius 6px.

### Scrollbar

- **Width/Height:** 9px
- **Thumb:** Tahoe Ash Secondary 20% opacity, radius 9999px, border 2px solid transparent, background-clip padding-box
- **Thumb Hover:** Opacity naik ke 34%
- **Track:** Transparan

### Scan Summary Card

Kartu ringkasan di atas hasil scan — memberikan jawaban satu pandang atas "Apakah situs down, dan kenapa?" tanpa harus scroll melalui semua modul.

- **Shape:** Glass Card col-span-2 penuh (menempati lebar grid 2 kolom)
- **Content:** Domain + hitung modul (OK/warn/error) + daftar masalah bila ada, ringkas per modul. Tanpa masalah = "Tidak ada masalah terdeteksi"
- **Verdict banner:** Pill di kanan header. 4 variant: "Ditemukan Masalah" (rose, ≥1 error), "Perlu Perhatian" (amber, ≥1 warning), "Memeriksa…" (sky, scanning), "Semua OK" (emerald, semua OK)

### Tooltips

Setiap header ModuleCard menampilkan ikon `ⓘ` kecil (`text-slate-600`, hover ke `text-slate-400`) dengan `title` attribute yang menjelaskan cakupan modul — membantu teknisi baru memahami apa yang dicek setiap modul tanpa buka Glossary.

### Reference Tab (Cheat Sheet + Glossary + Macros)

- **Structure:** Tab Reference tunggal di navigasi utama — berisi sub-navigation (glass-item dengan tombol capsule) untuk Cheat Sheet, Macros, dan Glossary. Konten masing-masing sub-tab disembunyikan/hidden, bukan di-unmount (mirip pola ScanTab).
- **Bahasa:** Seluruh konten (command, error explanation, macro body) dalam Bahasa Indonesia.

## Do's and Don'ts

### Current macOS visual system (2026-10-02)

- Shared control geometry lives in `extension/src/popup/styles.css`; do not create per-tab copies of card, input, button, or navigation geometry.
- Dark surfaces use graphite: canvas `#1c1c1e`, card `#2c2c2e`, raised item `#343436`, field `#3a3a3c`, and inset `#1c1c1e`.
- Primary text is `#f5f5f7`, secondary text is `#a1a1a6`, muted text is `#8e8e93`, and primary action/focus is Apple blue `#0a84ff`.
- Domain/search inputs use `.mac-search-field`: 42px pill, magnifier icon, subtle idle border, and a blue focus ring. Keep it as the single search control pattern.
- Main cards use 18px radius; shared items/insets use 12px; compact controls use 9-11px. Keep status colors semantic and separate from neutral surfaces.
- Light mode keeps the same geometry and swaps only the palette to Apple light surfaces.

### Do:
- **Do** pakai SF Pro Text/Display via system font stack — tidak perlu Google Fonts atau @font-face. `-apple-system` dan `BlinkMacSystemFont` sudah merender San Francisco identik dengan SF Pro di macOS.
- **Do** pakai glass-card untuk konten utama, glass-item untuk baris/editor, dan glass-inset untuk area teks/kode mono. Jangan tukar peran ketiganya.
- **Do** pakai Apple Blue hanya untuk aksi primer dan fokus input. Tombol sekunder/ghost, tautan non-primer, dan ikon dekoratif tidak pakai biru.
- **Do** pastikan kontras teks ≥4.5:1. Tahoe Ash Primary (#f5f5f7) di atas Tahoe Ash Deep (#111315) sudah melewati ambang ini.
- **Do** periksa `@media (prefers-reduced-transparency: reduce)` — semua glass-card/glass-item/glass-accent harus jatuh ke solid Tahoe Ash Surface (#171a20) tanpa blur, tanpa noise, tanpa pseudo-element.
- **Do** periksa `@media (prefers-reduced-motion: reduce)` — set semua durasi transisi/animasi ke 0.01ms.
- **Do** pakai font-mono (SF Mono / ui-monospace) untuk SEMUA data mentah: IP address, record DNS, header HTTP, token status WHOIS, nilai TTL. Jangan campur mono dengan sans di satu baris data.

### Don't:
- **Don't** pakai putih murni (#fff) untuk teks. Selalu tint ke Tahoe Ash Primary (#f5f5f7) atau lebih redup.
- **Don't** tumpuk glass-card di dalam glass-card. Begitu masuk ke konten teks/data, pakai glass-inset (solid, tanpa blur).
- **Don't** tambahkan border dekoratif tambahan ke kartu. Border hairline 1px 6% putih sudah cukup. Border tebal atau border warna menandakan state (fokus, error, aksen).
- **Don't** pakai bounce/elastic easing. Hanya pakai `cubic-bezier(0.2, 0.8, 0.2, 1)` (Apple default ease) untuk semua transisi UI.
- **Don't** tambahkan animasi yang tidak punya tujuan fungsional. Transisi hanya untuk state change (hover, focus, active, selected) — tidak untuk entrance/scroll/dekorasi.
- **Don't** pakai font di luar system font stack. Tidak boleh Google Fonts, Typekit, atau @font-face — ini extension Chrome dan harus CSP-safe.
- **Don't** pakai warna di luar palet yang sudah ditentukan. Apple Blue, Apple Green, Apple Red, Apple Yellow, dan skala Tahoe Ash adalah palet tertutup. Tidak ada ungu, oranye, atau teal tambahan.
- **Don't** pakai border `border-slate-*` di komponen. Semua border harus `border-white/[0.04]`–`border-white/[0.08]`. Border slate tidak kohesif dengan material kaca.
- **Don't** tampilkan semua konten DNS dalam satu scroll vertikal. Gunakan mini-tab (Records | WHOIS | Propagasi | IP) untuk memberi akses langsung ke setiap seksi.
- **Don't** pisahkan Cheat Sheet, Glossary, dan Macros menjadi tab terpisah. Konsolidasi dalam satu tab Reference dengan sub-navigation — ketiganya adalah alat referensi dengan pola interaksi identik.
