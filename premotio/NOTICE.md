# 素材来源与版权说明

本目录是对 [premotio.com](https://premotio.com) 首页的**学习性复刻**。为保持 1:1 的视觉与手感，`public/` 中的图片、字体、3D 模型与品牌图形**直接取自原站**，未做再创作。下表逐项列出仓库文件与原站路径（字节数已逐一核对一致），以便追溯来源。

原站完整 HTML、11 个 `/_nuxt/*.js` bundle 及抽取出的 CSS 属原站代码，**未纳入本仓库**（见 `.gitignore` 中的 `docs/forensics/`），仅保留在作者本地。

> 所有列出的素材，其著作权与商标权归 premotio 及其素材提供方所有。本项目与其无任何关联，不构成任何授权；仅供学习交流，请勿商用或再分发。若权利人提出异议，将立即移除相关素材。

## 1. 原站静态资源（`public/`，43 项）

抓取时生成的资源清单 `asset-manifest-full.json` 与本地文件按字节数一一对应。

| 仓库文件 | 原站路径 | 字节 | 类型 |
|---|---|---:|---|
| `apple-touch-icon.png` | `/apple-touch-icon.png` | 3,154 | image/png |
| `customization/black.webp` | `/customization/black.webp` | 46 | image/webp |
| `customization/cream.webp` | `/customization/cream.webp` | 58 | image/webp |
| `customization/drop.webp` | `/customization/drop.webp` | 12,572 | image/webp |
| `customization/drop-lit.webp` | `/customization/drop-lit.webp` | 20,118 | image/webp |
| `customization/editor-2.webp` | `/customization/editor-2.webp` | 109,432 | image/webp |
| `customization/editor-3.webp` | `/customization/editor-3.webp` | 65,306 | image/webp |
| `customization/editor-4.webp` | `/customization/editor-4.webp` | 61,128 | image/webp |
| `customization/editor-5.webp` | `/customization/editor-5.webp` | 65,822 | image/webp |
| `customization/editor-6.webp` | `/customization/editor-6.webp` | 70,568 | image/webp |
| `customization/panel-dark.webp` | `/customization/panel-dark.webp` | 48 | image/webp |
| `customization/panel-still.webp` | `/customization/panel-still.webp` | 91,244 | image/webp |
| `customization/purple.webp` | `/customization/purple.webp` | 4,110 | image/webp |
| `customization/red.webp` | `/customization/red.webp` | 72 | image/webp |
| `customization/shot.webp` | `/customization/shot.webp` | 98,356 | image/webp |
| `devices/iphone.glb` | `/devices/iphone.glb` | 440,984 | model/gltf-binary |
| `devices/screen-editor.webp` | `/devices/screen-editor.webp` | 68,298 | image/webp |
| `devices/screen-library.webp` | `/devices/screen-library.webp` | 69,950 | image/webp |
| `devices/screen-loop-a.webp` | `/devices/screen-loop-a.webp` | 54,488 | image/webp |
| `devices/screen-loop-b.webp` | `/devices/screen-loop-b.webp` | 24,994 | image/webp |
| `favicon.ico` | `/favicon.ico` | 2,390 | image/vnd.microsoft.icon |
| `favicon.svg` | `/favicon.svg` | 5,398 | image/svg+xml |
| `fonts/InterTight-Variable.woff2` | `/fonts/InterTight-Variable.woff2` | 76,844 | font/woff2 |
| `handoff/1440x900-dark.webp` | `/handoff/1440x900-dark.webp` | 188,172 | image/webp |
| `handoff/1440x900-light.webp` | `/handoff/1440x900-light.webp` | 191,638 | image/webp |
| `icon-512.png` | `/icon-512.png` | 11,733 | image/png |
| `library/wall.webp` | `/library/wall.webp` | 124,680 | image/webp |
| `og-image.png` | `/og-image.png` | 304,598 | image/png |
| `pictures/1.webp` | `/pictures/1.webp` | 55,648 | image/webp |
| `pictures/2.webp` | `/pictures/2.webp` | 15,960 | image/webp |
| `pictures/3.webp` | `/pictures/3.webp` | 96,014 | image/webp |
| `pictures/4.webp` | `/pictures/4.webp` | 22,672 | image/webp |
| `pictures/5.webp` | `/pictures/5.webp` | 31,270 | image/webp |
| `pictures/6.webp` | `/pictures/6.webp` | 22,240 | image/webp |
| `pictures/7.webp` | `/pictures/7.webp` | 18,874 | image/webp |
| `pictures/8.webp` | `/pictures/8.webp` | 50,226 | image/webp |
| `pictures/9.webp` | `/pictures/9.webp` | 11,858 | image/webp |
| `site.webmanifest` | `/site.webmanifest` | 434 | application/manifest+json |
| `svg/mark.svg` | `/_nuxt/mark.C6BgRHx3.svg` | 15,110 | image/svg+xml |
| `svg/mark-on-dark.svg` | `/_nuxt/mark-on-dark.CNBO27cc.svg` | 15,108 | image/svg+xml |
| `svg/wordmark.svg` | `/_nuxt/wordmark.BhESjaqX.svg` | 7,725 | image/svg+xml |
| `svg/wordmark-on-dark.svg` | `/_nuxt/wordmark-on-dark.Bh-0pk6H.svg` | 7,695 | image/svg+xml |
| `twitter-image.png` | `/twitter-image.png` | 283,761 | image/png |

## 2. 原站页面内联 / 提取素材（11 项）

以下文件不在上面的 43 项清单内，来自原站 HTML 的内联 SVG、内联 base64 字体，或原站其他视口的界面截图。

| 仓库文件 | 来源 | 字节 | 说明 |
|---|---|---:|---|
| `fonts/LoaderDigits.woff2` | 原站内联 base64 字体子集 | 1,640 | 预加载里程表数字专用字重 |
| `svg/loader-mark.svg` | 原站内联 SVG（raw-svg-1） | 3,658 | 加载器中央品牌标 |
| `svg/chatgpt-24.svg` | 原站内联 SVG（inline-svg-2） | 3,787 | 第三方品牌图标 |
| `svg/claude-14.svg` | 原站内联 SVG（inline-svg-8） | 2,748 | 第三方品牌图标 |
| `svg/claude-16.svg` | 原站内联 SVG（inline-svg-4） | 2,696 | 第三方品牌图标 |
| `svg/claude-24.svg` | 原站内联 SVG（inline-svg-1） | 2,603 | 第三方品牌图标 |
| `svg/cursor-24.svg` | 原站内联 SVG（inline-svg-3） | 932 | 第三方品牌图标 |
| `svg/cursor-pointer.svg` | 原站内联 SVG（inline-svg-7） | 305 | 第三方品牌图标 |
| `svg/send-arrow.svg` | 原站内联 SVG（inline-svg-6） | 371 | 对话框发送按钮 |
| `handoff/1280x800-light.webp` | 原站编辑器界面截图（1280×800 视口） | 147,882 | Handoff 收尾动画 |
| `handoff/1920x1200-light.webp` | 原站编辑器界面截图（1920×1200 视口） | 267,316 | Handoff 收尾动画 |

其中 ChatGPT、Claude、Cursor 图标为各自公司的商标，仅用于还原 MCP 区块的展示效果。

## 3. 代码部分

- `src/` 下的 React 组件、故事控制器、GSAP/Lenis 运动层、WebGL 管线（卡片系统、设备、后期）、着色器与 Web Worker 为**重写实现**；其中若干常量与算法（如平滑滚动、时间轴分段）参考了原站 bundle 的行为，出处见源文件注释。
- `src/styles/*.css` 的设计令牌与样式规则**取自原站样式表**，`docs/tech-blueprint.md` 记录了逐项对照关系。
- 页面文案以原站为蓝本。

## 4. 使用限制

- 仅限个人学习、研究与交流；不得商用、不得作为自己的作品再发布。
- 不提供任何形式的授权或担保；引用前请自行确认合规性。
- 如你是权利人并希望移除相关内容，请提 issue，会尽快处理。
