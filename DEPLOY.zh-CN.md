# 部署 jrakt（v1.0）

> 英文版：[DEPLOY.md](./DEPLOY.md)。项目总览：[README.zh-CN.md](./README.zh-CN.md)。

两条生产路径：

1. **自托管 Docker Compose** — Postgres + Next.js standalone（**推荐**）
2. **Vercel + 托管 Postgres** — PaaS 式部署

本地开发继续用 **SQLite**（`DATABASE_URL="file:./prisma/dev.db"`）。  
Docker 镜像始终连 **PostgreSQL**。入口脚本会改写 Prisma provider，并在启动时执行 `prisma db push`。

---

## 1. 自托管 Docker Compose

### 前置条件

- Docker Engine + Compose v2
- TMDB v3 API Key：https://www.themoviedb.org/settings/api
- （可选）游戏用的 IGDB / Twitch 凭证：https://api-docs.igdb.com/#account-creation
- （可选）反向代理（Caddy / nginx / Traefik）终止 TLS

### 1.1 创建环境文件

```bash
cp .env.example .env
```

编辑 `.env`（Compose 通过 `${VAR}` 与 `env_file:` 注入）：

```bash
# 必填
AUTH_SECRET=$(openssl rand -base64 32)   # 粘贴输出；切勿使用 compose 默认值上线
AUTH_URL=http://localhost:3000           # 必须与浏览器访问地址一致（HTTPS 反代则用 https://…）
AUTH_TRUST_HOST=true                     # Docker / 反代场景建议开启
TMDB_API_KEY=your_tmdb_v3_key

# 使用 --profile cron 时强烈建议设置
CRON_SECRET=$(openssl rand -base64 32)

# 自托管集成（Jellyfin / Netflix 界面 + worker）
DEPLOYMENT_TARGET=self-hosted

# 可选
OMDB_API_KEY=                  # IMDb / 烂番茄评分胶囊
IGDB_CLIENT_ID=
IGDB_CLIENT_SECRET=
SENTRY_DSN=
```

容器内的 `DATABASE_URL` 写在 `docker-compose.yml` 里
（`postgresql://jrakt:jrakt@db:5432/jrakt`），会**覆盖** `.env` 里留给本地开发的 SQLite 路径。
若对外暴露数据库端口，请先改 Postgres 密码。

预构建镜像：`jessejiaclick1001/jrakt:1.0`（当前为 **linux/arm64**）。
Compose 默认引用该 tag；也可用 `docker compose build` 从源码构建。

### 1.2 启动栈

**v1.0 推荐基线**（web + Postgres + 夜间 cron）：

```bash
docker compose --profile cron pull
docker compose --profile cron up -d
```

从源码构建：

```bash
docker compose --profile cron up --build -d
```

仅核心（无 worker）：

```bash
docker compose up -d
```

打开 `AUTH_URL`（默认 http://localhost:3000），在 `/sign-in` 注册账号。

**端口。** 宿主机 `3000` 或 `5432` 被占用时，改 `docker-compose.yml` 里**发布侧**（左侧），例如
`"3100:3000"`、`"5433:5432"`；也可用 gitignore 的 `docker-compose.override.yml`。
容器内端口保持 `3000` / `5432`。`AUTH_URL` 必须等于浏览器实际访问的源（含新端口）。
若 `AUTH_URL` 是公网 HTTPS，却用 `http://localhost:3100` 打开，Auth.js cookie / 回调会坏。

**首次启动。** `app` 入口会先跑 `prisma generate` 再 `db push`，然后才监听。
用 `docker compose logs -f app` 等到服务起来再访问。

**邮箱验证。** 未配 `SMTP_*` 时，验证链接会打到 `app` 日志
（`docker compose logs app | grep verification`）。仅私有冒烟可在 `.env` 设
`ALLOW_UNVERIFIED_SIGNIN=1`；对外实例请配置 SMTP。

### 1.3 可选 worker profile

