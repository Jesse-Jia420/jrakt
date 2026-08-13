# jrakt · 追

**English** · [中文](./README.zh-CN.md)

**个人媒体追踪 —— 干净、无干扰的界面，功能完备的记录，没有社交压力。**

jrakt 是面向「自己记账」的人的可自托管 Progressive Web App。把电影、剧集、动画、漫画、图书、游戏放在同一处：观看历史、评分、评论、列表、日历、完成度，以及给 scrobbler 用的 Sync API。

**状态：v1.0**

> **提醒 —— v1.0 目前只针对电影和剧集做了优化。** 动画、漫画、游戏同样可全量追踪，但获得的有针对性的优化较少（卡片无 OMDB 评分、类型专属 UI 也更少）。v1.0 发布的核心打磨对象是电影和剧集。

> 本文为中文版。英文版见 [README.md](./README.md)。部署细节见 [DEPLOY.md](./DEPLOY.md) / [DEPLOY.zh-CN.md](./DEPLOY.zh-CN.md)。

## 为什么选 jrakt

- **跨类型** — 电影 · 剧集 · 动画 · 漫画 · 图书 · 游戏
- **双语界面** — English / 中文
- **自托管优先** — Docker Compose + Postgres；可选 Jellyfin / Netflix / cron 工作进程
- **集成** — 个人访问令牌（`jkt_*`）、Webhook（Plex / Jellyfin / Emby）、Radarr 列表 URL、iOS Scriptable 小组件、面向 Agent 的 MCP 工具

## 功能（v1.0）

| 模块 | 内容 |
| --- | --- |
| 片库 | TMDB / AniList / Open Library / IGDB 浏览与搜索 |
| 追踪 | 已看 / 在读 / 在玩、自定义观看日期、评分（1–10）、Markdown 评论 |
| 首页 | 继续 · 最近 · 想看/想读/想玩 · 完成度 · 推荐 |
| 列表 | 手动列表、按类型默认列表、动态筛选列表 |
| 日历 | 我的剧集 / 正在播出 / 电影上映 |
| 完成度 | 按人物进度（导演 / 演员 / 编剧 / …） |
| 统计 | 热力图、类型、年代、年度回顾、Top 100 海报墙 |
| Sync API | 历史、评分、待看、scrobble start/pause/stop |
| 自托管扩展 | Jellyfin 拉取同步、Netflix 导入、Apprise 通知 |

更长的产品说明在 [`docs/`](./docs/)。

## 技术栈

- **Next.js 14**（App Router）+ TypeScript + Tailwind
- **Prisma** — 本地/开发用 SQLite，Docker / 生产用 **PostgreSQL**
- **Auth.js v5** — 邮箱密码（可选 GitHub OAuth、SMTP 验证）
- 上游数据：TMDB、AniList、Open Library、IGDB

## 快速开始（开发）

```bash
git clone <your-gitea-url>/jessejia/jrakt.git
cd jrakt
npm ci
cp .env.example .env
# 必填：
#   TMDB_API_KEY   — https://www.themoviedb.org/settings/api
#   AUTH_SECRET    — openssl rand -base64 32
# 游戏可选：IGDB_CLIENT_ID / IGDB_CLIENT_SECRET

npx prisma migrate dev
npm run dev
```

