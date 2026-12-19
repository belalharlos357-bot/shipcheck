# ShipCheck (SantaAudit)

**60-Second Pre-Launch Audit & Naughty-or-Nice Launch Card for Indie Builders.**

Built for **Merry Shipmas** (NERDCONF · Dec 12–19, 2026) targeting:
- **Main Challenge:** Fetch.ai — *Get your agent hired* (ASI:One Chat Protocol)
- **Power-Up:** Nebius — *Run it on open models* (Nebius Token Factory)

## Features
- **Zero-login Website & GitHub Repo Audit**: Paste any public `https://` URL or `owner/repo` to run real checks across Reachability & Speed, Social & Discoverability, Security & Hygiene (including same-origin frontend JS bundle secret scanning), and UX & Polish.
- **Live Social Share Simulator**: Preview exactly how your link renders on **X / Twitter**, **Reddit**, and **Discord** before launch.
- **Drop-In `<head>` Patch & GitHub Issue Checklist**: One-click replacement `<head>` SEO/OG tags and a ready-to-paste Markdown issue checklist.
- **Santa Launch Verdict**: Powered by Nebius open-source LLMs (with automatic deterministic fallback when no API key is configured).
- **Shareable Naughty-or-Nice Launch Card**: Server-rendered `1200x630` SVG card + one-click PNG export and launch post generator.
- **Multi-Turn ASI:One Agent**: Official Fetch.ai `uagents` mailbox agent in `agent/shipcheck_agent.py` supporting follow-up commands (`fix`, `issue`, `social`, `post`) inside ASI:One Chat.

## Quick Start (Local)

```bash
# Node.js >= 20 required (zero external npm dependencies)
npm start
# Open http://127.0.0.1:3000
```

Run automated tests:

```bash
npm test
```

## Deploy (Free, No Credit Card)

- **Netlify**: import this repo, publish directory `public`, functions `netlify/functions` (see `netlify.toml`); `/api/*` routes to the functions automatically. No environment variables required.
- **Vercel**: import this repo with Framework Preset `Other`; `vercel.json` + `api/*` work out of the box.

## Fetch.ai ASI:One Agent

See [agent/README.md](agent/README.md) for running and registering `agent/shipcheck_agent.py` on Agentverse.

## License

MIT
