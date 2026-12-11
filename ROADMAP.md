# ROADMAP

## 当前状态

基础版已完成本地实现与浏览器验证；已用真实 PatchCore bottle 权重和 5 张 MVTec AD Bottle 真实样品验证推理链路，第三次审计的低危问题已修复并完成重新审计，已备份到 GitHub 公共仓库，并部署到 Cloudflare 自定义域 `ir.darkdragon.me`。2026-12-12 新增并部署 `direct` 与 `short-side-center-crop` 两种预处理配置；新预处理直接处理 900×900 原图后，两张正常样品和三张缺陷样品均判定正确。随后按独立审计意见，在图片解码前按文件头校验尺寸并限制原始图像像素，统一将画布操作错误归类为可恢复的预处理失败。当前 Cloudflare 版本为 `f23754d9-f66e-4ec1-9a4a-9ba28107967a`，线上 HTTPS、HTTP→HTTPS 跳转、静态资源、安全响应头和真实 PatchCore 推理均已通过验证。当前只完成 5 张样品的链路冒烟测试，尚未完成真实产品样品的检出率、漏检率与误报率评估。

## 进行中

- [ ] 用真实产品模型和样品验证漏检率、误检率与阈值
- [x] 决定静态托管发布方式（Cloudflare Static Assets），配置见 `wrangler.jsonc`
- [x] 发布后复验缓存、安全响应头与线上资源
- [x] 配置并验证 HTTP→HTTPS 跳转（Always Use HTTPS 已手动开启）

## 下一步

- 根据真实模型导出结果确认 opset 与算子兼容范围
- 在目标电脑和手机上测量模型加载时间、内存占用与推理耗时

## 待确认

- 目标浏览器最低版本与手机端内存上限
- 是否需要更多可视化选项

## 最近完成

- 2026-12-12 04:53 GitHub 公共仓库新增 20 个主题标签，覆盖异常检测、工业视觉、缺陷检测、ONNX、浏览器与边缘推理、隐私优先、WebAssembly、热图、PatchCore 和 MVTec AD；GitHub API 已回读确认全部生效

- 2026-12-12 04:04 修复独立审计发现的图片资源边界与错误分类问题：支持 PNG、JPEG、WebP、GIF，解码前按文件头读取尺寸并限制原始图像最多 16,777,216 像素；JPEG EXIF 旋转方向同步到尺寸计算；预处理中间图像仍限制 16,777,216 像素；OffscreenCanvas 创建、绘制和读取失败统一归类为 `image-preprocess`，保持模型就绪并可立即重试。新增文件头解析、EXIF 方向、超限尺寸和预处理失败恢复回归，32 项单元测试与 14 项浏览器回归全部通过。Cloudflare 部署版本 `f23754d9-f66e-4ec1-9a4a-9ba28107967a`；线上 16 个可访问静态资源与本地逐字节一致，HTTP 301 跳转保留路径和查询参数，安全头与 `no-transform` 通过。线上 5 张 900×900 真实样品结果保持为 train-good 1.1710、test-good 1.3022 正常，broken-large 3.4297、broken-small 2.6460、contamination 3.1387 异常，阈值 1.9728；无外部请求、无应用存储写入。已用该版本重新生成真实 MVTec 缺陷样品首页截图，并按 CC BY-NC-SA 4.0 补齐直接许可链接；本地 README 首页图片已替换并提交推送为 `bc0a4552a4c46ceef5919612fa838e3526c1a6ff`，远端 54 个文件与本地逐 blob 一致

- 2026-12-12 03:48 完成预处理配置扩展与真实样品回归：JSON 新增 `preprocessing.resize`，支持 `direct`（默认）和 `short-side-center-crop`，中间图像上限 16,777,216 像素；Worker 在本地完成缩放和中心裁剪，预处理失败保持模型就绪。29 项单元测试与 12 项浏览器回归全部通过，发布检查和 dry-run 通过。Cloudflare 部署版本 `0119810c-ad7a-4998-9055-e739fdf4f6ce`；线上 16 个可访问静态资源与本地逐字节一致，HTTP 301 跳转保留路径和查询参数。新配置直接处理 900×900 原图：train-good 1.1710、test-good 1.3022 判正常，broken-large 3.4297、broken-small 2.6460、contamination 3.1387 判异常，阈值 1.9728；无外部请求、无应用存储写入。本地 README 首页效果图已替换为本次线上真实 MVTec 缺陷样品截图，并按 CC BY-NC-SA 4.0 补充来源与使用限制，待提交并推送

- 2026-12-12 03:22 用 MVTec AD 官方 Bottle 真实样品在线上完成 PatchCore 链路测试：直接加载 900×900 原图时，本站直接缩放到 224×224，train-good 分数 2.2689、test-good 2.4442、broken-large 3.3058、broken-small 2.3389、contamination 2.9608，阈值 1.9728，两个正常样品均被误报；按上游短边缩放 256 后中心裁剪 224 预处理，train-good 1.1375、test-good 1.3013 判为正常，broken-large 3.3842、broken-small 2.6681、contamination 3.1328 判为异常。确认预处理必须与训练保持一致；数据集仅用于本地非商业验证，未进入发布面或 Git

