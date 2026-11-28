"""Import names under existing Saudi regions, without changing carrier policy.

Run inside the Qiad connector. Default mode validates inserts then rolls them
back. --apply commits only new Geography Area rows. Existing city IDs, aliases,
inactive flags, routing codes, service zones, coverage links and tariffs remain.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path


def import_directory(frappe, directory, *, apply=False):
    from qiad_logistics.geography_contracts import normalize_geography_label
    if len(directory) != 13 or len({r["id"] for r in directory}) != 13:
        raise ValueError("Expected the thirteen existing Saudi regions")
    fields = ["name", "area_code", "area_type", "name_ar", "name_en", "parent_area", "active", "waybill_code", "normalized_name_ar", "normalized_name_en"]
    before = frappe.get_all("Geography Area", filters={"country_code": "SA"}, fields=fields, order_by="name asc", limit_page_length=30000)
    protected = {r.name: dict(r) for r in before}
    def policy():
        return {doctype: frappe.get_all(doctype, fields=["*"], order_by="name asc", limit_page_length=30000) for doctype in ["Service Zone", "Service Zone Area"]}
    before_policy = policy()
    cities = {(r.parent_area, normalize_geography_label(r.name_ar)): r for r in before if r.area_type == "City"}
    created, retained, inactive = [], 0, 0
    try:
        for region in directory:
            current_region = protected.get(region["id"])
            if not current_region or current_region["area_type"] != "Region" or not current_region["active"] or normalize_geography_label(current_region["name_ar"]) != normalize_geography_label(region["name"]):
                raise ValueError("Saudi region mismatch: " + region["id"])
            for city in region["cities"]:
                key = (region["id"], normalize_geography_label(city["name"]))
                if key in cities:
                    retained += 1
                    inactive += not bool(cities[key].active)
                    continue
                if not city.get("sourceCityIds"):
                    raise ValueError("A new city must have an official source ID")
                code = "SA-WASLA-SPL-" + str(min(city["sourceCityIds"]))
                if frappe.db.exists("Geography Area", code):
                    raise ValueError("Source ID already belongs to another city: " + code)
                row = frappe.get_doc({"doctype": "Geography Area", "area_code": code, "country_code": "SA", "area_type": "City", "name_ar": city["name"], "name_en": city.get("nameEn", ""), "parent_area": region["id"], "active": 1})
                row.insert(ignore_permissions=True)
                cities[key] = row
                created.append(code)
        # Validate preservation before allowing a commit. This importer never
        # calls the seed routine that creates aliases or activates service zones.
        after = frappe.get_all("Geography Area", filters={"country_code": "SA"}, fields=fields, order_by="name asc", limit_page_length=30000)
        by_name = {r.name: dict(r) for r in after}
        if any(by_name.get(name) != value for name, value in protected.items()) or policy() != before_policy:
            raise RuntimeError("Existing geography or carrier coverage changed")
        result = {"applied": apply, "createdCities": len(created), "retainedCities": retained, "inactivePreserved": inactive, "existingRowsUnchanged": True, "coverageAndTariffsChanged": False, "createdCodes": created}
        if apply:
            frappe.db.commit()
        else:
            frappe.db.rollback()
        return result
    except Exception:
        frappe.db.rollback()
        raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", required=True)
    parser.add_argument("--directory", required=True, type=Path)
    parser.add_argument("--sha256", required=True)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    raw = args.directory.read_bytes()
    if hashlib.sha256(raw).hexdigest() != args.sha256:
        raise ValueError("Directory checksum mismatch")
    os.chdir("/home/frappe/frappe-bench/sites")
    import frappe
    frappe.init(site=args.site, sites_path=".")
    frappe.connect()
    try:
        with frappe.cache.lock("wasla-saudi-directory-import", timeout=900, blocking_timeout=5):
            result = import_directory(frappe, json.loads(raw), apply=args.apply)
        print(json.dumps({k: v for k, v in result.items() if k != "createdCodes"}))
        # Return the exact created IDs for an operator-controlled rollback.
        Path("/tmp/wasla-saudi-directory-import-result.json").write_text(json.dumps(result))
    finally:
        frappe.destroy()
