"""Restore Frappe asset links/manifests from this running image's compiled assets.

Run as frappe inside the connector, before accepting label traffic. No database,
credentials, customer data, external download, or framework source change is used.
The sites bind mount otherwise hides assets when a minimal connector is deployed.
"""
from pathlib import Path
import json
import os
import re
import tempfile


def restore_assets(bench: Path) -> dict:
    apps = bench / "apps"
    assets = bench / "sites/assets"
    public_apps = {p.name: p / p.name / "public" for p in apps.iterdir() if (p / p.name / "public").is_dir()}
    manifest = {}
    for name, public in public_apps.items():
        for kind in ("css", "css-rtl", "js"):
            folder = public / "dist" / kind
            if not folder.is_dir():
                continue
            for path in folder.iterdir():
                match = re.fullmatch(r"(.+\.bundle)\.[A-Za-z0-9_-]+\.(css|js)", path.name)
                if match:
                    key = ("rtl_" if kind == "css-rtl" else "") + match[1] + "." + match[2]
                    if key in manifest:
                        raise RuntimeError("Ambiguous compiled asset: " + key)
                    manifest[key] = f"/assets/{name}/dist/{kind}/{path.name}"
    if not manifest.get("print.bundle.css"):
        raise RuntimeError("The running image does not contain compiled print CSS")
    # Validate every existing destination before changing the bind mount.
    for name, public in public_apps.items():
        link = assets / name
        if (link.exists() or link.is_symlink()) and link.resolve() != public.resolve():
            raise RuntimeError("Unexpected existing asset directory: " + name)
    assets.mkdir(exist_ok=True)
    for name in public_apps:
        link = assets / name
        if not link.is_symlink() and not link.exists():
            link.symlink_to(f"../../apps/{name}/{name}/public", target_is_directory=True)
    for rtl, filename in ((False, "assets.json"), (True, "assets-rtl.json")):
        target = assets / filename
        data = json.dumps({k: v for k, v in sorted(manifest.items()) if k.startswith("rtl_") == rtl}, indent=2) + "\n"
        if target.exists() and target.read_text() == data:
            continue
        with tempfile.NamedTemporaryFile(mode="w", dir=assets, prefix=".manifest-", delete=False) as tmp:
            tmp.write(data)
        os.chmod(tmp.name, 0o644)
        os.replace(tmp.name, target)
    return {"manifestEntries": len(manifest), "printStylesheetReadable": (assets / manifest["print.bundle.css"].removeprefix("/assets/")).is_file()}


if __name__ == "__main__":
    print(json.dumps(restore_assets(Path("/home/frappe/frappe-bench"))))
