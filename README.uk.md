<p align="center">
  <a href="https://deckyloader.ru/">
    <img src="assets/plugin_store.png" alt="Decky Loader Россия" width="180">
  </a>
  <br>
  <b><a href="https://deckyloader.ru/">Плагін створено за підтримки Decky Loader Россия</a></b>
</p>

<p align="center">
  <a href="https://steamcommunity.com/id/rosakodu">
    <img src="https://img.shields.io/badge/Steam-Подарунок-171a21?style=flat&logo=steam&logoColor=white" alt="Надіслати подарунок у Steam" height="20">
  </a>
  <a href="https://boosty.to/rosakodu">
    <img src="https://img.shields.io/badge/Boosty-Підтримати-F15F2C?style=flat&logo=boosty&logoColor=white" alt="Boosty" height="20">
  </a>
</p>

# Projacktor

[🇺🇸 English](README.md) | [🇷🇺 Русский](README.ru.md) | [🇺🇦 Українська](README.uk.md) | [🇨🇳 简体中文](README.zh-CN.md) | [🇹🇼 繁體中文](README.zh-TW.md) | [🇸🇦 العربية](README.ar.md) | [🇮🇷 فارسی](README.fa.md) | [🇹🇷 Türkçe](README.tr.md)

Плагін Decky Loader для Steam Deck для перегляду фільмів, серіалів, мультфільмів та аніме, пошуку роздач через Jackett/JacRed, онлайн-стрімінгу, завантаження файлів і відтворення у вбудованому плеєрі.

![Preview](assets/preview.png)

## 📋 Можливості

- **Каталог відео**: добірки фільмів, серіалів, мультфільмів та аніме з підтримкою дитячого режиму.
- **Пошук роздач**: інтеграція з парсерами Jackett і JacRed для пошуку за якістю та сідами.
- **Онлайн-перегляд і завантаження**: стрімінг через вбудований TorrServer або завантаження окремих серій і фільмів через `aria2c`.
- **Вбудований плеєр**: керування з геймпада та клавіатури, вибір аудіодоріжок і субтитрів, масштабування, швидкість відтворення, історія та продовження перегляду.
- **Апаратне прискорення**: підтримка VA-API (Steam Deck / AMD / Intel) та NVENC (NVIDIA) з автоматичним переходом на CPU.

## 📥 Встановлення

### 1. Встановлення Decky Loader
Для роботи плагіна потрібен **Decky Loader**. Ви можете встановити **[Decky Loader Россия](https://deckyloader.ru/)**:
```bash
curl -sL https://deckyloader.ru/install.sh | sh
```
*Або офіційний Decky Loader:*
```bash
curl -L https://github.com/SteamDeckHomebrew/decky-installer/releases/latest/download/install_release.sh | sh
```

### 2. Встановлення Projacktor
1. Завантажте актуальний архів `Projacktor.zip` зі сторінки [Releases](https://github.com/rosakodu/projacktor/releases).
2. Скопіюйте архів на Steam Deck.
3. Увімкніть **Режим розробника** в налаштуваннях Steam, потім у налаштуваннях Decky Loader -> **Розробник** оберіть **«Встановити плагін із файлу»** (`Projacktor.zip`).

## 🚀 Як користуватися

1. Відкрийте Projacktor і перейдіть на вкладку **Налаштування**.
2. Додайте посилання на парсер **Jackett** або **JacRed** та збережіть налаштування.
3. Оберіть фільм чи серіал у каталозі або через **Пошук**, щоб дивитися онлайн або завантажити на пристрій.
