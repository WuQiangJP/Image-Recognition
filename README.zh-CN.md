# Image Recognition

[English](README.md) | [中文](README.zh-CN.md) | [日本語](README.ja.md)

在浏览器本地运行 ONNX 异常检测模型，显示异常分数和热图。模型和图片不上传，不依赖云端推理或数据库。

在线演示：<https://ir.darkdragon.me/>

## 检测效果示例

![PatchCore bottle 异常检测结果](docs/images/patchcore-result.png)

真实 PatchCore bottle 模型在 Chromium 中本地推理合成探针图。异常分数为 `4.3908`，阈值为 `1.9728`。此图用于展示推理与热图链路，不代表真实样品准确率。

## 使用方式

1. 按 [模型契约](docs/model-contract.md) 准备一个 `.onnx` 模型和一个 `.json` 配置。
2. 启动本地服务：`npm install && npm run dev`。
3. 打开页面，先选择模型和配置，再选择待检图片。
4. 页面在本地完成推理，显示正常/异常判定、异常分数和热图。
5. 刷新或关闭页面后，模型、图片和结果均不会由应用保留。

本站不训练模型。准备自己的模型、上游训练方式和本站所需的 ONNX/JSON 格式，见 [训练与格式说明](docs/training.md)。

本地开发地址：`http://127.0.0.1:8787/`。

当前已验证合成测试模型和真实 PatchCore bottle 权重的浏览器推理链路。真实权重由上游双模型合并为单模型，许可为 CC BY-NC-SA 4.0，仅用于非商业验证，未随项目分发；其结果不代表真实样品准确率。

## 开发

```bash
npm install
npx playwright install chromium  # 仅首次运行浏览器测试时需要
npm test
npm run test:browser
npm run test:all
npm run check
npm run deploy:dry
npm run dev
```

`npm test` 运行纯函数单元测试；`npm run test:browser` 会启动本地静态服务，并在 Chromium 中验证正常推理、无效图片恢复、契约拒绝、超限文件、隐私、存储和移动端布局。浏览器测试夹具位于 `tests/fixtures/`，对抗 ONNX 模型可用 `.venv/bin/python scripts/make_adversarial_models.py` 重新生成。

测试模型由 `scripts/make_test_model.py` 生成到 `tests/fixtures/`，不进入发布目录。生成环境可用 `python3.12 -m venv .venv && .venv/bin/pip install onnx numpy`。

## 支持范围

- 单文件 ONNX 模型，单个静态形状输入，计算输入最多 4,194,304 像素。
- 固定输入输出名称，异常分数和异常热图两类输出；热图最多 4,194,304 元素，所有输出合计最多 16,777,216 元素。
- 额外输出必须是静态数值张量并计入总元素预算；平台只请求分数和热图。
- CPU/WASM 推理；不支持用户自定义算子、外部权重、任意 URL 加载。
- 不保证未知模型的准确率或安全性；模型来源由用户自行核对。

## 隐私

应用不提供上传端点，不使用 D1/KV/R2/Workers AI，不主动写入 localStorage、sessionStorage、IndexedDB 或 Cache Storage。浏览器仍可能缓存网页代码和运行时静态资源，详见页面说明。

## 许可

本项目代码使用 [MIT License](LICENSE)。发布面包含的 ONNX Runtime 及其第三方声明见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。模型权重不随本项目分发，适用其来源项目的单独许可。