- 2026-12-12 02:48 GitHub 首页增加实际检测效果图：从线上真实 PatchCore 推理结果裁剪 `docs/images/patchcore-result.png`，英文、中文、日文 README 均加入示例图和“合成探针图、不代表真实样品准确率”说明；本地图片与文档链接检查通过
- 2026-12-12 02:37 验证 Always Use HTTPS 已生效：`http://ir.darkdragon.me/`、带路径与查询参数的 `/training.html?lang=zh&from=test`、带查询参数的 Worker 资源均返回 301，并完整保留路径和查询参数；HTTPS 首页仍为 200，HTML 与本地字节一致，CSP、nosniff、no-transform 生效且未注入第三方分析脚本
- 2026-12-12 02:31 部署到 Cloudflare 自定义域 `ir.darkdragon.me`，Worker `image-recognition` 当前版本 `eef6a656-d467-432d-832f-811697ff0ab3`。使用 asset-only 发布，无 D1/KV/R2/Workers AI、无全局 `run_worker_first`、关闭 source maps 与 observability；新增 `_headers` 设置 CSP、nosniff、no-referrer、DENY 和 `no-transform`，线上 HTML 与本地字节一致且未注入 Cloudflare Insights。DNS、TLS、HTTPS、静态资源字节和真实 PatchCore 推理均通过：分数 4.3908、阈值 1.9728、热图峰值 4.2778、耗时 2990 ms，无外部请求、无应用存储写入。HTTP 当前返回 200，跳转待配置
- 2026-12-12 02:15 仓库首页多语言化：`README.md` 改为英文首页，新增 `README.zh-CN.md` 与 `README.ja.md`，三个页面互相提供 English／中文／日本語 链接；本地文档链接检查通过
- 2026-12-12 02:08 GitHub 公共仓库备份完成：`https://github.com/WuQiangJP/Image-Recognition`，默认分支 `main`，首次发布提交 `ee2b22b`。公开前完成全文密钥、绝对路径、环境文件和发布面检查；远端 49 个文件与本地提交逐路径、逐 blob SHA-256 一致，未包含 `.tmp/`、依赖目录、真实模型或凭据
- 2026-12-12 02:01 修复第三次审计低危问题并完成重新审计：无效图片解码失败后保持模型就绪并可立即重试；`.gitignore` 增加 `.env` 与示例文件例外；新增 Playwright 浏览器集成测试和对抗夹具生成脚本。`npm run test:all` 23 项单元测试与 12 项浏览器测试全部通过，`npm run check`、`npm run deploy:dry`、`npm audit` 通过；真实 PatchCore 回归分数 4.3908、热图峰值 4.2778。独立审计结论为通过，无高、中危或阻断性问题
- 2026-12-12 01:25 用真实 PatchCore bottle 权重完成端到端验证：将上游 backbone 与 kNN 合并为 96 MiB 单模型（CC BY-NC-SA 4.0，仅非商业），通过浏览器文件输入加载约 2.3 秒，224×224 合成图片推理约 2.6 秒，分数 4.3908、阈值 1.9728、热图峰值 4.2778，结果区和 Canvas 正常显示。未使用 MVTec 样品，不据此声明准确率；验证文件仅在 `.tmp/validation/patchcore/`
- 2026-12-12 01:12 完成第二次独立审计修复：模型加载要求单输入；每个热图最多 4,194,304 元素；所有输出合计最多 16,777,216 元素，额外输出必须为静态数值张量；推理只请求 score 和 map 两个输出。新增 4 组契约测试，`npm test` 23 项、`npm run check`、`npm run deploy:dry`、`npm audit` 通过；浏览器验证正常推理、多输入拒绝、超大热图拒绝、超大额外输出拒绝、小额外输出可用、竞态回归和外部权重拒绝
- 2026-12-12 00:43 完成第一次独立审计修复：按真实 ONNX 元数据校验输入名称、float32 和静态形状；严格校验 score/map 输出形状；输入计算像素上限 4,194,304；模型加载竞态使用代次和输入禁用；增加 MIT 许可、ONNX Runtime MIT 及第三方声明；lockfile 改用官方 npm registry；增加 Cloudflare asset-only 配置和单文件 25 MiB 检查。19 项单元测试、`npm run check`、`npm run deploy:dry` 和浏览器动态输入拒绝/正常推理/竞态复验均通过
- 2026-12-12 00:19 新增上游训练与格式说明：记录 PatchCore/EfficientAD-S 的上游训练方式、导出流程、许可边界和本站 ONNX/JSON 契约；检测页加入入口。`npm test` 15 项通过、`npm run check` 通过（12 个文件，15,036,294 字节），页面与文档 HTTP 200，390 px 视口无溢出
- 2026-12-11 23:34 完成模型契约、静态页面、Web Worker 推理、异常分数与热图显示；单元测试 15 项通过
- 2026-12-11 23:34 浏览器实测加载测试 ONNX 模型并完成推理，结果 0.5059、热图峰值 0.8784、耗时 10 ms；无外部请求、无应用存储写入
- 2026-12-11 23:34 浏览器实测无效 ONNX 被拒绝、模型未就绪时输入禁用、超过 20 MiB 的图片被客户端拒绝
- 2026-12-11 23:34 移动端 390 px 视口无横向溢出，发布面检查通过（10 个文件，约 14.3 MiB）
- 2026-12-11 22:54 确定架构：加载本地模型 → 浏览器本地检测 → 显示热图；无后端、无存储、无模型托管