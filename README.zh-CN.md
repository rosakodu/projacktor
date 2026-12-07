<p align="center">
  <a href="https://deckyloader.ru/">
    <img src="assets/plugin_store.png" alt="Decky Loader Россия" width="180">
  </a>
  <br>
  <b><a href="https://deckyloader.ru/">由 Decky Loader Россия 支持制作</a></b>
</p>

<p align="center">
  <a href="https://steamcommunity.com/id/rosakodu">
    <img src="https://img.shields.io/badge/Steam-赠送礼物-171a21?style=flat&logo=steam&logoColor=white" alt="发送 Steam 礼物" height="20">
  </a>
  <a href="https://boosty.to/rosakodu">
    <img src="https://img.shields.io/badge/Boosty-支持作者-F15F2C?style=flat&logo=boosty&logoColor=white" alt="Boosty" height="20">
  </a>
</p>

# Projacktor

[🇺🇸 English](README.md) | [🇷🇺 Русский](README.ru.md) | [🇺🇦 Українська](README.uk.md) | [🇨🇳 简体中文](README.zh-CN.md) | [🇹🇼 繁體中文](README.zh-TW.md) | [🇸🇦 العربية](README.ar.md) | [🇮🇷 فارسی](README.fa.md) | [🇹🇷 Türkçe](README.tr.md)

适用于 Steam Deck 的 Decky Loader 插件，可用于浏览电影、剧集、动画和动漫，通过 Jackett/JacRed 搜索资源，支持在线串流、离线下载及内置播放器播放。

![Preview](assets/preview.png)

## 📋 功能特点

- **影视目录**：涵盖电影、剧集、动画片和动漫分类，并支持儿童模式。
- **种子搜索**：集成 Jackett 与 JacRed 解析器，按画质和做种数筛选资源。
- **在线播放与下载**：通过内置 TorrServer 在线串流，或使用 `aria2c` 下载电影及单集视频以供离线观看。
- **内置播放器**：支持手柄与键盘操作、音轨与字幕切换、画面缩放、倍速播放、观看记录和断点续播。
- **硬件加速**：支持 VA-API（Steam Deck / AMD / Intel）和 NVENC（NVIDIA），并在需要时自动回退至 CPU。

## 📥 安装方法

### 1. 安装 Decky Loader
插件需要 **Decky Loader**。可安装 **[Decky Loader Россия](https://deckyloader.ru/)**：
```bash
curl -sL https://deckyloader.ru/install.sh | sh
```
*或安装官方 Decky Loader：*
```bash
curl -L https://github.com/SteamDeckHomebrew/decky-installer/releases/latest/download/install_release.sh | sh
```

### 2. 安装 Projacktor
1. 从 [Releases](https://github.com/rosakodu/projacktor/releases) 下载最新版 `Projacktor.zip`。
2. 将压缩包复制到 Steam Deck。
3. 在 Steam 设置中开启 **开发者模式**，随后在 Decky Loader 设置 -> **开发者** 中选择 **“从文件安装插件”** (`Projacktor.zip`)。

## 🚀 使用方法

1. 打开 Projacktor 并进入 **设置** 标签页。
2. 填入 **Jackett** 或 **JacRed** 解析器地址并保存。
3. 在目录或 **搜索** 中选择影片即可在线观看或下载。
