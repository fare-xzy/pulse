# 脉搏 · Pulse — 功能规划（对标 Postman 接口测试）

> 基准：Postman 桌面版 2025 全量能力（API Client + Tests + Runner + Mock/Monitor + Workspaces + AI）。
> 目标定位：**本地、轻量、开箱即用的接口调试与接口测试工具**，能接住研发日常的 90% 场景，替代 Postman 日常使用。

---

## 一、Postman 能力全景

### 1. 请求构建
| 能力 | 说明 |
|---|---|
| 协议 | HTTP/HTTPS、GraphQL、gRPC、WebSocket、MQTT、SOAP/WSDL |
| URL / Params | 查询参数表、路径变量 `:id`、自动编解码 |
| Headers | 自动生成头（隐藏）、批量编辑（key:value 文本块） |
| Body | none / form-data（文本+文件）/ x-www-form-urlencoded / raw（JSON、XML、HTML、Text、JS、任意）/ binary 文件 / GraphQL |
| Auth | Inherit / No Auth / API Key(header 或 query) / Bearer / Basic / Digest / OAuth 1.0 / OAuth 2.0（授权码、客户端凭证、PKCE、刷新）/ Hawk / AWS Sig v4 / NTLM / Akamai / JWT |
| Cookies | Cookie Jar、Cookie 编辑、响应 Set-Cookie 自动保存 |
| Scripts | Pre-request Script + Post-response (Tests) Script，`pm.*` API + Chai 断言 + `pm.sendRequest` + `pm.execution.runRequest` + `pm.visualizer` + 动态变量 |
| 请求设置 | 超时、跟随/最大重定向、TLS 校验、mTLS 客户端证书、HTTP/1.1 vs HTTP/2、代理、keep-alive |
| 代码生成 | cURL / Java / Python / Go / JS / PHP / C# …（客户端与服务端片段） |
| 文档 | 请求/集合描述、注释、发布文档 |

### 2. 集合与变量
- 集合（Collection）→ 文件夹（Folder）→ 请求，树形层级、搜索、拖拽排序
- **变量 5 级作用域**：local > data(CSV) > environment > collection > global
- **动态变量**：`$randomInt` `$guid` `$timestamp` `$isoTimestamp` `$randomUUID` `$randomEmail` `$randomFirstName` …
- 多环境、快速切换、环境导入
- 集合级 auth / scripts / variables，请求 `inherit`
- 导入导出：Postman Collection v2.0/v2.1、OpenAPI/Swagger、WSDL、HAR、cURL、Insomnia、.env、YAML
- 集合版本对比、集合状态、workspace / 团队协作 / 评论（云端）

### 3. 测试与自动化
- Tests 断言：`pm.test()` + Chai `pm.expect()` + JSON Schema 校验
- **Collection Runner**：整集合批量跑、迭代次数、延迟、CSV/JSON 数据驱动、失败策略、结果汇总
- 结果导出：JUnit XML、HTML、JSON
- **CLI**（Newman / Postman CLI）：`postman run`，CI/CD 集成、private runner
- 性能/负载测试（虚拟用户压测）
- 请求链与变量传递、`pm.execution.runRequest` 复用请求
- Flows 可视化流程编排

### 4. Mock / 监控 / 智能
- Examples 示例响应（多示例）、Mock Server（本地/云端）
- Monitor 定时跑集合 + 告警
- Postman API、MCP、AI（AI 生成请求/断言/文档、Postbot）、API Governance、Spec Hub、Insights

---

## 二、Pulse 现状（v0.1）

已有：单 HTTP 请求、方法、URL↔Params 同步、Headers、Body(JSON/文本/urlencoded)、Auth(Bearer/Basic)、
响应状态/耗时/大小/头/Cookies/JSON 美化高亮/二进制 hex、集合(仅一级)、历史、`{{变量}}`+环境、多标签页、设置(超时/重定向/TLS)。
持久化：单 JSON 文件。

**缺口**：测试能力（脚本/断言/Runner/数据驱动）为 0，无导入导出，无文件上传，Auth 只有 2 种，变量只有 environment 一级。

---

## 三、分阶段计划

