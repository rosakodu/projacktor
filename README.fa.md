<p align="center">
  <a href="https://deckyloader.ru/">
    <img src="assets/plugin_store.png" alt="Decky Loader Россия" width="180">
  </a>
  <br>
  <b><a href="https://deckyloader.ru/">ساخته‌شده با حمایت Decky Loader Россия</a></b>
</p>

<p align="center">
  <a href="https://steamcommunity.com/id/rosakodu">
    <img src="https://img.shields.io/badge/Steam-هدیه-171a21?style=flat&logo=steam&logoColor=white" alt="ارسال هدیه در Steam" height="20">
  </a>
  <a href="https://boosty.to/rosakodu">
    <img src="https://img.shields.io/badge/Boosty-حمایت-F15F2C?style=flat&logo=boosty&logoColor=white" alt="Boosty" height="20">
  </a>
</p>

# Projacktor

[🇺🇸 English](README.md) | [🇷🇺 Русский](README.ru.md) | [🇺🇦 Українська](README.uk.md) | [🇨🇳 简体中文](README.zh-CN.md) | [🇹🇼 繁體中文](README.zh-TW.md) | [🇸🇦 العربية](README.ar.md) | [🇮🇷 فارسی](README.fa.md) | [🇹🇷 Türkçe](README.tr.md)

افزونه Decky Loader برای Steam Deck جهت مرور فیلم‌ها، سریال‌ها، انیمیشن و انیمه، جستجوی تورنت از طریق Jackett/JacRed، پخش آنلاین، دانلود فایل‌ها و تماشا در پخش‌کننده داخلی.

![Preview](assets/preview.png)

## 📋 امکانات

- **کاتالوگ ویدیو**: دسته‌بندی فیلم، سریال، انیمیشن و انیمه همراه با پشتیبانی از حالت کودک.
- **جستجوی تورنت**: اتصال به پارسرهای Jackett و JacRed برای جستجو بر اساس کیفیت و سیدها.
- **پخش آنلاین و دانلود**: پخش مستقیم با TorrServer داخلی یا دانلود فیلم‌ها و قسمت‌ها با `aria2c` برای تماشای آفلاین.
- **پخش‌کننده داخلی**: کنترل با دسته و کیبورد، انتخاب صدا و زیرنویس، بزرگ‌نمایی، سرعت پخش، تاریخچه و ادامه پخش.
- **شتاب‌دهی سخت‌افزاری**: پشتیبانی از VA-API (Steam Deck / AMD / Intel) و NVENC (NVIDIA) همراه با بازگشت خودکار به CPU.

## 📥 نصب

### 1. نصب Decky Loader
این افزونه به **Decky Loader** نیاز دارد. می‌توانید **[Decky Loader Россия](https://deckyloader.ru/)** را نصب کنید:
```bash
curl -sL https://deckyloader.ru/install.sh | sh
```
*یا نسخه رسمی Decky Loader:*
```bash
curl -L https://github.com/SteamDeckHomebrew/decky-installer/releases/latest/download/install_release.sh | sh
```

### 2. نصب Projacktor
1. آخرین فایل `Projacktor.zip` را از بخش [Releases](https://github.com/rosakodu/projacktor/releases) دانلود کنید.
2. فایل را روی Steam Deck کپی کنید.
3. **Developer Mode** را در تنظیمات Steam فعال کرده و در تنظیمات Decky Loader -> **Developer** گزینه **"Install plugin from file"** (`Projacktor.zip`) را بزنید.

## 🚀 نحوه استفاده

1. برنامه Projacktor را باز کرده و به تب **تنظیمات** بروید.
2. لینک پارسر **Jackett** یا **JacRed** را وارد کرده و ذخیره کنید.
3. از کاتالوگ یا بخش **جستجو** عنوان مورد نظر را انتخاب کنید تا آنلاین تماشا یا دانلود شود.
