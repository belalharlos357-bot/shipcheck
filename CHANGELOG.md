# Changelog

## v0.3.0 — 2026-12-19 (Netlify Deploy Path + Hosted Agent)
- **Netlify Functions adapter** (`netlify/functions/` + `netlify.toml`): free, no-credit-card hosting path serving `public/` plus `/api/health|audit|card|stats`, added after Vercel phone verification blocked signup.
- **Agentverse hosted agent** (`agent/hosted_agent.py`): single-file merge of the chat agent + formatter for paste-in hosted deployment on Agentverse / ASI:One.
- Added MIT `LICENSE`; version bumped to 0.3.0. Deterministic engine remains the zero-key fallback (no Nebius/OpenAI key required).

## v0.2.0 — 2026-12-10 (Deep Scanner & Social Simulator Upgrade)
- **Deep JS Bundle Secret & Localhost Scanner**: Fetches up to 5 same-origin `<script src>` bundles and scans for leaked OpenAI, Anthropic, GitHub, AWS, Google, Slack, Stripe Live, Private Key, and Supabase `service_role` tokens (strictly redacted) plus hardcoded `localhost` endpoints.
- **Live Social Share Preview Simulator**: Interactive `X / Twitter`, `Reddit`, and `Discord` link card renderer showing real `og:image` loading/404 status and metadata warnings.
- **Actionable Artifacts**: Auto-generates a drop-in replacement `<head>` SEO/OG patch and a Markdown GitHub Launch Issue checklist.
- **Multi-Turn Fetch.ai ASI:One Agent**: Added `agent/formatter.py` + bounded per-sender follow-up support (`fix`, `issue`, `social`, `post`) and Python `unittest` coverage (`agent/test_agent_logic.py`).
- **JSON-LD Detection**: Checks for `application/ld+json` structured data.

## v0.1.0 — 2026-12-10 (Initial Build)
- Core audit engine (`src/engine/`) with SSRF-protected website checks, GitHub repository checks (plus automatic live homepage audit), 4-pillar 0–100 scoring, and deterministic fix snippets.
- Nebius Token Factory OpenAI-compatible AI verdict layer with graceful deterministic fallback.
- Shareable `1200x630` SVG "Naughty or Nice Launch Card" generator with XML escaping.
- Local Node.js server (`server.mjs`) and zero-config Vercel serverless API endpoints (`api/*`).
- Festive developer UI (`public/`) with one-click PNG card download and social post copy.
- Fetch.ai `uagents` ASI:One Chat Protocol agent (`agent/shipcheck_agent.py`).
- Automated `node:test` verification suite (`tests/audit.test.mjs`).

## Planned Sprint Milestones (Merry Shipmas Dec 13–19)
- **v0.2.1 (Day 1–2):** Deploy live on Vercel Hobby + register Agentverse mailbox + pass 2/2/1 Feedback Gate with first peer fix.
- **v0.3.0 (Day 3–4):** Incorporate Reddit/HN external builder feedback (e.g., deeper multi-page crawl, custom OG image generator endpoint, framework-specific hints).
- **v0.4.0 (Day 5–7):** Live outside-user telemetry proof, comparison mode, and final 60s demo video + submission.
