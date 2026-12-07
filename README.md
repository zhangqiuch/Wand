# 魔杖觉醒 · Wand Awakening

一个用**第一代 Universal 互动魔杖**、电脑摄像头和浏览器玩的家庭魔法游戏。

不需要拆魔杖、不需要贴标记、不需要佩戴传感器。站在电脑前，右手持杖、左手竖掌，浏览器会识别你的起手式和挥杖动作，并在屏幕上放出对应的全屏魔法特效。

> GitHub: https://github.com/zhangqiuch/Wand · MIT License · 非官方同人作品

![魔杖觉醒总览](screenshots/00-overview.jpg)

**核心特性**

- 摄像头识别 8 个咒语动作，Three.js 全屏特效
- 右手持杖 + 左手竖掌的双手起手门控，放下左手立即暂停
- 尖角保护平滑、DTW 模板匹配、当前页轨迹辅助
- 完成教程后解锁不透明的复古羊皮纸舞台
- 纯前端本地运行；鼠标模式无需摄像头

## 截图

| 课程 HUD | 起手式 |
|---|---|
| ![课程 HUD](screenshots/01-tutorial-hud.jpg) | ![起手式](screenshots/05-gate-ready.jpg) |
| **羊皮纸舞台** | **当前页辅助** |
| ![羊皮纸舞台](screenshots/04-parchment.jpg) | ![当前页辅助](screenshots/06-assist-blocked.jpg) |

更多截图在 [screenshots/](screenshots/)。

> 当前是 Beta 0.1：只包含**魔法课教程**和**自由练习**。所有画面只在本机处理，不录像、不上传。

## 快速开始

### 方式一：双击启动（推荐）

1. 双击项目里的 `start.command`。
2. 浏览器会打开 `http://127.0.0.1:5188`。
3. 点击「点亮魔法镜」，在浏览器询问时允许摄像头。
4. 站到摄像头前 1.2–2 米，让上半身和持杖手进入画面。

如果 `start.command` 被系统拦截：右键 → 打开；或在终端执行 `chmod +x start.command` 后再双击。

### 方式二：开发模式

需要 Node.js 20+ 和 pnpm：

```bash
pnpm install
pnpm dev
```

打开终端里显示的地址（默认 `http://127.0.0.1:5188`）。

### 构建静态版本

```bash
pnpm build
```

构建结果在 `dist/`，之后双击 `start.command` 即可离线运行。

### 测试

```bash
pnpm test
```

不需要浏览器或摄像头，测试的是 8 个手势模板的识别、拒绝随机轨迹、个人模板持久化、尖角保护平滑、不同采样密度下的识别、左手门控、双手输入状态机，以及当前页轨迹辅助对正确/旋转/残缺/错误手势的接受与拦截。

### Edge 截图验证

公开截图在 [screenshots/](screenshots/)；[qa/edge-qa.mjs](qa/edge-qa.mjs) 是可重复运行的 Edge CDP 验证脚本：先让 `dist/` 跑在 `http://127.0.0.1:5190`，再用 `--remote-debugging-port=9222` 启动 Edge，然后运行 `node qa/edge-qa.mjs`。脚本会在本地生成 `qa/*.png`，这些图片默认不提交。

## 怎么玩

### 起手式

1. **右手持杖**，把手举进画面。
2. **左手竖起手掌、掌心朝向摄像头**，大约 0.3 秒后，左手位置会亮起金色光环并响起提示音，表示「魔杖已就绪」。
3. 这时再开始用右手画轨迹。左手放下、握拳或转开掌心，追踪会立即暂停，当前笔画取消，不会误触发咒语。
4. 鼠标模式不需要起手式，直接用鼠标画即可。

### 魔法课

8 个咒语按难度顺序解锁。每个咒语先看屏幕上的金色光轨，跟着画；画对 2 次即可进入下一课。

### 自由练习

底部咒语栏可以任意切换 8 个咒语，反复练习；当前选中的咒语就是这一页的识别先验，画成别的咒语会被拦下并提示切换。「隐藏光轨」可以关掉提示，试试凭记忆施法。

### 羊皮纸舞台

