# Dashy — Competitive Profile

> Snapshot date: 2026-08-12. All numeric signals are dated and sourced.

---

## One-line positioning

Dashy (lissy93/dashy) is a self-hosted personal dashboard for homelabbers, focused on visual customization and an in-browser config editor — a one-page homelab launcher with status-checking, 50+ widgets, themes, icon packs, and optional built-in auth (Keycloak/SSO supported). The headline trade-off vs. Homepage: **less service-widget depth, more visual polish and configuration ergonomics.**

---

## Core feature set

- **Status indicators on every app**: a small dot per service with response-time-on-hover; an "instant overview of the health of each of your apps" ([dashy.to](https://dashy.to)).
- **50+ pre-built widgets** for self-hosted services, productivity and monitoring — explicitly fewer than Homepage's 100+ but the second-place in the category ([dashy.to](https://dashy.to), [selfhosting.sh](https://selfhosting.sh/apps/homepage/)).
- **Themes**: built-in themes, custom CSS, all properties use CSS variables, color palette editor ([dashy.to](https://dashy.to)).
- **Icon support**: auto-fetch from favicon, Font Awesome, Material Design Icons, emoji, image ([dashy.to](https://dashy.to)).
- **Built-in authentication**: simple auth with multi-user + granular controls, plus native Keycloak / SSO support ([dashy.to](https://dashy.to)).
- **Multiple view modes**: default home, minimal startpage, and a multi-pane "workspace" view that opens apps inside Dashy without leaving ([dashy.to](https://dashy.to)).
- **Launching modes per app**: new tab, same tab, quick pop-up modal, or workspace view ([dashy.to](https://dashy.to)).
- **Search**: type-to-filter, arrow-keys/tab navigation, custom shortcuts and tags, web-search integration ([dashy.to](https://dashy.to)).
- **In-browser config editor**: configure through the UI; changes are validated in real-time and written back to disk ([dashy.to](https://dashy.to)).
- **Optional end-to-end encrypted cloud backup / sync** between multiple Dashy instances ([dashy.to](https://dashy.to)).
- **YAML config** (`conf.yml`) for those who prefer text ([dashy.to](https://dashy.to)).
- **i18n**: English, German, French, Dutch, Slovenian ([dashy.to](https://dashy.to)).
- **PWA** (installable as a desktop/mobile app) ([github.com/lissy93/dashy](https://github.com/lissy93/dashy)).
- **Docker**: `docker run -p 8080:80 lissy93/dashy` is the headline quick-start ([dashy.to](https://dashy.to)).

---

## Architecture

- **Language**: Vue 3 (~59.6%) + JavaScript (~31.2%) + SCSS (~7.7%) ([github.com/lissy93/dashy](https://github.com/lissy93/dashy)).
- **Runtime**: Node.js. v4.5.0 (2026-07-26) requires **Node 24 LTS**; Node 22 still supported ([github.com/Lissy93/dashy/releases/tag/4.5.0](https://github.com/Lissy93/dashy/releases/tag/4.5.0)).
- **Frontend framework**: Vue 3 + Vuex 4 + Vue Router 4 + vue-i18n 9 (per the v4.0.0 release notes) ([github.com/Lissy93/dashy/releases/tag/4.0.0](https://github.com/Lissy93/dashy/releases/tag/4.0.0)).
- **Persistence**: file-system YAML config (`conf.yml`), with an option to enable the encrypted cloud backup service.
- **Deployment**: official Docker image (`lissy93/dashy`), bare-metal Node.
- **Image size**: ~110 MB compressed ([hub.docker.com/r/lissy93/dashy](https://hub.docker.com/r/lissy93/dashy), latest tag).
- **License**: **MIT** ([github.com/lissy93/dashy](https://github.com/lissy93/dashy)).

---

## Interaction model

- **Web UI** is the primary surface and the editor.
- **In-browser config editor** writes changes back to the YAML file on disk — a different model from Homepage's "edit YAML, click refresh" approach ([dashy.to](https://dashy.to)).
- **Search-first**: typing filters apps / searches the web ([dashy.to](https://dashy.to)).
- **Workspace mode** — multiple apps opened inside Dashy as panes, like a poor man's browser-tab manager ([dashy.to](https://dashy.to)).
- **REST API**: per the v4.0.0 roadmap, programmatic API access is explicitly planned but not yet shipped ([github.com/Lissy93/dashy/releases/tag/4.0.0](https://github.com/Lissy93/dashy/releases/tag/4.0.0)).
- **CLI**: none.
- **MCP / Agent**: none.

---

## Extensibility / integration model

- **Adding a widget** requires a Vue component in the Dashy repo (PR-driven); v4.0.0 explicitly promises a "new widget SDK" as the next major item so users can build their own ([github.com/Lissy93/dashy/releases/tag/4.0.0](https://github.com/Lissy93/dashy/releases/tag/4.0.0)).
- **Status checks** are configured per app: protocol (HTTP/HTTPS/ping/port), interval, retry, timeout ([dashy.to](https://dashy.to)).
- **Cloud sync** (optional, opt-in) — a centralized end-to-end-encrypted service the project operates for syncing config across instances ([dashy.to](https://dashy.to)).
- **Webhooks**: not documented as a first-class feature.
- **Custom API widget** — v4.5.0 added niceties (byte/bitrate/duration formats, scaling, custom labels) ([github.com/Lissy93/dashy/releases/tag/4.5.0](https://github.com/Lissy93/dashy/releases/tag/4.5.0)).
- **Docker label discovery** — supported via the same label conventions as Homepage, with several newer dashboards (e.g. Servedash) explicitly reading `homepage.href` for compatibility ([github.com/DestinyJazz/servedash](https://github.com/DestinyJazz/servedash)).

---

## Multi-user / RBAC story

- **Built-in auth is one of Dashy's distinguishing features** — explicitly contrasted with Homepage's "no auth, put it behind a proxy" stance ([dashy.to](https://dashy.to)).
- Supports simple local auth with **multiple users** and **granular controls** ([dashy.to](https://dashy.to)).
- Supports **Keycloak** (issue #2048 is a live bug report on this integration as of 2026-04-04) ([github.com/Lissy93/dashy/issues/2048](https://github.com/Lissy93/dashy/issues/2048)).
- Supports **OIDC** generally — but has had bugs (issue #2230, 2026: OIDC login stuck in infinite redirect loop with stale `_bootstrap.authenticated` flag) ([github.com/lissy93/dashy/issues/2230](https://github.com/lissy93/dashy/issues/2230)).
- Per-item visibility (hide specific items per user) is a documented feature ([github.com/Lissy93/dashy/issues/2048](https://github.com/Lissy93/dashy/issues/2048) — user quote: *"the ability to hide certain dashboard items is very interesting to me"*).

---

## Pricing / licensing / business model

- **MIT licensed**, free for personal and commercial embedding ([github.com/lissy93/dashy](https://github.com/lissy93/dashy)).
- Optional hosted cloud-backup service (referenced as E2E-encrypted, free tier surfaced on the marketing site, with paid tiers implied) ([dashy.to](https://dashy.to)).
- Sponsor list on the homepage footer — Github Sponsors style.
- No traditional paid product version; "Dashy Pro" referenced in competitor articles ([unsubbed.co](https://unsubbed.co/tools/homepage-by-gethomepage/)) appears to be a third-party offering, not the project itself.

---

## What's loved (community-reported)

- **Visual customization** is the headline — themes, icon packs, CSS variable system ([dashy.to](https://dashy.to), [unsubbed.co](https://unsubbed.co/tools/homepage-by-gethomepage/) — "if you want maximum visual customization").
- **In-browser config editor** is the killer ergonomics feature for users who don't want to touch YAML ([selfhosting.sh](https://selfhosting.sh/apps/homepage/), [unsubbed.co](https://unsubbed.co/tools/homepage-by-gethomepage/)).
- **Built-in auth + per-item visibility** is unique in the category — none of Homepage, Homarr, or Heimdall ship this out of the box ([dashy.to](https://dashy.to)).
- **Status-checking with response-time-on-hover** gives an at-a-glance health view ([dashy.to](https://dashy.to)).
- **Workspace mode** for opening apps inline is a real productivity win for some users ([dashy.to](https://dashy.to)).
- **MIT license** — explicitly easier to embed commercially than Homepage's GPL-3.0 ([github.com/lissy93/dashy](https://github.com/lissy93/dashy)).
- **Major v4.0.0 rewrite (2026-04)** — Vue 3, Node 24, 25% smaller compiled bundle, Docker image 8× smaller, modernized under the hood ([github.com/Lissy93/dashy/releases/tag/4.0.0](https://github.com/Lissy93/dashy/releases/tag/4.0.0)).
- **v4.5.0 drag-and-drop editing** (2026-07-26) — addressing the historical UX gap with Homarr's drag-and-drop ([github.com/Lissy93/dashy/releases/tag/4.5.0](https://github.com/Lissy93/dashy/releases/tag/4.5.0)).

---

## What's painful (community-reported)

- **Long perceived abandonment in 2025 → "Looks dead to me" community thread** (Discussion #1870). Users reported Proxmox helper-scripts dropping it due to lack of updates and old Node version; quoted: *"a lot of vulnerabilities in the image according to Trivy and Grype"*. Maintainer responded 2026-06-13 confirming active work ([github.com/lissy93/dashy/discussions/1870](https://github.com/lissy93/dashy/discussions/1870)).
- **Container crashes on configuration save** when global status-checks are on — a multi-user-tracked bug from 2025, labeled "Released 3.2.13" but referenced again as recently as #1973 and #1945 ([github.com/Lissy93/dashy/issues/1935](https://github.com/Lissy93/dashy/issues/1935)).
- **OIDC / Keycloak auth bugs** — issue #2230 (infinite redirect loop, 2026) and issue #2048 (Keycloak fails silently, 2026-04-04) are open as of the snapshot ([github.com/lissy93/dashy/issues/2230](https://github.com/lissy93/dashy/issues/2230), [github.com/Lissy93/dashy/issues/2048](https://github.com/Lissy93/dashy/issues/2048)).
- **Stale widget count vs. Homepage** — 50+ vs. 100+ integrations, repeatedly the reason users migrate from Dashy to Homepage ([selfhosting.sh](https://selfhosting.sh/apps/homepage/)).
- **Vulnerabilities in the Docker image** reported by `trivy`/`grype` during the 2025 abandonment window — community-discussed but not pinned to a single CVE ([github.com/lissy93/dashy/discussions/1870](https://github.com/lissy93/dashy/discussions/1870)).
- **Some widgets known to be broken in 4.x due to upstream API changes** — explicitly acknowledged in the v4.0.0 release notes as a to-do ([github.com/Lissy93/dashy/releases/tag/4.0.0](https://github.com/Lissy93/dashy/releases/tag/4.0.0)).
- **arm/v7 dropped in 4.5.0** — Raspberry Pi 2 / older 32-bit ARM boards no longer supported by the official image ([github.com/Lissy93/dashy/releases/tag/4.5.0](https://github.com/Lissy93/dashy/releases/tag/4.5.0)).
- **No native agent / no API for external automation** — explicitly on the v4.0.0 roadmap as "API for accessing Dashy programmatically" but still not shipped.

---

## Adoption signals

- **GitHub stars**: **26,166** on the API metadata snapshot ([github.com/lissy93/dashy](https://github.com/lissy93/dashy)) and **26.2k** on [dashy.to](https://dashy.to) header; also reported as 25,875 / 25,437 across snapshots.
- **Forks**: **1,898** ([github.com/lissy93/dashy](https://github.com/lissy93/dashy)).
- **Open issues**: **34** (recent API snapshot) / 38 in earlier snapshot ([github.com/lissy93/dashy](https://github.com/lissy93/dashy)).
- **Docker Hub pulls**: **10M+ total pulls** for `lissy93/dashy` ([hub.docker.com/r/lissy93/dashy](https://hub.docker.com/r/lissy93/dashy)).
- **Marketing-reported pull figure**: **18.6M Docker Downloads** (the project's own footer — likely cumulative including GHCR and mirrors) ([dashy.to](https://dashy.to)).
- **Doc-site views**: **5M** ([dashy.to](https://dashy.to)).
- **Contributors**: **214** ([dashy.to](https://dashy.to)).
- **Release cadence (2026)**: v4.0.0 (2026-04-26), v4.4.0 (2026-07-04), v4.5.0 (2026-07-26). 27 total releases in the project lifetime. A **major 2025 release gap** (no releases for ~12 months between v3.x and v4.0.0) is the source of the "is it dead?" community discussion ([github.com/lissy93/dashy/releases](https://github.com/lissy93/dashy/releases), [github.com/lissy93/dashy/discussions/1870](https://github.com/lissy93/dashy/discussions/1870)).
- **License**: MIT ([github.com/lissy93/dashy](https://github.com/lissy93/dashy)).
- **Created**: 2021-02-28 ([github.com/lissy93/dashy](https://github.com/lissy93/dashy)).

---

## What jrakt-suite can learn from this

Dashy's **in-browser config editor** is a quietly important UX lesson: a meaningful slice of the homelab audience is YAML-allergic, and shipping a UI for editing the StateStore / memory / decision-log entries (even a basic table-editing one) would make jrakt-agent dramatically more approachable than a pure YAML approach. Dashy also proves that **built-in auth with per-item visibility is a real differentiator** — the entire rest of the dashboard category has punted on it, and jrakt-suite's "multi-user agent" deferred to v2 in the vision doc should take note: per-user conversation history plus per-user preferences is the natural extension that will be requested the moment a household tries it. Two specific lessons: (1) Dashy's **single-maintainer bus factor** is documented in real time (Discussion #1870: "Lissy, could you at least let us know what your plans are?") — jrakt-agent's bus-factor should be designed for from the start by splitting the Conductor/Tools/Integrations layers into clearly-owned modules, each with a designated backup maintainer, before launch; and (2) Dashy's **MIT license** is one of the few permissive licenses in the category — jrakt-suite should explicitly think about whether AGPL/GPL contagion from dependencies (or its own license) is going to bite the Agent's commercial embedding story, especially since the Agent will be the most likely-to-be-embedded layer.