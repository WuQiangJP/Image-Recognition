"""Regenerate the small ONNX fixtures used by browser integration tests.

These models are deliberately invalid for the platform contract. They are test
inputs, not usable anomaly detectors, and must never be placed in public/.
"""
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tests" / "fixtures" / "adversarial"
OUT.mkdir(parents=True, exist_ok=True)


def value_info(name, shape, dtype=TensorProto.FLOAT):
    return helper.make_tensor_value_info(name, dtype, shape)


def save_model(name, nodes, inputs, outputs, initializers):
    graph = helper.make_graph(nodes, name, inputs, outputs, initializers)
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 13)])
    model.ir_version = 8
    onnx.checker.check_model(model)
    path = OUT / f"{name}.onnx"
    onnx.save(model, path)
    print(path.relative_to(ROOT), path.stat().st_size)


def score_nodes(source="image"):
    return [
        helper.make_node("ReduceMean", [source], ["score4"], axes=[1, 2, 3], keepdims=1),
        helper.make_node("Reshape", ["score4", "score_shape"], ["anomaly_score"]),
    ]


def map_node(source="image"):
    return helper.make_node("ReduceMean", [source], ["anomaly_map"], axes=[1], keepdims=1)


def score_shape_initializer():
    return helper.make_tensor("score_shape", TensorProto.INT64, [1], [1])


save_model(
    "dynamic-input",
    score_nodes() + [map_node()],
    [value_info("image", ["batch", 3, "height", "width"])],
    [value_info("anomaly_score", [1]), value_info("anomaly_map", [1, 1, 8, 8])],
    [score_shape_initializer()],
)

save_model(
    "oversized-score",
    [
        helper.make_node("ReduceMean", ["image"], ["score4"], axes=[1, 2, 3], keepdims=1),
        helper.make_node("Reshape", ["score4", "score_shape"], ["score1"]),
        helper.make_node("Concat", ["score1"] * 4, ["anomaly_score"], axis=0),
        map_node(),
    ],
    [value_info("image", [1, 3, 8, 8])],
    [value_info("anomaly_score", [4]), value_info("anomaly_map", [1, 1, 8, 8])],
    [score_shape_initializer()],
)

save_model(
    "extra-input",
    [
        helper.make_node("Gather", ["extra", "idx"], ["picked"]),
        helper.make_node("Reshape", ["picked", "shape"], ["anomaly_score"]),
        helper.make_node("ReduceMean", ["extra"], ["anomaly_map"], axes=[1], keepdims=1),
    ],
    [value_info("image", [1, 3, 8, 8]), value_info("extra", [1, 3, 8, 8])],
    [value_info("anomaly_score", [1]), value_info("anomaly_map", [1, 1, 8, 8])],
    [
        numpy_helper.from_array(np.array([0, 0, 0], dtype=np.int64), "idx"),
        numpy_helper.from_array(np.array([1], dtype=np.int64), "shape"),
    ],
)


def save_tile_model(name, map_repeats, extra_repeats=None):
    nodes = score_nodes()
    outputs = [value_info("anomaly_score", [1]), value_info("anomaly_map", [1, 1, 8, 8])]
    initializers = [score_shape_initializer()]
    if extra_repeats is None:
        nodes.append(helper.make_node("ReduceMean", ["image"], ["map8"], axes=[1], keepdims=1))
        nodes.append(helper.make_node("Tile", ["map8", "repeats"], ["anomaly_map"]))
        outputs[1] = value_info("anomaly_map", [1, 1, 65536, 65536])
        initializers.append(numpy_helper.from_array(np.array(map_repeats, dtype=np.int64), "repeats"))
    else:
        nodes.append(map_node())
        nodes.append(
            helper.make_node(
                "Tile",
                ["anomaly_map", "repeats"],
                ["unused_big_output"],
            )
        )
        outputs.append(
            value_info(
                "unused_big_output",
                [1, 1, 8 * extra_repeats[2], 8 * extra_repeats[3]],
            )
        )
        initializers.append(numpy_helper.from_array(np.array(extra_repeats, dtype=np.int64), "repeats"))
    save_model(
        name,
        nodes,
        [value_info("image", [1, 3, 8, 8])],
        outputs,
        initializers,
    )


save_tile_model("huge-map-tile", [1, 1, 8192, 8192])
save_tile_model("huge-extra", [1, 1, 8192, 8192], [1, 1, 8192, 8192])
save_tile_model("extra-output", [1, 1, 128, 128], [1, 1, 128, 128])

weight = numpy_helper.from_array(np.ones((1, 3, 1, 1), dtype=np.float32), "weight")
nodes = [
    helper.make_node("Mul", ["image", "weight"], ["scaled"]),
    helper.make_node("ReduceMean", ["scaled"], ["score4"], axes=[1, 2, 3], keepdims=1),
    helper.make_node("Reshape", ["score4", "score_shape"], ["anomaly_score"]),
    helper.make_node("ReduceMean", ["scaled"], ["anomaly_map"], axes=[1], keepdims=1),
]
graph = helper.make_graph(
    nodes,
    "external-data",
    [value_info("image", [1, 3, 8, 8])],
    [value_info("anomaly_score", [1]), value_info("anomaly_map", [1, 1, 8, 8])],
    [weight, score_shape_initializer()],
)
model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 13)])
model.ir_version = 8
onnx.checker.check_model(model)
external_path = OUT / "external.onnx"
onnx.save_model(
    model,
    external_path,
    save_as_external_data=True,
    all_tensors_to_one_file=True,
    location="weights.bin",
    size_threshold=0,
)
print(external_path.relative_to(ROOT), external_path.stat().st_size)
print((OUT / "weights.bin").relative_to(ROOT), (OUT / "weights.bin").stat().st_size)
