# ネコだらけ 試遊版

白猫・黒猫パズル「ネコだらけ」の試遊版（Web / iPhone Safari 向け）。
練習5問＋4×4を5問＋5×5を8問＋6×6を4問＝22問。そのあと第23〜25問がハートと稲妻、第26〜28問が隠れた池（tools/make_extra.py で作り、gen.py が後ろにつなげる）＝全28問。続きの第29〜200問は tools/make_more.py が設計書のステージ構成の順に作る（more.json）。第201〜500問は tools/make_rand.py が「ランダム」の決まり（大きい池・変形・印・隠れた池を混ぜる、同じ種類は2回まで、むずかしいのあとはやさしい）で作る（rand.json）。

## ファイル
- `index.html` `style.css` `app.js` … 本体
- `puzzles.js`（アプリが読む）/ `puzzles.json`（同じ中身）… 問題データ
- `tools/gen.py` … 問題の生成器。`python3 tools/gen.py [seed]` で作り直し
- `sw.js` `manifest.webmanifest` … ホーム画面に追加したとき・オフライン用
- `assets/` … アプリ用フォルダからコピーした画像と音

## 作者用
- `?q=5` を付けて開くと第5問へ飛べる（例 `https://…/?q=5`）
- `?reset` を付けて開くと、その端末の記録を消して第1問から（案内も最初から）
- ログは せってい → ログを見る → ぜんぶコピー
- 中身を更新したら `sw.js` の VERSION と、index.html の `?v=` を上げる（古いキャッシュが残らないように）
