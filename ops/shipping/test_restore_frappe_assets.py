from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest
from restore_frappe_assets import restore_assets


class AssetRestorationTests(unittest.TestCase):
    def fixture(self, root):
        bench = Path(root)
        (bench / "sites").mkdir()
        css = bench / "apps/frappe/frappe/public/dist/css"
        css.mkdir(parents=True)
        (css / "print.bundle.EXACTHASH.css").write_text("body { color: black; }")
        return bench

    def test_matching_manifest_and_repeat_run(self):
        with TemporaryDirectory() as root:
            bench = self.fixture(root)
            result = restore_assets(bench)
            self.assertTrue(result["printStylesheetReadable"])
            target = bench / "sites/assets/assets.json"
            self.assertEqual(json.loads(target.read_text())["print.bundle.css"], "/assets/frappe/dist/css/print.bundle.EXACTHASH.css")
            before = target.stat().st_mtime_ns
            self.assertEqual(restore_assets(bench), result)
            self.assertEqual(before, target.stat().st_mtime_ns)

    def test_missing_css_refuses_to_create_empty_manifest(self):
        with TemporaryDirectory() as root:
            bench = self.fixture(root)
            (bench / "apps/frappe/frappe/public/dist/css/print.bundle.EXACTHASH.css").unlink()
            with self.assertRaises(RuntimeError):
                restore_assets(bench)
            self.assertFalse((bench / "sites/assets").exists())


if __name__ == "__main__":
    unittest.main()
