from collections import OrderedDict
from datetime import datetime, timezone
import os
import sys
from uuid import uuid4

import httpx
from dotenv import load_dotenv
from uagents import Agent, Context, Protocol
from uagents_core.contrib.protocols.chat import (
    ChatAcknowledgement,
    ChatMessage,
    TextContent,
    chat_protocol_spec,
)

# 兼容从项目根目录或 agent/ 目录直接运行
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from formatter import (  # noqa: E402
    detect_followup_intent,
    extract_target,
    format_audit_reply,
    format_followup_reply,
    store_sender_audit,
)

load_dotenv()

# 仅使用随机字符串作为 Agentverse 邮箱身份种子，严禁填入个人加密钱包私钥
AGENT_SEED = os.environ.get("AGENT_SEED", "shipcheck-santa-audit-demo-seed-phrase")
SHIPCHECK_API_URL = os.environ.get("SHIPCHECK_API_URL", "http://127.0.0.1:3000/api/audit").rstrip("/")
SHIPCHECK_PUBLIC_URL = os.environ.get("SHIPCHECK_PUBLIC_URL", "http://127.0.0.1:3000").rstrip("/")

agent = Agent(
    name="shipcheck_santa_audit",
    seed=AGENT_SEED,
    mailbox=True,
)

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
