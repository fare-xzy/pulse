# 脉搏 · Pulse

轻量、纯本地的接口测试工具（Postman 的顺手的替代品）。Tauri 2 + 原生 JS，无框架、无构建步骤。

## 功能

- 请求：任意 HTTP 方法、URL/Params 同步、Headers（表格/批量）、Body（JSON / GraphQL / 文本 / urlencoded / multipart 含文件 / 二进制）、Auth（继承集合、Bearer、Basic、Digest、API Key、OAuth2 客户端凭证与授权码）
- 脚本与断言：请求前脚本 + 测试脚本（`pm.*` / `pm.expect` / `pm.test` / `pm.response` / `pm.sendRequest`，支持 async/await），集合/文件夹级脚本继承
- Collection Runner：迭代、并发、间隔、CSV/JSON 数据驱动、遇失败停止、历史对比、JUnit/JSON/HTML 报告
- 集合树：多层文件夹、拖拽排序、搜索、导入 Postman v2.1 / OpenAPI / HAR / cURL / .env、导出 Postman / Markdown / HTML 文档
- 变量：全局/集合/环境 + 动态变量；Cookie Jar；Mock Server；WebSocket 客户端；定时监控；代码生成；CLI
- 设置：超时、重定向、TLS 校验、代理、mTLS 客户端证书、自定义 CA

完整清单见 [CHANGELOG.md](CHANGELOG.md)，规划见 [docs/ROADMAP.md](docs/ROADMAP.md)。

## CLI / CI

```bash
node cli/pulse-run.mjs <pulse-data.json> --collection 集合名 \
  --env 环境名 --iteration 2 --junit report.xml --html report.html --json result.json
```

- `pulse-data.json` = 桌面端「设置 → 数据文件」里的那个文件
- 跑整个集合：环境变量、前后脚本、pm.test 断言、集合级 auth 继承全都生效
- 退出码 0 全过 / 1 有失败 / 2 用法或数据错，可直接挂到 CI

## 数据

全部数据存在一个 JSON 文件里（设置 → 数据文件 可看到路径，默认 `~/Library/Application Support/com.local.pulse/pulse-data.json`），可直接备份。

## 开发

```bash
cd src-tauri
cargo tauri dev      # 开发模式（前端是 ../src 直读，改完 webview 刷新即可）
cargo tauri build    # 出 dmg / 安装包
```

## 结构

```
src/                前端（原生 ES module，无打包）
  index.html
  styles.css
  dom.js            DOM 小工具（h / toast / hexDump）
  api.js            Tauri 命令封装
  store.js          数据模型 + 持久化 + 变量替换
  main.js           界面与交互
src-tauri/src/
  lib.rs            入口 + 命令注册
  http.rs           reqwest 发请求（async，不阻塞主线程）
  store.rs          JSON 文件读写
```
