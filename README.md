# 一起装饰这棵圣诞树

大家共创的同一棵 3D 圣诞树：先答 10 道关于树主人的问题，答对 5 道以上
才能挂装饰或上传相片相框；分数越高，装饰能挂得越高，满分可以挂到树顶
星星旁边。想对树主人说的话，写进树旁的红色信箱——只有他一个人能看到。

## 玩法与场景

- **答题门槛**：点「挂装饰」先答题（题目在服务器端，选项顺序每次随机）。
  分数与可挂高度：5 题→下层（高度 ≤30%）、6 题→中下层（≤42%）、
  7 题→中层（≤55%）、8 题→中上层（≤70%）、9 题→上层（≤85%）、10 题→树顶附近。
  高度限制在服务器端强制校验，不只是界面提示。可以重答冲高分，
  成绩令牌 30 分钟有效。进装饰面板时会自动预选一个朝向镜头、没被占用的位置，
  直接点「就挂这里」即可；点树可以换位置，拖动可以转到背面。
- **装饰署名与树上挂相片**：挂装饰面板顶栏内置「挂饰 | 相框」切换。
  挂饰支持 6 种造型 × 8 种颜色；相框模式会在前端 Canvas 自动居中 1:1 裁切与
  压缩预览，复用 8 色复古边框，服务端校验 JPEG/PNG/WebP 二进制魔数并原子落盘至
  `data/photos/`。挂上后点击任意 3D 斜切金边相框即可弹出高清复古相片卡。
  每人最多挂 3 个，可匿名（「一位神秘朋友」）或实名。
- **信箱与小屋**：点树旁的红色 3D 信箱（或「写信」按钮）寄信，最多 500 字，
  可匿名/实名。信件内容和署名只有树主人凭小屋密码或管理台口令可见；
  公开页面只显示「信箱里已有 X 封信」。
- **安静冬夜 3D 场景（Three.js / WebGL，本地零外部请求）**：
  - 主树为 23 层暖金灯光雕塑冷杉（2,700 束针叶枝簇、76 枚玻璃球、
    19 条金珠链、13 个红缎带蝴蝶结、1,146 个自定义着色器暖灯点），
    顶部配 Blender 精雕 3D 多面体宝石切割树顶星（360° 立体高光与温润光晕）。
  - 天象采用 2026 圣诞真实天文月相冷月算法，高位悬于夜空并呈现月海、环形山、
    明暗界线与清冷月晕；搭配 3D 圣诞老人、红金雪橇与驯鹿编队高空掠月巡航。
  - 暖窗小木屋配备起伏粉雪屋顶、垂坠雪檐、45 根透明菲涅尔冰棱、原木/石砌 PBR
    细节、6 格百叶窗、镶板门、松枝花环与锻铁提灯；远景村落屋顶风格统一协调。
  - 树旁与右侧空地分布礼盒、毛绒小熊、雪人、铸铁信箱、雕花木牌、路径提灯、
    暖木锻铁长椅、复古街灯、热可可杯、停驻知更鸟、月光结霜小冰塘、做旧木栅栏
    与挂霜矮雪松。
- **雪地空地微交互**：
  - 点复古街灯：切换主树 3 档灯效（星芒 / 流光 / 复古多色）并伴随灯效切换音。
  - 点热可可杯：升腾暖雾与温柔音效。
  - 点停驻知更鸟：扑翅抖雪并播放清脆鸟鸣。
  - 点木屋烟囱：触发壁炉火星与轻微噼啪声。
- **共享同步与 BGM**：所有人装饰同一棵树，每 15 秒自动同步新装饰和信件数。
  内置两首 WebAudio 原创纯音乐（雪夜柔光 / 热可可摇摆）及隐藏「八音盒」，
  入口点击后淡入，答题/写信时自动降低音量，可随时静音或切换。
- **布置抽屉、净屏与留念照片导出**：右上角「布置」提供 4 套主题（雪夜翡翠 /
  极光冰蓝 / 香槟鎏金 / 玫瑰星河）、三档画质（流畅 / 均衡 / 高清，亦支持
  `?quality=high|balanced|saver`）、雪量开关、BGM 控制、净屏（快捷键 `H`）与
  「保存照片」。照片导出保留桌面/Android `<a download>` 直接下载，同时在微信
  内置浏览器与 iOS/iPadOS 自动弹出极简长按保存预览浮层。
