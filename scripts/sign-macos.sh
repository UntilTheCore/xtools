#!/usr/bin/env bash
# xtools macOS ad-hoc 签名脚本（兜底用）。
#
# 正常流程不需要本脚本：`npm run package:mac` 会在构建期做 ad-hoc 签名
# （electron-builder.yml 的 mac.identity: "-"），DMG 内的 .app 已经是签名过的。
# 仅在需要重新签名时使用，例如手工改动了解包 / 挂载出来的 .app。
#
# 用法（只能在 macOS 上运行，依赖系统自带的 codesign）：
#   bash scripts/sign-macos.sh                          # 重新签名 release/mac*/xtools.app
#   bash scripts/sign-macos.sh release/mac/xtools.app   # 重新签名指定应用
#
# 作用：对传入的 .app 执行 `codesign --force --deep --sign -`（ad-hoc 自签名）。
#
# 限制：
#   - ad-hoc 签名不含开发者身份，首次启动仍需右键 → 打开。
#   - 签名只作用于传入的 .app 目录；已生成的 DMG 内容不会因此改变，需要重新打包才会带上新签名。
#   - 公开分发前必须改用 Developer ID Application 证书签名，并完成 Apple 公证（notarization）。
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "错误：只能在 macOS 上运行（需要系统自带的 codesign）。" >&2
  exit 1
fi

apps=()
if [[ $# -gt 0 ]]; then
  apps=("$@")
else
  # electron-builder 的 mac 产物目录：release/mac（x64）与 release/mac-arm64（arm64）
  for app in release/mac*/xtools.app; do
    if [[ -d "$app" ]]; then
      apps+=("$app")
    fi
  done
fi

if [[ ${#apps[@]} -eq 0 ]]; then
  echo "错误：未找到 .app，请先执行 npm run package:mac，或显式传入 .app 路径。" >&2
  exit 1
fi

for app in "${apps[@]}"; do
  echo "==> 重新 ad-hoc 签名：$app"
  codesign --force --deep --sign - "$app"
  echo "==> 校验签名：$app"
  if ! codesign --verify --deep --strict --verbose=2 "$app"; then
    echo "警告：签名校验未通过，请检查上面的输出。" >&2
  fi
done

echo "完成：已对 ${#apps[@]} 个应用重新执行 ad-hoc 签名（未做公证）。"
echo "提示：DMG 内的 .app 已在构建期完成 ad-hoc 签名（mac.identity: \"-\"），本脚本仅用于重新签名解包 / 挂载后的 .app。"
echo "提示：公开分发前必须使用 Developer ID Application 证书签名并完成 Apple 公证。"
