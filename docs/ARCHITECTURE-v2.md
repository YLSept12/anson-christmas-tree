# Anson's Christmas Tree — v2 架构设计文档

> 本文档为 `v2` 分支重构的单一架构规范。v1 基线已通过 `v1.0` 标签归档于 `main` 分支。

## 一、目标与原则

v2 在**完整保留 v1 全部功能、3D 画面、13 个彩蛋、4 套主题与交互体验**的前提下，重构工程底座，解决契约漂移、JSON 并发持久化、手工缓存版本号、前端自造 `deviceId` 与无构建测试成本等问题，同时坚持单人可维护的极简架构：

- **不为了“现代”引入分布式复杂度**：单仓、单体进程、单机 Docker Compose + SQLite WAL。
- **保留已被验证的核心资产**：Blender 资产脚本 + CC0 模型管线、原生 WebAudio 程序化音乐、以及现有 `public/js/scene/` 下约 8,300 行 3D 场景实现（整体搬运、补全 TypeScript 类型与生命周期接口，而非推倒重写）。
- **靠结构守住质量**：类型检查、单一契约、自动化单测与多视口视觉基线内嵌进 CI。

---

## 二、技术选型

| 层 | 最终选择 | 关键细节与落地约束 |
|---|---|---|
| 仓库形态 | 单仓库 npm workspaces：`apps/server` + `apps/web` + `packages/shared` | 单体进程、Docker Compose 启动，不上微服务/K8s |
| 语言 | TypeScript `strict` | `packages/shared` 放 Zod schema、挂饰类型/颜色、高度档位算法、字数上限——前后端唯一契约 |
| 前端构建 | Vite | 内容哈希文件名、代码分割（独立 `three` / `preact` / `motion` 长缓存 chunk 与按需懒加载 `GLTFLoader` / `meshopt_decoder`）、长期强缓存，彻底移除手工 `?v=` 查询参数 |
| UI | Preact + Signals + `motion` | 仅包裹 DOM 面板/弹窗与管理台；接入无 React 依赖的 `motion` 弹簧物理引擎、原生 `<NumberFlow />` 滚动数字与极光暗冰液态玻璃质感；WebGL `<canvas>`、指针手势、渲染循环一律位于 Preact 之外 |
| 样式 | 原生 CSS 变量（SSOT） | `app.css` 以唯一「极光冰蓝 + 夜晚」暗冰液态玻璃体系作为全局视觉基准（已移除多余主题、布置抽屉与未使用的 Tailwind 依赖）；`fonts-en.css` 声明四角色自托管开源字体（`Fraunces` / `ZCOOL XiaoWei` / `Plus Jakarta Sans` / `Bodoni Moda`），正文中文使用原生现代系统无衬线栈 |
| 3D 引擎 | 原生 Three.js（npm 引入，不换 R3F） | 资产统一注册表（`apps/web/src/scene/assets.ts`），`apps/web` 业务层只碰窄 `SceneFacade`；现有 28 个场景与挂饰模块搬运并统一生命周期清理，不推倒重写 |
| 音频 | 原生 WebAudio 程序化合成 | 保留原 BGM、隐藏八音盒与交互音效，补齐统一音量总线、后台切回防暴音与生命周期管理 |
| 资产管线 | Blender 5.2 无头脚本（资产即代码）+ 经核验 CC0 模型 + ProcThreeTree 离线雪松 + 自托管手绘 WebP 图标/图鉴插画 | 全部 6 个运行时 3D 包（`t7-sculpted.glb`、`clearing-props.glb`、`winter-spruces.glb`、`steam-train.glb`、`gingerbread.glb`、`sleigh.glb`）统一经 `gltf-transform` **Meshopt**（`FILTER` 模式）无损压缩；**不做 KTX2**；Meshopt WASM 随产物自托管（CSP 显式允许 `'wasm-unsafe-eval'`）；全套 16 枚单色透明手绘 UI 图标（`assets/icons/`）与 16 张按需懒加载手绘彩蛋插画（`assets/gallery/`）以轻量 WebP 自托管；四角色开源字体（17 个 `.woff2`）全自托管于 `apps/web/public/fonts/` |
| 后端框架 | Node 24 LTS + Hono + Zod | 照片上传改为 `multipart/form-data`；延续既有二进制魔数校验（JPEG/PNG/WebP）、HMAC 令牌、常量时间比较、严格 CSP、写接口 CSRF 校验、CSV 公式注入防护与分级限流 |
| 数据存储 | SQLite（WAL）+ `better-sqlite3` + Drizzle | schema 即类型 + 编号迁移；封装 `db` 仓储接口（待 `node:sqlite` 稳定后可零痛切换）；挂饰配额采用 `IMMEDIATE` 事务原子检查写入；照片与树主语音文件分别隔离存于 `DATA_DIR/photos/` 与 `DATA_DIR/voices/`（绝不入静态目录）；题库与小屋密码哈希等可编辑配置落入 `DATA_DIR`（SQLite `settings` 表） |
| 实时同步 | SSE 推送增量事件（`/api/events`） | 25s 心跳、单 IP（6）/ 全局（200）并发连接上限、断线重连与 `visibilitychange` 回前台拉全量快照、`SIGTERM` 主动关闭连接；GET 保留 `ETag`；SSE 异常自动降级 15s 轮询；Caddy 对 SSE 路由关闭压缩缓冲并设 `flush_interval -1` |
| 管理员认证 | **Passkey 主力** + **主密码兜底** + **SSH `admin:reset`** | 首次启动一步设置 ≥8 位主密码即可进入管理台；支持绑定手机 + 电脑多把 Passkey 无密码一键登录；微信内置浏览器等不支持 WebAuthn 环境自动折叠 Passkey、直出主密码表单；密码哈希采用 Node 24 原生 `crypto.scrypt` 并严格限流（5 次/15 分钟）；session 使用 `HttpOnly + Secure + SameSite=Strict` Cookie、登录自动清理过期会话并校验 `Origin`/`Sec-Fetch-Site`；服务端提供 `admin:reset` CLI 命令作 SSH 终极兜底 |
| 访客身份 | 服务端签发 `HttpOnly` 设备 Cookie | 设 `SameSite=Lax`（兼容微信聊天跳转首跳携带 Cookie）；装饰/信件配额与答题通过令牌绑定其上，替代客户端自造 `deviceId`；通过轻量接口回显 `{ canDecorate, maxTier, remainingQuota }`，绝不向前端暴露原始 `deviceId` |
| 质量与测试 | Vitest + Playwright + Biome + `tsc --noEmit` | Vitest 覆盖领域单测与 Hono `app.request()` 路由集成；Playwright 覆盖 `360×640 / 390×844 / 430×932 / 1280×800` 跨平台结构化视觉基线、首屏网络预算门禁、13/13 彩蛋、4 项微交互、CDP 虚拟 Passkey 与移动触控仿真 |
| CI/CD | GitHub Actions | `verify (typecheck / Biome / Vitest / build) → 4 路并行 E2E 矩阵（admin / ui / scene / interactions，含 Playwright 缓存） → 构建镜像推 GHCR`；生产服务器仅执行 `docker compose pull && docker compose up -d` |
| 部署架构 | 单台小 VPS + Docker Compose（`caddy` + `app`） | `caddy` 负责自动 HTTPS、`encode zstd gzip`（排除 SSE）、清洗伪造 `X-Forwarded-For`，并配 healthcheck、`init: true`、`stop_grace_period`、日志轮转与资源限额；`app` 基于 `node:24-slim`（Debian glibc，避免 native addon 在 Alpine 下编译问题），配 healthcheck、`init: true`、`stop_grace_period`、日志轮转与 CPU/内存上限；密钥走 `.env`，应用侧设 `TRUST_PROXY=1` |
| 备份与迁移 | 每晚 `sqlite3 .backup` / `VACUUM INTO` + `photos/` 与 `voices/` 归档上传对象存储 | 可选 Litestream 持续流式备份；阶段 4 提供幂等 `JSON → SQLite` 迁移脚本，无损承接 v1 线上装饰、信件、相片与题库 |