| Profile | 命令形态 | 需要 | 文档 |
| --- | --- | --- | --- |
| `cron` | `worker/cron-runner.ts` | `CRON_SECRET`（`app` 与 `cron` 一致），`CRON_BASE_URL` 默认为 `http://app:3000`（Compose 内**不要**用 `localhost`） | 调用 `/api/cron/completion`、`refresh-airing`、`calendar-reminders`、`backfill-imdb` |
| `jellyfin`（别名 `jellyfin-sync`） | `worker/jellyfin-sync.ts` | `DEPLOYMENT_TARGET=self-hosted`，再在 **设置 → Jellyfin** 添加连接（仅写环境变量不够） | [docs/jellyfin-sync.md](./docs/jellyfin-sync.md) |
| `netflix` | `worker/netflix-sync.ts` | `DEPLOYMENT_TARGET=self-hosted`，镜像含 Playwright Chromium | [docs/netflix-sync.md](./docs/netflix-sync.md) |
| `periodic-sync` | `worker/periodic-sync.ts` | 各平台 token / client id | [docs/periodic-sync.md](./docs/periodic-sync.md) |

示例：

```bash
# Cron + Jellyfin 拉取同步
docker compose --profile cron --profile jellyfin up --build -d

# Netflix 导入 worker（镜像较大 / 含 Chromium）
docker compose --profile netflix up --build -d
```

若永远不用 Netflix，可跳过 Playwright 浏览器：

```bash
docker compose build --build-arg PLAYWRIGHT_SKIP_BROWSERS=1
docker compose --profile cron up -d
```

### 1.4 验证

```bash
docker compose ps
docker compose logs -f app
curl -sS -o /dev/null -w '%{http_code}\n' "$AUTH_URL/sign-in"   # 期望 200

# Cron 冒烟（仅当设置了 CRON_SECRET）
curl -sS -X POST "$AUTH_URL/api/cron/refresh-airing" \
  -H "Authorization: Bearer $CRON_SECRET"
```

### 1.5 日常运维

```bash
docker compose logs -f app cron
docker compose exec app npx prisma studio
docker compose pull   # 若之后发布了镜像
docker compose up --build -d   # git pull 后重建

# 停止
docker compose --profile cron down

# 停止并清空 Postgres 卷（会毁掉全部数据）
docker compose --profile cron down -v
```

**备份**

```bash
docker compose exec -T db pg_dump -U jrakt jrakt > jrakt-$(date +%F).sql
```

按用户 JSON 导出：设置 → 数据 → 导出。

### 1.6 反向代理注意点

- TLS 主机指向 `app:3000`（或已发布的 `3000:3000`）。
- 将 `AUTH_URL` 设为公网 `https://…` 源（Auth.js cookie / 回调）。
- 不要把 Postgres `5432` 暴露到公网；不用就从 Compose 去掉 ports 映射。
- Webhook（Plex / Jellyfin / Emby）需允许 POST 到 `/api/webhooks/*` — 见 [docs/webhooks.md](./docs/webhooks.md)。

### 1.7 排障

