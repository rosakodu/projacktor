<p align="center">
  <a href="https://deckyloader.ru/">
    <img src="assets/plugin_store.png" alt="Decky Loader Россия" width="180">
  </a>
  <br>
  <b><a href="https://deckyloader.ru/">Decky Loader Россия desteğiyle geliştirilmiştir</a></b>
</p>

<p align="center">
  <a href="https://steamcommunity.com/id/rosakodu">
    <img src="https://img.shields.io/badge/Steam-Hediye-171a21?style=flat&logo=steam&logoColor=white" alt="Steam Hediyesi Gönder" height="20">
  </a>
  <a href="https://boosty.to/rosakodu">
    <img src="https://img.shields.io/badge/Boosty-Destekle-F15F2C?style=flat&logo=boosty&logoColor=white" alt="Boosty" height="20">
  </a>
</p>

# Projacktor

[🇺🇸 English](README.md) | [🇷🇺 Русский](README.ru.md) | [🇺🇦 Українська](README.uk.md) | [🇨🇳 简体中文](README.zh-CN.md) | [🇹🇼 繁體中文](README.zh-TW.md) | [🇸🇦 العربية](README.ar.md) | [🇮🇷 فارسی](README.fa.md) | [🇹🇷 Türkçe](README.tr.md)

Steam Deck için film, dizi, çizgi film ve anime tarama, Jackett/JacRed üzerinden torrent arama, çevrimiçi yayın, indirme ve dahili oynatıcı ile izleme sunan Decky Loader eklentisi.

![Preview](assets/preview.png)

## 📋 Özellikler

- **Medya Kataloğu**: Çocuk Modu destekli Filmler, Diziler, Çizgi Filmler ve Anime kategorileri.
- **Torrent Arama**: Kalite ve seeder sayısına göre arama için Jackett ve JacRed ayrıştırıcı entegrasyonu.
- **Çevrimiçi Yayın ve İndirme**: Dahili TorrServer ile doğrudan yayın veya çevrimdışı izleme için `aria2c` ile bölüm/film indirme.
- **Dahili Oynatıcı**: Oyun kumandası ve klavye kontrolü, ses/altyazı seçimi, yakınlaştırma, oynatma hızı ve izleme geçmişi.
- **Donanım Hızlandırma**: Otomatik CPU geri dönüşlü VA-API (Steam Deck / AMD / Intel) ve NVENC (NVIDIA) desteği.

## 📥 Kurulum

### 1. Decky Loader Kurulumu
Eklenti için **Decky Loader** gereklidir. **[Decky Loader Россия](https://deckyloader.ru/)** kurabilirsiniz:
```bash
curl -sL https://deckyloader.ru/install.sh | sh
```
*Veya resmi Decky Loader:*
```bash
curl -L https://github.com/SteamDeckHomebrew/decky-installer/releases/latest/download/install_release.sh | sh
```

### 2. Projacktor Kurulumu
1. [Releases](https://github.com/rosakodu/projacktor/releases) sayfasından güncel `Projacktor.zip` dosyasını indirin.
2. Arşivi Steam Deck cihazınıza kopyalayın.
3. Steam Ayarlarından **Geliştirici Modu**'nu açın, ardından Decky Loader -> **Developer** kısmından **"Install plugin from file"** (`Projacktor.zip`) seçeneğini seçin.

## 🚀 Kullanım

1. Projacktor'ı açın ve **Ayarlar** sekmesine gidin.
2. **Jackett** veya **JacRed** ayrıştırıcı bağlantınızı girip kaydedin.
3. Katalogdan veya **Arama** üzerinden bir yapım seçip çevrimiçi izleyin ya da indirin.
