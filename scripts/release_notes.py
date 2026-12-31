#!/usr/bin/env python3
"""从 CHANGELOG.md 里抽取某个 tag 对应的更新说明（给 GitHub Release 用）。

用法：
  python3 scripts/release_notes.py v0.0.1            # 打印 Markdown 说明
  python3 scripts/release_notes.py v0.0.1 --output notes.md
  python3 scripts/release_notes.py v0.0.1 --github-output   # 写成 notes<<EOF… 供 $GITHUB_OUTPUT 用
"""
import os
import re
import sys


def extract(tag: str) -> str:
    ver = tag.lstrip("v")
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    text = open(os.path.join(root, "CHANGELOG.md"), encoding="utf-8").read()
    m = re.search(r"^## \[%s\][^\n]*\n(.*?)(?=^## \[|\Z)" % re.escape(ver), text, re.S | re.M)
    body = m.group(1).strip() if m else ""
    if not body:
        body = f"详见 [CHANGELOG.md](https://github.com/fare-xzy/pulse/blob/main/CHANGELOG.md)。"
    download = (
        "\n\n---\n\n### 下载\n\n"
        "| 平台 | 安装包 |\n| --- | --- |\n"
        f"| macOS Apple Silicon（M 系列） | `Pulse_{ver}_aarch64.dmg` |\n"
        f"| macOS Intel | `Pulse_{ver}_x64.dmg` |\n"
        f"| Windows | `Pulse_{ver}_x64-setup.exe` / `Pulse_{ver}_x64_en-US.msi` |\n"
        f"| Linux | `.deb` / `.rpm` / `.AppImage` |\n"
    )
    return body + download


def main() -> None:
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    tag = sys.argv[1]
    notes = extract(tag)
    if "--github-output" in sys.argv:
        print("notes<<__PULSE_NOTES_EOF__")
        print(notes)
        print("__PULSE_NOTES_EOF__")
        return
    if "--output" in sys.argv:
        out = sys.argv[sys.argv.index("--output") + 1]
        open(out, "w", encoding="utf-8").write(notes + "\n")
        print(f"wrote {out} ({len(notes)} chars)")
        return
    print(notes)


if __name__ == "__main__":
    main()
