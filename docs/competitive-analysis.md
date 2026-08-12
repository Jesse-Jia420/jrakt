# jrakt / AList 等服务竞品分析

日期：2026-08-12  
范围：以 **jrakt**（个人媒体追踪）与 **AList / OpenList**（多存储文件列表）为主，并覆盖同栈常见自托管服务。

---

## 0. 先分清赛道

这两类产品常一起出现在 NAS / 家庭媒体栈里，但解决的问题不同，不应直接横比功能多少。

| 赛道 | 代表 | 核心问题 |
| --- | --- | --- |
| **媒体追踪（Media Tracker）** | jrakt、Trakt、Simkl、Yamtrack/Floppy | 「看过什么 / 想看什么 / 进度 / 评分 / scrobble」 |
| **存储聚合 / 文件列表** | AList、OpenList、Rclone、Filestash、Cloudreve | 「多个网盘/本地盘统一浏览、直链、WebDAV」 |
| **媒体服务（邻接）** | Jellyfin、Plex、Emby、Radarr | 「播什么、怎么下、怎么刮削」——是 jrakt 的数据源，不是替代品 |

**栈内关系（互补，非竞品）：**  
播放器（Jellyfin）→ 追踪（jrakt）← 列表/直链（AList）← 网盘/对象存储。  
jrakt 管「记录与品味」；AList 管「文件入口与外链」。

---

## 1. jrakt 竞品分析

### 1.1 产品定位（自画像）

- **一句话**：自托管、默认私密的跨类型媒体日记；Letterboxd 气质 UI + Trakt 级记录能力。
- **目标用户**：爱记账、不爱社交动态的个人用户；中英双语；自托管优先。
- **已有差异化**：跨类型（电影/剧/动画/漫画/书/游戏）、无社交压力、PAT / Webhook / Radarr 列表 / MCP、Jellyfin/Netflix worker。
- **刻意不做**：好友图、公开 shout、社区趋势、协作列表、付费分层。

### 1.2 竞品矩阵

| 维度 | **jrakt** | **Trakt** | **Simkl** | **Letterboxd** | **Yamtrack / Floppy** | **AniList / MAL** |
| --- | --- | --- | --- | --- | --- | --- |
| 部署 | 自托管 | SaaS | SaaS | SaaS | 自托管 | SaaS |
| 电影 / 剧 | ✅ | ✅ 强 | ✅ | 电影为主 / 无剧 | ✅ | 弱 / 无 |
| 动画 / 漫画 | ✅（AniList） | 弱 | 动画强、漫画弱 | ❌ | ✅ | ✅ 本业 |
| 书 / 游戏 | ✅ | ❌ | ❌ | ❌ | ✅（Floppy 更广） | ❌ |
| Scrobble 生态 | Sync/Webhook + 自建 | **行业标准** | 浏览器流媒体强 | 几乎无 | Jellyfin/Plex/Emby | 无 |
| 社交 | 刻意无 | 有 | 轻 | **电影社区强** | 可分享列表（Floppy） | 社区强 |
| 中文 | 一等公民 | 弱 | 一般 | 弱 | 弱 | MAL 弱 / AniList 一般 |
| 定价 | 免费自托管 | Free 收紧 + VIP | 较慷慨 + 可选 VIP | Free + Patron | 免费自托管 | 免费 |
| 许可证 | MIT | 闭源 | 闭源 | 闭源 | AGPL | 闭源 |
| UI 路线 | Letterboxd 风 | 工具向 | TV Time 风 | 影评社区 | 功能密集 | 列表向 |

### 1.3 逐个对标

#### Trakt（直接对标 / 迁移来源）

- **强项**：十年生态、Plex/Kodi/Infuse 插件、第三方 scrobbler 最多；日历与 Sync API 是「基础设施」。
- **弱点（2025–2026）**：免费档收紧（如 watchlist 上限）、VIP 涨价、动画元数据编号经常踩坑、无书/游戏。
- **对 jrakt**：API 形状与 scrobble/calendar/dynamic lists 已对齐 Trakt 心智；**短板是第三方客户端数量**。策略应是「兼容导入 + 足够好的 Sync API」，而不是重建社交网络。

#### Simkl（云端全能替代）

- **强项**：Netflix/Crunchyroll 等浏览器自动 scrobble、动画体验好、Trakt 迁移顺滑。
- **弱点**：漫画缺失、生态小于 Trakt、UI 偏旧、服务器偶发拥堵。
- **对 jrakt**：Netflix worker 是同方向；jrakt 赢在**自托管与隐私**，输在「开箱即用、零运维」。