| 现象 | 可能原因 |
| --- | --- |
| 应用循环 / Auth 报错 | `AUTH_SECRET` 仍是 Compose 默认值，或 `AUTH_URL` ≠ 浏览器访问源 |
| 反代下登录跳转 / CSRF | 设 `AUTH_TRUST_HOST=true`，且 `AUTH_URL` 为公网 HTTPS 源 |
| Cron 返回 401 / 503 | `CRON_SECRET` 为空，或 `app` 与 `cron` 不一致 |
| Cron 连不上 app | Compose 内用 `CRON_BASE_URL=http://app:3000`（默认）。`.env` 里写成 `http://127.0.0.1:3100` 会坏 |
| Worker 容器一直在启 Next | 入口脚本必须转发 CMD — 请拉取/重建包含修复后 `docker/entrypoint.sh` 的镜像 |
| Jellyfin worker 空转（no enabled connections） | 开启 `DEPLOYMENT_TARGET=self-hosted` 后，到 **设置 → Jellyfin** 添加服务器 |
| 缺少 Jellyfin / Netflix 设置项 | 在 **app**（以及对应 worker）上设 `DEPLOYMENT_TARGET=self-hosted` |
| 游戏搜索为空 | 在 **app** 上设 `IGDB_CLIENT_ID` + `IGDB_CLIENT_SECRET` |
| 无 IMDb / RT 评分胶囊 | 在 **app** 上设 `OMDB_API_KEY` |
| 3000 / 5432 端口被占用 | 改 Compose 宿主机发布端口（或 override 文件）；容器内仍用 `3000` / `5432`；同步改 `AUTH_URL` |
| `env_file: .env` 报错 / 找不到文件 | 先 `cp .env.example .env` — Compose 要求该文件存在 |
| 注册了但登不进去 | 需要邮箱验证：看 `app` 日志里的链接、配 SMTP，或（仅私有）设 `ALLOW_UNVERIFIED_SIGNIN=1` |
| 启动时 `prisma db push` 失败 | Postgres 尚未健康 — 查 `docker compose ps` / `db` healthcheck |
| 镜像构建巨大 / 很慢 | 不用 Netflix 时传 `PLAYWRIGHT_SKIP_BROWSERS=1` |
| Hub 镜像在 amd64 上无法运行 | 当前发布 tag 为 **arm64**；amd64 主机请 `docker compose build` 本地构建 |

**app** 容器启动流程（`docker/entrypoint.sh`）：

1. `npx prisma generate`
2. 若传入了命令（worker）→ `exec` 该命令
3. 否则 `npx prisma db push --skip-generate`，再 `node server.js`（Next standalone）

---

## 2. Vercel + 托管 Postgres

1. 准备 Postgres（Neon、Supabase、Vercel Postgres 等）。
2. 在 Vercel 导入 Git 仓库。
3. 设置环境变量：

| 名称 | 说明 |
| --- | --- |
| `DATABASE_URL` | `postgresql://…` |
| `AUTH_SECRET` | `openssl rand -base64 32` |
| `AUTH_URL` | `https://your-app.vercel.app` |
| `TMDB_API_KEY` | TMDB v3 |
| `CRON_SECRET` | 可选，保护 `/api/cron/*` |
| `IGDB_CLIENT_ID` / `IGDB_CLIENT_SECRET` | 可选（游戏） |
| `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` | 可选 |

4. 首次成功构建前，把 Prisma 指到 Postgres（仓库 schema 默认是本地/开发用的 SQLite）：

```bash
# 对托管库做一次
sed 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma > /tmp/schema.prisma
# 或直接改 prisma/schema.prisma，然后：
DATABASE_URL="postgresql://…" npx prisma db push
DATABASE_URL="postgresql://…" npx prisma generate
```

Vercel 构建命令示例：

```bash
prisma generate && next build
```

维护 Postgres 迁移后，在 CI 或 install hook 里加 migrate / `db push`。

5. 部署。配置 SMTP（见 `.env.example`）做邮箱验证；仅私有冒烟时可设 `ALLOW_UNVERIFIED_SIGNIN=1`。

### Vercel Cron（可选）

```json
{
  "crons": [
    {
      "path": "/api/cron/refresh-airing",
      "schedule": "0 */6 * * *"
    }
  ]
}
```

用 `Authorization: Bearer $CRON_SECRET`（或 `?secret=`）保护。

> 仅自托管的 worker（Jellyfin / Netflix / Compose cron profile）**不会**在 Vercel 上运行。请改用外部 cron 调 `/api/cron/*`。

---

## 3. 环境变量参考

见 [`.env.example`](./.env.example)。最低要求：

- `DATABASE_URL`
- `AUTH_SECRET`
- `AUTH_URL`
- `TMDB_API_KEY`

---

## 4. 可观测性

设置 `SENTRY_DSN`（或 `NEXT_PUBLIC_SENTRY_DSN`）后，`@sentry/nextjs` 会通过 `src/instrumentation.ts` 初始化。留空即关闭。