---

## 三、仓库目录与依赖边界

```text
anson-christmas-tree/
├── package.json                # npm workspaces 根配置与统一脚本
├── tsconfig.base.json          # TypeScript strict 公共基线
├── biome.json                  # 统一格式化与 Lint 规则
├── packages/
│   └── shared/                 # 前后端唯一契约（零框架/零 I/O 依赖）
│       └── src/
│           ├── contracts.ts    # 常量、挂饰类型/颜色、字数上限、错误码
│           ├── schemas.ts      # Zod 请求/响应/配置校验 schema
│           ├── tiers.ts        # 答题得分 → 允许挂载高度档位纯算法
│           ├── festival.ts     # Asia/Shanghai 年度循环节日时钟纯算法
│           ├── day-night.ts    # 5 时段连续昼夜权重与大气参数纯算法
│           ├── santa.ts        # 圣诞老人 7 态完整巡游状态机（普通/节日共用）
│           ├── holiday.ts      # 12/24–25 圣诞限定礼盒祝福池与限定印章定义
│           ├── weather.ts      # 零外链 5 种日常冬日天气与统一风场纯算法
│           ├── train.ts        # 绕树蒸汽小火车闭环轨道净空、节律与冷却防抖纯算法
│           ├── campfire.ts     # 雪地篝火坐标、火候梯度与烤棉花糖色彩/状态纯算法
│           ├── voice.ts        # 树主语音胶囊常量、解锁模式、布局坐标与 Zod 契约
│           └── gingerbread.ts  # 迷你姜饼烘焙屋坐标、饼干签抽取与年度姜饼人 Zod 契约
├── apps/
│   ├── server/                 # Node 24 + Hono + SQLite 单体后端
│   │   └── src/
│   │       ├── index.ts        # 组装入口：config → db → routes → listen + 优雅退出
│   │       ├── config.ts       # 环境变量读取与启动 fail-fast 校验
│   │       ├── http/           # 中间件：安全头/CSP、body 上限、代理 IP、错误处理
│   │       ├── routes/         # static / health / quiz / ornaments / photos / letters / cabin / admin / auth / events
│   │       ├── domain/         # 纯函数：令牌与分档、敏感词与字段校验、照片魔数、认证规则
│   │       ├── infra/          # db（SQLite/Drizzle）、store、limiter、sse hub、photo storage
│   │       ├── cli/            # admin:reset、migrate-from-v1 等运维命令
│   │       └── migrations/     # Drizzle 编号 SQL 迁移文件
│   └── web/                    # Vite + Preact + Three.js 前端
│       ├── index.html          # 主树页面入口
│       ├── admin.html          # 树主人管理台入口
│       └── src/
│           ├── main.tsx        # 主页组装：scene facade + core + Preact UI
│           ├── admin.tsx       # 管理台入口
│           ├── core/           # api 客户端、SSE 同步、signals store、storage
│           ├── ui/             # 面板/抽屉管理器（sheets）、toast、数字键盘等基础组件
│           ├── features/       # quiz / decorate / letter / cabin / arrange / eggs / card / photo-save
│           └── scene/          # Three.js 场景 facade + 28 个场景与挂饰模块（从 v1 迁入）
├── tools/                      # Blender 5.2 无头资产脚本与 CC0 源清单（SOURCES.md）
├── docker/
│   ├── Dockerfile              # 多阶段构建（node:24-slim）
│   ├── compose.yml             # caddy + app 生产编排（双 healthcheck 与资源限额）
│   ├── Caddyfile               # 自动 HTTPS、压缩（排除 SSE）、代理头清洗
│   └── backup.sh               # 每晚 SQLite WAL 热备、照片归档与非 root 恢复演练脚本
├── tests/                      # Playwright 端到端测试与多视口截图基线
└── docs/
    ├── screenshot.png          # README 主视觉封面图
    └── ARCHITECTURE-v2.md      # 本架构文档
```