#### Letterboxd（体验标杆，非功能全集）

- **强项**：电影日记、评论、列表文化、视觉审美。
- **弱点**：基本只管电影。
- **对 jrakt**：学 UI/年度回顾/海报墙；不要学社交。用户若「只看影评社区」仍会双开 Letterboxd。

#### Yamtrack / Floppy（同赛道最危险自托管竞品）

- **Yamtrack**：Django、类型极广、导入源多（Trakt/Simkl/MAL/AniList…）、Jellyfin/Plex/Emby。
- **Floppy**：Yamtrack fork 演进，偏「Trakt 日用替代」，统计/列表/进度更密，类型可扩到音乐/播客。
- **对 jrakt**：功能覆盖面 Floppy ≥ jrakt；jrakt 需靠 **UI 质感、中文、MCP/Agent、更轻的产品克制（反社交）** 拉开。不要和 Floppy 比「支持多少媒体类型清单长度」。

#### AniList / MAL（垂直赛道）

- **强项**：动画/漫画元数据与社区深度。
- **对 jrakt**：是**元数据源与导入源**，不是全面替代。硬核追番用户可能仍双开 AniList。

### 1.4 jrakt SWOT

| | |
| --- | --- |
| **S** | 私密默认；跨类型一体；中英；MIT 轻协议；MCP/PAT 面向 Agent；Letterboxd 向审美 |
| **W** | 第三方 scrobbler 生态薄；TV 分集深度仍在补；品牌与社区几乎为零；运维门槛高于 SaaS |
| **O** | Trakt 付费墙逼迁；自托管浪潮；「一站记录电影+番+书+游戏」需求真实 |
| **T** | Floppy/Yamtrack 功能追赶；Simkl 吸走「懒人自动记」；用户习惯多 App 分轨 |

### 1.5 建议优先级（产品）

1. **守住 Trakt 替代底线**：分集进度、scrobble 稳定性、日历、导入/导出（已大部分完成则保质量）。
2. **放大差异**：中文体验、私密日记叙事、MCP/自动化，而不是加社交。
3. **集成深度 > 类型宽度**：Jellyfin/Webhook 可靠度优先于再加冷门类型。
4. **对 Floppy**：承认对方「类型清单」优势；用「更好看、更克制、更好集成 Agent」竞争。

---

## 2. AList / OpenList 竞品分析

### 2.1 产品定位

- **一句话**：多存储网关 —— 把本地盘、S3、国内外网盘等挂到同一 Web UI + WebDAV，偏「列表/直链/预览」，不是完整网盘产品。
- **典型用法**：NAS 统一入口、外链分享、给播放器/下载器提供 WebDAV、聚合网盘资源。

### 2.2 信任与治理（选型关键）

| 项目 | 说明 |
| --- | --- |
| **AList** | 原项目；生态与文档成熟、Star 高；被商业收购后出现信任/遥测争议，部分厂商撤支持。 |
| **OpenList** | 社区 fork；强调 AGPL、去可疑遥测、治理透明；配置可兼容迁移；驱动持续扩。 |

**实务建议**：新部署优先评估 **OpenList**；存量 AList 视风险偏好决定是否迁移（通常可导入配置）。

### 2.3 竞品矩阵

| 维度 | **AList / OpenList** | **Rclone** | **Filestash** | **Cloudreve** | **FileBrowser** | **Nextcloud** |
| --- | --- | --- | --- | --- | --- | --- |
| 定位 | 多存储列表网关 | CLI 同步/挂载引擎 | Web 文件工作台 | 自建网盘产品 | 本地目录 Web 管理 | 协作套件 |
| 后端广度 | 30–80+（含国内盘） | **70+ 最广** | 十余种 | 多存储策略 | 仅本地 FS | 本地/外挂存储 |
| Web UI | 现代、轻 | 弱 / 实验性 | 强（预览/编辑） | 强（配额/分享） | 极简 | 重 |
| WebDAV | 内置强 | `serve webdav` | 插件/能力有 | 有 | 弱 | 有 |
| 双向同步 | ❌（聚合层） | **✅ 本业** | 有限 | 客户端向 | ❌ | ✅ 客户端 |
| 多用户/权限 | 基础 | 基本无 | LDAP/团队向 | 强 | 基础 | 企业级 |
| 运维重量 | 轻 | 轻（脚本向） | 中 | 中 | 极轻 | 重 |
| 适合 | 个人 NAS 聚合 | 备份/迁移/挂载 | 小团队文件入口 | 自建「百度盘」体验 | 单目录管理 | 组织协作 |

