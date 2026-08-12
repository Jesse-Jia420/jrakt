# jrakt-suite — Vision (draft, not started)

> Status: **vision document, not in active development**. Capture-only while we ship jrakt v1.0.
> Owner: Jesse. Target start: TBD after jrakt v1.0 ships.

---

## One-line product statement

**jrakt-suite = jrakt + ARR pack (Radarr/Sonarr/Prowlarr/Bazarr) + media server (Jellyfin/Plex) + qBittorrent + a conversational Agent that wires everything together and runs it for the user.**

The Agent is the product. The ARR pack is the substrate.

---

## Who this is for

Self-hosters who are willing to own the hardware, but **do not want to wire 8 services by hand**. They want one install, one conversation, one dashboard.

---

## The Agent is a single conversation loop with three modes

jrakt-agent is **one** agent, not three. It watches the system's state and switches personality based on what's happening:

| Mode | Triggered when | Agent behavior |
| --- | --- | --- |
| **setup** | Any component is unconfigured or a connection has broken | Detects what's missing, proposes a plan, asks for credentials, executes, reports. "接线师傅" |
| **ops** | All components healthy ≥24h, no open issues | Silent monitoring. Only speaks on a real event (disk full, webhook failure, component unhealthy, new version). "运维" |
| **assist** | User initiates, or system stable for 7+ days | Searches, recommends, adds to monitor, kicks off downloads, finds subtitles. "助理" |

All three modes share the same LLM, the same tool set, and the same memory.

---

## Conversation shape

- **Conversational ≠ user always types first.** Agent speaks proactively when the system needs a decision.
- Every proactive message answers **"why now?"** — disk full, webhook down, you-just-watched-X, etc.
- Every high-risk action offers `[execute] [I'll do it] [cancel]`. Nothing happens without user approval unless it's read-only.
- Agent never says "everything is fine." Silence is the healthy state.

UI surfaces (MVP only ships the first):

1. **Web drawer** — floating chat in jrakt's bottom-right (desktop) or a dedicated "Agent" tab (mobile).
2. CLI — `jrakt-agent` REPL, deferred to v2.
3. iOS Widget mic — deferred to v2.

---

## The 18 tools (MVP)

**jrakt (7)**
1. `search_media(query)` — cross-source
2. `mark_watched(tmdbId)`
3. `add_to_watchlist(tmdbId)`
4. `rate(tmdbId, rating)`
5. `get_history(range)`
6. `get_recommendations(basedOn)`
7. `import_trakt(url)`

**arr (5)**
8. `arr_search_movie(query)` / `arr_search_series(query)`
9. `arr_add_to_queue(tmdbId)`
10. `arr_list_queue()`
11. `arr_get_quality_profile()`
12. `arr_refresh_metadata(tmdbId)`

**system (6)**
13. `jellyfin_test_webhook()`
14. `qbit_add_torrent(magnet)`
15. `bazarr_search_subtitle(mediaItem)`
16. `disk_usage()`
17. `component_health(name)`
18. `connect_component(name, credentials)` — setup-only

---

## State + memory

- **State Store** (Postgres): per-component health, pending user-approved tasks, audit log of every action.
- **Memory** (Postgres, not vector DB): `UserPreference(key, value)`, `DecisionLog(timestamp, action, approved, comment)` — so agent stops re-asking.
- **LLM context window** for in-session state.

Everything is **idempotent** (re-running yields the same state), **auditable** (every change logged), and **rollbackable** (`jrakt-agent rollback last`).

---

## Architecture

```
jrakt-agent
├── Conductor/        # Conversation loop + LLM + tool selection
├── Tools/            # The 18 tools above
├── StateStore/       # Component health, pending tasks, audit
├── Memory/           # User preferences, decision history
└── Integrations/     # Adapters per upstream service
```

LLM is **hidden**, not exposed. Agent uses an LLM for orchestration and complex reasoning, but the user never has to "talk to a model" — they talk to **the system**, which has a model inside.

Local-LLM-first: ship with Ollama-compatible endpoint. Cloud LLM only if user opts in and supplies their own key. **No outbound calls by default.**

---

## MVP scope (8–10 weeks, post-v1.0)

**Ship in v1.0:**
- Web drawer chat
- Conductor + LLM with all 18 tools
- State Store
- 3-mode auto-switching
- Memory tables
- Setup mode: Jellyfin + Radarr + Sonarr auto-wiring
- Ops mode: 5 core checks (webhook health, disk, component health, indexer health, version updates)
- Assist mode: search / recommend / add-to-monitor
- Approval flow on every state-changing action

**Explicitly NOT in MVP:**
- Multi-language (English + Chinese only)
- Voice input / Siri
- CLI form factor
- Multi-user agent
- Auto-remediation (no automatic fixes — agent always proposes, never silently executes state changes)

---

## How jrakt-oss relates

jrakt-oss (the existing app) **stays the data + UI layer**. jrakt-suite adds:

- An ARR pack (`docker-compose.suite.yml` or similar) that pulls in Radarr/Sonarr/Prowlarr/Bazarr + Jellyfin + qBittorrent alongside jrakt.
- jrakt-agent as a new service.
- Optional: pre-wired webhook URLs in the suite's `docker-compose` so the user just runs `docker compose up` and gets a connected stack.

jrakt-oss itself **does not change scope** because of suite. The two are parallel products under one brand.

---

## Why split into modes (not one big assistant)

Because **most of an agent's value comes from being quiet at the right time**. A single-mode "always-on assistant" either becomes annoying (proactive spam) or useless (only answers when asked). The three-mode split encodes the **silent-by-default, speaks-on-event** discipline as a product feature, not a tuning parameter.

---

## Open questions for later (do not solve now)

1. Does jrakt-agent ship inside jrakt-oss, or as a separate npm package / container?
2. How does jrakt-agent authenticate to user components? Per-component stored credentials (encrypted), or short-lived tokens issued by each service?
3. Multi-user agent (each household member has their own conversation history)?
4. Voice / Siri / Alexa integration?
5. Plugin model — should third parties be able to register tools?

---

## What this document is NOT

- A commitment to ship on a date.
- A wireframe.
- A pricing model.
- A go-to-market plan.

This is a **recall document** so we don't redo this conversation when we come back to it after jrakt v1.0 ships.