# 拾集 · 校园二手集市（微信小程序版）

小程序版复用本地 Node API 服务和 `data/db.json`，账号、商品、申请、订单、私信、评分都来自同一份服务端数据。界面按原网页版的设计语言重做，所有交互都按手机触屏习惯实现。

## 快速开始

1. **启动服务端**：小程序通过 `x-session-token` 访问 API。

   ```bash
   cd campus_store          # 项目根目录
   npm start
   ```

   服务端默认监听 `3000`，根路径状态页和网页版 `/admin` 仍可访问。要启用微信一键登录，启动时额外设置小程序 AppSecret：`WX_SECRET=... npm start`（AppID 默认读取 `project.config.json`）。

2. 用**微信开发者工具**导入目录：

   ```
   miniprogram/
   ```

   - AppID 用项目里预填的实际 AppID（微信登录需要它对应的 AppSecret）；只体验账号密码登录时也可以换成自己的 AppID 或测试号（见 `project.config.json`）。
   - 打开「详情 → 本地设置」，勾选 **不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书**。
   - 默认服务端地址由项目根目录的 `npm run lan-ip` 写入 `miniprogram/utils/config.js`（当前是 `http://192.168.50.29:3000`，以该文件为准），开发者工具和同一个 Wi-Fi 下的手机都可以直接用；电脑 IP 变了见下方「真机调试」。

3. 编译运行。演示账号（密码都是 `123456`）：

   | 用户名 | 场景 |
   | --- | --- |
   | `linxm` | 有闲置、有待审申请、有一笔进行中订单 |
   | `zhouya` | 买家：有一笔进行中订单，确认面交后即可评分 |
   | `suqing` | 有等待卖家处理的申请 |
   | `chenzx` | 发布教材、篮球 |
   | `hejs` | 新人账号 |

4. 登录页底部有「服务端地址」入口，也可以在 **我的 → 服务端地址** 里修改。

## 语音消息

聊天页按住输入框（或输入框左边的话筒按钮）开始录音，松开发送一条语音消息，上滑取消；点语音气泡播放，再点停止。录音用小程序原生 `wx.getRecorderManager`（mp3、单声道 16kHz），**不需要插件**。

- 录音最长 60 秒；短于 1 秒不发送。
- 语音用 `wx.uploadFile` 以 multipart 二进制上传到 `/api/upload/voice`（不再把整段录音 base64 塞进 JSON），拿到 `/uploads/...` 地址后再发消息；服务端存到 `data/uploads/`，消息里只记录地址和时长。服务端会按文件头识别真实格式（开发者工具录出来常是 webm/opus，不是声明里的 mp3），自动用正确的扩展名和 `Content-Type` 返回；历史上扩展名不对的语音会在启动时自动纠正。旧版 data URL 上传仍然兼容。
- 服务端会定期清理 `data/uploads/` 里没有被任何商品/消息引用的孤儿文件（24 小时内的新文件不动）。
- 播放用 `wx.createInnerAudioContext`，同一时间只播一条，离开聊天页自动销毁。
- 聊天每 5 秒增量拉取新消息（只取比最后一条更新的），不再整段重拉。
- 第一次录音会弹麦克风授权；拒绝后需在微信「设置 → 权限」里打开。

## 真机调试

- 手机和电脑连同一个 Wi-Fi。服务端地址默认就是电脑的局域网 IP；如果电脑 IP 变了，在项目根目录运行 `npm run lan-ip` 自动识别并写入新 IP（也可以手动指定 `npm run lan-ip -- 192.168.1.5`），然后重新编译；小程序里也能手动改。
- Windows 首次运行 Node 时，在防火墙弹窗里允许「专用网络」。
- 微信对**真机 `wx.request`** 默认强制 HTTPS + 域名白名单：开发者工具的「不校验合法域名」只对模拟器和部分调试模式生效，普通预览/体验版访问局域网 HTTP 可能被拦截。要上真机体验版，需要给服务端套 HTTPS 并在小程序后台配置 request 合法域名；本项目只做校园内网演示，未包含证书配置。
- **HTTP 图片兼容**：新版基础库（3.x）在真机上不再加载 `http://` 的 `<image>`，控制台会提示「图片链接不再支持 HTTP 协议，请升级到 HTTPS」。小程序端 `utils/image.js` 做了兼容层：遇到 HTTP 图片先用 `wx.downloadFile` 下载到本地临时文件，再把本地路径交给 `<image>` / `wx.previewImage`，所以现在的局域网 HTTP 演示在真机上也能正常出图。正式发布仍建议把服务端换成 HTTPS。
- 控制台里 `[Event] 21 listeners of event WindowInfoChanged have been added, possibly causing memory leak.` 是基础库 3.x 的调试告警；项目本身没有注册任何窗口监听，不影响功能，可以直接忽略（换一个基础库版本也可能消失）。

