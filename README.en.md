<div align="center">

# Pulse

**A local-first desktop API client & testing tool** — a lightweight alternative to Postman.

Tauri 2 · Rust · vanilla JavaScript (no framework, no bundler) · all data in a single JSON file

[![CI](https://github.com/fare-xzy/pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/fare-xzy/pulse/actions/workflows/ci.yml)
[![CodeQL](https://github.com/fare-xzy/pulse/actions/workflows/codeql.yml/badge.svg)](https://github.com/fare-xzy/pulse/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/fare-xzy/pulse?include_prereleases&label=release)](https://github.com/fare-xzy/pulse/releases)
[![License](https://img.shields.io/github/license/fare-xzy/pulse?color=0fae86)](LICENSE)

<img src="docs/screenshots/ui-light.png" width="860" alt="Pulse light theme">
<img src="docs/screenshots/ui-dark.png" width="860" alt="Pulse dark theme">

[中文](README.md) · English

</div>

## Features

- **Requests**: any HTTP method, URL ⇄ query params sync, multi-tab; headers table / bulk edit; body as JSON, GraphQL, plain text, urlencoded, multipart (text + files), binary; auth: inherit / Bearer / Basic / Digest / API key / OAuth2 (client credentials + authorization code); timeout, redirects, TLS verify toggle, proxy, mTLS client cert, custom CA
- **Scripts & assertions**: pre-request and test scripts with `pm.*` / `pm.test` / `pm.expect` / `pm.response` / `pm.sendRequest` (async/await supported), collection & folder level inheritance
- **Collection Runner**: iterations, concurrency, delay, stop-on-failure, CSV/JSON data files, diff against previous run, JUnit / JSON / HTML reports
- **Collections & data**: nested folders, drag & drop, search; import Postman v2.1 / OpenAPI 3 / Swagger / HAR / cURL / .env; export Postman v2.1 / Markdown / HTML docs; global / collection / environment variables + dynamic `{{$guid}}`-style vars; cookie jar
- **Extras**: local Mock Server, WebSocket client (`ws://` / `wss://`), load testing (virtual users, RPS, P50/P90/P95/P99, status & error distribution), code generation (cURL / fetch / Python / Java / Go), scheduled in-app monitors, dark & light themes
- **CLI**: `node cli/pulse-run.mjs <pulse-data.json> --collection <name> --junit report.xml` — exit codes fit CI

## Download

Grab the installer from [Releases](https://github.com/fare-xzy/pulse/releases):

| Platform | Asset |
| --- | --- |
| macOS Apple Silicon | `Pulse_<ver>_aarch64.dmg` |
| macOS Intel | `Pulse_<ver>_x64.dmg` |
| Windows | `Pulse_<ver>_x64-setup.exe` / `.msi` |
| Linux | `.deb` / `.rpm` / `.AppImage` |

Builds are unsigned; on first launch use right-click → Open (macOS) or "More info → Run anyway" (Windows).

## Development

Requires Rust stable, Node 20+, and `cargo install tauri-cli --version "^2"`.

```bash
npm ci
cd src-tauri && cargo tauri dev     # frontend assets are embedded at build time; restart after editing src/
npm test                            # jsdom smoke + pure-function tests
cargo fmt --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --lib --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --lib
cargo tauri build                   # bundles (dmg / msi / deb …)
```

Design mockups live in `design/`; a browser-only preview harness is `design/preview-live.html`
(`python3 -m http.server 8787` → http://127.0.0.1:8787/design/preview-live.html).

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution workflow and [docs/ROADMAP.md](docs/ROADMAP.md) for the plan.

## License

[MIT](LICENSE)