- **画质分级与自适应降级**：DPR、阴影、bloom/FXAA、雪量与星空密度随画质分级，
  低帧率时等待面板关闭后自动降一档；三档均保持完整主树与全部交互功能。
- **零外部依赖与离线自托管**：无构建步骤、零 npm 运行时依赖，全部脚本、字体与
  3D 资产本地托管，运行时不请求任何外部域名，微信内置浏览器可直接打开。

## 换题目

题目和答案只存在服务器端的 `config/quiz.json`（不在 `public/` 里，
不会被静态文件服务出去，答案永远不会发到访客浏览器）。
直接编辑这个文件即可换题，重启服务生效。格式：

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

注意：每题 `id` 不要重复；`answer` 填正确选项的 `id`；
选项顺序在每次请求时随机打乱，不用担心答案位置被摸清。
`passScore` 是及格线（答对几道才能装饰），建议保持 5。
高度分档按 10 题设计（5/6/7/8/9/10 题对应六档），建议保持 10 题。

## 彩蛋（共 13 个，页面有计数器 + 图鉴）

底部第三枚计数按钮就是彩蛋计数器，点开是「彩蛋图鉴」：
已发现的显示名字，没发现的只给一句提示。每个彩蛋都可以重复触发，
第一次发现会有钟声、计数按钮弹跳、震动和带进度的 toast。

1. 连点树顶星星 5 下 → 烟花 + 彩灯彩虹波浪
2. 摇手机（或三连点倒计时 / 按 S 键）→ 雪崩
3. 连点左上标题 5 次（或键盘输入 `merry`）→ 金币雨
4. 点月亮 → 流星；流星飞过时再点月亮 → 圣诞老人祝福卡
5. 圣诞老人雪橇周期性飞过月亮，点中他 → 特殊祝福卡 + 金币雨
6. 快速甩转圣诞树 → 雪花旋涡 + 挂饰大幅摆动
7. 长按圣诞树 → 烛光模式开关
8. 信里写关键词（增肌/考试/发财/健康/Rosé/林俊杰/汤令山/漫威等）→ 对应动画
   （仅在作者自己设备上检测，不影响信件隐私）
9. 第 25 个装饰达成 → 全树庆祝烟花
10. 连点音乐按钮 5 下 → 解锁隐藏 BGM「八音盒」
11. 点木牌 3 下 → 木牌晃一晃，捎来一句祝福
12. 把镜头一路拉到最近 → 凑近看星星
13. 双击夜空 → 极光亮一下

彩蛋进度存在浏览器 `localStorage` 的 `xtree-eggs`（既有 key 保持兼容）。

## 本地运行与测试

```bash
node server.js            # 默认 http://localhost:3000
PORT=8080 ADMIN_TOKEN=你的口令 node server.js
```

```bash
npm test                                            # 后端集成测试（缺 quiz.json 时自动回退 quiz.example.json）
npm run test:e2e                                    # 全量 12 套浏览器 E2E（需本机 Chrome）
node test/e2e/run.js --only layout,touch,viewports  # 定向跑指定套件
node --check server.js                              # 单文件语法检查
```

测试使用临时数据目录，不会碰真实数据；正式部署仍需在服务器导入真实的
`config/quiz.json` 与 `config/cabin.json`（真实配置已被 `.gitignore` 忽略）。
12 套 E2E 套件：`endpoints`、`fonts`、`layout`、`touch`、`flow`、`eggs`、`theme`、
`clean`、`export`、`viewports`、`quality`、`regress`（覆盖布局/触控、相框上传、
空地微交互、入口稳定性、单键盘密码、降级延迟等回归）。
无头 Chrome + SwiftShader 仅用于验证行为、布局与构图，帧率不代表真机性能；
移动端验收以手机真实浏览器为准。

环境变量：

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 监听端口 | `3000` |
| `DATA_DIR` | 数据目录（`ornaments.json` / `letters.json` / `photos/`） | `./data` |
| `ADMIN_TOKEN` | 管理口令（不设则管理接口禁用） | 无 |
| `QUIZ_SECRET` | 答题令牌签名密钥（不设则自动生成并存到 `DATA_DIR/.quiz-secret`） | 自动生成 |
| `QUIZ_FILE` | 题目配置文件路径 | `./config/quiz.json` |

## 管理

