# Cache

**Cache** is a self-hosted archival collection manager for **books, movies, comics, trading cards, music, and video games**. Built as an installable Progressive Web App (PWA), it combines fast catalog browsing with barcode scanning, batch barcode import, universal browser auto-importing, photo identification, external metadata & cover syncing, live market valuations, historical valuation trends, sales & lot tracking, loan history, and encrypted local offline access.

---

## Features

- **Multi-Collection Catalog**: Manage books, movies, comics, trading cards, music, and video games with grid, list, gallery, and grouped views (series, publisher, family/crossover, platform, card set), wishlists, customizable filterable **tags**, ratings, custom fields, and user-generated storage locations.
- **Smart Forms & Edition Safeguards**:
  - **Autocomplete Fields**: Suggestions for Format (multi-value for Movies & Books), Genre, Style (Music), Platform (Games), user-generated Storage Location, and user-generated Series / Set (including comic series derived from issue titles).
  - **Edition Locks**: Physical characteristics tied to a specific ISBN/UPC (barcode, format, platform) lock automatically and require explicit unlocking before editing.
- **Self-Hosted Storage & Offline Vault**:
  - **SQLite** (default, zero external setup via Node's built-in `node:sqlite`).
  - **MariaDB** (optional external server configured via environment variables or Settings).
  - **Browser Offline Mode** with an **AES-GCM 256-bit** encrypted local snapshot (PBKDF2 SHA-256 key derivation).
  - **Family Accounts & Roles** in SQL mode (`owner`, `editor`, `viewer`).
- **Universal Auto-Importer (v2.3.0)**:
  - **Direct URL Import** (`POST /api/auto-import/url`): **TMDB**, **Discogs**, **Google Books**, **Comic Vine**, **Open Library**, and **IGDB** (via configured Twitch credentials).
  - **Browser Companion** (Tampermonkey userscript & Chrome MV3 extension): Send items straight into an open Cache tab from **TMDB**, **IMDb**, **Amazon**, **Discogs**, **Google Books**, **Comic Vine**, **Open Library**, **IGDB**, **CovrPrice**, and **TCDB** (cards & checklists). Works inside your signed-in browser tab for sites that restrict server lookups (Amazon, IMDb, CovrPrice).
  - **CovrPrice Comic Support**: Captures issue metadata, UPC, variant/format, creators, key info, local embedded **cover art** (with a one-click swap option when an existing comic already has a cover), and Raw/NM FMV—updating existing comic valuations and logging them as **CovrPrice Valuation** in history.
  - **Duplicate-Safe Matching & Prompts**: Matches incoming items by normalized source link, provider ID/ASIN, ISBN-10/13 & UPC/EAN-13 barcode, comic series & issue number, TCDB card/set ID, and title similarity. Automatically updates unambiguous exact matches while preserving personal details, and prompts you to choose (**Update this item**, **Create new copy**, or **Cancel**) whenever a match is uncertain or multiple copies exist.
- **Metadata & Cover Sync**:
  - Free zero-key providers work out of the box: **Open Library**, **MusicBrainz**, and **iTunes Search**.
  - Optional server-side providers: **Google Books**, **TMDB**, **Discogs**, **Comic Vine**, **IGDB** (Twitch credentials), **RAWG**, **TCDB**, and **Pokémon TCG API**.
  - **Comic Vine Two-Step Resolution & Rate Limiting**: Matches series/volumes before fetching issues, stores canonical Comic Vine IDs (`4000-`/`4050-`), caches volume issue lists, and paces requests cleanly within API limits (rolling hourly resource cap, serialized spacing, cooldown handling).
  - **Persistent Background Sync**: Continues syncing in the background across views with pause/resume controls, skip logic for already-synced items, and an option to refresh all metadata.
- **Market Valuations & Historical Trends**:
  - Live quotes via **PriceCharting**, **Discogs**, and **eBay Browse API**, plus a reference formula fallback.
  - **Per-Item Valuation Trends**: Interactive chart inside item details with net change, low/high range, `6M` / `1Y` / `All` toggles, hover tooltips, and an expandable history log. Valuation changes are automatically recorded on edits, applied market quotes, CovrPrice imports, TCDB card imports, and CSV re-imports.
  - **Reports & Analytics**: Vault-wide **historical portfolio valuation trend graph** (Recharts), price appreciation chart, collection breakdown, condition distribution, storage allocation, and printable insurance summary.
- **Smart Import & Export**:
  - Supports **CLZ CSV exports** (Comics, Books, Music, Games, Movies) — including `item-*` CLZ/CovrPrice headers — plus generic CSV auto-mapping, **Batch Add by Barcode**, and full **Cache CSV / JSON backups**.
  - **Duplicate-Free Re-Imports**: Normalizes series, issue tokens (e.g., `98A`, `-1A`, `1C-1`, `0(22.5)`, `TP-A`, `NN`, `5/1996`), and edition-only one-shots. Supports adding new items only, updating valuations on matches while preserving covers/notes/Comic Vine IDs/loans, or updating valuations only. Blank valuation cells never overwrite existing values.
- **Scanning & Photo Lookup**: Camera barcode scanning (`html5-qrcode`) and optional server-side photo identification via `GEMINI_API_KEY`.
- **Sales & Lot Tracking**: Sell individual items or multi-item **lots** (allocating total sale price across items), removing sold items from the active collection while preserving complete sale records and profit/loss summaries in the **Sales** view.
- **Loans & Collection Management**: Track active and returned loans with due dates, view complete past checkouts and return dates in the **Loan History** tab inside Item Details, multi-select bulk deletion, and scoped collection reset options.

---

## Quick Start

### Local Development

**Requirements:** Node.js 22+

```bash
npm install
cp .env.example .env
npm run dev
```

The dev server starts on **http://localhost:3000** (`server.ts` with Vite middleware).

### Production Build

```bash
npm run build
npm run lint
```

### Docker / Docker Compose

Cache ships with a multi-stage `Dockerfile` and `docker-compose.yml` running on port **4030** with persistent storage mounted at `/app/data`:

```bash
cp .env.example .env
docker compose up -d --build
```

The app will be available at **http://localhost:4030**. Health checks poll `GET /api/health`.

To run alongside a containerized MariaDB instance, uncomment the `mariadb` service in `docker-compose.yml` and set `MARIADB_*` variables in `.env`.

---

## Environment Variables

All external API keys are kept strictly server-side behind `/api/*` proxy routes. Owners can also manage metadata/valuation provider keys directly in **Settings → External Metadata Services** (stored encrypted on the server).

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` (dev) / `4030` (Docker) | HTTP server port |
| `SQLITE_PATH` | `./data/foliovault.sqlite` | SQLite database file location |
| `SESSION_SECRET` | Ephemeral random secret | Persists session/encryption signing across restarts |
| `MARIADB_HOST` | — | Optional external MariaDB host |
| `MARIADB_PORT` | `3306` | Optional MariaDB port |
| `MARIADB_USER` | — | Optional MariaDB username |
| `MARIADB_PASSWORD` | — | Optional MariaDB password |
| `MARIADB_DATABASE` | `cache` | Optional MariaDB database name |
| `MARIADB_SSL` | `false` | Enable TLS for MariaDB (`true`/`false`) |
| `GOOGLE_BOOKS_API_KEY` | — | Enhanced Google Books lookups |
| `TMDB_API_KEY` | — | Movie metadata & posters |
| `DISCOGS_TOKEN` | — | Music metadata & market valuations |
| `COMICVINE_API_KEY` | — | Comic metadata, covers & issue IDs |
| `RAWG_API_KEY` | — | Video game metadata & cover art |
| `TWITCH_CLIENT_ID` | — | IGDB video game lookups & direct URL imports |
| `TWITCH_CLIENT_SECRET` | — | IGDB video game lookups & direct URL imports |
| `PRICECHARTING_API_TOKEN` | — | Comics & games market valuations |
| `POKEMONTCG_API_KEY` | — | Enhanced Pokémon TCG card lookups |
| `EBAY_CLIENT_ID` | — | eBay Browse API market comps |
| `EBAY_CLIENT_SECRET` | — | eBay Browse API market comps |
| `GEMINI_API_KEY` | — | Optional photo identification endpoint |
| `APP_URL` | — | Public deployment URL |

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start development server (`tsx server.ts`) |
| `npm run build` | Build frontend production bundle (`vite build`) |
| `npm run lint` | Type-check the codebase (`tsc --noEmit`) |
| `npm run preview` | Preview built frontend bundle |
| `npm run clean` | Remove build artifacts (`dist`, `server.js`) |

---

## Project Structure

```text
├── server.ts                  # Express entry point, metadata proxy, Vite middleware
├── server/
│   ├── aiIdentify.ts          # Server-side photo identification
│   ├── auth.ts                # Password hashing, session tokens, RBAC middleware
│   ├── autoImport.ts          # Direct URL Auto-Importer resolver (strict host allowlist)
│   ├── backgroundSync.ts      # Persistent background metadata sync worker
│   ├── comicVine.ts           # Two-step Comic Vine volume/issue resolution
│   ├── comicVineLimiter.ts    # Per-resource rate limiter & TTL cache
│   ├── db.ts                  # SQLite & MariaDB adapters + schema setup
│   ├── igdb.ts                # Twitch OAuth & IGDB game search / slug lookup
│   ├── marketValuation.ts     # PriceCharting, Discogs, eBay & fallback estimator
│   ├── routes.ts              # Local SQL REST API (items, sales, loans, history, sync)
│   ├── secrets.ts             # Encrypted server-side provider key store
│   ├── tcdb.ts                # Trading Card Database card & checklist helpers
│   ├── tcgApis.ts             # Trading card API integrations
│   └── uploads.ts             # Validated local cover image storage
├── src/
│   ├── App.tsx                # Application shell, state, SQL/offline orchestration
│   ├── types.ts               # Shared domain types and collection metadata
│   ├── components/            # Collection browser, drawers, modals, charts, settings
│   └── lib/                   # Auto-importer, extractors, CSV mapping, sales, crypto, tags
├── Dockerfile                 # Multi-stage production container build
├── docker-compose.yml         # Container deployment config (optional MariaDB service)
└── .env.example               # Environment variable template
```

---

## Security & Privacy

- All third-party API keys remain server-side; no client bundles expose provider secrets.
- SQL queries are parameterized and scoped by `family_id`, protected by session auth and role checks (`owner` / `editor` / `viewer`).
- Private item notes and offline vault snapshots use client-side **AES-GCM 256-bit** encryption via the Web Crypto API.
- Session tokens are held strictly in memory on the client (never stored in `localStorage` or `sessionStorage`).
- Direct URL auto-imports and browser companion origins are restricted to explicit provider host allowlists, keeping protected site sessions (Amazon, IMDb, CovrPrice) strictly inside your browser tab.
