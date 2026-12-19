# ShipCheck Agentverse Hosted Agent（单文件版，粘贴到 Agentverse Hosted Agent 编辑器运行）
# 部署后把 SHIPCHECK_PUBLIC_URL 改成真实 Live URL 再保存运行。
from collections import OrderedDict
from datetime import datetime, timezone
import os
import re
from urllib.parse import quote
from uuid import uuid4

import httpx
from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    TextContent,
    chat_protocol_spec,
)

SHIPCHECK_PUBLIC_URL = os.environ.get("SHIPCHECK_PUBLIC_URL", "https://REPLACE-WITH-LIVE-URL").rstrip("/")
SHIPCHECK_API_URL = os.environ.get("SHIPCHECK_API_URL", SHIPCHECK_PUBLIC_URL + "/api/audit").rstrip("/")

agent = Agent(name="shipcheck_santa_audit", mailbox=True)

URL_RE = re.compile(r"https?://[^\s<>()\"']+", re.IGNORECASE)
GITHUB_SHORTHAND_RE = re.compile(r"\b([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)\b")
DOMAIN_RE = re.compile(r"\b((?:[a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}(?:/[^\s<>()\"']*)?)\b")


def extract_target(text: str) -> str | None:
    """从自然语言消息中提取网站 URL 或 GitHub owner/repo。"""
    url_match = URL_RE.search(text)
    if url_match:
        return url_match.group(0).rstrip(".,;!?")

    for gh_match in GITHUB_SHORTHAND_RE.finditer(text):
        candidate = gh_match.group(1)
        left, _ = candidate.split("/", 1)
        if "." not in left and left.lower() not in {"http", "https"}:
            return candidate

    domain_match = DOMAIN_RE.search(text)
    if domain_match:
        return domain_match.group(1).rstrip(".,;!?")

    return None


def detect_followup_intent(text: str) -> str | None:
    """识别用户在完成首次审计后的多轮追问意图。"""
    lowered = text.lower()
    if any(k in lowered for k in ("head", "patch", "meta", "fix", "snippet", "html")):
        return "patch"
    if any(k in lowered for k in ("issue", "checklist", "todo", "github issue", "tasks")):
        return "issue"
    if any(k in lowered for k in ("social", "preview", "og", "twitter", "reddit", "discord", "card")):
        return "social"
    if any(k in lowered for k in ("post", "tweet", "launch", "share", "hook", "announce")):
        return "post"
    return None


def store_sender_audit(cache: OrderedDict, sender: str, audit_data: dict, max_entries: int = 100) -> None:
    """按 sender 缓存最近一次审计结果，并限制内存上限为 100 条。"""
    if sender in cache:
        cache.move_to_end(sender)
    cache[sender] = audit_data
    while len(cache) > max_entries:
        cache.popitem(last=False)


def format_audit_reply(data: dict, public_url: str) -> str:
    """将 ShipCheck API 返回结果整理为适合 ASI:One 展示的 Markdown 报告。"""
    target = data.get("displayTarget", "target")
    score = data.get("score", 0)
    tier = data.get("tier", {}).get("badge", "Audited")
    verdict = data.get("review", {}).get("verdict", "")
    fixes = data.get("review", {}).get("topFixes") or data.get("topIssues") or []
    card_url = f"{public_url.rstrip('/')}/api/card?target={quote(target)}"

    lines = [
        f"### ShipCheck SantaAudit: `{target}`",
        f"**Score:** `{score}/100` · **Status:** {tier}",
        "",
        f"**Santa Verdict:** {verdict}",
        "",
    ]

    if fixes:
        lines.append("**Top Priority Fixes:**")
        for idx, item in enumerate(fixes[:3], start=1):
            lines.append(f"{idx}. {item}")
        lines.append("")

    lines.append(f"**Shareable Launch Card:** {card_url}")
    lines.append(f"**Full Interactive Checklist:** {public_url.rstrip('/')}")
    lines.append("")
    lines.append("Reply with `fix`, `issue`, `social`, or `post` to get ready-to-paste patches for this audit.")
    return "\n".join(lines)


