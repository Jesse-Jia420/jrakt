# Anime vs TV — merge analysis

> Document-only design discussion for jrakt v1.0 item #7.
> No code changes follow this — the goal is to commit to a direction
> before we ship a UI for it.
> Author: jrakt product review. 2026-08-12.

---

## TL;DR

We **don't merge** anime and TV at the data layer. We **do merge them
in the "TV" tab** of the bottom navigation, with an optional inline
filter to peel off the anime rows.

Reasoning: the data sources are fundamentally different (TMDB vs
AniList), so conflating them in the database would lose information
that's already useful (AniList staff, MAL scores, broadcast season).
The bottom nav is a UX surface — users don't care about source
taxonomy, they care about "what do I watch next." Mapping both to
the TV tab solves the navigation question without breaking the data
model.

---

## What's actually overlapping

The same work can show up twice in jrakt today:

1. **Co-produced shows** — e.g. *Neon Genesis Evangelion*, *Attack on
   Titan*, *Cyberpunk: Edgerunners*. TMDB has a "tv" entry; AniList
   has a better entry (correct episode count, accurate broadcast
   order, staff).
2. **Adaptations aired on TV** — e.g. *Cowboy Bebop* (1998 TV) is on
   TMDB; the *Knights of Sidonia* ONA is AniList only.
3. **Mecha / tokusatsu** — Gundam, Kamen Rider, Ultraman. They have
   Japanese-airdate first runs (AniList native) but TMDB entries
   too.

What's **not** overlapping:

- Pure terrestrial TV dramas (Breaking Bad, Severance) — TMDB only.
- Pure ONA / OVA / OAD anime without a TV broadcast — AniList only.
- Light-novel / webcomic adaptations that never aired (comics / manga
  readers will land on the manga tab, not TV).

---

## What users actually want

Surveying the four user-archetypes from the jrakt persona set:

| Persona | Behavior with anime overlap today |
| --- | --- |
| **Self-hosting power user** (jrakt's target) | Wants every title in one library. Doesn't care if it's "anime" or "TV." |
| **Tertiary viewer** (watches 1–2 shows/week) | Wants recommendations that don't feel weird. *Cyberpunk: Edgerunners* should sit next to *Severance* in "TV" — both are 1-season sci-fi. |
| **Anime-only collector** | Wants a clean list of anime, with MAL scores, season/year, AniList staff. Currently gets this on `?type=anime`. |
| **TV-only viewer** | Doesn't want anime cluttering their "TV" tab. Expects the kind of content they'd find on Netflix's TV section. |

These are mutually exclusive. The fix is **not a default** — it's an
explicit sub-filter inside the TV tab.

---

## Three options on the table

### Option 1: Merge completely (TV tab absorbs anime)

- `?type=tv` shows both. `?type=anime` is hidden.
- Schema: keeps `mediaType: "anime"` distinct — we just don't expose
  it in the bottom nav.
- **Cost**: Loses the user who *only* watches anime. Breaks a power
  feature that already works.
- **Gain**: Every other user gets a unified TV view.

### Option 2: Keep separate, deduplicate at the source

- Detect duplicates (TMDB id ↔ AniList id mapping) and pick one.
  Promote the AniList rows to a "TV" view when they have a TMDB
  equivalent, but keep the AniList source of truth.
- **Cost**: Significant one-time mapping work. AniList → TMDB is
  unreliable (no `id_mappings` API for TV ↔ anime specifically).
- **Gain**: Cleaner data, no UI work needed.

### Option 3: Soft merge in the TV tab, keep the Anime tab visible

- TypeTabs stays as today (movie / tv / anime / manga / books /
  games).
- `?type=tv` shows both TV and anime rows.
- A small inline sub-filter (`TV only` / `Anime only` / `Both`) on
  the TV tab.
- `?type=anime` is unchanged: still shows only anime.
- **Cost**: One new query parameter; small UI work.
- **Gain**: Best of both worlds. Anime-only users keep their clean
  view. General users get the unified TV experience. We don't have
  to solve the AniList↔TMDB mapping puzzle.

---

## Why Option 3 wins

1. **No data loss.** The `mediaType` discriminator stays. AniList
   metadata (MAL scores, broadcast season, JP/EN titles, OP/ED
   metadata) keeps shipping with the row.
2. **Persona coverage.** Power users get the clean anime tab.
   Casual users get the unified TV tab. Default to "Both" with an
   "Anime only" toggle for the rare case where the user wants to
   peel anime off.
3. **Reuses the existing unify work.** `getUnifiedFeed` already
   joins anime_episode rows. We just need to allow the unified
   feed to optionally include `anime_episode` when `mediaType =
   "tv"` is selected.
4. **Map-aware.** The bottom nav already silently inherits the
   user's `jrakt:type` cookie. If they last picked "anime" they
   land on the anime tab; if they last picked "tv" they land on
   the merged TV tab. No breakage.

The historical cost of pulling off Option 3 is **a single line in
`getUnifiedFeed`**: add `anime_episode` to the `include` set when
`mediaType === "tv"` AND a `?only` parameter doesn't exclude it.

---

## Sub-filter UX sketch

```
┌─────────────────────────────────────────────────────────────┐
│ TV                                  [TV only | Anime | Both]│
├─────────────────────────────────────────────────────────────┤
│ Continue Watching                                            │
│  ▶ Severance S2E3  (24m left)                                │
│  ▶ Cyberpunk: Edgerunners S1E5  (8m left)                    │
│  ▶ The Bear S4E1  (3m left)                                  │
└─────────────────────────────────────────────────────────────┘
```

- Default: **Both**. This matches the user expectation that the TV
  tab is "everything I watch on a screen."
- "Anime only" reverse-hides TV rows in the same tab. Distinct from
  the separate Anime tab — it's a sub-filter, not a tab.
- Sticky via the cookie / URL `?only=` param so it survives nav.

---

## False starts we should NOT pursue

- **Mapping TMDB↔AniList ids at the DB level.** Too much edge work,
  low payoff. The source-of-truth fields (MAL score, JP staff)
  live on the AniList row already; the user can see them on the
  anime tab.
- **Hiding the Anime tab entirely.** Breaks the anime-only persona.
- **Defaulting new accounts to "anime only off."** This is a
  *cosmetic* preference, not a feature flag. Don't make the user
  re-toggle it on every device.
- **Per-user "I only watch X" preference.** Powerful but premature.
  The Type tab system already does this with `jrakt:type` cookie.

---

## Implementation outline (when we pick this up)

Two files, no new schema:

1. `src/lib/feed.ts` — `getUnifiedFeed` accepts an optional
   `includeAnimeInTv: boolean` (or a `mediaTypeHint` enum). When
   set, the function's `wantAnime` flag also follows `mediaType
   === "tv"`.
2. `src/app/(app)/tv/page.tsx` (or `/shows/page.tsx`) — reads
   `?only=` from `searchParams`, passes the flag into the feed
   call, and renders the 3-button sub-filter.
3. `src/components/nav/type-tabs.tsx` — no change. The TV tab
   stays pinned; the new sub-filter is a per-page element.

i18n: 3 new keys in `home` / `tv` dictionary — `subFilterAll`,
`subFilterTvOnly`, `subFilterAnimeOnly`. Both languages.

That's a future PR. This doc is the conversation artifact.

---

## Open questions for the user

1. Default sub-filter state for **new users**: "Both" or "TV only"?
   "Both" matches the casual viewer; "TV only" matches the brand
   promise ("TV" = traditional TV first).
2. Should the Anime tab stay in the bottom nav, or collapse into a
   "?only=anime" sub-filter inside TV? Collapse saves a slot;
   keeping it gives the anime-only persona a one-click entry.
3. If we keep the Anime tab, do we still render its row of credits
   / AniList staff? (today: yes.) Or do we redirect `/anime` to
   `/tv?only=anime`?

These are the three calls to make before we write the UI. We don't
need to make them now — this PR is the analysis only.
