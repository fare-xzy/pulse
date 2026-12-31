# 安全策略

## 报告漏洞

请不要在公开 Issue 里贴漏洞细节。直接到 GitHub 提交 **Private vulnerability reporting**（仓库 Security 页 → Report a vulnerability），或发邮件给仓库 owner。

请说明：影响版本、复现步骤、可能造成的影响。

## 范围说明

Pulse 是本地桌面工具，不联网同步任何数据：

- 数据存在本机 `pulse-data.json`（集合、环境变量、历史、Cookie），**密码 / token / 客户端证书路径都在这个文件里**——别把它提交到公开仓库
- 唯一的对外连接是你自己发起的请求、OAuth2 授权、WebSocket、以及「检查更新」（访问本仓库 GitHub Releases API）
- 各种脚本（前置脚本 / 测试脚本）在本地用 JS 引擎执行，没有沙箱隔离，导入**来源不明**的收藏集前请先看脚本