### 硬性依赖方向

1. 后端分层单向依赖：`routes → domain → infra`；**`domain` 严禁引用 HTTP 请求/响应对象、文件系统或数据库实例**。
2. 前后端物理隔离：`apps/web` **严禁** import `apps/server` 任何文件；双方仅通过 `packages/shared` 共享类型、校验与业务常量。
3. 3D 渲染隔离：`apps/web/src/ui` 与 `features` **仅通过窄 Facade 接口**与 `scene` 通信，严禁直接操纵 Three.js 内部对象；Preact 组件树绝不包裹渲染循环与指针轨道控制。

---

## 四、系统不变量（Invariants）

以下六条为不可破坏契约，任何阶段与 PR 必须满足：

1. **隐私不变量**：题目正确答案、信件正文、信件署名、访客 `deviceId`、管理员密码哈希与会话令牌永不出现在公开 API 响应或日志中；匿名数据不落库名字。
2. **单写者不变量**：后端保持单实例进程运行，采用 SQLite WAL + 进程内 SSE 连接池、内存限流器与写事务，明确不横向扩容多实例。
3. **运行时零外链不变量**：运行期页面 0 外部域名请求；Three.js、字体分片、Meshopt WASM 与 3D 模型全部自托管；严禁引入 CDN；CSP 保持 `default-src 'self'`，仅对 Meshopt 放行 `'wasm-unsafe-eval'`（严禁 `'unsafe-inline'` / `'unsafe-eval'`）。
4. **契约唯一不变量**：挂饰类型/颜色、字数上限、照片大小上限、高度档位映射、请求/响应 schema 只在 `packages/shared` 定义一次。
5. **场景可销毁与零泄漏不变量**：`SceneFacade.dispose()` 与 `ChristmasScene.dispose()` 统一去重释放几何体、材质、GPU 纹理（含 `ImageBitmap.close()`）与全部模块级单例缓存；所有 DOM/Window/SSE 事件监听通过 `AbortController` 统一清理；定时特效与异步 GLB 加载均做 `disposed` 守卫，全程 `0 blob:` URL 请求。
6. **移动端体验硬标准**：`360×640`、`390×844`、`430×932`、`1280×800` 四视口无裁切、无横向溢出；所有可交互控件视觉与热区 `≥ 44×44 CSS px`；小屋数字键盘不唤起系统输入法；13 个彩蛋键名与总数（`13`）、极光冰蓝冬夜液态玻璃体验与极简拍照模式（含 `H` 快捷键净屏与微信/iOS 照片保存兜底）全部保留。

