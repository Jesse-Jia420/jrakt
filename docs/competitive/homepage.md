# Homepage — Competitive Profile

> Snapshot date: 2026-08-12. All numeric signals are dated and sourced.

---

## One-line positioning

Homepage (gethomepage/homepage) is a modern, statically generated application dashboard for self-hosted homelabs — a browser startpage that lists and monitors 100+ services (Radarr, Sonarr, Plex, Jellyfin, qBittorrent, Uptime Kuma, etc.) plus Docker container stats, info widgets, and bookmarks, configured via YAML files or Docker labels. It is the **de facto default homelab dashboard** in 2025–2026 and the primary "page you open when you open a browser tab in your homelab."

---

## Core feature set

- **100+ service integrations** with live widget data — explicit list from the README includes Radarr, Sonarr, Lidarr, Bazarr, Ombi, Tautulli, Plex, Jellyfin, Emby, Transmission, qBittorrent, Deluge, Jackett, NZBGet, SABnzbd ([github.com/gethomepage/homepage](https://github.com/gethomepage/homepage)).
- **Statically generated frontend** (Next.js) — "instant load times" ([github.com/gethomepage/homepage](https://github.com/gethomepage/homepage)).
- **Proxied API calls** so API keys for each backend service stay inside the Homepage container and aren't exposed to the browser ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).
- **Docker integration**: container status, CPU/RAM stats per container, and **automatic service discovery via Docker labels** ([gethomepage.dev](https://gethomepage.dev/configs/services/)).
- **Information widgets** in the header: weather (OpenMeteo, OpenWeatherMap, WeatherAPI), time/date, search, Glances (system stats), calendar ([gethomepage.dev/widgets](https://gethomepage.dev/widgets/)).
- **YAML configuration** — `services.yaml`, `widgets.yaml`, `settings.yaml`, `bookmarks.yaml`, `docker.yaml` — git-friendly, no web-UI config step required ([gethomepage.dev/configs/services](https://gethomepage.dev/configs/services/)).
- **i18n** for 40+ languages via Crowdin ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).
- **Themes, custom CSS/JS, custom layouts** ([gethomepage.dev](https://gethomepage.dev/)).
- **Multiple widgets per service** (e.g. Plex service entry can attach a Tautulli widget, an Uptime Kuma widget, and an OpenMediaVault widget all in one card) ([gethomepage.dev/widgets](https://gethomepage.dev/widgets/)).
- **Custom HTTP headers per widget** for auth-required reverse proxies ([gethomepage.dev/configs/services](https://gethomepage.dev/configs/services/)).
- **Multi-arch images**: AMD64 and ARM64 ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).

---

## Architecture

- **Language**: TypeScript / JavaScript (Node.js + Next.js); repo topic explicitly `nextjs, node, react`.
- **Runtime**: Next.js server (static-site-generated frontend + Node API for proxied widget calls).
- **Persistence**: none — pure config-as-filesystem. No database. Configuration lives in bind-mounted `/app/config`.
- **Docker integration**: optional `/var/run/docker.sock:/var/run/docker.sock:ro` mount ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).
- **Deployment**: official Docker image (`ghcr.io/gethomepage/homepage:latest`, also published on Docker Hub as `gethomepage/homepage`); from-source via `pnpm install && pnpm build && pnpm start` ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).
- **Image size**: ~80.6 MB ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage), latest tag).
- **License**: GPL-3.0 ([github.com/gethomepage/homepage](https://github.com/gethomepage/homepage)).

---

## Interaction model

- **Web UI only**. Configured by editing YAML files (or by adding Docker labels on neighbouring containers). The page itself has no "edit mode" — refresh button in the bottom-right regenerates the static HTML after `settings.yaml` changes ([gethomepage.dev/configs/settings](https://gethomepage.dev/configs/settings/)).
- **REST API** for widget data fetching only — not for configuration.
- **CLI**: none shipped.
- **API / MCP**: none.
- **Agent**: none. Homepage is a passive dashboard, not an actor.

---

## Extensibility / integration model

- **Adding a new widget** requires writing a JavaScript file under `src/widgets/{widget}/widget.js` ([gethomepage.dev/troubleshooting](https://gethomepage.dev/troubleshooting/)).
- **Docker label discovery** — third-party apps can declare themselves on the dashboard via `homepage.href`, `homepage.group`, `homepage.description`, `homepage.icon`, `homepage.widget.type`, `homepage.widget.url`, `homepage.widget.key`, `homepage.widget.headers.*` labels ([gethomepage.dev/configs/docker](https://gethomepage.dev/configs/services/)).
- **Kubernetes annotations** supported in the same dot-notation shape ([gethomepage.dev/configs/services](https://gethomepage.dev/configs/services/)).
- **No runtime plugin loader** — adding an integration means a code PR.
- **No webhook output**.

---

## Multi-user / RBAC story

- **None built-in.** The Docker Hub page is explicit: *"Homepage currently does not (and is not planned to) include any authentication layer itself. If Homepage is reachable from any untrusted network, it must sit behind a reverse proxy (and/or VPN) that enforces authentication, TLS, and strictly validates Host headers"* ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).
- The host-header check is "best-effort guard and should not be treated as security when exposed publicly" ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).
- Workarounds: put it behind Authelia, Authentik, Cloudflare Access, or Tailscale Funnel.
- No per-user personalization, no per-service permissions.

---

## Pricing / licensing / business model

- **GPL-3.0**, free for personal self-hosting ([github.com/gethomepage/homepage](https://github.com/gethomepage/homepage)).
- No SaaS offering from the project itself.
- A "Dashy Pro" tier is referenced in competitor articles as a paid alternative; Homepage itself does not have an equivalent paid tier ([unsubbed.co](https://unsubbed.co/tools/homepage-by-gethomepage/)).
- The project takes sponsorship (DigitalOcean is credited as powering Homepage builds in the Docker Hub readme).
- No company behind the project — maintainer is `@shamoon`, with a community of 200+ contributors ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).

---

## What's loved (community-reported)

- **Fast and snappy** — static-site generation gives "instant load times" and a ~50 MB RAM footprint; often contrasted with heavier alternatives ([selfhosting.sh](https://selfhosting.sh/apps/homepage/), [ossalt.com](https://ossalt.com/guides/self-host-homepage-2026)).
- **YAML-as-config is git-friendly** — entire homelab layout in version control, can recreate the setup on a new server by `git clone` ([ossalt.com](https://ossalt.com/guides/self-host-homepage-2026)).
- **Widget ecosystem is the deepest of the category** — 100+ integrations vs. Dashy's 50+, Homarr's still-growing list, Heimdall's basic set ([selfhosting.sh](https://selfhosting.sh/apps/homepage/)).
- **Proxied API keys** — API tokens for backends never reach the browser ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).
- **Active maintenance** — releases roughly monthly in 2025/2026 (v1.9.0, v1.10.0, v1.10.1, v1.11.0, v1.12.x, v1.13.x in the releases page) with ongoing dependabot and dependency bumps ([github.com/gethomepage/homepage/releases](https://github.com/gethomepage/homepage/releases)).
- **Multi-arch (AMD64/ARM64)** — runs on Raspberry Pi and Apple Silicon equally ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).
- **i18n** — 40+ languages via Crowdin ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).

---

## What's painful (community-reported)

- **`settings.yaml` requires a manual "refresh" click in the bottom-right to take effect** — restarting the container alone is *not* enough ([gethomepage.dev/configs/settings](https://gethomepage.dev/configs/settings/), [Issue #1446](https://github.com/gethomepage/homepage/issues/1446)). New image additions also require container restart because of Next.js static-server limitations ([gethomepage.dev/configs/settings](https://gethomepage.dev/configs/settings/)).
- **Blank "TypeError: t.map is not a function"** on startup when `services.yaml` is mis-formatted — frequent new-user footgun; troubleshooting flow assumes YAML structure from the `src/skeleton` template ([Discussion #5383](https://github.com/gethomepage/homepage/discussions/5383)).
- **Config files reset when Docker Desktop restarts** if the user forgot to bind-mount `/app/config` — classic "I edited settings in the container and lost them" story ([Discussion #1430](https://github.com/gethomepage/homepage/discussions/1430)).
- **No built-in auth** — repeatedly called out as a deployment hazard; users must put it behind Authelia/Authentik/Cloudflare Access or only expose it on a tailnet ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage), [Issue #2016](https://github.com/gethomepage/homepage/issues/2016) where the title literally is "settings.yaml won't take effect").
- **Display-only — not a control plane** — cannot start/stop/restart services from the page (must use Portainer / Dockge for that) ([ossalt.com](https://ossalt.com/guides/self-host-homepage-2026)).
- **YAML scales awkwardly past ~30 services** — complex layouts become hard to maintain; visual editors (Homarr, Dashy) win here ([ossalt.com](https://ossalt.com/guides/self-host-homepage-2026)).
- **Widget breakage when upstream APIs change** — most recent releases are dominated by "X upstream changed their API, fix the widget" PRs (qBittorrent v5.2.0 API change in v1.13.1, Jellyfin 10.12 breaking changes, Jellyseerr → Seerr rename, Vikunja v1rc4 breaking changes, netalertx v26.1.17 breaking changes) ([github.com/gethomepage/homepage/releases](https://github.com/gethomepage/homepage/releases)) — ongoing maintenance tax of being a "widget for everything" project.

---

## Adoption signals

- **GitHub stars**: **31,941** (snapshot from API metadata on [github.com/gethomepage/homepage](https://github.com/gethomepage/homepage), Aug 2026; also reported as **31,968** on the project page header at fetch time).
- **Forks**: **2,060** ([github.com/gethomepage/homepage](https://github.com/gethomepage/homepage)).
- **Open issues**: **3** reported via API (the project actively triages) ([github.com/gethomepage/homepage](https://github.com/gethomepage/homepage)).
- **Docker Hub pulls**: **1M+ total pulls** for `gethomepage/homepage` ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).
- **GHCR pulls**: comparable order of magnitude (image also published there as `ghcr.io/gethomepage/homepage`).
- **Release cadence (2026)**: v1.10.0, v1.10.1, v1.11.0, v1.12.1, v1.12.2, v1.12.3, v1.13.0 (2026-03-27), v1.13.1 (2026-05-11), v1.13.2 (2026-06-09) — roughly monthly ([github.com/gethomepage/homepage/releases](https://github.com/gethomepage/homepage/releases)).
- **Contributors**: 200+ ([hub.docker.com/r/gethomepage/homepage](https://hub.docker.com/r/gethomepage/homepage)).
- **License**: GPL-3.0 ([github.com/gethomepage/homepage](https://github.com/gethomepage/homepage)).
- **Created**: 2022-08-24 ([github.com/gethomepage/homepage](https://github.com/gethomepage/homepage)).

---

## What jrakt-suite can learn from this

Homepage proves that **a read-only "one page that shows you everything" is the single highest-leverage feature in the homelab category** — every jrakt-suite user is going to want one screen that says "is Plex healthy, what's in the Sonarr queue, did the disk fill up, and is the indexer responding." The Agent should ship with an equivalent widget layer (status badges for each of the 7+ components it knows about), and the Agent's "ops mode" should specifically answer questions Homepage can't: *why is a thing red, what changed, and what should I do about it.* Two specific lessons: (1) Homepage's **YAML-as-config** pattern (and its footguns — silent ignore of `settings.yaml` until you click refresh, blank-page TypeErrors on malformed YAML) means jrakt-agent's StateStore config should have **a strict, validated schema with a clear "first run" wizard**, never "edit YAML and pray." (2) Homepage's **no-auth-by-design** is a tell that the entire self-hosted dashboard category has punted on multi-user — jrakt-suite's vision doc explicitly lists multi-user as out-of-MVP, but jrakt-agent will need a model that doesn't break the moment a household wants per-user conversation history, so the conversation/memory tables should be designed from day one with `user_id` as a first-class key even if MVP ignores it.