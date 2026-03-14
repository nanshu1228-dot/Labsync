# 🧪 Steel Lab — 实验数据管理平台

**研究生的实验数据终于有地方管了。** 样品、热处理、表征文件、分析笔记，全部集中在一个 Web App 里，拖入文件自动归档，Google Drive 自动同步，全部跑在免费服务上。

## 💡 为什么用这个

| 痛点 | Steel Lab 的解法 |
|------|-----------------|
| 实验文件散落在 U 盘、微信、邮件里 | 拖入文件 → AI 自动识别类型 → 一句话归档 |
| 每次找数据要翻半天文件夹 | Cmd+K 全局搜索，秒级定位 |
| 组里共享数据靠拷来拷去 | Google Drive 自动双向同步，永不丢失 |
| 热处理参数记在纸上 | 结构化录入，多步工艺、模板复用 |
| 类似工具要收费/要自建服务器 | **全免费**，Cloudflare 免费额度 + Google 学生 2TB |

## 💰 成本：¥0

这是真正的零成本方案：

- **Cloudflare 免费额度**：Pages 无限请求 + D1 数据库 5GB + R2 存储 10GB + Workers — 个人科研完全够用
- **Google 学生优惠**：用 edu 邮箱申请 Google One AI Premium，免费 12 个月，含 **2TB Drive 存储** — 用来存你所有的 XRD raw 文件、EBSD 数据、SEM 图片绰绰有余
- **DeepSeek API**：AI 归档用的模型，**百万 token 只要 ¥1**（约 GPT-4 的 1/30），一次归档约 ¥0.01，一年用下来可能还不到一杯咖啡

## ✨ 功能

- **样品管理** — 成分、多步热处理、分组、模板一键复用
- **AI 对话归档** — 拖入文件 → AI 自动分析 → 对话确认 → 一键归档到对应样品
- **Google Drive 双向同步** — Service Account 免登录，Cron 自动跑，永不过期
- **跨样品分析笔记** — 对比图、总结、关联多个样品
- **Cmd+K 全局搜索** — 搜样品、文件名、表征结果
- **深色 / 浅色主题**
- **自定义表征类型** — 默认材料科学（XRD/EBSD/SEM/TEM...），可在 Settings 里一键改成你领域的（NMR/HPLC/Raman...）
- **功能可选** — Drive 同步、AI、邮件通知，不配置就自动跳过，不报错

## 🚀 5 分钟部署

### 前置条件

- [Node.js](https://nodejs.org/) ≥ 18
- [Cloudflare 免费账号](https://dash.cloudflare.com/sign-up)

### 步骤

```bash
# 1. Clone
git clone https://github.com/nanshu1228-dot/Labsync.git
cd Labsync

# 2. 安装依赖
npm install

# 3. 登录 Cloudflare
npx wrangler login

# 4. 交互式初始化（创建数据库、可选配置 Drive/AI/邮件）
npm run setup

# 5. 部署（如果 setup 中跳过了）
npm run deploy
```

交互式脚本会引导你完成所有配置，全程不需要改代码。

## ⚙️ 可选配置

以下功能都是**可选的**，不配置不会报错，对应功能自动隐藏。

### Google Drive 同步（推荐）

1. 前往 [Google Cloud Console](https://console.cloud.google.com/iam-admin/serviceaccounts) 创建 Service Account
2. 生成 JSON Key 并下载
3. 在 Google Drive 创建一个文件夹，共享给 Service Account 邮箱（Editor 权限）
4. 设置 secrets：

```bash
npx wrangler pages secret put GD_SERVICE_KEY --project-name=steellab
npx wrangler pages secret put GD_ROOT_FOLDER_ID --project-name=steellab
```

5. （可选）部署 Cron Worker 实现每天自动同步：

```bash
cd workers/steellab-cron
npx wrangler deploy
```

> **💡 学生党福利**：用 edu 邮箱申请 [Google One AI Premium 学生优惠](https://one.google.com/explore-plan/ai-premium-student)，免费获得 12 个月 2TB Drive 存储，拿来当你的实验数据仓库。

### AI 归档

在 Settings 页面配置 API Endpoint 和 Key。兼容 OpenAI 格式，**强烈推荐 [DeepSeek](https://platform.deepseek.com/)**：

- Endpoint: `https://api.deepseek.com/v1/chat/completions`
- Model: `deepseek-chat`

> **💡 为什么推荐 DeepSeek**：百万 input token $0.27，是 GPT-4 的 **1/30**，而且中文表现极好。充值 ¥10 大概能用一整年。也支持 OpenAI、Claude 等任何 OpenAI-compatible API。

### 邮件通知

```bash
npx wrangler pages secret put RESEND_API_KEY --project-name=steellab
npx wrangler pages secret put NOTIFY_EMAIL --project-name=steellab
```

免费额度：[Resend](https://resend.com/) 每月 3000 封。

### Cloudflare Access 认证

如果需要限制访问（比如课题组多人共用）：

1. Cloudflare Dashboard → Zero Trust → Access → Applications 添加域名
2. 设置允许的邮箱/域名
3. `npx wrangler pages secret put ADMIN_EMAIL --project-name=steellab`

不配置则以单用户模式运行，所有人都是 admin。

### R2 文件缓冲

归档时文件先上传到 R2，再由 Cron 同步到 Drive。取消 `wrangler.toml` 中 R2 相关注释即可。

不配置 R2 时归档仍可用，只是跳过文件上传（仅创建数据库记录）。

## 🏷️ 自定义表征类型

默认配置适用于材料科学。化学、生物、物理等领域：

**Settings → 表征类型管理 → 增删你的表征手段**

例如：NMR, HPLC, GC-MS, IR, Raman, AFM, XPS, SAXS, DLS, PCR...

修改后全局生效。

## 🏗️ 架构

```mermaid
graph LR
  A[浏览器] -->|API| B[Pages Functions]
  B --> C[(D1 数据库)]
  B --> D[R2 缓冲]
  D -->|Cron| E[Google Drive]
  E -->|Cron| C
  B -.->|可选| F[AI API]
  B -.->|可选| G[Resend 邮件]
```

全部运行在 Cloudflare 免费额度内（D1 5GB / R2 10GB / Pages 无限 / Workers 100K 次/天）。

## 🛠️ 本地开发

```bash
npm run dev          # Vite dev server
npx wrangler pages dev dist --d1=DB --r2=R2  # 本地模拟后端
```

## 📄 License

MIT
