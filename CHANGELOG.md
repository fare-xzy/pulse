# 更新日志

本项目所有值得注意的改动都记在这里，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [0.0.1] - 2026-01-01

首个公开版本：可替代 Postman 日常使用的本地接口调试 / 接口测试工具。

### 请求
- GET / POST / PUT / PATCH / DELETE / HEAD / OPTIONS，URL 与查询参数双向同步
- Headers 表格 + 批量编辑（文本）+ 常用请求头快捷添加
- Body：JSON / GraphQL（Query + Variables）/ 纯文本 / x-www-form-urlencoded / multipart（文本 + 文件）/ 二进制文件
- 认证：无 / 继承集合 / Bearer / Basic / Digest / API Key（Header 或 Query）/ OAuth2（客户端凭证、授权码浏览器授权）
- 请求前脚本、测试脚本（`pm.*` API + 断言，支持 async/await），集合 / 文件夹级脚本继承
- Cookie Jar：响应 Set-Cookie 自动保存，同域请求自动带上，可逐条管理
- 超时 / 重定向 / TLS 校验开关 / 代理 / mTLS 客户端证书 / 自定义 CA 根证书

### 集合与变量
- 集合 → 文件夹 → 请求 树形结构，拖拽排序，侧栏搜索，多标签页
- 导入：Postman Collection v2.1、OpenAPI 3 / Swagger、HAR、cURL、.env
- 导出：Postman Collection v2.1、Markdown / HTML 集合文档
- 变量：全局 / 集合 / 环境，作用域合并，动态变量（`$randomInt` `$guid` `$timestamp` `$isoTimestamp` `$randomEmail` 等）

### 测试
- 断言结果面板（逐条 pass/fail + 脚本日志）
- Collection Runner：迭代、并发、间隔、遇失败停止、CSV / JSON 数据驱动、与上次运行对比
- 报告导出：JUnit XML / JSON / HTML
- 定时监控（应用内按间隔运行集合）

### 界面
- 新三栏布局：左侧图标栏（集合 / 历史 / 变量 / Mock / 压测 / WebSocket / 设置）+ 集合侧栏 + 工作区
- 深色 / 浅色双主题，右上角一键切换，默认跟随系统
- 请求区：方法着色胶囊、URL 聚焦光圈、发送按钮带快捷键提示；响应区：状态徽章 + 指标 + 断言结果前置

### 其他
- 本地 Mock Server（按示例响应起本地服务，支持路径模板）
- WebSocket 客户端（ws / wss）
- 代码生成：cURL / JavaScript fetch / Python requests / Java 11 / Go
- CLI：`node cli/pulse-run.mjs <pulse-data.json> --collection 名称 [--junit x.xml]`，退出码可接 CI
- 界面跟随系统深 / 浅色

[0.0.1]: https://github.com/fare-xzy/pulse/releases/tag/v0.0.1