### 2.4 逐个对标

#### Rclone

- **何时选 Rclone**：备份管道、加密、FUSE 挂载、云到云迁移、cron 同步。
- **何时选 AList/OpenList**：要漂亮网页、直链、给手机浏览器/播放器挂 WebDAV。
- **组合**：Rclone 挂盘或同步 → AList/OpenList 当门面，很常见。

#### Filestash

- **更偏**：团队文件门户、SSO、专业预览（CAD 等）、分享过期链接。
- **对个人 NAS**：常过重；国内网盘驱动不如 AList 系。

#### Cloudreve

- **是「自建网盘」**，不是「多网盘聚合器」。要账号体系、配额、离线下载时选它。
- 与 AList：**可并存**（Cloudreve 存自己的文件，AList 挂别人的盘）。

#### FileBrowser

- **只浏览已有文件系统**，不挂第三方网盘。极简场景足够；要夸克/百度/阿里聚合不够用。

#### Nextcloud / Seafile

- **协作与同步客户端**才是卖点。用它们做「AList 替代」通常过重。

### 2.5 AList 系 SWOT

| | |
| --- | --- |
| **S** | 国内网盘覆盖无出其右；部署轻；WebDAV + 预览 + 直链；homelab 心智占领 |
| **W** | 非双向同步；凭证集中存储风险高；治理分裂（AList vs OpenList） |
| **O** | 多网盘用户永久存在；OpenList 重建信任；与 Jellyfin/下载器联动 |
| **T** | 网盘官方 API 收紧/封号；商业化信任危机再现；Filestash/Cloudreve 抢「完整产品」叙事 |

### 2.6 选型结论（存储侧）

| 需求 | 推荐 |
| --- | --- |
| 多网盘一个网页看完 + WebDAV | **OpenList**（或可信的 AList） |
| 定时备份 / 加密 / 云迁移 | **Rclone** |
| 给家人做「私人百度网盘」 | **Cloudreve** 或 Nextcloud |
| 只给一个目录开网页 | **FileBrowser** |
| 小团队 + LDAP + 预览编辑 | **Filestash** |

---

## 3. 「套件」视角：它们如何一起赢

个人媒体栈常见组合：

```text
[网盘/本地/S3] → OpenList(WebDAV/直链)
                      ↓
              Jellyfin / 播放器
                      ↓ webhook / 拉取
                   jrakt（记录）
                      ↑
              Radarr 列表 / MCP / 小组件
```

| 服务 | 在套件中的角色 | 可被替换为 |
| --- | --- | --- |
| jrakt | 品味与进度账本 | Trakt/Simkl（云）或 Floppy（自托管） |
| AList/OpenList | 文件统一入口 | Rclone+FileBrowser 或 Cloudreve |
| Jellyfin | 播放与刮削 | Plex / Emby |
| Radarr/Sonarr | 自动化入库 | 手动 + 订阅 |

**套件级差异化**：jrakt 已接 Jellyfin / Radarr / Webhook / MCP —— 这比「再做一个独立追踪网站」更接近「可编排的个人媒体 OS」。AList 系提供存储面；jrakt 提供消费记录面；中间用标准协议（WebDAV、Webhook）松耦合。

---

## 4. 总览结论

1. **jrakt**：云端主战场是 Trakt/Simkl；自托管主战场是 Yamtrack/Floppy。胜负手是 **私密体验 + 中文 + 集成/Agent**，不是社交，也不是无限加类型。
2. **AList**：功能上仍是多存储列表第一梯队；**信任上 OpenList 更值得新装**。真正替代者按场景拆到 Rclone / Cloudreve / Filestash，而不是一个万能竞品。
3. **「等服务」**：Jellyfin、Radarr 等是协作层，评估时应谈 **集成深度与可靠性**，不要塞进同一功能对比表。
4. **一起卖/一起部署时的叙事**：  
   - OpenList = 文件从哪来  
   - Jellyfin = 怎么播  
   - jrakt = 播完记在哪、下次看什么  

---

## 参考（公开信息，2026）

- jrakt 仓库 README / `docs/roadmap.md` / `docs/v2-universal-tracker-plan.md`
- AList / OpenList GitHub 与社区迁移讨论
- Trakt / Simkl / Letterboxd / Yamtrack / Floppy 产品公开对比文（2026 媒体追踪评测）
- Self-hosted 存储聚合对比（AList vs Rclone vs Filestash；Cloudreve vs FileBrowser 等）
