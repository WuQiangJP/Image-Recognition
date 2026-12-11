# Image Recognition

浏览器本地异常检测平台。用户加载自己准备的单文件 ONNX 模型与配置，选择待检图片，在浏览器内完成推理并查看异常分数和热图。

## 核心边界

- 模型和图片只在当前浏览器的内存中处理，不上传、不落应用存储。
- Cloudflare 仅托管静态资源；不使用 D1、KV、R2、Workers AI 或服务端检测 API。
- 不提供模型训练、校准、托管、分享或公共模型库；`docs/training.md` 只说明上游训练方式和本站所需格式，不包含训练实现。
- 不保存历史、统计和账号数据。
- 不启用全局 `run_worker_first`，避免静态请求消耗 Workers 免费额度。
- 不承诺任意 ONNX 模型可运行；只支持 `docs/model-contract.md` 定义的契约，模型必须只有一个输入，输出总元素数受限。
- 预处理必须与训练一致；配置支持 `direct` 和 `short-side-center-crop`，省略时为 `direct`。
- 图片仅支持 PNG、JPEG、WebP、GIF；解码前校验文件头尺寸，原始图像与预处理中间图像分别受像素预算限制。
- 浏览器可能缓存页面代码、运行时和静态资源；不能宣称设备完全不写磁盘。

## 目录

- `public/`：唯一发布面，包含页面、应用逻辑、Worker 和本地运行时。
- `public/lib/contract.js`：配置校验和结果形状解析等纯函数。
- `public/lib/image.js`：图片预处理和热图数值映射纯函数。
- `public/worker/inference.worker.js`：图片解码、预处理和 ONNX 推理。
- `tests/`：Node 单元测试与 `.tmp/` 外的测试夹具；测试模型放 `tests/fixtures/`。
- `scripts/`：只在开发期运行的工具。
- `docs/model-contract.md`：模型输入输出、预处理和配置契约。
- `docs/training.md`：上游训练方式、公开模型来源和本站所需文件格式；不包含训练实现。
- `public/training.html`：训练与格式说明页面。
- `LICENSE`、`THIRD-PARTY-NOTICES.md`、`licenses/`：项目 MIT 许可和 ONNX Runtime 第三方许可。
- `wrangler.jsonc`：Cloudflare asset-only 配置，不运行 Worker 脚本。

## 工作流

1. 修改纯逻辑前先在 `tests/` 写失败测试。
2. 用 `npm test` 跑 Node 单元测试。
3. 用 `npm run dev` 启动静态服务器，浏览器测试驱动本地文件选择。
4. 用 `npm run test:browser` 复验正常推理、预处理模式、无效图片恢复、错误模型、超限文件、无外部请求和无持久化。
5. `npm run check` 检查发布面不包含密钥、测试夹具或临时文件，并检查 Cloudflare 单文件 25 MiB 限制。
6. `npm run deploy:dry` 用 Wrangler 验证 asset-only 配置；实际部署需要另行授权。

## 验证入口

```bash
npm test
npm run test:browser
npm run test:all
npm run check
npm run deploy:dry
npm run dev
```

## 红线

- 不增加模型上传端点或自动 URL 下载。
- 不允许外部权重文件、自定义代码或脚本执行。
- 不把测试模型、测试图片或审计报告放进 `public/`。
- 不提交依赖目录、构建缓存或凭据。