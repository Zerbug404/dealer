# DEALER

A B2B commerce platform for Sri Lankan importers, wholesalers and distributors: a branded storefront, configurable trade pricing, guest checkout with WhatsApp ordering, one order inbox, simple bills and real storefront analytics.

**Status:** MVP planning complete; milestone M0 (foundation) is next. No application code yet.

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