完成 8 课魔法课后解锁。进入自由练习后会自动展开一张不透明的复古羊皮纸，覆盖摄像头实拍画面；之后所有法术光效、拖尾和光轨都浮现在纸面上。右上角「收起羊皮纸」回到实拍画面，顶栏的羊皮纸按钮可以随时重新展开。展开/收起状态会记在浏览器里。

### 提示 UI

课程信息条、自由练习卡和结果卡都是贴着屏幕顶部的轻量信息条；左侧课程栏平时只显示编号，鼠标移上去或点一下才展开。开始画轨迹时，这些提示会自动让开，画完再回来，不会挡住咒语特效。

### 轨迹辅助

每一课、以及自由练习当前选中的咒语，都会作为识别先验：

- 方向和大体形状没有明显跑偏时，系统会把轨迹拟合到当前咒语模板上，略微旋转、没画完整或手抖的轨迹更容易成功；
- 画成别的咒语、反向或乱画时，不会放出错误咒语的特效，而是提示「方向还差一点」，让你重画或点底部图鉴切换；
- 这个辅助只负责识别，不会修改你屏幕上的拖尾；调试面板的 **assist** 行会显示原始相似度、方向差和被拦截原因。

### 没有摄像头？

点击「没有摄像头？用鼠标演示」：用鼠标/触控板画出同样的轨迹，识别和特效完全一样。适合先熟悉动作，或排查摄像头问题。

## 8 个咒语

| # | 咒语 | 中文 | 手势 | 特效 |
|---|---|---|---|---|
| 1 | Lumos | 荧光闪烁 | 小圆 + 向上提 | 光球、尘埃、暖光 |
| 2 | Incendio | 火焰熊熊 | 三角 + 右上挑 | 火龙卷、火星、热浪 |
| 3 | Wingardium Leviosa | 悬浮咒 | 横 V + 上挑 | 紫白光带托举 |
| 4 | Aguamenti | 清水如泉 | 横向 S + 下坠 | 水龙、水花、涟漪 |
| 5 | Alohomora | 阿拉霍洞开 | 大圆 + 竖直下顿 | 金色锁孔、门闩光爆 |
| 6 | Locomotor | 移动咒 | 4 字形 | 书本茶杯排队起舞 |
| 7 | Meteolojinx | 气象咒 | 大 Z 字 | 乌云、闪电、雨幕 |
| 8 | Arresto Momentum | 减震止速 | 竖直 M | 时间冻结、冰晶、去色 |

## 让识别更稳的小技巧

- **站姿**：离摄像头 1.2–2 米，上半身和持杖手都在画面里；手肘不要贴着身体。
- **光线**：光源放在屏幕这一侧，不要背对窗户或灯。深色魔杖在逆光下最难追踪。
- **握法**：像握笔一样握住杖柄，食指自然贴着杖身，杖尖朝上或朝前。第一代杖不需要任何改装。
- **起手**：左手要张开、掌心正对摄像头；握拳、手背朝向镜头或手垂在画面外都不会启动追踪。看到金色光环再画。
- **动作**：用手腕和小臂画，不要大幅甩肩；每个动作画完停半秒，让魔杖“收笔”。
- **识别不到**：先确认画面里能同时看到双手；太近、太远、袖子遮住手都会让手势变形。调试面板里的 gate 行会显示当前卡在哪一步。

## 浏览器与硬件

- 推荐 **Microsoft Edge**（Chromium）。Safari 的 MediaPipe GPU 兼容性不稳定，可能只能降级运行。
- 摄像头：720p 即可；内置摄像头、USB 摄像头、iPhone 连续互通相机都可以。
- 首次加载会读取本地模型（约 7.5MB）和 WASM，之后可离线使用。
- 需要允许摄像头权限；地址必须是 `http://127.0.0.1` 或 `https://`，直接双击 `index.html` 不行。

## 隐私与版权

- 摄像头画面只在浏览器内存中处理，不录制、不上传、不写入磁盘。
- 关闭页面即停止摄像头。
- 本项目是个人、非商业的同人原型；不使用 Warner Bros. / Universal 的 Logo、字体、地图、徽章图案、电影配乐或园区原声。咒语名仅用于粉丝语境。若公开分发，请自行评估商标与版权，并标注非官方。

## 技术说明

