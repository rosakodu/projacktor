<p align="center">
  <a href="https://deckyloader.ru/">
    <img src="assets/plugin_store.png" alt="Decky Loader Россия" width="180">
  </a>
  <br>
  <b><a href="https://deckyloader.ru/">Плагин сделан при поддержке Decky Loader Россия</a></b>
</p>

<p align="center">
  <a href="https://steamcommunity.com/id/rosakodu">
    <img src="https://img.shields.io/badge/Steam-Подарок-171a21?style=flat&logo=steam&logoColor=white" alt="Отправить подарок в Steam" height="20">
  </a>
  <a href="https://boosty.to/rosakodu">
    <img src="https://img.shields.io/badge/Boosty-Поддержать-F15F2C?style=flat&logo=boosty&logoColor=white" alt="Boosty" height="20">
  </a>
</p>

# Projacktor

[🇺🇸 English](README.md) | [🇷🇺 Русский](README.ru.md) | [🇺🇦 Українська](README.uk.md) | [🇨🇳 简体中文](README.zh-CN.md) | [🇹🇼 繁體中文](README.zh-TW.md) | [🇸🇦 العربية](README.ar.md) | [🇮🇷 فارسی](README.fa.md) | [🇹🇷 Türkçe](README.tr.md)

Плагин Decky Loader для Steam Deck для просмотра фильмов, сериалов, мультфильмов и аниме, поиска раздач через Jackett/JacRed, онлайн-стриминга, скачивания файлов и воспроизведения во встроенном плеере.

![Preview](assets/preview.png)

## 📋 Возможности

- **Каталог видео**: разделы с фильмами, сериалами, мультфильмами и аниме, включая детский режим.
- **Поиск раздач**: интеграция с парсерами Jackett и JacRed для поиска по качеству и сидам.
- **Онлайн-просмотр и загрузки**: стриминг через встроенный TorrServer или скачивание фильмов и отдельных серий через `aria2c` для офлайн-просмотра.
- **Встроенный плеер**: управление с геймпада и клавиатуры, выбор аудиодорожек и субтитров, масштабирование, скорость воспроизведения, история и продолжение с места остановки.
- **Аппаратное ускорение**: поддержка VA-API (Steam Deck / AMD / Intel) и NVENC (NVIDIA) с автоматическим переключением на CPU.

## 📥 Установка

### 1. Установка Decky Loader
Для работы плагина нужен **Decky Loader**. Вы можете установить **[Decky Loader Россия](https://deckyloader.ru/)**:
```bash
curl -sL https://deckyloader.ru/install.sh | sh
```
*Или официальный Decky Loader:*
```bash
curl -L https://github.com/SteamDeckHomebrew/decky-installer/releases/latest/download/install_release.sh | sh
```

### 2. Установка Projacktor
1. Скачайте актуальный архив `Projacktor.zip` из раздела [Releases](https://github.com/rosakodu/projacktor/releases).
2. Скопируйте архив на Steam Deck.
3. Включите **Режим разработчика** в настройках Steam, затем в настройках Decky Loader -> **Разработчик** выберите **«Установить плагин из файла»** (`Projacktor.zip`).

## 🚀 Как пользоваться

1. Откройте Projacktor и перейдите во вкладку **Настройки**.
2. Укажите ссылку на парсер **Jackett** или **JacRed** и сохраните настройки.
3. Выберите фильм или сериал в каталоге или через **Поиск**, чтобы смотреть онлайн или скачать на устройство.