---

## 五、API 契约与核心数据模型概览

### 5.1 API 对齐清单

| 分类 | 端点 | 说明 |
|---|---|---|
| 健康与状态 | `GET /api/health`、`GET /api/me`、`GET /api/events` | 健康探针、当前访客轻量能力位（不暴露 `deviceId`）、SSE 实时事件流 |
| 装饰与相片 | `GET /api/ornaments`、`POST /api/ornaments`、`GET\|HEAD /api/photos/:file` | 公开列表支持 `ETag`；相片上传升级为 `multipart/form-data`（二进制魔数校验 + 原子落盘） |
| 题库门槛 | `GET /api/quiz`、`POST /api/quiz/submit` | 永不下发答案；通过后绑定到 HttpOnly 设备 Cookie |
| 信箱与小屋 | `GET /api/letters`、`POST /api/letters`、`POST /api/cabin/letters` | 公开 GET 仅返回计数；小屋接口校验 6 位密码哈希后返回信件 |
| 圣诞限定 | `POST /api/holiday/gift/claim` | 12/25 圣诞日树下年度限定礼盒领取（服务端权威日期校验 + SQLite `UNIQUE(device_hash, year)` 原子防重领；仅管理员/非生产允许只读预览不落库） |
| 语音胶囊 | `GET\|HEAD /api/voice/stream` | 门禁流式播放树主语音留言（服务端校验启停与触发条件，支持 HTTP `Range` 206，`private, no-store`，绝不暴露磁盘路径） |
| 管理员认证 | `GET /api/auth/status`、`POST /api/auth/setup`、`POST /api/auth/passkey/*`、`POST /api/auth/login`、`POST /api/auth/logout` | 一步初始化、Passkey 注册/登录、主密码兜底、`HttpOnly` session Cookie |
| 管理端数据 | `GET /api/admin/ornaments`、`DELETE /api/admin/ornaments/:id`、`GET /api/admin/letters`、`DELETE /api/admin/letters/:id`、`GET /api/admin/export`、`GET\|PUT /api/admin/quiz`、`GET\|PUT /api/admin/cabin`、`GET\|POST\|PATCH\|DELETE /api/admin/voice`、`GET\|HEAD /api/admin/voice/stream`、`GET\|PUT /api/admin/gingerbread`、`DELETE /api/admin/gingerbread/:year` | 全量受管理员 session 保护；删除相片装饰或语音胶囊同步清理磁盘文件；语音上传在服务端通过纯 TS 解析器强制校验真实时长 `≤ 30s`；年度姜饼人、题库与小屋密码修改即时生效 |

### 5.2 SQLite 核心表结构（Drizzle Schema）