- 纯前端：Vite + JavaScript + Three.js + MediaPipe Tasks Vision。
- 手部追踪：MediaPipe HandLandmarker（双手、21 个关键点，GPU delegate，失败自动降级 CPU）。
- 起手门控：右手按屏幕位置识别为持杖手，左手用「手指张开 + 掌心法线朝向镜头」判断；就绪/暂停有 240ms/380ms 防抖，左手中途放下会立即取消当前笔画。
- 杖尖：由手部关键点外推（第一代杖没有标记），再用 One Euro 滤波和尖角保护平滑稳住轨迹。
- 动作识别：杖尖轨迹先去尖刺、做尖角保护加权平均，再重采样 + DTW 模板匹配 + 个人校准模板（成功的动作会存进浏览器 localStorage）。三角形、Z 字这类尖角会单独锚定，不会被平滑抹圆。
- 当前页辅助：当前咒语作为模板先验，同时检查方向一致性、原始形状分和其他咒语的压倒性优势；方向大体正确就接受并贴合当前咒语，方向明显不对则严格模式拒绝，避免错误特效。
- 提示 UI：顶部信息条 + 可折叠课程栏；施法时自动隐藏，避免遮挡全屏特效。
- 特效：Three.js 粒子/光带/程序化闪电 + 选择性 Bloom；视频作为背景纹理。
- 羊皮纸舞台：运行时用 Canvas 生成 1920×1200 的复古羊皮纸（纸纹、纤维、污渍、折痕、星座和法阵），作为 Three.js 背景替代摄像头纹理，法术仍然渲染在同一场景里。
- 音效：Web Audio 实时合成，无外部音频素材。
- 数据：进度和校准模板存在浏览器 localStorage；清站点数据会重置。

## 目录

```text
index.html            页面结构
src/main.js           游戏流程与 UI 编排
src/data/spells.js    8 个咒语、手势模板、文案
src/vision/           摄像头、双手门控、手部追踪、动作分割
src/recognition/      轨迹重采样、DTW、识别
src/fx/               Three.js 舞台、8 个特效、程序化羊皮纸
src/ui/               轨迹、光轨、图标
screenshots/          公开截图（用于 README）
src/game/audio.js     Web Audio 合成音效
public/mediapipe/     MediaPipe WASM（本地）
public/models/        hand_landmarker.task（本地）
tests/                Node 测试
qa/edge-qa.mjs        Edge CDP 截图 / 鼠标模式验证
start.command         双击启动本地服务器
```

## 开源与许可

- 代码以 **MIT License** 开源，见 [LICENSE](LICENSE)。
- 截图：[screenshots/](screenshots/)。
- 参与贡献：[CONTRIBUTING.md](CONTRIBUTING.md)；版本记录：[CHANGELOG.md](CHANGELOG.md)。
- 本项目是非官方、非商业同人原型；咒语名称和世界观归权利人所有，MIT 许可不包含第三方 IP。请勿使用官方 Logo、电影画面、配乐或园区原声。

## 已知限制（Beta）

- 第一代魔杖无标记，杖尖是软件外推的；快速挥动、逆光、袖子遮挡时会抖。识别和拖尾都使用杖尖轨迹，平滑会压掉大部分抖动；极快挥动时拖尾仍可能略飘。
- 左手门控依赖掌心朝向和 MediaPipe 的深度估计；特别暗、手离镜头太近或手掌完全侧对镜头时可能无法就绪。看调试面板的 gate 行，或把手掌转正一点再试。
- 8 个手势里有几个形状相近（大圆/小圆、4 字/M 字），教程会用光轨和收笔方向帮你区分；当前页辅助会进一步压低误判，但它仍要求方向大体正确，乱画或反向不会强制成功。如果一直误判，可以在自由练习里多练几次，个人模板会逐渐变准。
- 目前没有分数、排行、决斗模式；这些留给后续版本。

## English

Wand Awakening is an open-source, browser-based magic wand game for first-generation Universal interactive wands. Raise your left palm to arm tracking, draw with the wand in your right hand, and 8 spells become full-screen Three.js effects. Finish the tutorial to unlock an opaque parchment stage where spells appear on the paper. The recognizer uses corner-preserving smoothing, DTW template matching, and a current-spell context prior. Everything runs locally in the browser; a pointer fallback works without a camera. MIT licensed, unofficial fan project.

GitHub: https://github.com/zhangqiuch/Wand