## 功能

- **集市**：搜索（商品名/描述/类别/同学）、8 个分类、信誉/最新/价格/热度排序、发布时间与价格区间筛选、下拉刷新、触底加载更多。
- **详情**：多图轮播与全屏预览、成色/库存/申请数、卖家信誉卡片（可进卖家主页）、收藏、售前咨询、申请购买（数量步进 + 留言 + 滑动确认）、TA 的其他闲置、分享。
- **发布 / 编辑**：最多 5 张图（选图后自动压缩上传）；上传/换图/输入框失焦都不会自动调用 AI，只有点击「AI 填写信息」按钮才会按当前第一张图重新填写名称/价格/描述/分类（会覆盖已填内容；未配置 Key 时回退简短模板）、成色滑杆 + 快捷选择、分类、数量、价格、滑动上架；已上架商品还能改价、补货、换图、改描述，降价会通知收藏的同学。
- **我的购买**：订单列表（进行中 / 已完成 / 已取消）、确认面交、取消订单、私信入口、五星评分（完成后才能评）。
- **我的申请**：等待回复 / 已同意 / 被拒绝，等待中可撤回申请，同意后可直接进入我的购买，拒绝后确认即移出。
- **我的生意**：全部/待审批/在架/已结束分栏，申请列表、同意、带理由拒绝、编辑、下架，买家咨询列表，成交订单的确认面交/取消/私信，全部使用滑动确认或确认弹窗。
- **售前咨询**：详情页「问卖家」即可按商品开聊，成交前也能问成色、配件和面交时间；成交后继续使用订单私信。
- **同学主页**：在售闲置、卖出/买到/评价统计、全部交易评价。
- **收藏 / 通知 / 私信 / 信誉排行榜 / 使用指南**。
- **微信登录**：登录页「微信一键登录」，第一次使用需绑定已有账号或注册新账号，之后同一微信可直接进入；一个微信只对应一个账号。
- **校区核验**：注册页需要填写 4 位校区码和 4 位校区密码，服务端按校区列表核验通过后才能创建账号（默认校区 `1234` / `5678`，管理员可在后台修改）；登录和已注册账号不受影响。管理端 <http://localhost:3000/user> 支持批量添加校区和学生。
- **语音消息**：聊天页长按输入框（或输入框左下角的话筒按钮）录音，松开发送语音，上滑取消；点语音气泡播放，再点停止。用小程序原生录音，不需要任何插件。
- **管理后台**：我的 → 管理后台，输入管理员口令（默认 `sasu123456`，即服务端 `MONITOR_PASSWORD`）后，可查看全部账号的明文密码、搜索账号、一键显示/复制密码、重置密码（重置后该账号登录态失效），查看账号/商品/待处理/订单/在线概览，并在「AI 配置」里修改 API Key、Base URL 和模型，在「校区核验」里修改注册用的校区码和校区密码（保存后立即生效）。管理员口令只用于这一页，和普通账号登录无关；登录态是单独的 `mp_admin_token`（`x-monitor-token` 头，12 小时有效）。
- **外观**：原网页版同一套米色纸感 + 墨绿强调色设计，支持深色模式（我的 → 深色模式），所有页面同步。
- **登录态**：小程序不自动携带 Cookie，改为 `x-session-token` 头；`保持登录` 对应 30 天 token 有效期。
- **动态 UI**：按钮按下 92% 弹簧回弹；深色模式从点击位置液态扩散换肤；商品卡片按住时光晕跟随手指并轻微浮起；申请/审批/下架/发布使用滑动确认；提交申请后缩略图飞向「我的申请」。
- **玻璃底部导航**：iOS 风格悬浮玻璃条（backdrop-filter），三个 Tab，选中胶囊随切换滑动。
- **内容安全**：发布接口与 AI 双重校验，作业代写/代考、打架约架、管制刀具、枪支模型、赌博物品、现金、违禁品、色情等内容会被拒绝，不会生成商品信息。

