# premotio.com 复刻（学习用途）

对 [premotio.com](https://premotio.com) 首页的**取证式 1:1 复刻**：先抓取并拆解原站的 SSR HTML、11 个 `/_nuxt` bundle、35 段内联样式与全部静态资源，再用 **React 19 + TypeScript + Vite** 重写组件、动效引擎和 WebGL 场景，还原它「设计稿直接变成循环动画」的整站叙事。

> **本期与 dottxt / subscrr / animejs 的「自绘临摹」性质不同**：这是取证式复刻——样式表与文案以原站为蓝本，图片/字体/3D 模型等素材直接取自原站，逐项来源见 [NOTICE.md](NOTICE.md)。原站完整 HTML 与 JS bundle 属版权内容，**未入库**（`.gitignore` 排除 `docs/forensics/`），只留在作者本地。
>
> 仅供学习交流；premotio 的名称、品牌与素材版权归 premotio 所有，本项目与其无任何关联。

## 运行

```bash
cd premotio
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc -b && vite build → dist/
npm run preview    # 本地预览构建产物
```

Node 20+（实测 Node 24 / npm 11）。纯客户端 SPA，无后端、无环境变量、运行时零外网请求，素材全部本地化。

## 技术栈

| 层 | 方案 |
|---|---|
| 框架 / 构建 | React 19 + TypeScript 5.8 + Vite 7，`tsc -b` 严格类型检查 |
| 3D / WebGL | Three.js r178（WebGL2、`InstancedBufferGeometry`、`DataArrayTexture`、PMREM + RoomEnvironment、GLTFLoader）+ meshoptimizer |
| 动效 / 滚动 | GSAP 3.13（统一 `gsap.ticker` 驱动）+ Lenis 平滑滚动 + 自写 240Hz spring 状态机 |
| 2D | Canvas2D 滚动标尺 / 加载器 / logo 跑马灯 + 原生 CSS 设计令牌 |
| 预计算 | Web Worker 分块生成跨屏卡片路径与预设布局，`postMessage` 转移 TypedArray，主线程不卡顿 |

## 页面结构

一块 fixed 全屏 WebGL2 画布 + 约 `46,000px` 的滚动轨道承载前 9 个区块；后 4 个区块回到普通文档流。

| # | 区块 | 看点 |
|---|---|---|
| 1 | Hero | 十余张海报在 3D 空间漂浮，滚动时收拢成圆柱环，再摊开成等距海报墙 |
| 2 | Library | 左半屏海报墙持续斜向流动，右半屏文字错峰入场 |
| 3 | Categories | 7 类预设各一套 3D 舞台：Carousels / Rings / Grids / Rolls / Fields / Reveals / Trails |
| 4 | Shortcut | 键盘快捷键分镜 |
| 5 | Customization | 编辑器面板与预设参数联动 |
| 6 | Distortion | 全屏扭曲海报墙 + 强度仪表 |
| 7 | Agents (MCP) | 终端式对话逐字输出 |
| 8 | Devices | 3D iPhone（GLB）+ 屏幕内容切换 |
| 9 | Export | 画幅 / 分辨率 / 帧率胶囊控件 |
| 10 | Pricing | 月/年切换：滑块、徽章反色、数字鼓轮滚动 |
| 11 | Start | 收尾 CTA 与括号跑马灯 |
| 12 | Footer | 反色页脚 + 滚动提示 |
| — | 全局 | 预加载里程表、悬浮玻璃导航、Cookie 同意卡与设置面板、右侧滚动标尺、Handoff 收尾 |

## 已还原的标志性动效

1. **单场景跨屏叙事**：一个 fixed WebGL 场景贯穿 9 个区块，由滚动进度驱动相机、卡片与材质，而不是每个区块新建 canvas。
2. **差集混合大标题**：文字与身后 3D 海报相交处实时反色；标题括号里的词做无限横向跑马灯。
3. **字符级弹性入场**：标题拆成 `.reveal-line / word / char`，随滚动逐字从压扁状态弹回，回滚可逆。
4. **速度驱动色差拖影**：卡片移动越快，RGB 通道分离与方向性拖影越强。
5. **滚动标尺**：右侧 canvas 刻度以高斯波峰跟随滚动位置，经过深色区块自动反白。
6. **字符波浪链接**：导航与页脚链接 hover 时双行字符错峰上滚。
7. **箭头互换按钮**：hover 时右箭头滑出、左箭头滑入，文字整体右移。
8. **定价鼓轮**：`$15 → $10` 逐位翻转，`-33%` 徽章黑白反转，副标题竖向替换。
9. **Handoff 收尾**：缩略图随滚动放大，进度胶囊走完后吸附，模拟跳转 App。
10. **预加载里程表**：等 WebGL 资源就绪，数字 0→100 滚动后淡出，揭示首屏并解锁滚动。

## 目录

```text
premotio/
├── index.html              # 静态预载壳 + 首屏内联引导脚本
├── src/
│   ├── App.tsx             # 区块编排、场景生命周期、滚动锁
│   ├── components/
│   │   ├── sections/       # 12 个页面区块
│   │   └── ui/             # 导航 / 加载器 / 标尺 / 同意卡 / Handoff
│   ├── engine/             # 故事控制器、时间轴、平滑滚动、揭示动画
│   │   ├── webgl/          # 场景、卡片系统、设备、后期、着色器、预设
│   │   └── worker/         # 布局预计算 Worker
│   ├── styles/             # 设计令牌与各区块样式
│   └── types/
├── public/                 # 原站素材（见 NOTICE.md）
└── docs/                   # 取证规格与视觉/交互规格
```

## 文档

- [`docs/tech-blueprint.md`](docs/tech-blueprint.md)：原站技术栈拆解、设计令牌全表、组件与动效的逐项实现映射。
- [`docs/visual-spec.md`](docs/visual-spec.md)：1440×900 / 390×844 两个视口下的逐区块视觉与编排规格。

## 已知限制

- 原站是 Nuxt SSR，本复刻是纯客户端 SPA：没有服务端渲染、账号、支付、真实导出与后端 MCP。
- 预设库与编辑器界面为复刻演示，不连接 premotio 的真实服务。
- 移动端做了适配，但 3D 场景在低端设备上会降级或关闭（`sceneStatus === 'failed'` 时隐藏画布）。
