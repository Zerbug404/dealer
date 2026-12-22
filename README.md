# DEALER

A B2B commerce platform for Sri Lankan importers, wholesalers and distributors: a branded storefront, configurable trade pricing, guest checkout with WhatsApp ordering, one order inbox, simple bills and real storefront analytics.

**Status:** all MVP milestones are built; launch checks are in progress (`docs/specs/M6-launch.md`).

## Run it locally

You need Node.js 22, pnpm 10, Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development). This uses a throwaway database on your machine, never `dealer-dev`.

1. `pnpm install`
2. `supabase start`, then `supabase status -o env` to see the local URLs and keys.
3. Copy `.env.example` to `.env.local` and set, from that output:
   - `DATABASE_ADMIN_URL` to the database URL;
   - `DATABASE_URL` to the same address with the user and password `dealer_app:dealer_app`;
   - `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
4. Create the tables: `node --env-file=.env.local scripts/migrate.mjs`
5. Give the app its database password: `psql "<database URL>" -c "alter role dealer_app login password 'dealer_app'"`
6. `pnpm dev` and open http://localhost:3000. The home page, terms and stores work now.

Google sign-in is not set up in the local Supabase. The end-to-end tests create and sign in their own users, so use them to work on signed-in screens; `e2e/README.md` has the steps.

Checks: `pnpm check`, then `pnpm db:test:start && pnpm test`. All commands are listed in `CLAUDE.md`.

## Where things are

| Path | What it holds |
| --- | --- |
| `CLAUDE.md` | Instructions for Claude Code and for any developer: product summary, rules, commands |
| `docs/glossary.md` | The words we use, and what they mean |
| `docs/rules/` | Non-negotiable engineering rules (tenancy, money, modules, UI) |
| `docs/specs/` | One spec per milestone feature |
| `docs/decisions/` | Short architecture decision records |
| `docs/design/` | Design tokens and the five reference screens |
| `.claude/` | Project skills, review agents, hooks and settings for Claude Code |

Planning documents (living docs): the MVP specification, the simplified MVP plan and the long-term product plan are linked from `docs/specs/README.md`.

## Claude Code setup

1. Install Claude Code.
2. Install the process skills once: `claude plugin install mattpocock-skills@claude-plugins-official`, then run `/setup-matt-pocock-skills` inside this repository.
3. `.mcp.json` connects the Supabase MCP server to the **development** project in read-only mode, and the Playwright MCP server for screenshots. Sign in to Supabase when Claude Code asks. Never point it at production.
4. The project skills, agents and hooks in `.claude/` load automatically.

## Build philosophy

Build small. Build properly. Upgrade by need.
