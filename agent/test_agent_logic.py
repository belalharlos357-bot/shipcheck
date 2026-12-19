from collections import OrderedDict
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from formatter import (  # noqa: E402
    detect_followup_intent,
    extract_target,
    format_audit_reply,
    format_followup_reply,
    store_sender_audit,
)


class AgentLogicTests(unittest.TestCase):
    def test_extract_target(self):
        self.assertEqual(
            extract_target("Please audit https://shipcheck.app/demo before Show HN!"),
            "https://shipcheck.app/demo",
        )
        self.assertEqual(extract_target("Can you check fetchai/uAgents?"), "fetchai/uAgents")
        self.assertEqual(extract_target("Audit example.com please."), "example.com")
        self.assertIsNone(extract_target("Hello Santa, give me the head patch"))

    def test_detect_followup_intent(self):
        self.assertEqual(detect_followup_intent("give me the head patch"), "patch")
        self.assertEqual(detect_followup_intent("generate a GitHub issue checklist"), "issue")
        self.assertEqual(detect_followup_intent("how does the Discord social preview look?"), "social")
        self.assertEqual(detect_followup_intent("write a launch tweet"), "post")
        self.assertIsNone(detect_followup_intent("thanks!"))

    def test_bounded_sender_cache(self):
        cache = OrderedDict()
        for i in range(105):
            store_sender_audit(cache, f"user_{i}", {"displayTarget": f"site{i}.com"}, max_entries=100)
        self.assertEqual(len(cache), 100)
        self.assertNotIn("user_0", cache)
        self.assertIn("user_104", cache)

    def test_format_audit_and_followups(self):
        sample = {
            "displayTarget": "demo.app",
            "score": 82,
            "tier": {"badge": "Almost Wrapped 🎁"},
            "review": {
                "verdict": "Solid foundation, add an OG cover image.",
                "topFixes": ["Add og:image"],
                "launchHook": "Scored 82/100 on ShipCheck!",
            },
            "socialPreview": {
                "title": "Demo App",
                "description": "Fast builder tool",
                "image": "",
                "imageReachable": False,
                "warnings": ["No og:image — X & Discord render text-only cards"],
            },
            "artifacts": {
                "headPatch": "<title>Demo App</title>",
                "githubIssueChecklist": "- [ ] Add og:image",
            },
        }
        reply = format_audit_reply(sample, "https://shipcheck.example")
        self.assertIn("demo.app", reply)
        self.assertIn("82/100", reply)
        self.assertIn("https://shipcheck.example/api/card?target=demo.app", reply)

        patch_reply = format_followup_reply("patch", sample, "https://shipcheck.example")
        self.assertIn("<title>Demo App</title>", patch_reply)

        issue_reply = format_followup_reply("issue", sample, "https://shipcheck.example")
        self.assertIn("- [ ] Add og:image", issue_reply)

        social_reply = format_followup_reply("social", sample, "https://shipcheck.example")
        self.assertIn("Image Reachable:** No", social_reply)

        post_reply = format_followup_reply("post", sample, "https://shipcheck.example")
        self.assertIn("Scored 82/100 on ShipCheck!", post_reply)


if __name__ == "__main__":
    unittest.main()
