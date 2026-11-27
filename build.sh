#!/bin/sh
# 把 src/ 組成單一檔案 index.html
cd "$(dirname "$0")"
{ printf '<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}img{max-width:100%%}[hidden]{display:none!important}</style></head><body>\n'; cat src/ui.html; printf '<script type="application/json" id="snapdata">'; cat src/snapshot.json; printf '</script>\n<script>\n'; cat src/core.js src/app.js src/intraday.js; printf '</script>\n</body></html>\n'; } > index.html
