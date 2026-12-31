<div align="center">

# 脉搏 · Pulse

**本地优先的接口调试 / 接口测试桌面工具** —— Postman 的轻量替代

Tauri 2 · Rust · 原生 JavaScript · 无框架无构建 · 数据全在一个 JSON 文件里

[![CI](https://github.com/fare-xzy/pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/fare-xzy/pulse/actions/workflows/ci.yml)
[![CodeQL](https://github.com/fare-xzy/pulse/actions/workflows/codeql.yml/badge.svg)](https://github.com/fare-xzy/pulse/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/fare-xzy/pulse?include_prereleases&label=release)](https://github.com/fare-xzy/pulse/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-0a0d12)](#下载安装)
[![License](https://img.shields.io/github/license/fare-xzy/pulse?color=0fae86)](LICENSE)

[项目主页](https://fare-xzy.github.io/pulse/) · [English](README.en.md)

<img src="docs/screenshots/ui-light.png" width="860" alt="Pulse · 浅色主题">
<img src="docs/screenshots/ui-dark.png" width="860" alt="Pulse · 深色主题">

</div>

## 功能

**请求**
- 任意 HTTP 方法，URL 与 Query 参数双向同步，多标签页
- Headers 表格 / 批量文本编辑 / 常用头快捷添加
- Body：JSON、GraphQL（Query + Variables）、纯文本、x-www-form-urlencoded、multipart（文本 + 文件）、二进制文件
- 认证：继承集合、Bearer、Basic、Digest、API Key（Header 或 Query）、OAuth2（客户端凭证 + 授权码浏览器授权）
- 设置：超时、重定向、TLS 校验开关、代理、mTLS 客户端证书、自定义 CA 根证书

**脚本与断言**
- 请求前脚本 + 测试脚本，`pm.*` / `pm.test` / `pm.expect` / `pm.response` / `pm.sendRequest`，支持 async/await
- 集合 / 文件夹级脚本与认证继承

**测试**
- 断言结果面板（逐条 pass/fail + 脚本日志）
- Collection Runner：迭代、并发、间隔、遇失败停止、CSV/JSON 数据驱动、与上次运行对比
- 报告导出：JUnit XML / JSON / HTML
- 定时监控（应用内按间隔跑集合）

**集合与数据**
- 集合 → 文件夹 → 请求树，拖拽排序，侧栏搜索
- 导入：Postman Collection v2.1、OpenAPI 3 / Swagger、HAR、cURL、.env
- 导出：Postman Collection v2.1、Markdown / HTML 集合文档
- 变量：全局 / 集合 / 环境 + 动态变量（`{{$randomInt}}` `{{$guid}}` `{{$timestamp}}` …）
- Cookie Jar：响应 `Set-Cookie` 自动保存，同域请求自动携带

**其它工具**
- 本地 Mock Server（按示例响应起服务，路径模板 `{id}` / `:id`）
- WebSocket 客户端（`ws://` / `wss://`，手写 RFC 6455）
- 压测：并发虚拟用户、持续时长 / 总次数控制，实时 RPS 与 P50/P90/P95/P99，状态码 / 错误分布，JSON + HTML 报告
- 代码生成：cURL、JavaScript fetch、Python requests、Java 11、Go
- 命令行 CLI：把集合挂到 CI，输出 JUnit 让流水线展示（见下）
- 深色 / 浅色双主题（默认跟随系统）

完整清单见 [CHANGELOG.md](CHANGELOG.md)，规划与取舍见 [docs/ROADMAP.md](docs/ROADMAP.md)。

## 下载安装

到 [Releases](https://github.com/fare-xzy/pulse/releases) 下载对应平台的安装包：

| 平台 | 产物 |
| --- | --- |
| macOS Apple Silicon（M 系列） | `Pulse_<版本>_aarch64.dmg` |
| macOS Intel | `Pulse_<版本>_x64.dmg` |
| Windows | `Pulse_<版本>_x64-setup.exe` / `.msi` |
| Linux | `.deb` / `.AppImage` |

> 构建未做代码签名，首次打开若被系统拦截：macOS 右键 → 打开；Windows 更多信息 → 仍要运行。

## 本地开发

需要：Rust 稳定版（1.77+）、Node 20+、`cargo install tauri-cli --version "^2"`。

```bash
npm ci                                        # 装 jsdom（跑前端测试用）
cd src-tauri && cargo tauri dev               # 开发窗口（前端资源编译期嵌入，改 src/ 后需重启）
```

```bash
npm test                                      # 前端全部测试（jsdom 冒烟 + 脚本/代码生成/导入/压测/CLI）
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo clippy --manifest-path src-tauri/Cargo.toml --lib --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --lib   # Rust 单测（http / digest / oauth2 / tls / ws / mock）
cargo tauri build                             # 打包（产物在 src-tauri/target/release/bundle 或全局 target 目录）
```

提交 PR 前请跑一遍上面的检查（CI 也是这些）；贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md)，安全问题报 [SECURITY.md](SECURITY.md)。

**在浏览器里调界面**：前端不依赖 Tauri 也能跑。`python3 -m http.server 8787`，打开
`http://127.0.0.1:8787/design/preview-live.html`（用桩数据喂 `window.__TAURI__.core.invoke`），
设计稿在 `design/ui-mockup.html`（深色）与 `design/ui-mockup-light.html`（浅色）。

## 命令行 / CI

```bash
node cli/pulse-run.mjs <pulse-data.json> --collection 集合名 \
  --env 环境名 --iteration 2 --delay 100 \
  --junit report.xml --html report.html --json result.json
```

- `pulse-data.json` 就是桌面端「设置 → 数据文件」里那个文件（默认 `~/Library/Application Support/com.local.pulse/pulse-data.json`）
- 环境变量、前后脚本、`pm.test` 断言、集合级 auth 继承全部生效
- 退出码 `0` 全过 / `1` 有失败 / `2` 用法或数据错误，可直接挂到 CI
- Digest 认证、mTLS 客户端证书、代理目前仅桌面端支持（CLI 会明确报错，不静默跳过）

## 数据存储

全部数据存在一个 JSON 文件里：集合、环境与全局变量、历史、Cookie、监控、设置。纯本地，无账号、无云同步。

## 项目结构

```
src/                  前端（原生 ES module，无打包）
  main.js             界面与交互（外壳 / 集合树 / 请求区 / 响应区 / 各弹窗）
  api.js              Tauri 命令封装
  store.js            数据模型与持久化（pulse-data.json）+ 变量作用域 + Cookie Jar
  run.js              唯一执行入口 runOne：鉴权 → 变量替换 → 前置脚本 → 发送 → 后置脚本
  scripts.js          pm.* 运行时 + 断言
  runner.js           集合运行器的纯函数（flatten / 数据文件 / JUnit / HTML 报告）
  loadtest.js         压测统计（百分位 / 汇总 / 报告）
  codegen.js          代码生成（cURL / fetch / Python / Java / Go）
  importers.js        导入（OpenAPI / HAR / cURL / .env）
  postman.js          Postman Collection v2.1 导入 / 导出
  docs.js             集合文档导出（Markdown / HTML）
  styles.css          双主题样式（html[data-theme]）
  dom.js              DOM 工具（h / toast / hexDump）
src-tauri/src/        后端（Rust）
  http.rs             ureq 3 请求、multipart、代理、Digest 挑战、OAuth2 token、授权码回调、mTLS / CA
  ws.rs               WebSocket 客户端（RFC 6455 手写实现，ws / wss）
  mock.rs             本地 Mock Server
  store.rs            数据文件读写
  lib.rs              入口 + 命令注册
cli/pulse-run.mjs     命令行运行器（Node fetch 版）
tests/                jsdom 冒烟 + 纯函数测试（node 直接跑）
design/               界面设计稿 + 浏览器预览壳
docs/                 路线图与截图
```

## 技术栈

- **桌面壳**：Tauri 2（`withGlobalTauri`，前端零依赖）
- **后端**：Rust —— `ureq 3`（同步 HTTP / rustls）、`rustls` + `webpki-roots`（wss）、`md5`、`sha1`、`base64`、`serde`
- **前端**：原生 JavaScript ES module + 手写 DOM 工具 `h()`，无框架、无 bundler

## 更新日志与路线图

- [CHANGELOG.md](CHANGELOG.md) — 每个版本的功能点
- [docs/ROADMAP.md](docs/ROADMAP.md) — Postman 能力对照、已完成 / 待做
- [tests/README.md](tests/README.md) — 测试清单与跑法

## License

[MIT](LICENSE)
