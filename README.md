# Anson's Christmas Tree · 一起装饰这棵圣诞树

一棵由大家共同装扮的冬夜 3D 圣诞树：答对关于树主人的问题挂上专属挂饰或相片相框，把想说的话悄悄投进树旁的红色信箱。

![Anson's Christmas Tree 主场景](docs/screenshot.png)

## 玩法与特性

- **答题门槛与高度分档**：点击「挂装饰」先完成 10 道关于树主人的问答（题目存于服务器端，选项顺序每次随机）。
  - 答对 **5 题** → 下层（高度 ≤30%）
  - 答对 **6 题** → 中下层（≤42%）
  - 答对 **7 题** → 中层（≤55%）
  - 答对 **8 题** → 中上层（≤70%）
  - 答对 **9 题** → 上层（≤85%）
  - 答对 **10 题** → 树顶附近（≤100%）
  - 高度分档在服务器端强制校验，可反复重答冲高分，通过令牌 30 分钟有效。进入装饰面板会自动预选朝向镜头且空闲的位置，点树可微调位置，拖动可旋转至树背面。
- **挂饰署名与树上挂相片**：挂装饰面板支持「挂饰 | 相框」切换。
  - 普通挂饰提供 6 种造型 × 8 种配色；
  - 相框模式支持手机相册选图，前端 Canvas 自动居中 1:1 裁切压缩并预览，复用 8 色复古边框，服务端校验 JPEG/PNG/WebP 二进制魔数并原子落盘至 `data/photos/`；点击树上任意 3D 相框可弹出高清复古相片卡。
  - 每台设备最多挂 3 个，可匿名（「一位神秘朋友」）或实名署名。
- **私人信箱与暖窗小屋**：点击树旁红色信箱（或「写信」按钮）可寄出最多 500 字的匿名/实名信件。在信里写下特定关键词还会触发对应的小动画（仅在作者本人设备本地检测，不影响信件隐私）。信件正文与署名仅树主人凭小屋 6 位密码或管理口令可见，公开页面只展示信件总数。
- **安静冬夜 3D 场景（Three.js / WebGL，离线零外链）**：
  - 360° 暖金灯光冷杉与立体精雕树顶星；
  - 真实天文月相冷月高悬于固定天穹，搭配极光幕布、高空流星与空中奔腾的 3D 圣诞老人雪橇和驯鹿编队；
  - 起伏粉雪屋顶与透明冰棱的小木屋、远景雪夜村落，以及树下礼盒、毛绒小熊、雪人、复古信箱、雕花木牌、暖木长椅、复古街灯、热可可、停驻知更鸟与琉璃冰池。
- **雪地微交互**：点击复古街灯可循环切换主树三档灯效（暖金星芒 / 金色流光 / 复古彩灯），点击热可可、知更鸟与木屋烟囱也会触发对应声光与粒子微动画。
- **隐藏彩蛋**：场景里藏了 **13 个彩蛋**，底部计数按钮可打开「彩蛋图鉴」查看进度与线索，留给大家自己探索（进度保存在浏览器 `localStorage` 的 `xtree-eggs`）。
- **共享同步、原创 BGM 与留念导出**：每 15 秒自动同步全树新挂饰与信件计数；内置 WebAudio 原创纯音乐（支持切换与静音）；右上角「布置」提供 4 套主题（雪夜翡翠 / 极光冰蓝 / 香槟鎏金 / 玫瑰星河）、三档画质（流畅 / 均衡 / 高清，亦支持 `?quality=high|balanced|saver` 及低帧率自适应降级）、雪量开关、净屏（快捷键 `H`）与「保存照片」（桌面/Android 直接下载，微信内置浏览器与 iOS 自动弹出长按保存浮层）。
- **零外部依赖与自托管**：无构建步骤、零 npm 运行时依赖，所有脚本、字体与 3D 资产全部本地托管，运行时不请求任何外部域名，微信内置浏览器直接可用。

## 换题目与改密码

题目与答案仅保存在服务器端的 `config/quiz.json`（不在 `public/` 下，答案永远不会下发至访客浏览器），小屋 6 位密码仅保存 SHA-256 哈希于 `config/cabin.json`。

你可以直接在手机/电脑打开 `/admin` 进入「设置」页签可视化编辑题目、粘贴 JSON 批量导入或设置小屋 6 位密码（免重启即时生效），也可以直接编辑服务器上的 `config/quiz.json` 后重启服务。题库 JSON 格式示例：

```json
{
  "passScore": 5,
  "questions": [
    {
      "id": "q1",
      "text": "题目文字？",
      "options": [
        { "id": "a", "text": "选项一" },
        { "id": "b", "text": "选项二" },
        { "id": "c", "text": "选项三" },
        { "id": "d", "text": "选项四" }
      ],
      "answer": "a"
    }
  ]
}
```

- 每题 `id` 需唯一，`answer` 填写正确选项的 `id`；
- 选项顺序每次请求随机打乱；
- `passScore` 为及格题数（建议保持 5），六档高度默认按 10 题设计（其他题量亦会自动按比例映射）。

## 本地运行与测试

环境要求：**Node.js ≥ 20**（无需 `npm install`）。

```bash
node server.js                                      # 默认 http://localhost:3000
PORT=8080 ADMIN_TOKEN=你的口令 node server.js        # 自定义端口并启用管理后台
```

```bash
npm test                                            # 后端集成测试（缺 quiz.json 时自动回退 quiz.example.json）
npm run test:e2e                                    # 全量 12 套浏览器 E2E（需本机 Chrome）
node test/e2e/run.js --only layout,touch,viewports  # 定向运行指定套件
node --check server.js                              # 单文件语法检查
```

- 测试统一使用隔离临时目录，不触碰真实数据与配置；正式部署请在服务器导入真实 `config/quiz.json` 与 `config/cabin.json`（已被 `.gitignore` 忽略）。
- 12 套 E2E 套件：`endpoints`、`fonts`、`layout`、`touch`、`flow`、`eggs`、`theme`、`clean`、`export`、`viewports`、`quality`、`regress`。无头 Chrome + SwiftShader 仅用于验证行为、布局与构图，真机性能请以手机真实浏览器实测为准。

### 环境变量

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 监听端口 | `3000` |
| `DATA_DIR` | 运行时数据目录（`ornaments.json` / `letters.json` / `photos/`） | `./data` |
| `ADMIN_TOKEN` | 管理后台口令（不设则管理接口禁用） | 无 |
| `QUIZ_SECRET` | 答题令牌签名密钥（不设则自动生成并存至 `DATA_DIR/.quiz-secret`） | 自动生成 |
| `QUIZ_FILE` | 题库配置文件路径 | `./config/quiz.json` |
| `CABIN_FILE` | 小屋密码哈希配置文件路径 | `./config/cabin.json` |
| `CABIN_PASSWORD_HASH` | 小屋 6 位密码 SHA-256 哈希（若存在 `CABIN_FILE` 则优先文件） | 无 |

## 管理与安全

访问 `/admin` 并输入 `ADMIN_TOKEN` 后支持三个标签页（移动端自适应）：

- **装饰**：查看全部挂饰与相片挂饰缩略图、署名、得分与高度，删除相框时同步清理磁盘相片文件。
- **信件**：阅读信箱全部私密信件与署名，支持单条删除。
- **设置**：在线设置/修改小屋 6 位密码（后端仅存 SHA-256 哈希，不存明文），可视化增删改题目或通过 JSON 批量导入，保存即刻生效。

工具栏支持一键导出 JSON / CSV（同时覆盖装饰与信件）。管理口令仅存放于浏览器 `sessionStorage`，服务端以常量时间比较校验。

安全与防刷机制：答题令牌 HMAC 签名并绑定设备与 30 分钟过期、答题提交限流（每 IP+设备每小时 10 次）、小屋密码尝试限流、每设备最多 3 个装饰 / 10 封信、IP 限流、信件 500 字上限与敏感词过滤、相片二进制魔数校验与文件名白名单读取、请求体大小上限、严格 CSP（无 `unsafe-inline`/`unsafe-eval`）、所有用户文本均经 `textContent` 渲染防 XSS。

## 部署与备份提醒

仓库内置 `Dockerfile` 与 `docker-compose.yml`（单服务、3000 端口、`data` 卷持久化、默认资源上限 0.5 CPU / 512 MB）。正式配置（`config/quiz.json`、`config/cabin.json`）与 `ADMIN_TOKEN` 请仅在部署端注入，严禁提交进代码库。

备份或升级时请务必完整保留 `DATA_DIR`（默认 `./data/`）下的全部内容：`ornaments.json`、`letters.json`、`.quiz-secret` 以及运行时上传的相片目录 **`data/photos/`**，避免丢失访客挂上的树上相片。

## 更多参考

<details>
<summary>API 一览（点击展开）</summary>

| 接口 | 说明 |
|---|---|
| `GET /api/health` | 健康检查 |
| `GET /api/quiz` | 获取题目与随机打乱的选项（不含答案） |
| `POST /api/quiz/submit` | 提交答案，通过后签发绑定设备的高度令牌 |
| `GET /api/ornaments` | 全部装饰（含相框 `photoUrl`、署名与得分）与信件总数 |
| `POST /api/ornaments` | 挂装饰或上传相片相框（需有效令牌，按档校验高度） |
| `GET / HEAD /api/photos/:file` | 白名单读取已上传的挂饰相片 |
| `GET /api/letters` | 仅返回信件总数 |
| `POST /api/letters` | 寄信（正文与署名仅管理员及小屋密码可见） |
| `POST /api/cabin/letters` | 校验小屋 6 位密码并读取信件 |
| `GET /api/admin/ornaments` / `letters` | 管理查看装饰与信件（需 `ADMIN_TOKEN`） |
| `DELETE /api/admin/ornaments/:id` / `letters/:id` | 管理删除（删除相框联动清理磁盘相片） |
| `GET / PUT /api/admin/quiz` | 管理查看与在线更新题库（原子落盘、免重启生效） |
| `GET / PUT /api/admin/cabin` | 查询小屋密码状态与在线设置 6 位密码（仅存 SHA-256 哈希） |
| `GET /api/admin/export?format=json\|csv` | 导出全部装饰与信件 |

</details>

<details>
<summary>项目结构（点击展开）</summary>

```text
server.js                 零依赖后端（静态服务 + API + 限流 + 相片校验 + 安全头）
config/                   quiz.json / cabin.json（真实配置不入库，仅提交 *.example.json）
data/                     ornaments.json / letters.json / photos/（运行时数据，不入库）
docs/screenshot.png       README 主场景预览图
tools/
  blender/                资产即代码：无头 Blender 5.2 Python 生成/优化脚本
    build_t7_assets.py    树顶星与木屋起伏粉雪/透明冰棱合包
    build_t8_sleigh.py    3D 圣诞老人雪橇与奔腾驯鹿编队导出
    build_t9_props.py     木屋建筑细节、树下道具与右侧空地合包
  models/cc0/SOURCES.md   CC0 1.0 源模型来源、许可证与重建命令清单（高模不入库）
test/
  test.js                 后端集成测试（安全/隐私/限流/相片/在线配置/持久化）
  e2e/                    零依赖 Chrome CDP 浏览器 E2E（12 套）
    run.js                入口与套件调度（--only <suite>）
    extra.js              flow / eggs / theme / clean / export / viewports / quality
    regress.js            布局、单键盘密码、相框上传、微交互与降级回归
    lib/                  CDP 客户端与测试基座
public/
  index.html              主页面（内联 SVG sprite、入口页、面板、照片保存浮层）
  admin.html              管理页（装饰 / 信件 / 设置）
  css/                    style.css / admin.css / fonts.css
  assets/                 紧凑本地 3D 资产（t7-meshes.json / sleigh.glb / clearing-props.glb）
  js/                     app.js / themes.js / entry.js / icons.js / ornaments.js / music.js / admin.js
  js/scene/*.js           3D 场景各子模块（树体、天空、雪地、木屋、空地、雪橇、特效、光照与材质）
  vendor/                 Three.js v0.170.0 + BufferGeometryUtils + GLTFLoader 及许可证
  fonts/                  Noto Serif SC / Great Vibes / Cormorant Garamond + OFL
THIRD_PARTY_NOTICES.md    第三方开源库、字体与 CC0 1.0 资产声明
```

</details>

## 授权与致谢

- 本项目源自朋友 zY 的「zY的圣诞树」（[`graff40tty/zY-christmas-tree`](https://github.com/graff40tty/zY-christmas-tree)，MIT License），在此基础上重做扩展。
- 本项目整体采用 **MIT License**，详见 [LICENSE](LICENSE)。
- 随仓库分发的第三方开源组件、字体与公有领域模型管线声明详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [tools/models/cc0/SOURCES.md](tools/models/cc0/SOURCES.md)：
  - **Three.js** v0.170.0 及官方 examples（`BufferGeometryUtils.js`、`GLTFLoader.js`），MIT License；
  - **Noto Serif SC**、**Great Vibes**、**Cormorant Garamond** 自托管字体，SIL Open Font License 1.1；
  - 部分有机 3D 角色与道具源自经核验的 **CC0 1.0 Universal（公有领域）** 模型，经离线减面与贴图压缩后本地托管。
