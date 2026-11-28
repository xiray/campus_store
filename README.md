# 拾集 · 校园二手集市（微信小程序 + API 服务端）

网页版（主站、介绍页、监控站）已经删除。仓库现在只保留**微信小程序**，以及它依赖的零依赖 Node API 服务；账号、商品、申请、订单、私信、评分都保存在服务端的 `data/db.json` 里。服务端只提供 `/api/*` 接口和 `/uploads/*` 图片，不再有网页页面。

## 功能

- **集市**：搜索、8 个分类、信誉/最新/价格/热度排序、发布时间与价格区间筛选、下拉刷新、触底加载。
- **详情**：多图轮播、成色与库存、卖家信誉、收藏、申请购买（数量 + 留言 + 滑动确认）、分享。
- **发布**：最多 5 张图自动压缩上传、AI 写描述、成色滑杆、分类、数量、价格、滑动上架。
- **交易**：我的购买、我的申请、我的生意（同意/带理由拒绝/下架）、私信（5 秒轮询）、五星评分。
- **其他**：收藏、通知中心、信誉排行榜、使用指南、深色模式、账号注册登录。

## 目录结构

```
├─ server.js           # HTTP 服务、REST API、会话、AI 调用
├─ lib/store.js        # JSON 数据层（内存 + 防抖落盘）
├─ seed.js             # 重新生成演示数据与商品插画
├─ check-mp.js         # 小程序静态自检脚本
├─ data/db.json        # 运行时数据（不进版本库）
├─ data/uploads/       # 上传图片（不进版本库）
├─ miniprogram/        # 微信小程序（页面、组件、utils）
└─ package.json
```

网页版源码已从工作区删除，完整保留在提交 `dd9bada` 里；需要恢复时运行 `git checkout dd9bada -- public`，服务端原有的静态页面路由还在，可直接继续用。

## 启动 API 服务

```bash
cd D:\campus_store
npm start          # 或 node server.js
```

要求 Node >= 18。默认监听 `0.0.0.0:3000`，环境变量：

- `PORT`（默认 3000）
- `HOST`（默认 0.0.0.0）
- `MONITOR_PASSWORD`（监控接口口令，默认 `sasu123456`）

小程序的所有数据都从这个服务读取，**服务没启动时小程序会提示连不上服务器**。

## 打开小程序

1. 微信开发者工具导入 `D:\campus_store\miniprogram`，AppID 用测试号即可。
2. 「详情 → 本地设置」勾选「不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书」。
3. 默认服务端地址 `http://127.0.0.1:3000`；真机调试时在「我的 → 服务端地址」改成电脑的局域网 IP。
4. 演示账号密码均为 `123456`：

| 用户名 | 场景 |
| --- | --- |
| `linxm` | 有闲置、有待审申请、有一笔成交订单 |
| `zhouya` | 买家：有成交订单，可私信/评分 |
| `suqing` | 有等待卖家处理的申请 |
| `chenzx` | 发布教材、篮球 |
| `hejs` | 新人账号 |

完整说明见 [`miniprogram/README.md`](miniprogram/README.md)。

## 重新生成演示数据

```bash
node seed.js --force
```

会覆盖 `data/db.json`，并重新生成示例商品和插画。

## DeepSeek API 配置

监控站页面已经随网页前端一起删除，目前**没有可视化配置入口**。需要 AI 生成商品描述时，直接改服务端数据：

1. 先停掉正在运行的 node 服务（否则内存里的旧数据会覆盖你的修改）。
2. 编辑 `data/db.json`，找到：

   ```json
   "settings": {
     "apiKey": "sk-你的Key",
     "baseUrl": "https://api.deepseek.com",
     "model": "deepseek-chat"
   }
   ```

3. 重新启动 `npm start`。

说明：

- Key 只保存在服务端，不会下发到小程序。
- Key 为空时，发布页的 AI 会退回本地模板描述，仍然可以正常发布。
- `/api/ai/describe` 发送的是「文本 + 图片」多模态格式。官方 DeepSeek 接口如果不接受图片，会返回错误并自动回退模板描述；想真正读图，需要把 `baseUrl` / `model` 换成支持视觉的 OpenAI 兼容服务。

## 小程序自检

```bash
npm run check:mp
```

检查页面文件是否齐全、WXML 标签是否闭合、事件处理函数是否存在、组件和 `require` 路径是否正确。

## 数据与安全

- 数据存于 `data/db.json`，单进程写入；删除该文件即可重置（或 `node seed.js --force`）。
- 上传图片在 `data/uploads/`。
- 密码使用 `scrypt` 加盐哈希；网页会话用 HttpOnly Cookie，小程序用 `x-session-token`。
- 这是校园演示项目：没有做 TLS、限流、CSRF token 等生产级加固，正式部署前需要补齐。
- 真机访问局域网 HTTP 服务受微信域名校验限制，详见小程序 README。
