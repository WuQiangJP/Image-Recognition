"""Generate a tiny deterministic ONNX anomaly model for end-to-end tests.

Input: float32 [1,3,8,8] in [0,1].
Outputs:
  anomaly_score: [1] = mean over all pixels/channels
  anomaly_map:   [1,1,8,8] = mean over channels per pixel
No training or external weights; this is only a plumbing fixture.
"""
from pathlib import Path
import onnx
from onnx import helper, TensorProto

root_dir = Path(__file__).resolve().parent.parent
out = root_dir / "tests" / "fixtures" / "tiny-anomaly.onnx"
out.parent.mkdir(parents=True, exist_ok=True)
root = helper.make_tensor_value_info("image", TensorProto.FLOAT, [1, 3, 8, 8])
score = helper.make_tensor_value_info("anomaly_score", TensorProto.FLOAT, [1])
amap = helper.make_tensor_value_info("anomaly_map", TensorProto.FLOAT, [1, 1, 8, 8])
shape = helper.make_tensor("score_shape", TensorProto.INT64, [1], [1])
nodes = [
    helper.make_node("ReduceMean", ["image"], ["score4"], axes=[1, 2, 3], keepdims=1),
    helper.make_node("Reshape", ["score4", "score_shape"], ["anomaly_score"]),
    helper.make_node("ReduceMean", ["image"], ["anomaly_map"], axes=[1], keepdims=1),
]
graph = helper.make_graph(nodes, "tiny_anomaly", [root], [score, amap], [shape])
model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 13)])
model.ir_version = 8
onnx.checker.check_model(model)
onnx.save(model, out)
print(out, out.stat().st_size)