## 目录结构

```
miniprogram/
├─ app.js / app.json / app.wxss     # 会话、主题、导航、全局设计系统
├─ project.config.json              # 开发者工具项目配置（urlCheck 已关闭）
├─ sitemap.json
├─ utils/
│  ├─ api.js                        # wx.request 封装、token、图片压缩/上传
│  ├─ config.js                     # 服务端地址、图片 URL 解析
│  ├─ format.js                     # 金额、时间、信誉、商品视图数据
│  ├─ image.js                      # HTTP 图片转本地临时文件（真机兼容）
│  ├─ recorder.js                   # 录音管理器单例（语音消息）
│  └─ theme.js                      # 页面深色模式同步
├─ components/
│  ├─ item-card/                    # 商品卡片（收藏、售罄、已申请状态）
│  ├─ slide-confirm/                # 拖动填充确认（原网页版的滑动确认）
│  └─ empty-state/                  # 空状态
└─ pages/
   ├─ index/                        # 集市
   ├─ detail/                       # 商品详情 + 申请
   ├─ publish/                      # 发布闲置
   ├─ me/                           # 我的
   ├─ auth/                         # 登录 / 注册
   ├─ orders/                       # 我的购买
   ├─ applications/                 # 我的申请
   ├─ business/                     # 我的生意
   ├─ favorites/                    # 我的收藏
   ├─ chat/                         # 私信 / 售前咨询（5 秒轮询）
   ├─ notifications/                # 通知中心
   ├─ leaderboard/                  # 信誉排行榜
   ├─ guide/                        # 使用指南
   ├─ edit/                         # 编辑已上架闲置
   ├─ user/                         # 同学主页（在售 + 交易评价）
   └─ admin/                        # 管理后台（账号密码、重置、概览、AI 配置）
```

## 与服务端的接口约定

本次改动都在 `server.js`，向后兼容网页端：

