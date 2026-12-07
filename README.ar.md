<p align="center">
  <a href="https://deckyloader.ru/">
    <img src="assets/plugin_store.png" alt="Decky Loader Россия" width="180">
  </a>
  <br>
  <b><a href="https://deckyloader.ru/">تم التطوير بدعم من Decky Loader Россия</a></b>
</p>

<p align="center">
  <a href="https://steamcommunity.com/id/rosakodu">
    <img src="https://img.shields.io/badge/Steam-هدية-171a21?style=flat&logo=steam&logoColor=white" alt="إرسال هدية على Steam" height="20">
  </a>
  <a href="https://boosty.to/rosakodu">
    <img src="https://img.shields.io/badge/Boosty-دعم-F15F2C?style=flat&logo=boosty&logoColor=white" alt="Boosty" height="20">
  </a>
</p>

# Projacktor

[🇺🇸 English](README.md) | [🇷🇺 Русский](README.ru.md) | [🇺🇦 Українська](README.uk.md) | [🇨🇳 简体中文](README.zh-CN.md) | [🇹🇼 繁體中文](README.zh-TW.md) | [🇸🇦 العربية](README.ar.md) | [🇮🇷 فارسی](README.fa.md) | [🇹🇷 Türkçe](README.tr.md)

إضافة Decky Loader لجهاز Steam Deck لتصفح الأفلام والمسلسلات والرسوم المتحركة والأنمي، والبحث عن ملفات التورنت عبر Jackett/JacRed، والبث المباشر، والتنزيل، والمشاهدة عبر مشغل مدمج.

![Preview](assets/preview.png)

## 📋 المميزات

- **كتالوج الفيديو**: أقسام للأفلام والمسلسلات والرسوم المتحركة والأنمي مع دعم وضع الأطفال.
- **البحث عن التورنت**: تكامل مع محللات Jackett و JacRed للبحث حسب الجودة وعدد البذور.
- **البث المباشر والتنزيل**: مشاهدة مباشرة عبر TorrServer المدمج أو تنزيل الأفلام والحلقات عبر `aria2c` للمشاهدة دون إنترنت.
- **مشغل مدمج**: يدعم التحكم بذراع اللعب ولوحة المفاتيح، واختيار المسارات الصوتية والترجمة، والتكبير، وسرعة التشغيل، وسجل المشاهدة.
- **تسريع العتاد**: دعم VA-API (Steam Deck / AMD / Intel) و NVENC (NVIDIA) مع التحويل التلقائي إلى المعالج عند الحاجة.

## 📥 التثبيت

### 1. تثبيت Decky Loader
تتطلب الإضافة **Decky Loader**. يمكنك تثبيت **[Decky Loader Россия](https://deckyloader.ru/)**:
```bash
curl -sL https://deckyloader.ru/install.sh | sh
```
*أو Decky Loader الرسمي:*
```bash
curl -L https://github.com/SteamDeckHomebrew/decky-installer/releases/latest/download/install_release.sh | sh
```

### 2. تثبيت Projacktor
1. قم بتنزيل أحدث إصدار `Projacktor.zip` من صفحة [Releases](https://github.com/rosakodu/projacktor/releases).
2. انسخ الملف إلى جهاز Steam Deck.
3. فعّل **وضع المطور** في إعدادات Steam، ثم من إعدادات Decky Loader -> **Developer** اختر **"Install plugin from file"** (`Projacktor.zip`).

## 🚀 طريقة الاستخدام

1. افتح Projacktor وانتقل إلى تبويب **الإعدادات**.
2. أضف رابط محلل **Jackett** أو **JacRed** واحفظ الإعدادات.
3. اختر فيلماً أو مسلسلاً من الكتالوج أو عبر **البحث** للمشاهدة مباشرة أو التنزيل.