### P1 — 能真正替代 Postman 干活（优先）
| # | 功能 | 为什么先做 | 量级 |
|---|---|---|---|
| 1 | ✅ **导入/导出 Postman Collection v2.1** | 迁移门槛归零，老大的 Postman 数据能直接搬进来 | M |
| 2 | ✅ Body 补齐：multipart（含文件上传）、binary、raw 任意类型 | 现在发不了文件上传接口 | M |
| 3 | ✅ Auth 扩充：API Key、OAuth2 客户端凭证 + 授权码（浏览器 + 本地回调）、Digest（401 挑战-响应 MD5 重发） | 真实接口鉴权不止 Bearer/Basic | M |
| 4 | ✅ 变量体系：全局/集合/环境 作用域解析 + 动态变量 + 局部变量(pm.variables/数据行) + 集合级 auth 继承（请求 auth 选「继承集合」） | M |
| 5 | ✅ Cookie Jar：响应 Set-Cookie 自动存 → 同域请求自动带（设置里可查看/清空） | 登录态接口必用 | S |
| 6 | 🟡 请求设置：✅ 超时/重定向/TLS 校验开关/代理/✅ mTLS 客户端证书/✅ 自定义 CA ／ HTTP 版本（ureq 仅 1.1）⬜ | 内网/自签/https 接口场景 | S |
| 7 | 🟡 响应增强：✅ 复制为 cURL、查找(mark 高亮+计数)、保存到文件 ／ Example·XML/HTML 预览 ⬜ | 日常高频 | M |
| 8 | ✅ 集合文件夹层级 + 搜索 + 拖拽排序（HTML5 DnD，跨集合/跨文件夹，禁拖进自己）+ 描述 | 集合一大就乱 | M |
| 9 | ✅ 代码生成：cURL / Java 11 / Python requests / Go / JS fetch（自动替换变量+鉴权头） | 研发拿来直接贴代码 | S |
| 10 | 深/浅色主题 + 界面细节打磨 | 体验 | S |

### P2 — "接口测试"本体（核心差异）
| # | 功能 | 说明 | 量级 |
|---|---|---|---|
| 1 | ✅ **Pre-request / Post-response 脚本** | webview 里直接 `new Function` 跑 JS，实现 `pm.*` shim：`pm.response.json()/text()`、`pm.test`、`pm.expect`（Chai 风格轻量实现）、`pm.environment/globals/collectionVariables.set|get`、`pm.variables`、`pm.sendRequest`、`pm.response.to.have.status` 等；集合/文件夹级脚本继承 | L |
| 2 | ✅ 测试结果面板 | 断言逐条 pass/fail + 错误信息 + 响应时间断言 | M |
| 3 | ✅ **Collection Runner** | 跑集合/文件夹、迭代次数、延迟、**并发**、CSV/JSON 数据驱动、失败继续/中止、结果汇总、**与上次运行对比（新增失败/已修复）** | L |
| 4 | ✅ 结果导出 JUnit XML / JSON / HTML + 运行历史对比（db.runHistory，最近 5 次，失败用例级 diff） | M |

### P3 — 自动化 / 工程化（按需）
| # | 功能 | 说明 | 量级 |
|---|---|---|---|
| 1 | ✅ CLI：`node cli/pulse-run.mjs <pulse-data.json> --collection 名`（Node 脚本复用 src/ 的 runOne/scripts/runner；fetch 桥；支持 --env/--iteration/--delay/--junit/--html/--json/--verbose；退出码 0/1/2） | 不强依赖 QuickJS，CI 有 Node 即可 | L |
| 2 | ✅ 本地 Mock Server | 按「示例响应」起本地 HTTP 服务，路径模板 {id} 匹配，命中统计 | M |
| 3 | 🟡 定时 Monitor：✅ 应用内定时跑集合（间隔分钟、启停、立即运行、最近结果）/ 通知·Webhook ⬜ | | M |
| 4 | 🟡 更多导入：✅ OpenAPI 3 / Swagger、✅ HAR、✅ cURL、✅ .env ／ Insomnia ⬜ | | M |
| 5 | 🟡 简化版 Flows（脚本存变量已可做请求链）✅ ／ GraphQL ✅（bodyMode graphql：Query + Variables，自动包 JSON POST，Postman 往返） ／ 可视化编排 ⬜ | | M/L |
| 6 | 🟡 多协议：✅ WebSocket（ws/wss，手写 RFC6455：握手、文本/二进制帧、ping→pong、close）／ gRPC ⬜（需 HTTP/2 + protobuf 依赖） | | L |

