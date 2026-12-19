# ShipCheck Fetch.ai ASI:One Agent

This directory contains the Fetch.ai `uagents` Chat Protocol agent for **ShipCheck (SantaAudit)**, targeting the **Fetch.ai · Get your agent hired** main challenge in Merry Shipmas.

## Setup (Free, Zero Credit Card, Zero Personal Wallet Keys)

```bash
cd agent
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Set environment variables (or place them in `.env`):

```bash
export AGENT_SEED="any-random-non-wallet-passphrase-for-your-agent"
export SHIPCHECK_API_URL="https://your-shipcheck-app.vercel.app/api/audit"
export SHIPCHECK_PUBLIC_URL="https://your-shipcheck-app.vercel.app"
```

Run the agent:

```bash
python shipcheck_agent.py
```

## Connecting to Agentverse & ASI:One
1. Copy the printed `agent1q...` address and mailbox inspector link from stdout.
2. Open [Agentverse](https://agentverse.ai/), sign in, and link the mailbox for your agent.
3. Add profile metadata, tags (`launch-audit`, `developer-tools`, `seo`, `security`), and sample prompt (`Audit https://example.com before I launch on Show HN`).
4. Verify discoverability and chat response inside **ASI:One**.
