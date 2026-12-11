# 第三方许可

本项目自身的代码使用 [MIT License](LICENSE)。

发布目录包含 `onnxruntime-web` 1.31.1 的 JavaScript 和 WASM 运行时：

- 项目：ONNX Runtime
- 版权：Copyright (c) Microsoft Corporation
- 许可：MIT License
- 完整许可：[licenses/ONNXRUNTIME-LICENSE.txt](licenses/ONNXRUNTIME-LICENSE.txt)
- 第三方声明：[licenses/ONNXRUNTIME-THIRD-PARTY-NOTICES.txt](licenses/ONNXRUNTIME-THIRD-PARTY-NOTICES.txt)

构建依赖 `esbuild` 仅在开发期使用，不进入发布目录。其许可见 `node_modules/esbuild/LICENSE.md`。

本项目不包含第三方模型权重。用户或演示模型来自上游项目时，模型权重适用其各自的许可和数据使用条件，不因本项目代码使用 MIT 而改变。

公开演示 PatchCore 权重由 MVTec AD 派生，遵循 CC BY-NC-SA 4.0，仅限非商业使用。详见 [docs/training.md](docs/training.md)。

## README 示例截图

- 文件：`docs/images/patchcore-result.png`
- 输入样品：MVTec AD Bottle `test/broken_large/000.png`
- 样品来源：[MVTec AD](https://www.mvtec.com/company/research/datasets/mvtec-ad)
- 模型来源：[yandyassine/patchcore-mvtec-ad](https://huggingface.co/yandyassine/patchcore-mvtec-ad)
- 署名：MVTec GmbH（MVTec AD 数据集）；yandyassine（上述 PatchCore 模型仓库作者）
- 修改方式：从线上站点检测结果区截取，并包含模型生成的热图叠加
- 许可：[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
- 使用限制：仅限非商业用途；再分发本截图时须保留署名、许可链接和相同方式共享要求

完整数据集和模型权重不随本项目分发。