<p align="center">
  <a href="https://deckyloader.ru/">
    <img src="assets/plugin_store.png" alt="Decky Loader Россия" width="180">
  </a>
  <br>
  <b><a href="https://deckyloader.ru/">由 Decky Loader Россия 支持製作</a></b>
</p>

<p align="center">
  <a href="https://steamcommunity.com/id/rosakodu">
    <img src="https://img.shields.io/badge/Steam-贈送禮物-171a21?style=flat&logo=steam&logoColor=white" alt="發送 Steam 禮物" height="20">
  </a>
  <a href="https://boosty.to/rosakodu">
    <img src="https://img.shields.io/badge/Boosty-支持作者-F15F2C?style=flat&logo=boosty&logoColor=white" alt="Boosty" height="20">
  </a>
</p>

# Projacktor

[🇺🇸 English](README.md) | [🇷🇺 Русский](README.ru.md) | [🇺🇦 Українська](README.uk.md) | [🇨🇳 简体中文](README.zh-CN.md) | [🇹🇼 繁體中文](README.zh-TW.md) | [🇸🇦 العربية](README.ar.md) | [🇮🇷 فارسی](README.fa.md) | [🇹🇷 Türkçe](README.tr.md)

適用於 Steam Deck 的 Decky Loader 外掛程式，可瀏覽電影、影集、動畫和動漫，透過 Jackett/JacRed 搜尋種子資源，支援線上串流、下載與內建播放器觀看。

![Preview](assets/preview.png)

## 📋 功能特色

- **影視目錄**：包含電影、影集、卡通與動漫分類，並支援兒童模式。
- **種子搜尋**：整合 Jackett 與 JacRed 解析器，可依畫質與做種數搜尋資源。
- **線上串流與下載**：透過內建 TorrServer 即時串流播放，或使用 `aria2c` 下載電影與單集離線觀看。
- **內建播放器**：支援手把與鍵盤操作、音軌與字幕切換、畫面縮放、倍速播放、觀看紀錄與斷點續播。
- **硬體加速**：支援 VA-API（Steam Deck / AMD / Intel）與 NVENC（NVIDIA），必要時自動切換為 CPU 轉碼。

## 📥 安裝方式

### 1. 安裝 Decky Loader
此外掛需要 **Decky Loader**。可安裝 **[Decky Loader Россия](https://deckyloader.ru/)**：
```bash
curl -sL https://deckyloader.ru/install.sh | sh
```
*或安裝官方 Decky Loader：*
```bash
curl -L https://github.com/SteamDeckHomebrew/decky-installer/releases/latest/download/install_release.sh | sh
```

### 2. 安裝 Projacktor
1. 從 [Releases](https://github.com/rosakodu/projacktor/releases) 下載最新版 `Projacktor.zip`。
2. 將壓縮檔複製到 Steam Deck。
3. 在 Steam 設定中啟用 **開發人員模式**，再於 Decky Loader 設定 -> **開發人員** 選擇 **「從檔案安裝外掛程式」** (`Projacktor.zip`)。

## 🚀 使用方式

1. 開啟 Projacktor 並前往 **設定** 分頁。
2. 輸入 **Jackett** 或 **JacRed** 解析器網址並儲存。
3. 從目錄或 **搜尋** 選擇影片，即可線上觀看或下載至裝置。
