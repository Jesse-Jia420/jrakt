# AList — Competitive Profile

> Snapshot date: 2026-08-12. All numeric signals are dated and sourced.

---

## One-line positioning

AList is a self-hosted file-list and WebDAV gateway that aggregates 30+ cloud and local storage backends (OneDrive, Google Drive, Aliyundrive, S3, WebDAV, SMB, FTP, PikPak, Baidu, Quark, Mega, etc.) behind a single browser UI and a unified WebDAV mount. It is built for users who already own storage on multiple providers and want one portal — not a sync engine and not a NAS replacement.

---

## Core feature set

- **Multi-storage aggregation**: 30+ drivers — Aliyundrive, OneDrive (global/cn/de/us), Google Drive, 189cloud, 123pan, FTP/SFTP, PikPak, S3, Seafile, UPYUN, WebDAV, SMB, Mega, Baidu Netdisk, YandexDisk, ProtonDrive, Terabox, Quark, Thunder, Lanzou, Google Photos, Baidu Photos, MediaFire, MediaTrack, Dropbox, FeijiPan, dogecloud, Azure Blob Storage, Teambition, ILanzou, Aliyundrive share, 11.* — per the [GitHub README](https://github.com/AlistGo/alist).
- **Unified WebDAV server** across all backends, so the entire aggregated tree can be mounted as a drive via macOS Finder, RaiDrive, nPlayer, Infuse, or Kodi ([pistack.xyz](https://www.pistack.xyz/posts/2026-04-30-alist-vs-rclone-vs-filestash-self-hosted-cloud-storage-aggregator-guide-2026/)).
- **Built-in browser preview**: images, video, audio, documents, code ([pistack.xyz](https://www.pistack.xyz/posts/2026-04-30-alist-vs-rclone-vs-filestash-self-hosted-cloud-storage-aggregator-guide-2026/)).
- **Direct-link / proxy mode toggle per storage**: traffic can bypass AList and stream straight from the cloud provider's CDN, or be proxied through the AList host ([vps1111.com](https://www.vps1111.com/en/alist-cloud-drive-aggregator-vps-deployment-guide-en.html)).
- **User auth with admin / guest roles**; share-link generation with optional expiry/password ([openreplace.com](https://openreplace.com/alist), [pistack.xyz](https://www.pistack.xyz/posts/2026-04-30-alist-vs-rclone-vs-filestash-self-hosted-cloud-storage-aggregator-guide-2026/)).
- **Offline download via built-in Aria2**: Qbittorrent / Transmission / Aria2 can be wired in as download tasks from inside AList (see the [official Docker install doc](https://alistgo.com/guide/install/docker.html) `aio` and `aria2` image variants).
- **Single binary deployment** + official Docker images (`xhofe/alist:latest`, `:beta`, `-ffmpeg`, `-aria2` suffixes) ([alistgo.com docs](https://alistgo.com/guide/install/docker.html)).
- **SSO / OAuth2 per storage backend** ([pistack.xyz](https://www.pistack.xyz/posts/2026-04-30-alist-vs-rclone-vs-filestash-self-hosted-cloud-storage-aggregator-guide-2026/)).
- **REST API** for programmatic uploads, listing, and share-link creation.
- **Built-in thumbnail/video generation** (requires the `-ffmpeg` Docker image) and image/text previewer plugins ([alistgo.com docs](https://alistgo.com/guide/install/docker.html)).
- **i18n** — primary docs are Chinese-first but a complete English translation exists; multiple other languages ([GitHub README](https://github.com/AlistGo/alist)).

---

## Architecture

- **Backend language**: Go (≈99.5% per GitHub language stats).
- **Web framework**: Gin.
- **Frontend**: SolidJS (single-page app served by the Go binary).
- **Persistence**: SQLite by default (stored at `/opt/alist/data`); MySQL/Postgres supported — the issue #7838 logs explicitly show `[mysql]` driver output for users on MySQL.
- **Deployment**: single static Go binary, official Docker image, or manual install. The Docker image is small (≈51 MB compressed per Docker Hub) and exposes port 5244 by default. Optional `-ffmpeg` and `-aria2` suffixed images bundle extra tooling.
- **License**: AGPL-3.0 ([GitHub README](https://github.com/AlistGo/alist)).

---

## Interaction model

- **Web UI**: the primary surface. Browse, preview, share, upload, copy/move between storages, manage offline-download tasks.
- **WebDAV**: mount the whole aggregated tree as a filesystem; works with macOS Finder, Windows Explorer, RaiDrive, mobile players (nPlayer, Infuse).
- **HTTP REST API**: for integration with external tooling.
- **CLI inside container**: `./alist admin random|set NEW_PASSWORD` for password recovery ([alistgo.com docs](https://alistgo.com/guide/install/docker.html)).
- **No MCP server, no conversational agent, no CLI REPL** — AList has no agent or LLM layer.

---

## Extensibility / integration model

- **Per-backend drivers** — adding a new cloud provider means writing a Go driver in the AList repo and shipping it upstream.
- **Previewer / thumbnailer / indexer plugins** — separate plugin types that can be hot-loaded ([GitHub README](https://github.com/AlistGo/alist)).
- **Webhooks**: AList supports sending webhook events for task lifecycle (download complete, copy complete, etc.) — exposed as configuration in the admin panel.
- **No out-of-the-box webhooks-to-Home-Assistant-style triggers**, but the API + webhook combo is enough to glue it to anything.

---

## Multi-user / RBAC story

- Built-in **admin** and **guest** roles with per-path access control and per-storage mount permissions ([openreplace.com](https://openreplace.com/alist)).
- **Share links** with optional password and expiry are first-class ([pistack.xyz](https://www.pistack.xyz/posts/2026-04-30-alist-vs-rclone-vs-filestash-self-hosted-cloud-storage-aggregator-guide-2026/)).
- No per-user storage quotas, no granular per-user ACLs — explicitly flagged as a gap relative to Nextcloud ([unsubbed.co](https://unsubbed.co/tools/alist/)).
- LDAP mentioned in pistack comparison as available via the API.

---

## Pricing / licensing / business model

- **AGPL-3.0** open source, free for personal self-hosting.
- Commercial embedding requires open-sourcing the derivative work — a real constraint if AList were ever embedded into a paid product.
- No SaaS offering from the original maintainer; **community forks** ("blist", "xlist") have appeared since the maintainership crisis (see "What's painful" below).
- Sponsor link present in the GitHub repo ([GitHub README](https://github.com/AlistGo/alist)).

---

## What's loved (community-reported)

- **One portal for everything.** Praised as the easiest way to put a clean web shell + WebDAV in front of an "unusually wide range of storage backends" — [openreplace.com/alist](https://openreplace.com/alist).
- **Visual polish relative to rclone**. Comparison articles rank AList's UI as the clear winner over `rclone serve http` and `rclone serve webdav` for personal use — [pistack.xyz](https://www.pistack.xyz/posts/2026-04-30-alist-vs-rclone-vs-filestash-self-hosted-cloud-storage-aggregator-guide-2026/).
- **WebDAV out of the box** (no separate `serve webdav` config like rclone requires) is repeatedly called out — [pistack.xyz](https://www.pistack.xyz/posts/2026-04-30-alist-vs-rclone-vs-filestash-self-hosted-cloud-storage-aggregator-guide-2026/).
- **Mobile playback flows work**: WebDAV into nPlayer/Infuse is a documented happy path — [openreplace.com/alist](https://openreplace.com/alist).
- **One-binary / Docker deploy** is consistently called out as low-friction — [openreplace.com/alist](https://openreplace.com/alist).

---

## What's painful (community-reported)

- **Memory leaks / OOM crashes**, especially with the Quark driver and during multi-file copy operations — multiple open 2025 issues with reproducible OOM kills: [#8333](https://github.com/AlistGo/alist/issues/8333), [#7838](https://github.com/AlistGo/alist/issues/7838), [#7702](https://github.com/AlistGo/alist/issues/7702), [#8023](https://github.com/AlistGo/alist/issues/8023), [#7088](https://github.com/AlistGo/alist/issues/7088). Users pin to v3.39.0 or v3.41.0 as the last stable releases (e.g. comment in #7702: *"用了一天旧版3.39.0，内存无泄漏，先住这个版本了"*).
- **Sustainability crisis** — the original maintainer (DIYgod) stopped regular work in early 2024; ~100 total contributors, top contributor dominated, project was reportedly sold; forks "blist" and "xlist" emerged but with unclear long-term viability — [ainvest.com](https://www.ainvest.com/news/open-source-project-alist-collapses-due-lack-contributors-2506/).
- **Security: TLS verification disabled by default for all upstream storage drivers**, enabling MitM against every backend's credentials and data. Fixed in v3.57.0 — [CVE-2026-25160 on NVD](https://nvd.nist.gov/vuln/detail/CVE-2026-25160) (CVSS 3.1 base 9.1 critical).
- **No built-in HTTPS** — must run behind a reverse proxy (Caddy, Nginx, Cloudflare Tunnel) — [unsubbed.co](https://unsubbed.co/tools/alist/).
- **No native sync clients** — relies entirely on WebDAV; no Dropbox-like two-way sync, no conflict resolution — [openreplace.com/alist](https://openreplace.com/alist).
- **Heavy Chinese-cloud skew**: ~half of supported providers are Chinese (Aliyundrive, 189cloud, 123pan, Baidu, Quark, Thunder, PikPak China, etc.) — relevance to US/EU users narrower than the headline number suggests — [unsubbed.co](https://unsubbed.co/tools/alist/).
- **No mobile apps**, only a responsive web UI; depends on third-party WebDAV clients for native file UX — [unsubbed.co](https://unsubbed.co/tools/alist/).

---

## Adoption signals

- **GitHub stars**: **50,006** (Aug 2026 snapshot via [github.com/AlistGo/alist](https://github.com/AlistGo/alist)); also reported as 49,689/49,252 in the API header at different fetch times in the same week.
- **Forks**: **7,947** ([github.com/AlistGo/alist](https://github.com/AlistGo/alist), Aug 2026).
- **Open issues**: **556** ([github.com/AlistGo/alist](https://github.com/AlistGo/alist)).
- **Docker Hub pulls**: **5M+ total pulls** for `xhofe/alist` ([hub.docker.com/r/xhofe/alist](https://hub.docker.com/r/xhofe/alist), updated 7 days before fetch on 2026-08-12).
- **Releases**: 144 releases total; latest beta tagged 2024-08-17 (`xhofe/alist:beta`); v3.41.0 / v3.40.0 / v3.57.0 referenced as stable channel tag examples in the install doc — confirms a **slowing release cadence** through 2025/2026 consistent with the maintainership change.
- **Contributors**: ~180 total, top contributor dominates (~100 unique humans after excluding bots) — [ainvest.com](https://www.ainvest.com/news/open-source-project-alist-collapses-due-lack-contributors-2506/).
- **License**: AGPL-3.0 ([github.com/AlistGo/alist](https://github.com/AlistGo/alist)).

---

## What jrakt-suite can learn from this

AList's core proof point — "**one WebDAV endpoint in front of N heterogeneous backends**" — is exactly the shape jrakt-suite wants for its ARR pack + Jellyfin + qBittorrent, except one layer up: instead of one filesystem across many clouds, jrakt-suite wants one **conversation** across many services. Two specific lessons: (1) AList's WebDAV gateway pattern is the architectural model that lets users keep using familiar tools (Finder, Infuse) on top of the aggregation — jrakt-suite should preserve the principle that the Agent *augments* the existing apps rather than replacing their UIs, because users want to keep opening Jellyfin and Radarr directly. (2) AList's collapse from a single-maintainer structure into an unstable fork ecosystem is a cautionary tale for jrakt-suite: the "one conversational agent wired across many components" design has the *same* bus-factor shape, so jrakt-agent should ship with **clear extension points (tool registry, webhook bus) from day one** and treat "attract a second maintainer" as a release blocker, not a v2 nice-to-have.