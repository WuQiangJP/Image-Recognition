# Image Recognition

[English](README.md) | [中文](README.zh-CN.md) | [日本語](README.ja.md)

ブラウザ内で ONNX 異常検出モデルをローカル実行し、異常スコアとヒートマップを表示します。モデルと画像はアップロードされず、クラウド推論やデータベースには依存しません。

デモサイト：<https://ir.darkdragon.me/>

## 検出結果の例

![PatchCore bottle の異常検出結果](docs/images/patchcore-result.png)

実際の PatchCore bottle モデルを Chromium 内でローカル実行し、合成プローブ画像を処理した結果です。異常スコアは `4.3908`、しきい値は `1.9728` です。これは推論とヒートマップの経路を示すものであり、実サンプル上の精度を表すものではありません。

## 使い方

1. [モデル契約](docs/model-contract.md) に従って、`.onnx` モデル 1 つと `.json` 設定ファイル 1 つを用意します。
2. ローカルサーバーを起動します：`npm install && npm run dev`。
3. ページを開き、モデルと設定を選択してから、検査する画像を選択します。
4. 推論はブラウザ内でローカルに実行され、正常／異常の判定、異常スコア、ヒートマップが表示されます。
5. ページを更新または閉じても、アプリケーションがモデル、画像、結果を保持することはありません。

このプロジェクトはモデルを学習しません。独自モデルの準備、上流プロジェクトの学習方法、本サイトで必要な ONNX/JSON 形式については、[学習と形式ガイド](docs/training.md) を参照してください。

ローカル開発 URL：`http://127.0.0.1:8787/`。

合成テストモデルと実際の PatchCore bottle 重みを使って、ブラウザ推論経路を検証済みです。実際の重みは検証用に上流の 2 モデルを 1 つに統合したもので、CC BY-NC-SA 4.0 に基づき非商用の検証にのみ使用しています。これらは本プロジェクトには同梱されておらず、検証結果は実サンプル上の精度を表すものではありません。

## 開発

```bash
npm install
npx playwright install chromium  # 初回のブラウザテスト実行時のみ必要
npm test
npm run test:browser
npm run test:all
npm run check
npm run deploy:dry
npm run dev
```

`npm test` は純粋関数の単体テストを実行します。`npm run test:browser` はローカル静的サーバーと Chromium を起動し、通常の推論、無効な画像からの復帰、契約違反の拒否、ファイルサイズ制限、プライバシー、ストレージ、モバイルレイアウトを検証します。ブラウザテストのフィクスチャは `tests/fixtures/` にあり、敵対的 ONNX モデルは `.venv/bin/python scripts/make_adversarial_models.py` で再生成できます。

テストモデルは `scripts/make_test_model.py` によって `tests/fixtures/` に生成され、公開サイトには含まれません。生成環境は `python3.12 -m venv .venv && .venv/bin/pip install onnx numpy` で作成できます。

## 対応範囲

- 自己完結型の単一 ONNX モデル、静的形状の入力 1 つ、計算入力は最大 4,194,304 ピクセル。
- 入力名と出力名は固定で、異常スコアと異常ヒートマップを出力します。ヒートマップは最大 4,194,304 要素、すべての出力の合計は最大 16,777,216 要素です。
- 追加出力は静的な数値テンソルである必要があり、総要素数の上限に含まれます。プラットフォームが要求する出力はスコアとヒートマップのみです。
- CPU/WASM 推論。カスタム演算子、外部重み、任意 URL の読み込みには対応していません。
- 未知のモデルについて精度や安全性は保証されません。モデルの出所は利用者が確認してください。

## プライバシー

アプリケーションはアップロード API を提供せず、D1/KV/R2/Workers AI を使用しません。localStorage、sessionStorage、IndexedDB、Cache Storage へ自発的に書き込みません。ブラウザがページコードやランタイムの静的アセットをキャッシュする可能性はあり、詳細はページ内の説明を参照してください。

## ライセンス

プロジェクトコードは [MIT License](LICENSE) に基づき提供されます。公開サイトには ONNX Runtime とそのサードパーティ通知が含まれます。詳細は [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) を参照してください。モデルの重みは本プロジェクトに同梱されておらず、各出所プロジェクトの個別ライセンスに従います。
