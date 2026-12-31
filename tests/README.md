# Pulse 测试

- `node tests/smoke.cjs` — jsdom 冒烟（渲染 / 发送 / 断言 / 导入 / 保存，mock `__TAURI__`）
- `node tests/script.test.mjs` — pm.* / expect / 变量作用域 / Runner 解析 / 报告导出
- `node tests/codegen.test.mjs` — 代码生成（cURL/JS/Python/Java/Go）
- `node tests/import.test.mjs` — OpenAPI / HAR / cURL 导入
- `node tests/postman.test.mjs` — Postman v2.1 导入导出映射 + roundtrip
- `node tests/cli.test.mjs` — CLI 端到端（本地 http server + spawn）
- `node tests/load.test.mjs` — 压测统计（百分位/汇总/HTML 报告）
- `cd src-tauri && cargo test --offline --lib` — HTTP 客户端（multipart/binary/JSON/错误路径）+ Mock Server 单测

冒烟依赖 `Tool Box/node_modules/jsdom`（绝对路径在 smoke.cjs 顶部），路径变了改一处即可。
