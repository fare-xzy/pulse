# 脉搏 · Pulse

轻量、纯本地的接口测试工具（Postman 的顺手的替代品）。Tauri 2 + 原生 JS，无框架、无构建步骤。

## 功能

- 请求：GET / POST / PUT / PATCH / DELETE / HEAD / OPTIONS，URL 查询参数自动同步，Headers 表，Body（JSON / 纯文本 / urlencoded 表单），Auth（Bearer / Basic）
- 响应：状态码 / 耗时 / 大小 / Content-Type，JSON 自动美化 + 高亮，响应头，Cookies，二进制十六进制预览
- 集合：把请求存进分组，左栏树形展示，点开即用
- 历史：自动记录最近 300 次请求，点一下回填
- 环境变量：`{{变量名}}` 在 URL / Header / Body 自动替换，多环境切换
- 多标签页（⌘T 新建，⌘↵ 发送，⌘S 保存）
- 设置：超时、跟随重定向、HTTPS 证书校验开关（自签名 / 内网站点）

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
