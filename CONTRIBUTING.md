# 参与贡献

感谢想帮 Pulse 改进！这个项目很小，流程也尽量简单。

## 提 Issue

- Bug：用仓库的 Issue 模板，写清 **版本 + 系统 + 复现步骤 + 报错原文**
- 功能建议：先说场景（想解决什么问题），再谈怎么做
- 贴日志 / 请求配置前**去掉 token、密码、内网地址**

## 提 PR

1. Fork → 新建分支（`fix/xxx`、`feat/xxx`）
2. 改代码：
   - 前端在 `src/`，纯 ES module，无打包，改完直接刷新 / 重启 dev 窗口
   - 后端在 `src-tauri/src/`
3. 本地自查（跟 CI 一致）：

   ```bash
   npm install
   npm test
   cargo fmt --manifest-path src-tauri/Cargo.toml
   cargo clippy --manifest-path src-tauri/Cargo.toml --lib --all-targets -- -D warnings
   cargo test --manifest-path src-tauri/Cargo.toml --lib
   ```

4. 写清楚 PR 描述：改了什么、怎么测的（模板会自动带出来）
5. 等 CI 绿 + owner 审核（`main` 有保护，需要 1 个 approve + CI 通过才能合，合并方式固定 squash）

## 加/改请求字段的坑

新增一个请求字段要同时改三处：`src/store.js:newRequest()`、`src/main.js:recipeOf()`、`src/run.js:buildRequest`；如果是 Rust 侧 `RequestArgs` 的字段，还要同步 `http.rs` 里 `#[cfg(test)]` 的测试字面量（编译会提醒）。

## 提交信息

用 `feat:` / `fix:` / `docs:` / `ci:` / `chore:` 前缀；发版 Commit 用 `chore(release): vX.Y.Z`。

## 发版（只有维护者）

1. 改版本号：`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`package.json`、`cli/package.json`
2. `CHANGELOG.md` 顶上加 `## [X.Y.Z] - YYYY-MM-DD` 段
3. 提交 → `git tag -a vX.Y.Z -m "..." && git push origin vX.Y.Z`
4. Release workflow 会校验版本一致性、从 CHANGELOG 取更新说明、三平台打包并发布
