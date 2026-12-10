# site-studies

逐站临摹有个性网站的「站点研究」合集：挑一个设计语言鲜明的站点，从零还原它的视觉语言与标志性动效，把每一期当作一次前端动效练习。

> 仅供学习交流。各原站的名称与设计版权归原站所有。合集里包含三类内容，声明各不相同：
>
> 1. **自绘临摹**（dottxt / subscrr / animejs）：不看原站代码、不引用原站素材，原生 HTML/CSS/JS 从零手写，图形素材自绘，字体使用开源替代。
> 2. **取证复刻**（premotio）：先逐项拆解原站再重写，样式与文案以原站为蓝本，图片/字体/模型等素材取自原站，来源与版权逐项列在 [premotio/NOTICE.md](premotio/NOTICE.md)。
> 3. **产品原型与三维资产**（baseline-club / baseline-motion / coach / ruth）：原创的网球游戏实验与 Blender 绑定/动作资产流水线，不属于站点临摹。

## 站点研究

| 站点 | 目录 | 风格与看点 |
|---|---|---|
| [dottxt.ai](https://dottxt.ai) | [dottxt/](dottxt/) | 复古终端 / 像素 brutalist：点云多形态重组（立方体⇄狗⇄猫⇄人像）、打字机终端、乱码定格、棋盘格噪声等 16 项动效，零依赖 → [详细说明](dottxt/README.md) |
| [subscrr.app](https://subscrr.app) | [subscrr/](subscrr/) | 暖纸底 + 品牌橘玻璃拟态：AI 粒子标题（点云⇄文字点击重组）、自写平滑滚动、磁性按钮、滚动缩放影片位、通知堆叠、Widgets 暖色 tint 等 20+ 项动效，零依赖 → [详细说明](subscrr/README.md) |
| [animejs.com](https://animejs.com) | [animejs/](animejs/) | 赛博微光 + 机械线稿（CAD Blueprint）：完整六幕分镜叙事，结合 Luma Remote A3.32 实际硬件（21 个 STL 零件），含 Toolbox 轴向爆炸引线、动态 2.0" LCD 屏幕、Modular 全爆炸质量标签与可点图例拆装面板 → [详细说明](animejs/README.md) |
| [premotio.com](https://premotio.com) | [premotio/](premotio/) | 取证式 1:1 复刻：单个 WebGL 场景跨 9 屏的卡片叙事（散射 → 圆柱环 → 等距海报墙）、差集混合大标题、速度驱动的色差拖影、7 类 3D 预设舞台、滚动标尺与 Handoff 收尾；React 19 + Three.js + GSAP，需 Vite → [详细说明](premotio/README.md) |

## 产品原型与三维资产

| 目录 | 内容 |
|---|---|
| [baseline-club/](baseline-club/) | 本地网球原型：对战、训练、动作室、回放；单文件 `index.html` 内置全部资源，无 npm 运行依赖 |
| [baseline-motion/](baseline-motion/) | 动作系统重构版：Three.js 真实 `SkinnedMesh` + 蒙皮变形 + IK 命中 |
| [coach/](coach/) | Blender 侧角色/道具资产流水线：导入体检、焊接、分段、绑定与报告 |
| [ruth/](ruth/) | Ruth 角色资产：建模、绑定、动作重定向与形变 QA |

## 本地运行

零依赖的静态 study 起个静态服务即可：

```bash
cd dottxt        # 或 subscrr
python -m http.server 8410
# 打开 http://localhost:8410/
```

需要构建的 study：

```bash
cd premotio
npm install
npm run dev      # http://localhost:5173

cd animejs
npm install
npm run dev      # http://localhost:5173
```

产品原型与资产脚本见各自的 README；两者都用 5173 端口时记得换 `--port`。