def format_followup_reply(intent: str, audit_data: dict, public_url: str) -> str:
    """基于同一会话的最近一次审计报告回答多轮追问。"""
    target = audit_data.get("displayTarget", "your target")
    artifacts = audit_data.get("artifacts", {})

    if intent == "patch":
        head_patch = artifacts.get("headPatch", "")
        if not head_patch:
            return f"No `<head>` patch available for `{target}`."
        return f"Here is the drop-in `<head>` patch for `{target}`:\n\n```html\n{head_patch}\n```"

    if intent == "issue":
        issue_md = artifacts.get("githubIssueChecklist", "")
        if not issue_md:
            return f"No checklist generated for `{target}`."
        return f"Copy this into a new GitHub Issue for `{target}`:\n\n```markdown\n{issue_md}\n```"

    if intent == "social":
        preview = audit_data.get("socialPreview")
        if not preview:
            return (
                f"`{target}` has no live website preview metadata available (for GitHub repos, set a live Homepage URL in repo settings)."
            )
        warnings = preview.get("warnings") or []
        status_line = "No OG/Twitter warnings detected." if not warnings else "Warnings: " + "; ".join(warnings)
        return "\n".join([
            f"### Social Preview Diagnosis for `{target}`",
            f"- **Title:** {preview.get('title') or '(missing)'}",
            f"- **Description:** {preview.get('description') or '(missing)'}",
            f"- **Image Reachable:** {'Yes' if preview.get('imageReachable') else 'No'} (`{preview.get('image') or 'missing'}`)",
            f"- **Notes:** {status_line}",
        ])

    if intent == "post":
        hook = audit_data.get("review", {}).get("launchHook") or f"Just audited {target} with ShipCheck!"
        return f"Suggested launch post for `{target}`:\n\n> {hook}\n> \n> Audit yours free: {public_url.rstrip('/')}"

    return "Ask me for `fix`, `issue`, `social`, or `post`, or send a new URL / `owner/repo` to audit."

chat_proto = Protocol(spec=chat_protocol_spec)
LAST_AUDIT_BY_SENDER: OrderedDict[str, dict] = OrderedDict()


def create_text_chat(text: str, dialogue_id: str | None = None) -> ChatMessage:
    return ChatMessage(
        timestamp=datetime.now(timezone.utc),
        msg_id=str(uuid4()),
        dialogue_id=dialogue_id or str(uuid4()),
        content=[TextContent(type="text", text=text)],
    )


@chat_proto.on_message(ChatMessage)
async def handle_chat_message(ctx: Context, sender: str, msg: ChatMessage):
    # 按 ASI:One Chat Protocol 规范立即回复确认包
    await ctx.send(
        sender,
        ChatAcknowledgement(
            timestamp=datetime.now(timezone.utc),
            acknowledged_msg_id=msg.msg_id,
        ),
    )

    incoming_text = " ".join(
        item.text for item in msg.content if isinstance(item, TextContent)
    ).strip()

    target = extract_target(incoming_text)
    if not target:
        # 若消息未含新目标且该用户已有最近审计记录，则按多轮追问意图作答
        followup = detect_followup_intent(incoming_text)
        if followup and sender in LAST_AUDIT_BY_SENDER:
            reply_text = format_followup_reply(followup, LAST_AUDIT_BY_SENDER[sender], SHIPCHECK_PUBLIC_URL)
            await ctx.send(sender, create_text_chat(reply_text, dialogue_id=msg.dialogue_id))
            return

        help_text = (
            "Hi! I am **ShipCheck (SantaAudit)** — your 60-second pre-launch QA agent.\n\n"
            "Send me any public website URL or GitHub `owner/repo`, for example:\n"
            "- `Audit https://example.com before I launch`\n"
            "- `Check fetchai/uAgents`\n\n"
            "After an audit, reply with `fix`, `issue`, `social`, or `post` for ready-to-paste patches."
        )
        await ctx.send(sender, create_text_chat(help_text, dialogue_id=msg.dialogue_id))
        return

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(SHIPCHECK_API_URL, json={"target": target})
            payload = resp.json()
            if resp.status_code != 200:
                reply_text = f"Could not audit `{target}`: {payload.get('error', 'unknown error')}"
            else:
                store_sender_audit(LAST_AUDIT_BY_SENDER, sender, payload, max_entries=100)
                reply_text = format_audit_reply(payload, SHIPCHECK_PUBLIC_URL)
    except Exception as exc:
        ctx.logger.error(f"ShipCheck API request failed: {exc}")
        reply_text = (
            f"ShipCheck backend is temporarily unreachable while auditing `{target}`. "
            f"Try again in a moment or run it directly at {SHIPCHECK_PUBLIC_URL}."
        )

    await ctx.send(sender, create_text_chat(reply_text, dialogue_id=msg.dialogue_id))


@chat_proto.on_message(ChatAcknowledgement)
async def handle_acknowledgement(ctx: Context, sender: str, msg: ChatAcknowledgement):
    ctx.logger.info(f"Message {msg.acknowledged_msg_id} acknowledged by {sender}")


agent.include(chat_proto, publish_manifest=True)

if __name__ == "__main__":
    agent.run()
