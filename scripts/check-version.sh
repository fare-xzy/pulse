#!/usr/bin/env bash
# 发版时校验：tag（去掉前缀 v）= Cargo.toml = tauri.conf.json = package.json = cli/package.json
set -euo pipefail
TAG="${1:?用法: scripts/check-version.sh v0.0.1}"
VER="${TAG#v}"
CARGO_VER=$(grep -m1 '^version' src-tauri/Cargo.toml | sed -E 's/.*"([^"]+)".*/\1/')
CONF_VER=$(python3 -c "import json;print(json.load(open('src-tauri/tauri.conf.json'))['version'])")
PKG_VER=$(python3 -c "import json;print(json.load(open('package.json'))['version'])")
CLI_VER=$(python3 -c "import json;print(json.load(open('cli/package.json'))['version'])")
echo "tag=$VER  Cargo.toml=$CARGO_VER  tauri.conf.json=$CONF_VER  package.json=$PKG_VER  cli/package.json=$CLI_VER"
bad=0
for pair in "Cargo.toml:$CARGO_VER" "tauri.conf.json:$CONF_VER" "package.json:$PKG_VER" "cli/package.json:$CLI_VER"; do
  name="${pair%%:*}"; got="${pair#*:}"
  if [ "$got" != "$VER" ]; then
    echo "::error file=$name::版本号不一致：tag 是 $VER，$name 写的是 $got"
    bad=1
  fi
done
exit $bad