### P4 — 智能 / 可选
- 🟡 AI 生成请求/断言/文档（接 LLM）⬜、MCP 暴露 ⬜、✅ 压测（虚拟用户并发 / 持续或总次数 / RPS·P50·P90·P95·P99·错误分布 / JSON+HTML 报告）、API 文档站生成 ✅（Markdown/HTML）

### 明确不做（本地版）
云同步、团队 workspace、评论协作、API Governance、Spec Hub、SaaS Monitor 告警体系、Postman 生态集成。

---

## 四、建议节奏

1. **先 P1-1（导入 Postman 集合）**：立刻验证"能否替代"，也是自己数据的迁移入口。
2. **P1-2/3/4/5/7** 成组做一次（请求能力补齐）。
3. **然后 P2 全部**（脚本 + 断言 + Runner）—— 这才是"接口测试"跟 Postman 正面竞争的差距所在。
4. P3 视 CI 需求再上，CLI 是团队化第一步。


---

## 进度记录

- ✅ P1-1 导入/导出 Postman v2.1（文件或粘贴 JSON；文件夹、参数、Headers、Body raw/urlencoded/formdata 文本、Bearer/Basic/API Key、集合变量→环境；忽略的脚本/文件上传会在 toast 提示）
- ✅ P1-8 部分：集合树支持文件夹嵌套（导入的 Postman 文件夹自动展开）+ 删除/折叠
- ✅ P1-2 Body: multipart/form-data（文本+文件）、binary 文件体；后端 ureq 手写 multipart（含单测 4 条）
- ✅ P1-3 部分: API Key（Header/Query 位置）、OAuth2 客户端凭证（后台命令取 token + expires 缓存，发送时自动续）
- ✅ P1-4 部分: 变量作用域 环境>集合>全局；全局变量/集合变量编辑入口（变量弹窗）；动态变量 $randomInt/$guid/$randomUUID/$timestamp/$isoTimestamp/$randomEmail/$randomBoolean
- ✅ P1-5 Cookie Jar
- ✅ P2-1 脚本引擎 `src/scripts.js`（pm.* shim + Chai 风格 expect，支持 async/await、pm.sendRequest、请求头修改、集合→文件夹→请求脚本继承）+ `src/run.js` 统一执行链路（主界面发送与 Runner 共用）
- ✅ P2-2 响应面板「测试」tab + 断言 badge + 脚本日志
- ✅ P2-3 Runner（集合树拍平、迭代、间隔、CSV/JSON 数据驱动、遇失败停止、进度列表、汇总）
- ✅ P2-4 导出 JSON / HTML / JUnit XML 报告
- ✅ P1-6 部分: 代理（设置里填 http://host:port，ureq Proxy 生效）
- ✅ P1-7 部分: 复制为 cURL / 响应查找（mark 高亮 + 处数）/ 保存响应到文件
- ✅ P1-9 完整: 请求栏「代码」按钮 → cURL / JS / Python / Java 11 / Go 片段，一键复制
- ✅ P3-2 Mock Server（Rust 标准库 TcpListener，集合内每个请求的第一个示例作返回；Mock 弹窗启停/端口/状态；2 条 Rust 单测）
- ✅ P1-7 部分「存为示例」（响应区按钮 → examples 落进请求，Mock 用）
- ✅ P3-4 部分: OpenAPI 3/Swagger、HAR（含示例响应）、cURL 命令导入（自动识别格式）
- ✅ 测试脚本落进 repo `tests/`（smoke + script + codegen + import）
- ✅ P1-8 部分: 侧栏搜索（跨集合按名称/URL/方法过滤，扁平展示）
- ✅ P1-7 部分: HTML 响应「预览」tab（沙箱 iframe srcdoc）
- ✅ P3-3 部分: 定时 Monitor（db.monitors + 前端 20s tick + 立即运行 + 最近结果/历史，应用打开期间生效）
- ✅ P1-8 完整: 侧栏树 HTML5 拖拽排序（拖到文件夹 = 进文件夹；拖到请求 = 插到它前面；拖到集合头 = 放回根；同数组索引自动校正；禁止拖进自身子树）；store.js 新增 locateItem
- ✅ P1-7 部分: XML 响应按行缩进美化（formatXml，content-type 含 xml 时生效）
- ✅ P3-4 部分: .env 导入（KEY=VALUE / export / 引号 / 注释 → 建环境）
- ✅ P1-4 完整: 集合级默认认证（集合 ⚙ → 默认认证 none/bearer/basic/apikey）+ 请求 auth 下拉新增「继承集合」（run.js resolveAuth，未保存/集合无 auth 时等同无）
- ✅ P3-1 CLI`cli/pulse-run.mjs`：Node 里 stub `window.__TAURI__.core.invoke` 桥到 fetch，直接复用 `src/run.js`（含 pm.* 脚本断言、集合级 auth 继承、Cookie、环境变量）+ `src/runner.js` 报告；端到端测试 `tests/cli.test.mjs`（本地 http server，12 条断言）
- ✅ GraphQL 请求体（Query / Variables 两个框，非法 JSON 报错；Postman graphql 模式往返；buildRequest 抛错时 runOne 返回 aborted 而不是崩）
- ✅ 请求头「批量编辑（文本）」：每行 `Key: Value`，`#` 注释，切回表格
- ✅ Cookie Jar 管理：设置里列出每条 cookie（名/值/域）+ 单条删除
- ✅ P1-3 Digest 认证：前端 auth 类型 digest（账密，变量替换）→ `built.digest` → 后端 `send_inner` 收到 401 + `WWW-Authenticate: Digest` 后 `parse_digest_challenge` / `build_digest_auth` 重发一次（md5 crate，离线缓存里有）；Rust 3 条单测（401→200 成功、挑战解析、无 digest 保持 401）。CLI 明确不支持 digest。
- ✅ P1-3 OAuth2 授权码：`oauth2_auth_code` 命令（Rust 绑本地回调端口 127.0.0.1，`open`/`xdg-open` 打开浏览器，`wait_for_code` 解析 code+state、state 校验、超时、返回 HTML「授权完成」页）→ 再用 `oauth2_token` 的 grant_type=authorization_code 换 token；前端 OAuth2 面板加「授权方式」下拉（客户端凭证/授权码）+ Auth URL / Redirect URI 字段 + 「浏览器授权…」按钮；run.js 在 authcode 模式下不自动取 token；Rust +5 单测（回调成功/错误 state/超时/授权码换 token）
- ✅ P1-6 mTLS + 自定义 CA：设置里三行（客户端证书/客户端私钥/自定义 CA 的 PEM 路径，文件对话框选）→ run.js 带 clientCert/clientKey/caCert → Rust `ureq::tls::{Certificate,PrivateKey,ClientCert,RootCerts}` 装配 TlsConfig；文件缺失/解析失败直接返回明确错误；Rust 2 条单测；CLI 对这些字段与 proxy 明确报不支持。
- ✅ Runner 增强：并发数（Promise 池，1~50）+ 运行历史对比（db.runHistory，新增失败/已修复/仍失败 + 失败用例名）
- ✅ 集合文档导出：`src/docs.js` toMarkdown / toHtmlDoc（文件夹/请求/参数/头/Body/GraphQL/认证/脚本/示例），导出弹窗两个按钮（.md / .html）
- ✅ P3-6 部分: WebSocket —— Rust `ws.rs`（ws:// TcpStream / wss:// rustls(ring)+webpki-roots；握手 Sec-WebSocket-Accept 校验；masked 发送帧 / 解析帧含 126/127 长度；ping→pong；读线程 + 事件队列）；命令 ws_connect/ws_send/ws_poll/ws_close；前端顶栏「WS」弹窗（URL、握手头、连接/断开、消息收发 transcript、200ms 轮询、关窗自动断开）；Rust 3 条单测（回显往返、坏 URL、帧解析半包）
- ✅ 历史记录：搜索（URL/方法）+ 单条删除
- ✅ 版本 0.2.0：补齐 CHANGELOG.md、README 功能清单、打包发布
- ✅ 打包发布：`cargo tauri build` 出 Pulse.app + `dist/Pulse_0.2.0_aarch64.dmg`（release: lto+opt-s，离线构建）
- ✅ 压测（顶栏「压测」）：对当前标签页请求做负载测试；参数 并发/持续秒/总次数/间隔；实时 KPI（已发/成功/失败/RPS/平均/P95/P99/最大）+ 状态码/错误分布；停止；导出 JSON/HTML 报告；`src/loadtest.js` 纯函数 + `tests/load.test.mjs`
- ✅ UI 重设计落地（新三栏布局：图标栏 + 集合侧栏 + 工作区；深/浅双主题，`html[data-theme]` 切换，localStorage 记住选择；预览壳 `design/preview-live.html` + 设计稿 `design/ui-mockup*.html`）
