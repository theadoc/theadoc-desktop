"""The vendored theadoc-core formats match their pin; refresh with scripts/vendor-gestalts.sh."""
import hashlib
import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1] / "vendor" / "thia-gestalts"
PIN = ROOT.parent / "thia-gestalts.pin.json"


def tree_digest():
    """sha256 over `sha256sum` lines in byte-wise path order, as the script records it."""
    paths = sorted(("./" + path.relative_to(ROOT).as_posix() for path in ROOT.rglob("*") if path.is_file()),
                   key=lambda path: path.encode())
    lines = "".join(f"{hashlib.sha256((ROOT / path).read_bytes()).hexdigest()}  {path}\n" for path in paths)
    return hashlib.sha256(lines.encode()).hexdigest()


class VendorTest(unittest.TestCase):
    def test_tree_matches_pin(self):
        self.assertEqual(tree_digest(), json.loads(PIN.read_text())["treeSha256"])

    def test_card_schema_is_vendored(self):
        self.assertTrue((ROOT / "gestalts" / "card" / "v1.json").is_file())


if __name__ == "__main__":
    unittest.main()
