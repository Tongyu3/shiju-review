<div align="center">

<img src="public/icon-512.png" alt="拾句 Shiju App Icon" width="108" height="108" style="border-radius: 24px;" />

# 拾句 · Shiju

**面向大学生的本地优先 AI 智能拆句复习与语音磨耳朵跨平台应用**

**Local-First AI Flashcard Extraction, Smart Cloze & Voice Recitation App for Students**

[![中文文档](https://img.shields.io/badge/文档-简体中文-1D2228?style=flat-square)](README.md)
[![English Docs](https://img.shields.io/badge/Docs-English-3B6F9C?style=flat-square)](README_EN.md)
[![Platform](https://img.shields.io/badge/Platform-Android%20%7C%20iOS%20%7C%20Web-447A6D?style=flat-square)](#跨平台打包-android--ios)
[![Stack](https://img.shields.io/badge/React%2019%20%2B%20TypeScript%20%2B%20Capacitor%207-A8682B?style=flat-square)](#技术栈)

</div>

---

> **Language**: **简体中文** | [English Version (README_EN.md)](README_EN.md)

## 项目简介

**「拾句（Shiju）」** 是一款专为大学生考试背诵、专业课突击与碎片化磨耳朵打造的跨平台复习应用（支持 Android、iOS 与移动端 Web）。

学生只需上传手头的 **PDF、Word（`.docx`）、PPT（`.pptx`）、TXT/Markdown** 课件或粘贴笔记，应用即可自动过滤图片说明、页眉页脚、章节标题与公式噪声，按章节拆解出独立可背诵的知识点小卡片；随后可像拼积木一样自由编辑、合并、拆分、智能挖空、追踪艾宾浩斯遗忘曲线，并接入 **BreezeBlue TTS** 或手机原生语音循环朗读背诵。

**100% 本地优先架构**：所有文档、卡组、学习记录、API 密钥与生成的音频缓存均保存在设备本地（`localStorage` + `IndexedDB`），不依赖云端数据库，断网也能安心复习。

---

## 核心功能亮点

### 1. 多格式纯文本自动分章拆句（本地规则 + 大模型双引擎）
- 支持导入 **`PDF`、`Word (.docx)`、`PPT (.pptx)`、`TXT / Markdown`** 以及快捷粘贴课堂笔记。
- **纯净背诵过滤**：严格跳过图片、图表/示意图说明（`图1`、`示意图`、`见下图`、`Fig.`）、页码页眉、纯标题以及数学/物理/化学公式噪声，只保留真正需要背诵的纯文字考点句。
- **「正在分析」实时队列**：上传文档后立即出现带脉冲指示灯的「正在分析」分类，逐页实时反馈解析进度。
- **双模式拆句 + 自动模型检测**：内置本地规则拆句，也可自由接入任意 OpenAI 兼容大模型（DeepSeek / OpenAI / 硅基流动 / 通义千问 / 自定义中转），填入 API Key 后自动检测可用模型。
- **长按卡片即时编辑**：拆句页与拼卡页均支持**长按卡片（0.45s）**直接修改文本、改标签、一键拆成两卡或删除。

### 2. 学科空间隔离与灵活分类管理
- 书架与拆句按学科空间严格隔离（默认 `公共课`、`专业课`、`英语`，支持无限新建学科与自定义子分类）。
- 支持「全部」目录总览、「全章」章节目录直达，并在资料标签、子分类标签和章节列表中提供快捷删除与统一管理中心。

### 3. 模块化拼卡工作台 & 双引擎智能挖空（全显 / 低 / 中 / 高）
- **卡片拼装**：支持上下调序、相邻卡片一键合并、长句拆分、助记批注、按章/掌握度筛选。
- **AI 划词 + 中文真实分词挖空**：
  - 接入大模型时可一键（或自动）提取每句的核心考试术语（结果永久缓存本地，不重复扣费）。
  - 离线状态自动启用浏览器原生 ICU `Intl.Segmenter('zh-CN')` 汉语分词 + 学术词组合并 + 虚词排除，彻底告别机械截词。
- **自动排版导出**：支持按章节自动编号排版导出为 **Word (`.doc`)、PDF 打印版、Markdown、TXT**，可选附带批注或生成「挖空默写卷」。

### 4. BreezeBlue TTS 磨耳朵 + 本地音声缓存库（零重复额度消耗）
- 原生适配 **`https://api.breeze.blue/v1`**（`POST /v1/text-to-speech/{voice_id}` + `xi-api-key`），填入 Key 后**自动检测可用模型与真实音色列表**，并支持完整的**音色管理**（自定义添加、切换、删除音色、实时试听）。
- **单句仅生成一次，永久本地缓存**：已生成的音频自动持久化存入设备 `IndexedDB`，重复连读、单句循环与隔天复习直接本地播放，零额度消耗。
- **Android 原生双音频引擎**：APK 内置 Android 原生 `MediaPlayer`（无视 WebView 自动播放拦截）与原生 `TextToSpeech` 离线兜底，支持整组连读、单句循环、句间留白默背倒计时与多倍速调节。

### 5. 剧情 ASMR 伴读版块（自定义人设 + 三幕式记忆剧本 + 离线白噪音）
- 在「朗读」页顶部可一键切换至 **「剧情 ASMR」**，内置多种陪伴人设并支持自由创建/编辑自定义人设（称呼、性格、说话风格、轻撩浓度 `克制 / 轻撩 / 沉浸`）。
- 勾选 1~6 条知识点卡片，调用大模型生成 **「第一幕·入戏 → 第二幕·断续渗透考问 → 第三幕·终局完整串联」** 三幕式贴耳台本（支持逐幕编辑与永久本地保存）。
- 结合 BreezeBlue / 外接语音与本地缓存逐幕合成播放，并内置纯 Web Audio 合成的 **深夜细雨 / 图书馆翻书 / 暖意壁炉** 离线环境白噪音混音。

### 6. 独立可编辑的艾宾浩斯遗忘曲线
- 按**学科 / 子分类 / 单个卡组任务**独立追踪记忆状态、首次学习时间与复习记录。
- 交互式坐标曲线支持点击节点查看建议复习日期，并可自由增删自定义复习周期（默认 `1 / 2 / 4 / 7 / 15 / 30` 天）。

### 6. 极简自然材质拟物美学
- **GPU WebGL 60fps 光学水滴开关**：基于 240Hz 弹簧阻尼与体积守恒毛细振荡方程驱动，支持真实折射焦散与日夜光影渐变，一键切换浅色护眼与暗夜模式。
- **9 种自然材质全站联动主题**：冰晶、苔藓蕨花、暖金琥珀、宋韵青瓷、宣纸水墨、溪流鹅卵石、枯山水沙、手作亚麻、深岩板岩——切换材质时开关轨道、悬浮毛玻璃导航与全站色板同步响应。
- 深度适配 Android 15 沉浸式全面屏安全区与软键盘视口抬升。

---

## 技术栈

| 模块 | 技术选型 |
| :--- | :--- |
| 前端框架 | React 19 + TypeScript 5 + Vite 6 + Tailwind CSS v4 |
| 跨平台原生容器 | Capacitor 7（Android / iOS）+ 原生 Java 音频/TTS/状态栏/IME 桥接 |
| 本地文档解析 | `pdfjs-dist`（PDF）· `mammoth`（Word）· `jszip`（PPTX） |
| 数据持久化 | `localStorage`（结构化状态）+ `IndexedDB`（本地语音缓存库） |
| 交互与视觉 | 自定义 WebGL Fragment Shader 光学透镜 + 240Hz 物理弹簧动效 + 纯矢量 SVG 图标 |
| CI/CD 自动构建 | GitHub Actions（自动打包 Android APK 与未签名 iOS IPA） |

---

## 快速开始（本地开发）

```bash
# 1. 安装依赖
npm install

# 2. 启动本地开发服务器（支持局域网手机浏览器预览）
npm run dev
```

---

## 跨平台打包（Android / iOS）

项目已内置完整的 Capacitor 原生工程（`android/` 与 `ios/`）及 GitHub Actions 自动化构建流（`.github/workflows/build-mobile.yml`）：

```bash
# 构建前端生产包并同步至原生工程
npm run cap:sync

# 打包 Android Debug APK（需安装 JDK 17+ 与 Android SDK）
cd android
./gradlew assembleDebug
# 输出路径：android/app/build/outputs/apk/debug/app-debug.apk

# 打开 Xcode 打包 iOS（需 macOS 环境）
npx cap open ios
```

> 推送到 GitHub 后，也可以在仓库的 **Actions → Build Android APK & iOS App** 中一键云端生成 Android `.apk` 和未签名 iOS `.ipa` 安装包。

---

## 隐私与安全说明

- **完全离线本地存储**：所有文档内容、卡片与学习数据仅保存在用户设备本地。
- **密钥零上传**：用户填写的大模型 API Key 与 BreezeBlue API Key 仅存储在本机，仅在发起解析或语音合成时直连对应服务商接口。

---

## License

MIT License
