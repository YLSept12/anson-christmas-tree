# Anson's Christmas Tree · 一起装饰这棵圣诞树

一棵由大家共同装扮的冬夜 3D 圣诞树：答对关于树主人的问题挂上专属挂饰或相片相框，把想说的话悄悄投进树旁的红色信箱。

![Anson's Christmas Tree 主场景](docs/screenshot.png)

## 玩法与特性

- **答题门槛与高度分档**：点击「挂装饰」先完成关于树主人的问答（题库仅存于服务器端，选项顺序每次随机打乱）。
  - 答对 **5 题** → 下层（高度 ≤30%）
  - 答对 **6 题** → 中下层（≤42%）
  - 答对 **7 题** → 中层（≤55%）
  - 答对 **8 题** → 中上层（≤70%）
  - 答对 **9 题** → 上层（≤85%）
  - 答对 **10 题** → 树顶附近（≤100%）
  - 高度分档在服务端强制校验，通过令牌绑定 `HttpOnly` 访客设备 Cookie 且 30 分钟有效。进入装饰面板会自动预选朝向镜头且空闲的位置，点树可微调位置，拖动可旋转至树背面。
- **挂饰署名与树上挂相片**：挂装饰面板支持「挂饰 | 相框」切换。
  - 普通挂饰提供 6 种造型 × 8 种配色；
  - 相框模式支持手机相册选图，前端 Canvas 自动居中 1:1 裁切压缩并预览，复用 8 色复古边框；相片通过 `multipart/form-data` 上传，服务端校验 JPEG/PNG/WebP 二进制魔数并原子落盘至 `DATA_DIR/photos/`；点击树上任意 3D 相框可弹出高清复古相片卡。
  - 每台设备最多挂 3 个，可匿名（「一位神秘朋友」）或实名署名。
- **私人信箱、暖窗小屋与树主语音胶囊**：点击树旁红色信箱（或「写信」按钮）可寄出最多 500 字的匿名/实名信件。信件正文与署名仅树主人凭小屋 6 位密码或管理台登录可见，公开页面只展示信件总数。树主人还可在 `/admin`「语音」页签录制或上传一段 ≤30 秒的冬夜语音留言（服务端通过纯 TypeScript 二进制解析器校验 WAV/MP3/M4A/OGG/WebM 真实时长与魔数，音频隔离存于 `DATA_DIR/voices/` 不入静态目录），支持配置「全时段可听 / 寄信后解锁 / 仅 12/24–25 平安夜与圣诞」三种解锁条件；启用后信箱旁会出现一台纯程序化构建的 3D 复古便携磁带机，满足条件后点击弹出极简胶囊播放器流式收听（支持 `Range` 206 兼容 Safari/iOS、自动压低 BGM、服从全局静音与切后台暂停、未解锁不暴露任何路径与音频字节），删除后同步清库、删盘并通过 SSE 实时隐藏。
- **安静冬夜 3D 场景（Three.js / WebGL，离线零外链）**：
  - 360° 暖金灯光冷杉与立体精雕树顶星；
  - 真实天文月相冷月随统一时钟与昼夜时段自然呈现（白昼隐去、晨昏暗面柔和融入天色、夜晚清冷银白与冰晶月晕），搭配极光幕布、高空流星，以及由 7 态状态机（待命 → 预告 → 进场 → 巡游 → 可交互 → 离场 → 冷却）驱动、按需懒加载的 3D 圣诞老人雪橇与驯鹿编队（每年 12/24–25 自动升级为近距慢速绕树顶巡游，并送出带当年年份与月相的限定祝福卡）；
  - 起伏粉雪屋顶与透明冰棱的小木屋、远景雪夜村落、环绕雪坡的立体茂密积雪云杉林、绕树闭环窄轨上悠闲环行的三节复古玩具蒸汽小火车（冷杉绿车头配柔和夜间车灯光锥与随风飘散的烟囱蒸汽、礼物煤水车厢、暖窗守车）、木屋前左空地的迷你姜饼烘焙屋与 2 位常驻树脚姜饼人居民（可登上小火车守车兜风、走去篝火旁安全取暖、抬头与木牌小猫头鹰对视；点击烘焙屋抽取本地「今日饼干签」零写库，点击姜饼人挥手转圈配轻脆糖饼音效）、右侧雪地石圈篝火与原木桩棉花糖碟（内置原创 fBm 程序化火舌着色器、暖橙雪地柔光与随风飘散的柴火青烟，平安夜起旁增一杯暖雾迷你热可可），以及树下礼盒、毛绒小熊、雪人、复古信箱、雕花木牌（顶雪缘栖息一只随风微晃、限角视线跟随且随昼夜作息的冬夜小猫头鹰）、暖木长椅、复古街灯、热可可、停驻知更鸟与琉璃冰池。
- **雪地微交互、统一风场/日常天气、小火车与烤棉花糖联动**：点击复古街灯可循环切换主树三档灯效，点击热可可、知更鸟与木屋烟囱也会触发对应声光与粒子微动画，点击木牌上的小猫头鹰会轻声咕叫扑翼并惊起旁边的知更鸟飞换落脚点；点击小火车车头可鸣笛闪灯喷蒸汽（带防连点冷却）、点击车厢会轻晃闪窗，当有访客通过 SSE 挂上新装饰时小火车还会防抖合并触发一次远处汽笛与车灯呼应（静音或不可见时只保留视觉反馈）；点击篝火旁原木桩上的棉花糖即可举起竹签在火苗上方按压拖拽烤棉花糖，随火候由柔和白 → 淡金 → 焦糖 → 微焦渐变（烤过头冒淡烟、移开火苗自动停烤，松手可「吃掉」弹出对应火候的温暖短句或「再烤一会儿」，全程不写库不记账，烤火时树下小知更鸟会飞来火边取暖、木牌小猫头鹰也会好奇低头张望，进入拍照/净屏时自动退出烤制且保持篝火燃烧）；场景内建零外链的 5 种冬日日常天气（降雪 / 雪停配屋檐冰凌滴水 / 微风 / 晴冷 / 阴雪），按当日稳定种子自动渐变并由统一风场同步驱动降雪、烟雾、篝火柴烟、小火车蒸汽、热可可蒸汽、挂饰与芦苇，树主亦可在 `/admin` 设置页使用仅管理员可见的天气预览入口。
- **隐藏彩蛋、古典书《雪夜异闻录》与 12/24–25 圣诞限定内容**：场景里藏了 **13 个常驻彩蛋**，底部计数按钮可翻开皮面烫金古典图鉴书**《雪夜异闻录》**（按需懒加载 18 张自托管 WebP 铜版/木刻版画、做旧羊皮纸与 3D 浮雕火漆印章，首屏零体积增量；手机单页、桌面双页摊开，支持滑动/点击页角/按钮/键盘方向键翻页与轻柔 WebAudio 翻纸声，纯罗马数字 `I`–`XIII` 章节配留白末页 `XIV`；进度保存在 `localStorage` 的 `xtree-eggs`）。每年北京时间 **12 月 24 日平安夜**与 **12 月 25 日圣诞当天**自动开启圣诞限定内容：平安夜圣诞老人升级为近距慢速绕树顶巡游并送出带年份与月相的祝福卡；树主在 `/admin` 设置页定制的**年度姜饼人**于 12/24–25 由小火车守车送达树脚亮相并通过 SSE 实时同步，访客点击查看祝福卡后自动收录进《雪夜异闻录》「年度姜饼人」附页并盖上 3D 火漆印（`xtree-annual-residents`）；圣诞当天首次进入弹出记录当年年份与实时装饰数的**年度圣诞卡**、当天挂上的装饰/相片由服务端自动落库「圣诞日印记」、树脚浮现仅当天开放的**年度限定金色礼盒**（服务端按设备哈希+年份数据库唯一约束每人每年限拆一次）；限定经历记录于《雪夜异闻录》扉页独立的「岁时限定印章」与「年度姜饼人」附页（`xtree-holiday-stamps`、`xtree-annual-residents`），不影响普通 `13/13` 完成度；树主可在 `/admin` 设置页使用仅管理员可见的「节日模式预览」（预览不落库）。
- **实时同步、年度倒计时、昼夜时段、原创 BGM 与拍照模式**：顶部倒计时按 `Asia/Shanghai` 每年自动循环（12 月完整倒数、12/24 平安夜、12/25 圣诞快乐、非 12 月收敛为轻量天数点击展开）；场景默认跟随访客当地时间在清晨、白天、傍晚、夜晚与深夜 5 个时段间平滑演变（深夜自动温和收敛环境运动与音量），与 4 套主题正交组合互不覆盖；通过 SSE（`/api/events`，带 25s 心跳、`ETag` 与断线自动降级 15s 轮询）实时同步新挂饰与信件计数；左上角音乐图标统一控制静音/恢复，右上角「布置」提供 4 套主题（雪夜翡翠 / 极光冰蓝 / 香槟鎏金 / 玫瑰星河）、时段切换（自动 / 白天 / 傍晚 / 夜晚）、三档画质（流畅 / 均衡 / 高清，亦支持 `?quality=high|balanced|saver` 及低帧率自适应降级）、雪量开关、BGM 选曲与「拍照模式」（保留当前昼夜画面并自动隐藏 HUD 仅留快门与退出，保留 `H` 快捷键快速净屏；桌面/Android 直接下载，微信内置浏览器与 iOS 自动弹出长按保存浮层）。点击场景中小木屋门/窗可平滑聚焦并凭 6 位密码读信，点击树下 3D 小熊可触发挥手与随机气泡。
- **运行时零外链与自托管**：所有脚本、Three.js、Meshopt WASM 解码器、中英文字体分片与 3D 模型全部随产物本地托管，运行时不请求任何外部域名，微信内置浏览器直接可用。

## 架构概览（v2）

- **单仓 npm workspaces**：`packages/shared`（Zod schema、挂饰枚举、高度分档唯一契约）+ `apps/server`（Node 24 + Hono + SQLite WAL / `better-sqlite3` + Drizzle）+ `apps/web`（Vite + Preact + Signals + 原生 CSS 变量 + 原生 Three.js）。
- **严格边界**：后端 `routes → domain → infra` 单向依赖；前端不引用服务端源码；Preact 仅管理 DOM 面板与管理台，WebGL `<canvas>` 与渲染循环位于 Preact 之外，通过窄 Facade 通信。
- **详细规范**：见 [docs/ARCHITECTURE-v2.md](docs/ARCHITECTURE-v2.md)。

## 管理员认证与题库配置

首次启动后访问 `/admin` 会进入**一步初始化向导**，设置主密码（≥8 位）即可直接进入管理台；登录后可绑定手机与电脑多把 **Passkey** 实现无密码一键登录。微信内置浏览器等不支持 WebAuthn 的环境会自动折叠 Passkey，直出主密码登录表单。

题目与答案仅保存在服务器端的 SQLite `settings` 表（首次启动可从 `config/quiz.json` 或 `config/quiz.example.json` 播种，答案永远不会下发至访客浏览器）；小屋 6 位密码仅保存 SHA-256 哈希。登录 `/admin` 后可在「设置」页签可视化编辑题目、JSON 批量导入或修改小屋密码，即时生效无需重启。

若遗失全部登录方式，可通过 SSH 执行终极重置命令（保留全部业务数据，仅清空管理员凭据/Passkey/会话，重置后重开 `/admin` 重新设置主密码）：

```bash
# 本地 / 源码环境
npm run admin:reset

# Docker Compose 生产环境
docker compose -f docker/compose.yml exec app node apps/server/dist/cli/admin-reset.js
```

## 本地开发与测试

环境要求：**Node.js ≥ 24**。

```bash
npm ci                               # 安装依赖（workspaces）
npm run dev:server                   # 启动后端开发服务（http://localhost:3000）
npm run dev:web                      # 启动 Vite 前端开发服务（http://localhost:5173，代理 /api）
```

常用验证与构建命令：

```bash
npm run typecheck                    # 全仓库 TypeScript strict 类型检查
npm run lint                         # Biome 代码规范与格式检查
npm test                             # Vitest 领域单测 + Hono 路由集成测试
npm run build                        # 构建 shared / server / web 三个 workspace
npm run test:e2e:v2                  # Playwright 端到端与多视口视觉基线测试
npm run assets:optimize              # 使用 Meshopt 压缩 runtime GLB 资产（幂等）
```

- 测试统一使用隔离临时目录与内存/临时 SQLite，不触碰真实数据与配置。
- `config/` 下仅保留示例文件 `*.example.json`，真实配置与 `data/` 已被 `.gitignore` 忽略。

### 环境变量

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 监听端口 | `3000` |
| `HOST` | 监听地址 | `0.0.0.0` |
| `NODE_ENV` | 运行模式（`development` / `production` / `test`） | `development` |
| `DATA_DIR` | 运行时数据目录（`xtree.db`、`photos/` 与 `voices/`） | `./data` |
| `WEB_DIST_DIR` | 前端构建产物目录 | `apps/web/dist` |
| `TRUST_PROXY` | 反向代理后设为 `1`，信任代理清洗后的 `X-Forwarded-For` | `0` |
| `RP_ID` | WebAuthn Passkey 依赖方域名（不含协议与端口） | `localhost` |
| `RP_ORIGIN` | WebAuthn 允许的来源列表（逗号分隔完整 origin） | `http://localhost:5173,http://localhost:3000` |
| `RP_NAME` | WebAuthn 展示名称 | `Anson's Christmas Tree` |
| `QUIZ_SECRET` | 答题令牌 HMAC 签名密钥（不设则自动生成并存至 SQLite `settings`） | 自动生成 |
| `DEVICE_SECRET` | 访客设备 Cookie 与哈希密钥（不设则自动生成并存至 SQLite `settings`） | 自动生成 |
| `QUIZ_FILE` | 首次启动播种题库 JSON 路径 | `./config/quiz.json` |
| `CABIN_FILE` | 首次启动播种小屋密码哈希 JSON 路径 | `./config/cabin.json` |
| `CABIN_PASSWORD_HASH` | 小屋 6 位密码 SHA-256 哈希（若 `settings` 或文件已配置则优先） | 无 |
| `ALLOW_SIM_TIME` | 仅限自动化测试启用 `?simTime=` 预览（生产默认关闭，生产仅管理员会话可预览） | `0` |

## 生产部署（Docker Compose + Caddy HTTPS）

生产编排位于 `docker/` 目录，使用 `caddy`（自动 HTTPS、非 SSE 路由 `zstd/gzip` 压缩、清洗伪造 `X-Forwarded-For`、`/api/events` 独立 `flush_interval -1` 无缓冲反代，内置 healthcheck、日志轮转与 CPU/内存上限）+ `app`（基于 `node:24-slim` 多阶段构建，非 root 运行，内置 healthcheck、日志轮转与 CPU/内存上限）。

1. **准备配置**：复制 [docker/.env.example](docker/.env.example) 为 `docker/.env`，填入真实 `SITE_DOMAIN`、`RP_ID`、`RP_ORIGIN` 与可选密钥（保持 `TRUST_PROXY=1`），严禁将 `.env` 提交到 git。
2. **启动服务**：
   ```bash
   docker compose -f docker/compose.yml pull
   docker compose -f docker/compose.yml up -d
   ```
   如需本地构建而非拉取 GHCR 镜像，可将 `docker/compose.yml` 中 `app.image` 替换为 `build: { context: .., dockerfile: docker/Dockerfile }` 后执行 `up -d --build`。
3. **验证健康与首次初始化**：
   ```bash
   curl -fsS https://你的域名/api/health
   ```
   打开 `https://你的域名/admin` 完成首次初始化（设置 ≥8 位主密码），登录后按需绑定 Passkey。
4. **从 v1 JSON 数据无损迁移（可选，幂等可重跑）**：
   ```bash
   # 本地 / 源码环境
   npm run migrate:v1 -- --from-data /path/to/v1/data --from-config /path/to/v1/config --to-data /path/to/v2/data

   # Docker 容器内执行
   docker compose -f docker/compose.yml exec app \
     node apps/server/dist/cli/migrate-from-v1.js \
     --from-data /v1-data --from-config /v1-config --to-data /data
   ```
   脚本在单个 SQLite 事务内导入 `ornaments.json`、`letters.json`、`.quiz-secret`、`quiz.json` 与 `cabin.json`（仅接受 64 位 SHA-256 哈希），对旧 `deviceId` 单向 HMAC 哈希落库，并按文件名白名单原子复制 `photos/`。
   若服务已先启动并自动写入示例题库与默认密钥，可追加 `--overwrite-settings` 覆盖 `quiz_config`、`quiz_secret` 与 `cabin_password_hash`（保留既有装饰、信件与 `device_secret`）。
5. **每晚热备份与恢复演练**：
   [docker/backup.sh](docker/backup.sh) 通过 `sqlite3 .backup` 生成 SQLite WAL 一致性快照并同步打包 `/data/photos/` 与 `/data/voices/`，默认保留 14 天，可选通过 `RCLONE_REMOTE` 同步至对象存储。脚本顶部附完整的 crontab 示例与恢复演练步骤。

## 更多参考

<details>
<summary>API 一览（点击展开）</summary>

| 分类 | 接口 | 说明 |
|---|---|---|
| 健康与状态 | `GET /api/health` | 健康检查与 DB 状态 |
| 健康与状态 | `GET /api/me` | 当前访客能力位与剩余配额（不暴露原始 `deviceId`） |
| 健康与状态 | `GET /api/events` | SSE 实时增量事件流（25s 心跳） |
| 题库门槛 | `GET /api/quiz` | 获取题目与随机打乱的选项（不含答案） |
| 题库门槛 | `POST /api/quiz/submit` | 提交答案，通过后写入绑定设备 Cookie 的高度令牌 |
| 装饰与相片 | `GET /api/ornaments` | 公开装饰列表（支持 `ETag`）与信件总数 |
| 装饰与相片 | `POST /api/ornaments` | 挂装饰或 `multipart/form-data` 上传相片相框 |
| 装饰与相片 | `GET / HEAD /api/photos/:file` | 白名单读取已上传的挂饰相片 |
| 信箱与小屋 | `GET /api/letters` | 仅返回信件总数 |
| 信箱与小屋 | `POST /api/letters` | 寄信（正文与署名仅管理员及小屋密码可见） |
| 信箱与小屋 | `POST /api/cabin/letters` | 校验小屋 6 位密码并读取信件 |
| 语音胶囊 | `GET / HEAD /api/voice/stream` | 门禁流式播放树主语音胶囊（服务端校验启停与解锁条件，支持 `Range` 206，`no-store`） |
| 管理员认证 | `GET /api/auth/status` | 查询初始化与登录状态 |
| 管理员认证 | `POST /api/auth/setup` | 首次一步初始化（设置 ≥8 位主密码） |
| 管理员认证 | `POST /api/auth/passkey/*` | Passkey 注册与一键登录 |
| 管理员认证 | `POST /api/auth/login` / `logout` | 主密码登录与退出 |
| 管理数据 | `GET / DELETE /api/admin/ornaments(/:id)` | 管理查看/删除装饰（删除相框联动清理磁盘相片） |
| 管理数据 | `GET / DELETE /api/admin/letters(/:id)` | 管理查看/删除信件 |
| 管理数据 | `GET / PUT /api/admin/quiz` | 管理查看与在线更新题库（免重启生效） |
| 管理数据 | `GET / PUT /api/admin/cabin` | 查询小屋密码状态与在线更新 6 位密码 |
| 管理数据 | `GET / POST / PATCH / DELETE /api/admin/voice`、`GET /api/admin/voice/stream` | 管理树主语音胶囊（上传真实时长 `≤30s` 校验、启停/条件配置、管理员试听与删盘） |
| 管理数据 | `GET / PUT / DELETE /api/admin/gingerbread(/:year)` | 管理树主定制的年度姜饼人（年份/名字/围巾/祝福/开关，保存与删除实时广播 SSE） |
| 管理数据 | `GET /api/admin/export?format=json\|csv` | 导出全部装饰与信件 |

</details>

## 项目结构

```text
anson-christmas-tree/
├── package.json              # npm workspaces 根配置与统一脚本
├── tsconfig.base.json        # TypeScript strict 公共基线
├── biome.json                # 代码格式化与 Lint 规则
├── .gitattributes            # 跨平台统一 LF 换行符与二进制资产规则
├── packages/
│   └── shared/               # 前后端唯一契约（常量 / Zod schema / 分档算法）
├── apps/
│   ├── server/               # Node 24 + Hono + SQLite WAL 后端与运维 CLI
│   │   ├── src/
│   │   │   ├── routes/       # HTTP / SSE 路由层
│   │   │   ├── domain/       # 纯业务与安全校验函数
│   │   │   ├── infra/        # SQLite/Drizzle、SSE hub、限流、相片存储
│   │   │   ├── http/         # 安全头/CSP、CSRF、Cookie、错误处理中间件
│   │   │   ├── cli/          # admin-reset 与 migrate-from-v1 命令行工具
│   │   │   └── migrations/   # Drizzle 编号 SQL 迁移文件
│   │   └── tests/            # Vitest 领域单测与路由集成测试
│   └── web/                  # Vite + Preact + Signals + Three.js 前端
│       ├── index.html        # 主场景入口
│       ├── admin.html        # 管理台入口
│       ├── public/           # 自托管 GLB 资产、按需懒加载古籍 WebP 版画与字体分片
│       └── src/              # UI 组件、业务特性、样式与 3D 场景模块
├── tools/
│   ├── optimize-glb.mjs      # Meshopt GLB 压缩与属性完整性校验脚本
│   ├── blender/              # Blender 5.2 无头资产生成脚本
│   └── models/cc0/SOURCES.md # CC0 1.0 源模型清单与重建命令
├── docker/                   # Dockerfile / compose.yml / Caddyfile / backup.sh
├── config/                   # 示例配置 *.example.json（真实配置不入库）
├── tests/                    # Playwright 端到端测试与 v1 视觉基线图
└── docs/                     # 架构规范与 README 封面图
```

## 授权与致谢

- 本项目源自朋友 zY 的「zY的圣诞树」（[`graff40tty/zY-christmas-tree`](https://github.com/graff40tty/zY-christmas-tree)，MIT License），在此基础上重做扩展。
- 本项目整体采用 **MIT License**，详见 [LICENSE](LICENSE)。
- 随仓库分发的第三方开源组件、字体与公有领域模型管线声明详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [tools/models/cc0/SOURCES.md](tools/models/cc0/SOURCES.md)。
