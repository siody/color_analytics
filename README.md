# color_analytics
用来做一个仿色指导软件， 希望通过数据的方法来完成这个仿色的学习。

## 本地预览

保留项目目录结构，双击 `index.html` 即可打开工作台。默认样片、拖放导图和色彩分析均可离线使用。

也可使用静态 HTTP 服务提供项目根目录中的页面和资源。如果已安装 Python 3，在项目根目录运行以下命令。

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

在浏览器访问 [本地工作台](http://127.0.0.1:8000/)。从此地址加载 ES 模块、页面文案和内置样片。导入的照片由浏览器在设备上读取和分析。

取色历史按浏览器来源保存。使用同一浏览器从原路径双击打开时，会读取该文件地址已有的历史，具体取决于浏览器的本地存储支持。HTTP 地址使用自己的历史，后续预览时保持协议、主机和端口一致即可继续读取。 [浏览器本地存储说明](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage#description)

静态部署时，发布目录应包含 `index.html`、`css/`、`js/`、`data/` 和 `assets/`。维护前请阅读 [项目规范](AI_RULES.md)。
