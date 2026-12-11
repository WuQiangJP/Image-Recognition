# 模型训练与导出说明

本项目**不训练模型**，也不提供可直接使用的“未训练模型”文件。检测平台只负责加载符合契约的 ONNX 模型并在浏览器内推理。

训练在上游项目、用户本地电脑或 Colab/Kaggle 等外部环境中完成。训练完成后，需要把模型和配置整理成本站要求的格式。

## 一、模型从哪来

有两种来源。

### 1. 直接使用公开演示模型

用于快速体验检测和热图。模型由上游作者训练或拟合，本站不参与训练。

参考项目：

- [PatchCore 浏览器 ONNX 权重](https://huggingface.co/yandyassine/patchcore-mvtec-ad)
- [对应 GitHub 代码](https://github.com/yandouziyassine/COMPUTER-VISION-PROJECT-LIBRARY)
- 权重许可：CC BY-NC-SA 4.0，仅限非商业使用
- 上游模型拆分为骨干模型和每类别 kNN 模型，约 100 MB
- 预处理为“缩放短边到 256 + 中心裁剪 224”；本站可通过 `preprocessing.resize` 配置该方式
- 上游模型有两个 ONNX 文件，输出也分成特征、热图和分数，**不能直接作为本站单模型契约加载**；必须重新包装为单个模型并核对预处理

### 2. 使用上游项目训练自己的模型

推荐以 [Anomalib](https://github.com/open-edge-platform/anomalib) 2.9.1 作为训练和导出工具。代码许可为 Apache-2.0。

```bash
pip install "anomalib[cpu]==2.9.1"
```

GPU 环境请按官方文档选择对应的 CUDA extra；本项目不执行训练，也不把 Anomalib 作为运行依赖。

Anomalib 支持多种异常检测模型。对当前“正常样品检测、浏览器热图展示”的目标，优先考虑：

| 模型 | 特点 | 适合环境 |
|---|---|---|
| PatchCore | 不需要梯度训练，提取正常特征并建立特征库 | CPU 也能做，图片多时仍较慢 |
| EfficientAD-S | 学生-教师训练，轻量、推理快 | 建议 GPU，Colab T4 单类别约 1 至 3 小时 |
| PaDiM | 结构较简单，适合先做兼容性试验 | CPU 可尝试，效果需实测 |

## 二、数据准备

异常检测通常采用“只学习正常样品”的方式：

```text
sample/
└─ bottle/
   ├─ train/
   │  └─ good/        # 只放正常样品
   ├─ test/
   │  ├─ good/
   │  └─ defect_type/ # 用于验证，不参与训练
   └─ ground_truth/   # 缺陷区域掩码，可选
```

要求：

- 同一类别使用固定的相机、光照、距离和背景；
- 训练集只放正常样品；
- 正常样品需要覆盖允许的外观波动，不要只放最标准的几张；
- 验证集必须包含已知不良品，用于确定阈值和评估漏检率；
- 不要把 MVTec AD 原始图片直接提交到公开仓库，数据和模型权重需要分别核对许可。

MVTec AD 官方页面：<https://www.mvtec.com/company/research/datasets/mvtec-ad>。其数据许可为非商业用途；商用场景应使用自己的合法数据或确认许可的数据集。

## 三、上游训练方式

### PatchCore

PatchCore 主要不是反向传播训练，而是执行一次正常样品特征提取和特征库构建。

```python
from anomalib.data import MVTecAD
from anomalib.engine import Engine
from anomalib.models import Patchcore

datamodule = MVTecAD(root="./datasets/MVTecAD", category="bottle")
model = Patchcore()
engine = Engine(max_epochs=1, accelerator="cpu")
engine.fit(model=model, datamodule=datamodule)
```

实际参数、类别和 Anomalib 版本以当前安装版本的文档为准：

- <https://anomalib.readthedocs.io/en/latest/markdown/get_started/anomalib.html>
- <https://anomalib.readthedocs.io/en/latest/markdown/guides/reference/cli>

### EfficientAD-S

EfficientAD 需要训练学生和自编码器。官方论文说明使用 70,000 iterations；Anomalib 提供实现和预训练教师权重。

```text
GPU: 建议使用 Colab/Kaggle 等外部 GPU 环境
单类别: 约 1 至 3 小时端到端，包含数据准备和导出
```

上游实现和权重：

- <https://github.com/nelson1425/EfficientAD>
- <https://github.com/open-edge-platform/anomalib>
- 预训练教师权重许可仍在澄清中：<https://github.com/open-edge-platform/anomalib/issues/3710>

如果只做学习和公开演示，可以按上游许可使用并标注来源；不要把预训练权重说成许可已完全澄清的商用资产。

## 四、导出 ONNX

Anomalib 支持导出 ONNX，导出时通常需要静态输入尺寸：

```python
engine.export(
    model=model,
    export_type="onnx",
    ckpt_path="path/to/model.ckpt",
    input_size=(256, 256),
)
```

具体导出参数以当前 Anomalib 文档为准：

- <https://anomalib.readthedocs.io/en/latest/markdown/guides/reference/deploy>

**重要：上游默认导出的 ONNX 不一定符合本站契约。** 当前项目不提供自动转换器，模型作者需要自己确认或调整输入输出名称、形状和预处理。平台不会为了兼容未知模型而放宽校验。

Anomalib 2.9.1 的导出输出名称来自模型输出字段，常见名称包括 `pred_score`、`pred_label`、`anomaly_map` 和 `pred_mask`，并可能包含多个输出。把本站 JSON 的 `outputs.score` 和 `outputs.map` 指向实际存在的两个输出，例如：

```json
"outputs": {
  "score": "pred_score",
  "map": "anomaly_map"
}
```

未配置的额外输出不会被读取，但仍必须满足：静态形状、数值张量、每个额外输出计入总元素预算；平台只请求 `pred_score` 和 `anomaly_map`。建议导出时移除不需要的输出，减少模型体积和运行时开销。所有输出合计最多 16,777,216 元素，异常热图最多 4,194,304 元素。必须确认：

- `pred_score` 的实际形状是 `[1]` 或 `[1,1]`；
- `anomaly_map` 的实际形状是 `[1,1,H,W]` 或 `[1,H,W]`；
- 模型输入是静态 `[1,3,H,W]`、`float32`；
- 上游预处理与本站配置的 `mean`、`std` 和缩放方式一致。

## 五、本站需要的文件格式

需要两个本地文件：

```text
model.onnx
model.json
```

### model.onnx

- 单个自包含 ONNX 文件；
- 模型只有一个输入，类型 `float32`；
- 输入形状 `[1, 3, H, W]`，H、W 为静态正整数；
- 输入通道顺序 RGB；
- 一个异常分数输出；
- 一个异常热图输出；
- 不引用外部权重文件；
- 不使用用户自定义算子。

### model.json

```json
{
  "format": "image-recognition-anomaly",
  "version": 1,
  "input": {
    "name": "image",
    "shape": [1, 3, 256, 256]
  },
  "preprocessing": {
    "mean": [0.485, 0.456, 0.406],
    "std": [0.229, 0.224, 0.225],
    "resize": { "mode": "short-side-center-crop", "shortSide": 256 }
  },
  "outputs": {
    "score": "anomaly_score",
    "map": "anomaly_map"
  },
  "threshold": 0.35
}
```

字段含义：

| 字段 | 要求 |
|---|---|
| `format` | 固定为 `image-recognition-anomaly` |
| `version` | 固定为 `1` |
| `input.name` | 必须与 ONNX 输入名称一致 |
| `input.shape` | 必须是静态 `[1,3,H,W]` |
| `preprocessing.mean` | 三个通道的归一化均值 |
| `preprocessing.std` | 三个通道的归一化标准差 |
| `preprocessing.resize` | 可选；`direct` 或 `short-side-center-crop`，省略时为 `direct` |
| `outputs.score` | ONNX 异常分数输出名称 |
| `outputs.map` | ONNX 热图输出名称 |
| `threshold` | 独立验证后确定的异常判定阈值 |

PatchCore 的 224×224 模型应配置：

```json
"resize": { "mode": "short-side-center-crop", "shortSide": 256 }
```

如果训练时直接缩放到模型尺寸，则使用 `{ "mode": "direct" }` 或省略该字段。预处理不一致可能造成正常样品误报。

完整规范见 [模型契约](model-contract.md)。

## 六、导出后检查

在把模型加载到本站之前，至少检查：

1. ONNX 输入名称和静态形状与配置一致；
2. 只使用 float32 输入；
3. 分数输出可以被读取为单个有限数值；
4. 热图输出是二维或带批次/通道维度的二维热图；
5. 分数和热图没有 NaN 或 Infinity；
6. 预处理与训练时完全一致；
7. 阈值来自独立验证集，而不是只看训练集；
8. 用浏览器实际加载一次模型，确认没有外部权重和外部请求。

不满足这些条件时，平台会拒绝加载或推理，这是预期行为。

## 七、许可与展示

如果使用 MVTec AD 或基于它生成的模型：

- 代码、权重、数据集许可必须分别记录；
- 仓库不能只写一个 MIT 就覆盖非商业权重；
- 模型卡和页面必须保留来源、署名、非商业限制；
- 不要把“公开可见”写成“可商用”；
- 训练在外部环境完成时，README 应如实说明训练环境、版本和命令。

本项目自身的平台代码不包含第三方模型权重。用户自行提供的模型由用户负责其来源、许可和准确性。