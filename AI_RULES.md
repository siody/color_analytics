# 照片调色分析项目维护规范

## 当前阶段

当前入口为 `index.html`。现代桌面浏览器可直接打开该文件，页面结构、样式、脚本和内置样片均在文件内。现阶段已确定目录规范，实际拆分待实施。拆分前，日常修复沿用现有入口。 [当前实现](index.html)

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
│   ├── main.js
│   └── utils.js
├── data/
│   └── content.json
└── assets/
    └── images/
```

| 路径 | 职责 |
| --- | --- |
| `index.html` | 保留语义化页面骨架、固定控件和 Canvas 容器。先引用 `variables.css`，再引用 `style.css`，通过 `<script type="module" src="./js/main.js"></script>` 启动交互。 |
| `css/variables.css` | 在 `:root` 集中定义复用的主题色、字体、字号、圆角和间距。按用途命名并沿用现有变量，新增前先检查能否复用。 |
| `css/style.css` | 维护页面布局、组件外观、交互状态和响应式规则。组件可通过 CSS 变量接收运行时的色块颜色和占比。 |
| `js/main.js` | 初始化页面和静态内容，维护页面状态，绑定事件，连接照片读取、分析、DOM 更新和 Canvas 绘制。 |
| `js/utils.js` | 存放可复用的纯函数，例如数值限制、格式化和不依赖界面的输入检查。函数通过参数接收所需数据。颜色分析、调色板或示波器形成独立职责后，按功能命名模块。 |
| `data/content.json` | 存放可独立编辑的中文说明、静态列表和展示配置。公式和统计规则归对应 JS 模块，用户照片和实时分析结果留在浏览器运行时。 |
| `assets/images/` | 存放项目随附的样片、图标等图片资源。移动内置样片时保留来源和署名。 |

## 界面设计规范

- 沿用深色工作台和现有视觉层级。照片、明度直方图、三段偏色及双图差值是主信息。新增元素应服务于读数、定位或操作。
- 阴影、中间调、高光统一使用现有的紫色、青绿色和暖橙色标识。颜色状态同时有名称、数值或文本提示。保留键盘焦点样式，窄屏按阅读顺序堆叠。
- 同类面板、按钮、色块和颜色详情复用现有样式或渲染逻辑。界面沿用「待调图」「参考图」「阴影」「中间调」「高光」等现有中文术语。

## 修改约束

- 拆分后，禁止把成块 CSS、业务脚本、内联事件处理器或 Base64 图片放回 `index.html`。新增文件应对应实际职责，避免预先创建占位模块。
- JavaScript 模块使用相对路径显式导入，依赖由入口指向功能模块，保持单向。避免全局状态和循环依赖。原生 HTML、CSS、JavaScript 能满足需求时，沿用现有静态交付方式。
- 结构迁移保持现有交互和分析口径。集中复用三段判定，维护统一的明度阈值、当前选区及有效像素规则。全不透明像素参与统计，双图差值为参考图减待调图，空段显示无样本。涉及这些口径的产品改动应同步更新设计文档。 [产品设计](docs/design.md)
- 照片解码、色彩分析和取色历史均在用户设备上处理。保留同源下已有取色历史的 `color-analysis.samples.v1` 读写兼容性及存储受限时的会话降级。

## 拆分顺序与验收

1. 抽取 `variables.css` 和 `style.css`，核对桌面、窄屏布局及键盘焦点样式。
2. 抽取 `main.js` 和通用函数，保持页面初始化、事件绑定和现有交互。回归样片与本地导图、双图阈值联动、遮罩、选区、拾色及历史、调色板和示波器。
3. 提取纯数据与内置样片，按实际引用更新相对路径。通过静态 HTTP 服务验证页面及资源加载，检查控制台和网络请求，并确认用户照片只在本地处理。
4. 在 `README.md` 记录拆分后的启动方式和兼容性。ES 模块版通过本地静态 HTTP 服务预览。由 `file://` 切换至 HTTP 时，评估双击打开的兼容需求及旧取色历史的迁移，浏览器的 `localStorage` 数据按来源隔离。 [MDN JavaScript 模块](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Modules#working_with_examples) · [MDN localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage#description)