打开 `/admin`，输入管理口令后有两个标签页：

- **装饰**：全部装饰（含相框挂饰缩略图预览）、署名、答题分数、高度，可删除（删除相框装饰联动清理磁盘相片文件）
- **信件**：信箱里的全部信件（含实名），可删除

导出 JSON/CSV 同时包含装饰和信件。口令只存在浏览器 `sessionStorage`，
服务端用常量时间比较校验。

防刷与安全：答题令牌 HMAC 签名 + 绑定设备 + 30 分钟过期、答题提交限流
（每 IP+设备每小时 10 次）、每设备最多 3 个装饰 / 10 封信、IP 限流、
信件 500 字上限、敏感词过滤、相片二进制魔数校验与白名单文件读取、
请求体大小限制、安全响应头（CSP 无 `unsafe-inline`/`unsafe-eval`）、
所有用户文本以 `textContent` 渲染防 XSS。

## API 一览

| 接口 | 说明 |
|---|---|
| `GET /api/health` | 健康检查 |
| `GET /api/quiz` | 题目 + 打乱的选项（无答案） |
| `POST /api/quiz/submit` | 提交答案，返回分数；通过则返回签名令牌与高度档 |
| `GET /api/ornaments` | 全部装饰（含相框 `photoUrl`、署名与分数）与信件总数 |
| `POST /api/ornaments` | 挂装饰或相框（需有效答题令牌，高度按档校验） |
| `GET / HEAD /api/photos/:file` | 白名单读取已上传的挂饰相片 |
| `GET /api/letters` | 只返回信件总数 |
| `POST /api/letters` | 寄信（内容仅管理员与小屋密码可见） |
| `POST /api/cabin/letters` | 校验小屋密码并读取信件 |
| `GET /api/admin/ornaments` / `letters` | 管理查看（需口令） |
| `DELETE /api/admin/ornaments/:id` / `letters/:id` | 管理删除（联动删除对应相片文件） |
| `GET /api/admin/export?format=json\|csv` | 导出装饰+信件 |

## 部署与备份提醒

已备好 `Dockerfile` + `docker-compose.yml`（单服务、3000 端口、
`data` 卷持久化、资源上限 0.5 CPU / 512MB）。
正式配置（`config/quiz.json`、`config/cabin.json`）与 `ADMIN_TOKEN`
在部署端导入/注入，严禁提交仓库。

备份与升级时请务必完整保留 `DATA_DIR`（默认 `./data/`）下的全部文件：
`ornaments.json`、`letters.json`、`.quiz-secret` 以及运行时上传的相片目录
**`data/photos/`**，避免丢失用户挂上的树上相片。

## 项目结构

```text
server.js                 零依赖后端（静态服务 + API + 限流 + 相片校验 + 安全头）
config/                   quiz.json / cabin.json（真实配置不进仓库，仅提交 *.example.json）
data/                     ornaments.json / letters.json / photos/（运行时数据与相片，不进仓库）
tools/
  blender/                资产即代码：无头 Blender 5.2 Python 生成/优化脚本
    build_t7_assets.py    精雕树顶星与木屋起伏粉雪/透明冰棱合包
    build_t8_sleigh.py    3D 圣诞老人雪橇与奔腾驯鹿编队优化导出
    build_t9_props.py     木屋细节、礼盒、小熊、雪人及右侧空地道具合包
  models/cc0/SOURCES.md   CC0 1.0 源模型来源、许可证与重建命令清单（高模二进制不入库）
test/
  test.js                 后端集成测试（安全/隐私/限流/持久化/相片/权限）
  e2e/                    零依赖 Chrome CDP 浏览器 E2E（12 套）
    run.js                入口与套件调度（--only <suite>）
    extra.js              flow / eggs / theme / clean / export / viewports / quality
    regress.js            布局、单键盘密码、相框上传、空地微交互与降级回归
    lib/                  CDP 客户端与测试基座（fixture seed、44px 热区测量）
public/
  index.html              主页面（内联 SVG sprite、入口页、面板、微信/iOS 照片保存浮层）
  admin.html              管理页
  css/style.css           设计 token + 全部组件与响应式样式
  css/admin.css           管理页样式
  css/fonts.css           @font-face（全部自托管）
  assets/                 紧凑本地 3D 资产（t7-meshes.json / sleigh.glb / clearing-props.glb）
  js/app.js               主逻辑：答题、挂装饰/相框、写信、小屋、微交互、布置抽屉、照片保存、彩蛋
  js/themes.js            4 套主题的 UI 与场景配色
  js/entry.js             入口页脚本
  js/icons.js             emoji → SVG sprite 图标映射
  js/ornaments.js         6 种挂饰与 3D 斜切复古相框
  js/music.js             WebAudio BGM 与微交互音效引擎
  js/admin.js             管理页脚本
  js/scene/*.js           3D 场景模块（index / tree·treeShape·fir·treeTrim·treeLights /
                          sky·backdrop·snow / ground·groundExtras·decals /
                          cabin·mailbox·signpost·character·village·sleigh /
                          meshLoader / effects / quality / post / materials / layout /
                          textures / env·pbr）
  vendor/                 three.module.min.js v0.170.0 + THREE-LICENSE.txt
    addons/               官方 examples 工具（utils/BufferGeometryUtils.js、
                          loaders/GLTFLoader.js）+ LICENSE-three.txt
  fonts/                  Noto Serif SC / Great Vibes / Cormorant Garamond + OFL
THIRD_PARTY_NOTICES.md    第三方开源库、字体与 CC0 1.0 资产声明
```

