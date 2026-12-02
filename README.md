# CampaignRealms

A browser-based campaign manager and character builder for tabletop RPGs (D&D 5e, SRD 5.1 / 5.2 content only), with real-time multiplayer and end-to-end encrypted campaign data.

## Tech stack

| Area | Technology |
| :--- | :--- |
| Framework | [Astro](https://docs.astro.build) in SSR mode (`@astrojs/node`, standalone) |
| Interactive UI | React islands (`client:*`) |
| Styling | Tailwind CSS v4, theme tokens in `src/styles/global.css` |
| Backend | [Supabase](https://supabase.com/docs): Postgres with Row Level Security, Auth (SSR cookies via `@supabase/ssr`), Storage, Realtime |
| Encryption | ML-KEM-768 + X25519, AES-256-GCM, Argon2id, BIP-39 recovery, Shamir secret sharing |
| i18n | Dictionaries in `src/i18n/` (`en`, `de`) |

## Prerequisites

- **Node.js** `>= 22.23.4`
- **pnpm**
- **Docker or Podman** for the local Supabase stack
- **Supabase CLI**: no global install needed, run it through `pnpm dlx supabase …`

## Getting started

```sh
# 1. Install dependencies
pnpm install

# 2. Start the local Supabase stack (uses supabase/config.toml)
pnpm dlx supabase start

# 3. Create the database schema from supabase/migrations/
pnpm dlx supabase db reset

# 4. Create your environment files and fill in the keys
cp .env.example .env
cp .env.local.example .env.local
pnpm dlx supabase status   # shows the API URL and the keys

# 5. Start the dev server at http://localhost:4321
pnpm dev
```

> `supabase db reset` drops and rebuilds the local database. For an existing local database with data you want to keep, apply only new migrations with `pnpm dlx supabase migration up`.

## Environment variables

| File | Variable | Purpose |
| :--- | :--- | :--- |
| `.env.local` | `SUPABASE_URL` | Supabase API URL (local: `http://127.0.0.1:54321`) |
| `.env.local` | `SUPABASE_KEY` | Publishable (anon) key, access is limited by RLS |
| `.env` | `SUPABASE_SERVICE_ROLE_KEY` | Server-only key that **bypasses RLS**. Never expose it to the browser (no `PUBLIC_` prefix) |

The `.env*.example` files are templates without values. Real `.env` files are never committed, and AI assistants are kept away from them via `.aiignore`.

## Commands

| Command | Action |
| :--- | :--- |
| `pnpm dev` | Start the dev server at `localhost:4321` |
| `pnpm build` | Build the production server to `./dist/` |
| `pnpm preview` | Preview the production build locally |
| `pnpm astro …` | Run Astro CLI commands such as `astro check` |
| `pnpm dlx supabase start` / `stop` | Start or stop the local Supabase stack |
| `pnpm dlx supabase migration new <name>` | Create a new migration file |
| `pnpm dlx supabase migration up` | Apply pending migrations to the local database |
| `pnpm dlx supabase db diff` | Show schema drift between migrations and the local database |
| `node scripts/verify-campaign-flow.mjs` | Check the campaign flow (i18n consistency and more) |
| `node scripts/verify-asset-pipeline.mjs` | Check the asset / WebP pipeline |
| `node scripts/verify-e2ee-crypto.ts` | Check the E2EE and recovery crypto |

## Project structure

```text
/
├── public/                  Static files (favicons)
├── scripts/                 Verification scripts and the Node compat shim
├── src/
│   ├── components/
│   │   ├── base/            Shared UI primitives (Button, Card, Input, Form, …)
│   │   ├── auth/            Login, registration, MFA
│   │   ├── campaign/        Campaign wizard and workspace
│   │   ├── navigation/
│   │   └── settings/
│   ├── i18n/                Translation dictionaries (all UI text lives here)
│   ├── layouts/
│   ├── lib/                 Supabase clients, RBAC, audit log, crypto, images, MFA
│   ├── pages/               Routes and API endpoints (src/pages/api/)
│   ├── styles/global.css    Theme tokens (single source of truth for colors)
│   ├── types/               Generated database types
│   └── middleware.ts        Session handling
└── supabase/
    ├── config.toml          Local stack configuration
    └── migrations/          Database schema history (YYYYMMDDHHMMSS_name.sql)
```

## Database conventions

- **Every change goes through a migration** in `supabase/migrations/`. Do not change the schema by hand in Studio without capturing it in a migration.
- **RLS is mandatory** on every table. Policies use `(select auth.uid())` and target roles with `TO authenticated`.
- **Campaign membership checks** use the helpers in the non-exposed `private` schema (`private.is_campaign_member`, `private.has_campaign_role`, `private.is_user_in_campaign`). Do not query `campaign_members` directly inside policies: it causes infinite recursion.
- **Game content tables** use a nullable `campaign_id`: `NULL` is global SRD content, a value scopes homebrew to that campaign.
- After schema changes, regenerate the types in `src/types/database.types.ts` and check the advisors (`pnpm dlx supabase db advisors`).

## Content and licensing

Only SRD 5.1 / 5.2 material (CC-BY-4.0) is used as baseline content. No proprietary Wizards of the Coast content is included or generated.
