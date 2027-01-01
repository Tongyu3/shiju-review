<div align="center">

<img src="public/icon-512.png" alt="Shiju App Icon" width="108" height="108" style="border-radius: 24px;" />

# Shiju (拾句)

**Local-First AI Flashcard Extraction, Smart Cloze & Voice Recitation App for University Students**

[![简体中文](https://img.shields.io/badge/文档-简体中文-1D2228?style=flat-square)](README.md)
[![English](https://img.shields.io/badge/Docs-English-3B6F9C?style=flat-square)](README_EN.md)
[![Platform](https://img.shields.io/badge/Platform-Android%20%7C%20iOS%20%7C%20Web-447A6D?style=flat-square)](#mobile-build-android--ios)
[![Stack](https://img.shields.io/badge/React%2019%20%2B%20TypeScript%20%2B%20Capacitor%207-A8682B?style=flat-square)](#tech-stack)

</div>

---

> **Language**: [简体中文 (README.md)](README.md) | **English**

## Overview

**Shiju (拾句)** is a cross-platform mobile study & memorization app (Android, iOS, and mobile Web) built specifically for university students preparing for exams.

Upload lecture slides or study guides in **PDF, Word (`.docx`), PowerPoint (`.pptx`), or TXT/Markdown**, and Shiju automatically strips figure captions, page headers, pure titles, and mathematical formula noise—extracting clean, chapter-organized standalone memorization cards. Assemble and reorder cards like modular blocks, practice active recall with AI-powered progressive Cloze masking, track per-subject Ebbinghaus forgetting curves, and listen on repeat via **BreezeBlue TTS** with local zero-re-generation audio caching.

**100% Local-First**: Every document, flashcard deck, study history, API key, and cached audio file stays on your own device (`localStorage` + `IndexedDB`) with zero backend database dependency.

---

## Key Features

### 1. Multi-Format Pure-Text Chapter Extraction (Local + Optional LLM)
- Imports **`PDF`, `Word (.docx)`, `PPT (.pptx)`, `TXT / Markdown`**, and quick-pasted notes.
- **Noise-Free Pure-Text Filtering**: Automatically excludes images, figure/diagram captions (`Fig.`, `Figure`, `图1`, `示意图`, `见下图`), slide footers, standalone headings, and math/physics/chemical equations so every card is genuinely memorizable text.
- **Live "Analyzing" Queue**: Uploading a file immediately opens a dedicated live progress category showing page-by-page extraction progress and clear diagnostics.
- **Dual Mode + Auto Model Detection**: Works fully offline with rule-based chapter & sentence splitting, or connects to any OpenAI-compatible LLM (DeepSeek, OpenAI, SiliconFlow, Qwen, custom relays) with automatic `/models` detection upon entering your API key.
- **Long-Press Card Editing**: Long-press any card (0.45s) in either Extract or Studio view to edit text, change tags, split one card into two, or delete it instantly.

### 2. Strictly Isolated Subject Spaces & Custom Taxonomy
- Bookshelf and Extraction workspaces are strictly scoped per subject (e.g., Public Courses, Major Courses, English, plus unlimited custom subjects and subcategories).
- Includes full-directory & full-chapter drawers plus inline quick-delete buttons on uploaded files, custom subcategories, and chapters.

### 3. Modular Card Studio & Dual-Engine Smart Cloze (`Off / Low / Medium / High`)
- **Card Assembly & Precision Splitting**: Reorder cards, merge adjacent cards in one tap, **interactively choose exact split positions** (tap tokens or punctuation suggestions, fine-tune slider, auto-detect keyword boundary conflicts, automatically preserve & supplement Cloze keywords), 5-second Undo toast, Focus Flashcard mode, and global/deck search.
- **AI Keyword Highlighting + Native ICU Word Segmentation**:
  - With an LLM configured, batch-extracts exact exam-critical terms per card (persisted locally so each card is analyzed only once) and masks progressively across Low / Medium / High difficulty.
  - Offline fallback uses native `Intl.Segmenter('zh-CN', { granularity: 'word' })` + compound-noun merging + stopword filtering—never slicing words mid-character or hiding filler connectors.
- **Auto-Typeset Export**: Exports cleanly formatted study sheets grouped by chapter to **Word (`.doc`), Printable PDF, Markdown, or TXT**, with native Android Share & PrintManager integration, optional study notes, or blank-fill Cloze worksheets.

### 4. BreezeBlue TTS Player, Background Keep-Alive & Notification Controls
- Built-in support for **`https://api.breeze.blue/v1`** (`POST /v1/text-to-speech/{voice_id}` with `xi-api-key`), featuring **automatic model & voice discovery** (`/v1/models` & `/v1/voices`) and full **Voice Management** (add custom Voice IDs, switch voices, delete any voice, and live audio preview).
- **Generate Once + Next-Sentence Prefetch**: Synthesized audio clips are cached in device `IndexedDB` keyed by `(sentence + voice + tone)`, with silent background prefetching of the next sentence so loops replay with zero delay and zero repeat quota usage.
- **Android Background Keep-Alive & Notification Bar Controls**: Built-in `mediaPlayback` foreground service, `MediaSession`, lockscreen & notification bar controls (Prev / Play-Pause / Next / Close), AudioFocus handling, headphone unplug auto-pause, and WebView background timer keep-alive, plus Tab Keep-Alive so switching tabs never interrupts audio or resets study progress.

### 5. Story ASMR Study Mode (Organic Story Weaving + Per-Line Auto Vocal Tone + Offline Ambience)
- Toggle seamlessly to **Story ASMR** inside the Player tab with 4 natural blending styles (**Story Weave / Daily Chat / Bedtime Story / Playful Quiz**) so exam concepts flow inside real stories and metaphors instead of abrupt textbook copy-pastes, paired with customizable personas (`Subtle / Playful / Immersive`).
- Automatically generates per-segment **vocal moods** (Whisper, Teasing, Gentle, Shy Pause, Playful Laugh, Soft Serious, Sleepy Coax, Vivid Story), natural-language vocal delivery instructions, and dynamic pacing—all editable line-by-line and saved locally for zero-cost replay.
- Drives BreezeBlue / OpenAI-compatible TTS and native speech with each segment's auto-tone, next-line prefetching, IndexedDB caching, and a 100% offline procedural Web Audio ambient mixer (**Late-Night Rain / Library Page Turns / Cozy Fireplace**).

### 6. Dual-Track Ebbinghaus Forgetting Curve & JSON Backup
- **Passive + Active Tracking**: Cloze peeks and completed audio recitations automatically log practice sessions and update memory retention, paired with 3-level recall ratings (`Forgot / Fuzzy / Mastered`) and local-timezone streak tracking.
- Independently tracks retention curves, first-study timestamps, and review history per **Subject**, **Subcategory**, or **Individual Deck**, with tappable checkpoints and customizable intervals (default `1 / 2 / 4 / 7 / 15 / 30` days).
- Stores imported documents in IndexedDB and supports one-tap JSON backup export & restore.

### 7. Tactile Natural Material Aesthetics
- **GPU WebGL 60fps Water-Droplet Switch**: Driven by a 240Hz spring-damper and volume-conserving capillary oscillation solver with real optical refraction, caustics, and daylight-to-moonlit shading.
- **9 Synchronized Natural Material Themes**: Ice Crystal, Moss & Ferns, Warm Amber, Song Celadon, Xuan Ink, River Pebble, Zen Sand, Woven Linen, and Deep Slate—harmonizing the switch track, floating glass dock, and entire color system.
- Full Android 15 edge-to-edge safe-area support, automatic Day/Night status bar icon contrast, and native soft-keyboard viewport lifting.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| Frontend | React 19 + TypeScript 5 + Vite 6 + Tailwind CSS v4 |
| Native Runtime | Capacitor 7 (Android & iOS) + Native Java Audio / TTS / Insets / IME Bridge |
| Document Parsing | `pdfjs-dist` (PDF) · `mammoth` (DOCX) · `jszip` (PPTX) |
| Local Storage | `localStorage` (App State) + `IndexedDB` (Persistent Audio Cache) |
| UI & Motion | Custom WebGL Fragment Shader Lens + 240Hz Spring Physics + Custom Vector SVG Icons |
| CI/CD | GitHub Actions (Automated Android APK & Unsigned iOS IPA Builds) |

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start local dev server (accessible on LAN for phone preview)
npm run dev
```

---

## Mobile Build (Android & iOS)

Both `android/` and `ios/` Capacitor projects and the GitHub Actions workflow (`.github/workflows/build-mobile.yml`) are included:

```bash
# Build production web bundle and sync native platforms
npm run cap:sync

# Build Android Debug APK (requires JDK 17+ & Android SDK)
cd android
./gradlew assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk

# Open in Xcode for iOS build (requires macOS)
npx cap open ios
```

> Pushing to GitHub automatically triggers **Actions → Build Android APK & iOS App** to produce downloadable Android `.apk` and unsigned iOS `.ipa` artifacts.

---

## Privacy

- **100% Local Data**: Documents, flashcards, and study statistics never leave your device.
- **Direct-to-Provider Keys**: LLM and BreezeBlue API keys are stored only in local device storage and sent exclusively to the endpoints you configure.

---

## License

MIT License