- `ornaments`：`id` (PK), `device_hash`, `type`, `color`, `name`, `anonymous`, `height`, `angle`, `photo_file`, `holiday_year`, `created_at`
- `annual_gift_claims`：`id` (PK), `device_hash`, `year`, `reward_id`, `claimed_at`（联合唯一索引 `UNIQUE(device_hash, year)`）
- `letters`：`id` (PK), `device_hash`, `content`, `name`, `anonymous`, `created_at`
- `voice_capsules`：`id` (PK), `title`, `file_name`, `mime_type`, `size_bytes`, `duration_ms`, `enabled`, `trigger_mode`, `created_at`, `updated_at`
- `annual_gingerbread`：`year` (PK), `name`, `scarf_color`, `blessing`, `enabled`, `updated_at`
- `settings`：`key` (PK, 如 `quiz_config` / `cabin_password_hash` / `quiz_secret`), `value_json`, `updated_at`
- `admin_credentials`：单管理员账号主记录（`scrypt` 密码哈希、初始化状态）
- `admin_passkeys`：`credential_id` (PK), `public_key`, `counter`, `transports`, `label`, `created_at`
- `admin_sessions`：`id` (PK, 哈希存储), `expires_at`, `created_at`, `user_agent`

---

## 六、分阶段落地计划与分支工作流

### 分支策略

- `main`：稳定发布分支，已打 `v1.0` 归档标签。
- `v2`：v2 主集成分支（本架构文档率先固化于此）。
- 短特性分支：按阶段从 `v2` 切出（如 `v2/phase1-skeleton`、`v2/phase2-server`、`v2/phase3-web`、`v2/phase4-release`），完成后经审查合回 `v2`；全部阶段验收通过后再 `v2 → main`。

### 四阶段里程碑

| 阶段 | 建议分支 | 核心交付 | 验收门槛 |
|---|---|---|---|
| **阶段 1：骨架** | `v2/phase1-skeleton` | npm workspaces 搭建、`packages/shared` 契约与纯算法、`apps/server` 配置校验 + SQLite/Drizzle 骨架 + 初始迁移 + Hono `/api/health` 骨架、`apps/web` Vite + Preact + Tailwind v4 双入口最小壳、Biome + `tsc --noEmit` + Vitest + GitHub Actions CI 空跑 | `typecheck`、Biome、Vitest 单测与集成冒烟全绿，CI 通过；v1 现有目录在阶段 3 搬运完成前暂留参考或清晰隔离 |
| **阶段 2：后端对齐** | `v2/phase2-server` | 迁完全部 11 组现有 API（含 `multipart/form-data` 照片、HttpOnly 设备 Cookie + `/api/me`、SSE `/api/events` + ETag、限流与敏感词）+ 管理员认证四件套（首次向导、Passkey、密码+TOTP、8 恢复码、`admin:reset`）；将 v1 `test/test.js` 全部 119 项安全/隐私/业务断言逐条映射到 Vitest | 全部领域单测 + 路由集成测试通过，安全与隐私不变量 100% 覆盖 |
| **阶段 3：前端与场景迁移** | `v2/phase3-web` | 搬运前先针对 v1 截取一组 Playwright 四视口基线图；Preact + Signals 重写主页 DOM 面板层与 `/admin` 管理台；将 `public/js/scene/*` 整体迁入 `apps/web/src/scene/`（先 `allowJs` 跑通，再逐模块补 TS 类型并套 `{ build, update, dispose }` 与窄 Facade）；保留 13 彩蛋、4 套主题、WebAudio、照片保存兜底 | Playwright 多视口布局/触控/彩蛋/流程全过，视觉基线对比无明显偏差 |
| **阶段 4：资产与上线收口** | `v2/phase4-release` | Blender 脚本接入 `gltf-transform` Meshopt 压缩 + 自托管 WASM（核验 CSP）；中文字体 `unicode-range` 分片自托管；编写并实测 `JSON → SQLite` 幂等迁移脚本；移除 v1 遗留旧文件并更新 `README.md`；Docker Compose（`caddy` + `app`）与 GHCR 发布流程上线；配置每晚备份任务并做一次恢复演练 | 线上 HTTPS 可达、SSE 与 Passkey/兜底登录实测通过、备份可恢复、`v2 → main` |

---

## 七、明确放弃的选项

- **放弃**：Next.js / SSR、React / R3F、微服务 / K8s / Postgres / Redis、Draco、现阶段 KTX2、JSON 文件持久化、客户端自造 `deviceId`、手写无构建前端、自研裸 CDP 测试框架、Fastify（保留备选，不影响其他决策）。
- **相对 v1 保持不变的三件事**：Blender“资产即代码”+ CC0 1.0 模型管线、原生 WebAudio 程序化音乐、以及现有 3D 场景的全部画面与玩法核心逻辑。