打开 [http://localhost:3000](http://localhost:3000)。

## 用 Docker 部署（v1.0 推荐）

生产路径是 **Compose = Postgres + 应用（+ 可选 worker）**。完整步骤见 **[DEPLOY.zh-CN.md](./DEPLOY.zh-CN.md)**（英文：[DEPLOY.md](./DEPLOY.md)）。

预构建镜像（linux/arm64）：[`jessejiaclick1001/jrakt:1.0`](https://hub.docker.com/r/jessejiaclick1001/jrakt)。Compose 默认使用该 tag，也支持从源码 `--build`。

```bash
cp .env.example .env
# 至少设置：
#   AUTH_SECRET=$(openssl rand -base64 32)
#   AUTH_URL=http://localhost:3000          # 必须与浏览器访问的地址一致
#   AUTH_TRUST_HOST=true                    # Docker / 反代场景建议开启
#   TMDB_API_KEY=...
#   CRON_SECRET=$(openssl rand -base64 32)  # 启用 cron profile 时必填
#   DEPLOYMENT_TARGET=self-hosted           # 启用 Jellyfin / Netflix 界面与 worker
# 可选：OMDB_API_KEY、IGDB_CLIENT_ID / IGDB_CLIENT_SECRET

# 拉取预构建镜像（或去掉 --pull，改用 --build 本地构建）
docker compose --profile cron pull
docker compose --profile cron up -d

# 从源码构建：
# docker compose --profile cron up --build -d
```

应用监听 **http://localhost:3000**。首次访问 `/sign-in` 注册账号。

实机启动时要注意：

- **必须有 `.env`** — Compose 用了 `env_file: .env`，先从 `.env.example` 复制再 `up`。
- **`DATABASE_URL`** — 可继续留 SQLite 路径给本地 `npm run dev`；Compose **会在容器内覆盖为 Postgres**。
- **端口** — 宿主机 `3000` / `5432` 被占用时，改 `docker-compose.yml` 左侧发布端口（例如 `"3100:3000"`、`"5433:5432"`），或用本地 `docker-compose.override.yml`。容器内端口仍是 `3000` / `5432`。`AUTH_URL` 必须改成你浏览器实际打开的地址（例如 `http://localhost:3100`）。
- **首次启动偏慢** — `app` 会先跑 `prisma generate` + `db push`，等 `docker compose logs app` 里出现服务就绪再访问。
- **没配 SMTP 时登录** — 验证链接会打到 `app` 日志。仅私有冒烟可设 `ALLOW_UNVERIFIED_SIGNIN=1`；对外实例请配 `SMTP_*`。
- **Cron** — 不要把 `CRON_BASE_URL` 写成宿主机的 `localhost` / `127.0.0.1`；Compose 里已写死 `http://app:3000`。
- **镜像架构** — Hub 上的 `1.0` 目前是 **linux/arm64**；amd64 请 `docker compose build`，不要只靠 `pull`。

常用 profile（详见 DEPLOY）：

| Profile | Worker | 用途 |
| --- | --- | --- |
| `cron` | `worker/cron-runner.ts` | 夜间完成度、日历与 IMDb metadata 回填任务 |
| `jellyfin`（别名 `jellyfin-sync`） | `worker/jellyfin-sync.ts` | 轮询 Jellyfin 会话 / 继续观看（需在 设置 → Jellyfin 添加服务器） |
| `netflix` | `worker/netflix-sync.ts` | 无头浏览器导入 Netflix 历史 |
| `periodic-sync` | `worker/periodic-sync.ts` | Simkl / MAL 定期重导 |

## 配置

最小可用实例：

| 变量 | 开发（SQLite） | Docker |
| --- | --- | --- |
| `DATABASE_URL` | `file:./prisma/dev.db` | 由 Compose 指向 Postgres |
| `AUTH_SECRET` | 必填 | 必填（不要保留 Compose 默认值） |
| `AUTH_URL` | `http://localhost:3000` | 应用的公网 URL |
| `TMDB_API_KEY` | 必填 | 必填 |

完整列表见 [`.env.example`](./.env.example)。功能说明：

- [Auth](./docs/auth.md) · [Jellyfin](./docs/jellyfin-sync.md) · [Netflix](./docs/netflix-sync.md)
- [Webhooks](./docs/webhooks.md) · [Radarr](./docs/radarr-sync.md) · [Widget](./docs/widget.md)
- [MCP server](./docs/mcp-server.md) · [Notifications](./docs/notifications.md)

## 质量检查

```bash
npm run typecheck
npm test
npm run test:e2e   # 需要 TMDB_API_KEY + `npm run build`
```

## 许可证

MIT
