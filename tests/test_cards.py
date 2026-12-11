"""Cards and card reviews, checked against the vendored theadoc-core schemas."""
import json
from pathlib import Path
import sys
import tempfile
import unittest

from jsonschema import Draft202012Validator
from referencing import Registry, Resource

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from replica import AccountStore
from store import CARD_KEYS, Store

CORE = Path(__file__).resolve().parents[1] / "vendor" / "thia-gestalts"
SCHEMAS = [json.loads(path.read_text()) for folder in ("common", "gestalts") for path in (CORE / folder).rglob("v*.json")]
REGISTRY = Registry().with_resources((schema["$id"], Resource.from_contents(schema)) for schema in SCHEMAS)


def validator(kind, version):
    return Draft202012Validator(json.loads((CORE / "gestalts" / kind / f"{version}.json").read_text()), registry=REGISTRY)


CARD = validator("card", "v2")
EVENT = validator("learningEvent", "v1")
EXAMPLES = [record for path in sorted((CORE / "examples").glob("v*/records.json")) for record in json.loads(path.read_text())]
AT = 1765440000000


def errors(validator, record):
    return [error.message for error in validator.iter_errors(record)]


class CardsTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.store = Store(Path(directory.name))
        self.addCleanup(self.store.close)

    def test_card_keys_are_the_schema_fields(self):
        schema = json.loads((CORE / "gestalts" / "card" / "v2.json").read_text())
        self.assertEqual(CARD_KEYS, {"kind", "id", *schema["properties"]})

    def test_saved_cards_conform_and_edits_keep_what_the_editor_does_not_show(self):
        card = self.store.save_card({"front": "xin chào", "back": "hello", "tags": [" Vietnamese ", "", "Vietnamese"]})
        self.assertEqual(errors(CARD, card), [])
        self.assertEqual(card["tags"], ["Vietnamese"])
        for example in (record for record in EXAMPLES if record["kind"] == "card"):
            with self.store.transaction():
                self.store.put(example)
            edited = self.store.save_card({"front": example.get("front", "") + " (edited)", "back": example.get("back")}, example["id"])
            self.assertEqual(errors(CARD, edited), [])
            self.assertEqual([edited.get(key) for key in ("id", "about", "related", "frontImage", "backImage")],
                             [example.get(key) for key in ("id", "about", "related", "frontImage", "backImage")])
            self.assertNotIn("suspended", edited)
        with self.assertRaises(ValueError):
            self.store.save_card({"front": " ", "back": "x"})

    def test_a_side_without_text_needs_an_image(self):
        image_only = next(record for record in EXAMPLES if record["kind"] == "card" and "front" not in record)
        with self.store.transaction():
            self.store.put(image_only)
        kept = self.store.save_card({"front": "", "back": "il piatto"}, image_only["id"])
        self.assertNotIn("front", kept)
        self.assertEqual(kept["frontImage"], image_only["frontImage"])
        self.assertEqual(errors(CARD, kept), [])
        with self.assertRaises(ValueError):
            self.store.save_card({"front": "x", "back": ""}, image_only["id"])
        with self.assertRaises(ValueError):
            self.store.save_card({"front": "x"})

    def test_reviews_are_conforming_learning_events_about_the_card(self):
        card = self.store.save_card({"front": "a", "back": "b"})
        for score in (-2, -1, 1, 2):
            event = self.store.review_card(card["id"], score, AT)
            self.assertEqual(errors(EVENT, event), [])
            self.assertEqual(event["about"], [{"ref": "card:" + card["id"]}])
        for score, at in ((0, AT), (True, AT), (3, AT), (1, 1), ("good", AT)):
            with self.assertRaises(ValueError):
                self.store.review_card(card["id"], score, at)

    def test_listing_returns_cards_and_only_events_about_cards(self):
        card = self.store.save_card({"front": "a", "back": "b"})
        self.store.review_card(card["id"], 1, AT)
        with self.store.transaction():
            for event in (record for record in EXAMPLES if record["kind"] == "learningEvent"):
                self.store.put(event)
        listed = self.store.cards()
        self.assertEqual([c["id"] for c in listed["cards"]], [card["id"]])
        self.assertEqual(sorted(e["about"][0]["ref"] for e in listed["events"]),
                         sorted(["card:" + card["id"], *(ref["ref"] for record in EXAMPLES if record["kind"] == "learningEvent"
                                                         for ref in record["about"] if ref["ref"].startswith("card:"))]))

    def test_deleting_a_card_keeps_its_events(self):
        card = self.store.save_card({"front": "a", "back": "b"})
        self.store.review_card(card["id"], -2, AT)
        self.store.delete_card(card["id"])
        self.assertEqual(self.store.cards()["cards"], [])
        self.assertEqual(len(self.store.cards()["events"]), 1)
        with self.assertRaises(ValueError):
            self.store.review_card(card["id"], 1, AT)


class AccountCardsTest(unittest.TestCase):
    """In an account, a review proposes exactly one new learningEvent record for Olymp."""

    def test_review_is_one_record_change(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        store = AccountStore(Path(directory.name))
        self.addCleanup(store.close)
        card = store.save_card({"front": "a", "back": "b"})
        plan = store.prepare("reviewCard", [card["id"], 1, AT])
        self.assertEqual([(change["kind"], change["value"]["score"]) for change in plan["changes"]], [("learningEvent", 1)])
        self.assertEqual(store.cards()["events"], [], "prepare rolls back until Olymp saves")


if __name__ == "__main__":
    unittest.main()
