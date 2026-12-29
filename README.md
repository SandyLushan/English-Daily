# English Daily — TED 驱动 × 生活场景递进英语学习系统（CET-6 进阶版）

面向 **CET-6 水平**、专为 **地铁通勤手机端（25–30 分钟/天）** 设计的系统性日常英语输入与口语迁移系统。

## 设计理念

六级水平通常已具备基础语法与书面词汇，但在真实生活交流中容易遇到三个断层：
1. **词块断层**：认识书面词（如 *exhausted / cancel / postpone*），但脱口而出时想不起美式生活高频短语动词与搭配（如 *burnt out / take a rain check / push it back*）。
2. **语域断层**：会读文章，但开口像翻译腔，难以在礼貌（polite）与随性（casual）之间自然切换。
3. **听觉断层**：看得懂字幕，但一遇到连读、弱读和常速口语就卡壳。

本系统每天以 **1 篇真实 TED 演讲** 为语料锚点，把演讲中的地道美式表达直接迁移到**真实日常生活场景**中，并自动构建 **PWA 离线移动端网页**，方便在地铁断网环境下单手听读与互动练习。

## 每日 25–30 分钟学习节奏（地铁手机端）

| 时长 | 模块 | 核心动作 |
| --- | --- | --- |
| 5 min | **1. 双轨听力盲听** | 戴耳机先听常速版（`1.0x`），再切 `0.85x` 做挖空精听；有网时可直达当日 TED 原片 |
| 8 min | **2. TED 核心精读** | 精读当日演讲精选片段，完成 2–3 道逻辑与地道表达理解题 |
| 8 min | **3. 核心词块与复现** | 卡片式掌握 8–10 个高频生活词块（对比六级书面 vs 美式日常），顺带复现 3 天/7 天前旧词 |
| 6 min | **4. 生活场景口语实战** | 听读当日美式生活对话，掌握语域切换与中式英语纠偏，小声默读/跟读 Shadowing |

## 目录结构

```text
English-Daily/
├── index.html              # 移动端首页（课程列表、进度条、复习词库、一键离线缓存）
├── lesson.html             # 单日学习页（四模块 Tab、悬浮音频条、倍速/回退、挖空交互）
├── app.css                 # 手机端护眼自适应样式（支持深色/浅色切换）
├── app.js                  # 交互逻辑 + Cache API 离线缓存控制
├── manifest.json           # PWA 应用配置（支持“添加到主屏幕”）
├── sw.js                   # Service Worker 离线引擎
├── curriculum.md           # 五阶段 30 天 TED × 生活场景递进课表
├── progress.json           # 每日进度与艾宾浩斯 3/7 天词汇复现账本
├── scripts/
│   ├── generate_audio.py   # 调用 macOS say + afconvert 生成美式 .m4a 精听音频
│   └── build_site.py       # 聚合 lessons/ 生成 lessons/index.json 并刷新 sw.js 缓存版本
└── lessons/
    ├── index.json          # 首页索引（由 build_site.py 自动生成）
    └── day-001/
        ├── lesson.md       # 完整 Markdown 学习笔记
        ├── lesson.json     # 前端渲染数据
        └── audio/          # 本地生成的美式 .m4a 音频（常速/慢速/对话/词汇）
```

## 手机端地铁离线使用指南

- **手机专属网址**：https://sandylushan.github.io/English-Daily/
- **GitHub 仓库**：https://github.com/SandyLushan/English-Daily

1. 在手机浏览器（iPhone 用 Safari / 安卓用 Chrome）打开 `https://sandylushan.github.io/English-Daily/`。
2. 点击浏览器分享按钮 → **添加到主屏幕**，桌面会出现独立的 `English Daily` 图标。
3. 每天早上出门前（有 Wi-Fi 或 5G 时）点开当天课程，点击顶部 **「离线缓存本课（含音频）」**，进地铁没信号也能流畅听音频、做听写、翻词卡。
