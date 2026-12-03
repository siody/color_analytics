# 照片调色分析项目维护规范

## 当前阶段

当前入口为 `index.html`，支持直接双击打开和通过静态 HTTP 服务预览。启动方式见 [README.md](README.md)。

## 目标目录

```text
project-root/
├── index.html
├── AGENTS.md
├── AI_RULES.md
├── README.md
├── progress.md
├── docs/
│   └── design.md
├── css/
│   ├── variables.css
│   └── style.css
├── js/
│   ├── start.js
│   ├── main.js
│   ├── analysis.js
│   ├── color.js
│   ├── palette.js
│   ├── resources.js
│   ├── scopes.js
│   ├── utils.js
│   └── offline.js
├── scripts/
│   └── build-offline.mjs
├── data/
│   └── content.json
└── assets/
    └── images/
```

| 路径 | 职责 |
| --- | --- |
| `index.html` | 保留语义化页面骨架、固定控件和 Canvas 容器。先引用 `variables.css`，再引用 `style.css`，最后引用 `js/start.js`。 |
| `css/variables.css` | 在 `:root` 集中定义复用的主题色、字体、字号、圆角和间距。按用途命名并沿用现有变量，新增前先检查能否复用。 |
| `css/style.css` | 维护页面布局、组件外观、交互状态和响应式规则。组件可通过 CSS 变量接收运行时的色块颜色和占比。 |
| `js/start.js` | 双击打开时加载离线脚本。HTTP 预览和部署时以 `type="module"` 加载 `main.js`。 |
| `js/main.js` | 初始化页面和静态内容，维护页面状态，绑定事件，连接照片读取、分析、DOM 更新和 Canvas 绘制。 |
| `js/analysis.js` | 维护共用的明度分段、分析选区、偏色统计和双图差值。 |
| `js/color.js` | 维护色彩空间转换、颜色读数和像素取样。 |
| `js/palette.js`、`js/scopes.js` | 分别计算调色板聚类和示波器数据，接收当前选区和阈值。 |
| `js/utils.js` | 存放可复用的纯函数，例如数值限制、格式化和不依赖界面的输入检查。函数通过参数接收所需数据。 |
| `js/resources.js` | 为 HTTP 模块版提供样片地址和静态文案读取。 |
| `js/offline.js` | 由 `scripts/build-offline.mjs` 从源码、同一张样片和文案生成，供双击打开使用。 |
| `data/content.json` | 存放可独立编辑的中文说明、静态列表和展示配置。公式和统计规则归对应 JS 模块，用户照片和实时分析结果留在浏览器运行时。 |
| `assets/images/` | 存放项目随附的样片、图标等图片资源。移动内置样片时保留来源和署名。 |

## 界面设计规范

- 工作台使用暖米白、暖灰与炭黑。界面原色面积上限为 5%，蓝色用于链接、读取和选中，红色用于错误，黄色用于提示。照片、实测色块和图表数据按各自的颜色口径呈现。
- 各功能区直接使用页面底色，通过标题、对齐和组间留白划分。同组的标题、控件与读数紧凑排列，列表和表格行可用 1px 浅灰细线。字段名使用 10–11px 微标签，表格数值右对齐并使用等宽数字。圆、方和三角用来区分对象、测量和状态。
- 逐段对照的明度标签使用紫色、青绿色和暖橙色标识阴影、中间调和高光。三段明度占比使用各段的实测代表色，明暗调色板的内环及对应图例使用黑、灰、白。颜色状态同时有名称、数值或文本提示。保留键盘焦点样式，窄屏按阅读顺序堆叠。
- 同类面板、按钮、色块和颜色详情复用现有样式或渲染逻辑。界面沿用「待调图」「参考图」「阴影」「中间调」「高光」等现有中文术语。

## 修改约束

- 拆分后，禁止把成块 CSS、业务脚本、内联事件处理器或 Base64 图片放回 `index.html`。新增文件应对应实际职责，避免预先创建占位模块。
- JavaScript 模块使用相对路径显式导入，依赖由入口指向功能模块，保持单向。避免全局状态和循环依赖。原生 HTML、CSS、JavaScript 能满足需求时，沿用现有静态交付方式。
- 结构迁移保持现有交互和分析口径。集中复用三段判定，维护统一的明度阈值、当前选区及有效像素规则。全不透明像素参与统计，双图差值为参考图减待调图，空段显示无样本。涉及这些口径的产品改动应同步更新设计文档。 [产品设计](docs/design.md)
- 照片解码、色彩分析和取色历史均在用户设备上处理。保留同源下已有取色历史的 `color-analysis.samples.v1` 读写兼容性及存储受限时的会话降级。
- 修改离线版所用的业务脚本、静态文案或样片后，运行 `node scripts/build-offline.mjs` 更新离线脚本。运行 `node scripts/build-offline.mjs --check` 检查生成文件。新增模块时将其加入生成脚本的依赖顺序。

## 回归验收

1. 分别双击和通过静态 HTTP 服务打开页面，验证默认样片自动显示、拖放导图成功。核对桌面、窄屏布局及键盘焦点样式。
2. 按改动范围回归样片与本地导图、双图阈值联动、遮罩、选区、拾色及历史、调色板和示波器。
3. 检查控制台和网络请求，确认用户照片只在本地处理。调整启动方式或来源时，同步更新 `README.md`，并检查取色历史的兼容性。 [MDN JavaScript 模块](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules#working_with_examples) · [MDN localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage#description)