- 登录 / 注册：当请求头带 `x-client: miniprogram` 时，响应额外包含 `sessionToken`；网页端仍只下发 HttpOnly `sid` Cookie。注册（含微信绑定注册）必须额外带 `campusCode` 和 `campusPassword`（各 4 位数字），核验不通过返回 403。
- 会话识别：`sessionOf()` 依次尝试 Cookie `sid`、`x-session-token` 头、`Authorization: Bearer <token>`。
- 退出登录：同样支持上述三种令牌来源。
- 微信登录：`GET /api/wechat/status` 返回是否已配置；`POST /api/wechat/login` 用 `{ code, remember }` 换 openid，已绑定时直接返回 `sessionToken`，未绑定时返回 `{ needBind: true, bindToken }`；`POST /api/wechat/bind` 用 `{ bindToken, mode: "login" | "register", ... }` 绑定已有账号或注册并绑定。
- 图片：小程序把压缩后的图片读成 base64 data URL，同时用离屏 canvas 生成一张最长边 360px 的 JPEG 缩略图，一起走 `POST /api/upload`（`{ image, thumb }`）；服务端保存原图（png/jpg/webp）和 `<原图名>.thumb.jpg`，列表接口用 `coverThumb` / `thumbs` 下发缩略图，老图或低版本基础库自动回退原图。生成失败不影响上传。
- 集市列表：`GET /api/feed` 返回 `nextCursor`，下一页带 `cursor=<nextCursor>`（同一筛选条件下的签名，换筛选会 400）；响应仍兼容老的 `page` 参数。小程序端按游标追加并做 id 去重。
- AI：沿用 `POST /api/ai/describe`，返回 `title` / `price` / `description` 三项；未配置 Key 时返回简短的模板信息。
- 管理配置：管理后台用 `GET/POST /api/monitor/settings` 读取/更新，POST 接受 `{ apiKey, baseUrl, model, campusCode, campusPassword }`，`{ clearKey: true }` 清除 Key；Base URL 必须以 `http://` 或 `https://` 开头，校区码和校区密码必须是 4 位数字。
- 售前咨询：`GET/POST /api/chat/item/:itemId`，按「商品 + 买家」形成会话；卖家查看时需带 `?peer=<buyerId>`。
- 订单：`POST /api/orders/:id/confirm` 确认面交完成，`POST /api/orders/:id/cancel` 取消并把库存加回；只有 `completed` 订单能评分（`POST /api/orders/:id/rate`）。同意申请时订单会带 `expiresAt`（默认 72 小时后），超过时限未确认面交会由服务端自动取消、退回库存并通知买卖双方；「我的购买」「我的生意」会显示确认截止时间。
- 语音消息：`POST /api/chat/:orderId` 或 `POST /api/chat/item/:itemId` 额外接受 `{ audio: "data:audio/mpeg;base64,...", duration }`，服务端存到 `data/uploads/` 并返回 `audio` / `duration` 字段（`GET` 时一起下发）。
- 申请撤回：`POST /api/applications/:id/withdraw`。
- 编辑商品：`PUT /api/items/:id`（服务端同时接受 `PATCH`，卖家本人），支持改价、补货、换图、改描述。
- 同学主页：`GET /api/users/:id`，返回在售商品、卖出/买到统计和交易评价。
- 管理后台：`POST /api/monitor/login` 带 `x-client: miniprogram` 时响应额外返回 `monitorToken`；之后用 `x-monitor-token` 头访问 `GET /api/monitor/users`、`GET /api/monitor/overview`、`GET/POST /api/monitor/settings`、`POST /api/monitor/users/:id/password`，退出用 `POST /api/monitor/logout`。网页版后台仍用 `mnt` Cookie，两种方式共用同一套管理员会话。
- 学生 / 校区批量管理（网页 `/user`，需管理员会话）：`GET/POST /api/user/campuses`、`POST /api/user/campuses/batch`、`PATCH/DELETE /api/user/campuses/:id`、`GET /api/user/students?q=`、`POST /api/user/students/batch`；`/api/monitor/users` 额外返回每位学生的 `campusId / campusCode / campusName`。

## 已知限制

- **网页版已移除**：主站和 9 屏介绍页都不在工作区里；小程序里的「使用指南」页承载流程和 FAQ。管理后台既可以在小程序里打开（我的 → 管理后台），服务端也保留了网页版 `/admin`。
- **AI 配置入口**：在「我的 → 管理后台 → AI 配置」或网页 `/admin` 里修改 API Key、Base URL 和模型，保存后立即生效；也可以停掉服务后手动编辑 `data/db.json` 的 `settings`。
- **微信登录需要 AppSecret**：服务端启动时设置 `WX_SECRET` 才会启用；`WX_SECRET` 只放环境变量，不要提交到仓库。
- 没有做支付、担保交易、图片 OCR 等；仍是校园演示项目。
- 真机访问 HTTP 局域网服务受微信域名校验限制，见上方「真机调试」。
- 小程序没有 Cookie，退出/换服务器后需要重新登录（token 存在 `wx.setStorageSync('mp_token')`）。

## 自检

项目根目录提供了静态检查脚本（页面文件齐全、WXML 标签闭合、事件处理函数存在、组件路径、require 路径）：

```bash
cd campus_store          # 项目根目录
node check-mp.js
```

接口层已用 `PORT=3100` + 独立 `DATA_DIR` 跑过完整流程：小程序登录、token 会话、图片上传、AI 模板信息、发布、申请、审批、扣库存、订单、私信、买卖双方评分、收藏、通知、下架、网页 Cookie 登录兼容、退出登录。