## 技术说明

- 服务端：Node ≥20，零 npm 运行时依赖（内置 `http`/`fs`/`crypto`），
  JSON 文件与相片均采用原子写持久化（临时文件 + rename）；静态资源带 ETag、
  支持 `.glb`（`model/gltf-binary`），字体与 `/vendor/` 用 `immutable` 长缓存，
  代码与配置 `no-cache`。
- 前端：原生 ES Modules + 本地打包的 Three.js v0.170.0，无构建步骤；
  `meshLoader.js` 通过内存级 `createImageBitmap` 解码 `.glb` 贴图，
  运行时保持零外部请求与零 `blob:` 贴图请求。
- 资产管线：规则几何与硬表面建筑通过 `tools/blender/*.py` 无头生成；
  复杂有机角色与道具采用经核验的 CC0 1.0 源模型离线减面、重排枢轴与贴图压缩，
  导出紧凑本地 `.glb` / JSON 合包并保留程序化回退保护。
- UI：`public/css/style.css` 统一管理设计 token 与磨砂玻璃细金边样式；
  图标全部来自 `index.html` 内联 SVG sprite，用户文本严格走 `textContent`。
- 字体：Noto Serif SC（思源宋体）、Great Vibes、Cormorant Garamond 全部自托管于
  `public/fonts/`，`@font-face` 集中在 `public/css/fonts.css`（`font-display: swap`）。
- 隐私：题目答案只在服务器端；信件文本与署名不进公开 API、不进日志；
  匿名装饰/信件不存储名字。

## 授权与致谢

- **Three.js** v0.170.0 © Three.js Authors，MIT License，
  本地打包于 `public/vendor/three.module.min.js`，许可证见
  `public/vendor/THREE-LICENSE.txt`；同版本官方 examples 中的
  `public/vendor/addons/utils/BufferGeometryUtils.js` 与
  `public/vendor/addons/loaders/GLTFLoader.js` 同属 MIT License，许可证见
  `public/vendor/addons/LICENSE-three.txt`。
- **Noto Serif SC** © Google Inc.，SIL Open Font License 1.1，
  本地托管于 `public/fonts/noto-serif-sc/`，见 `OFL.txt`。
- **Great Vibes** © 2010 The Great Vibes Pro Project Authors，
  SIL Open Font License 1.1，本地托管于 `public/fonts/great-vibes/`，见 `OFL.txt`。
- **Cormorant Garamond** © 2015 The Cormorant Project Authors，
  SIL Open Font License 1.1，本地托管于 `public/fonts/cormorant-garamond/`，见 `OFL.txt`。
- **CC0 1.0 3D 源模型管线**：`public/assets/sleigh.glb` 与
  `public/assets/clearing-props.glb` 中部分有机角色与道具源自经核验的
  CC0 1.0 Universal（公有领域）3D 模型，经离线减面优化后本地托管；
  完整来源清单见 `tools/models/cc0/SOURCES.md`。
- 本项目其余业务代码、着色器、程序化几何与纹理、音效及原创 WebAudio BGM 旋律
  均为本项目原创实现。
