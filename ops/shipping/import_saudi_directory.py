"""Build the store directory from SPL's published open-data workbooks.

Read-only workbook extraction; no spreadsheet is modified. Run with a Python
runtime containing openpyxl. Existing region/city IDs and labels are preserved.
"""
from pathlib import Path
import argparse
import hashlib
import json
import re
import unicodedata
import openpyxl


def normalize(value):
    value = unicodedata.normalize("NFKC", str(value or ""))
    value = re.sub(r"[\u064b-\u065f\u0670\u0640]", "", value)
    value = re.sub("[أإآٱ]", "ا", value)
    return " ".join(value.strip().lower().split())


def build(regions_file: Path, cities_file: Path, output: Path, as_of: str):
    regions = json.loads(output.read_text(encoding="utf-8"))
    by_name = {normalize(r["name"]): r for r in regions}
    region_rows = list(openpyxl.load_workbook(regions_file, read_only=True, data_only=True).active.values)
    city_rows = list(openpyxl.load_workbook(cities_file, read_only=True, data_only=True).active.values)
    assert len(region_rows) == 14 and city_rows[0] == ("City_Id", "City_Name", "City_Name_En", "AdminArea_Id")
    region_map = {}
    for region_id, name, _ in region_rows[1:]:
        region = by_name[normalize(name)]
        region["sourceRegionId"] = region_id
        region_map[region_id] = region
    assert len(region_map) == 13
    by_city = {r["id"]: {normalize(c["name"]): c for c in r["cities"]} for r in regions}
    source_ids = set()
    for city_id, name, name_en, region_id in city_rows[1:]:
        assert isinstance(city_id, int) and city_id not in source_ids and name and region_id in region_map
        source_ids.add(city_id)
        region = region_map[region_id]
        key = normalize(name)
        city = by_city[region["id"]].get(key)
        if not city:
            city = {"id": f"SA-SPL-{city_id}", "name": name.strip()}
            region["cities"].append(city)
            by_city[region["id"]][key] = city
        city["nameEn"] = str(name_en or "").strip()
        city["sourceCityIds"] = sorted(set(city.get("sourceCityIds", [])) | {city_id})
    assert len(source_ids) > 3000
    actual_ids = [i for r in regions for c in r["cities"] for i in c.get("sourceCityIds", [])]
    assert len(actual_ids) == len(set(actual_ids)) == len(source_ids)
    output.write_text(json.dumps(regions, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    metadata = {
        "publisher": "Saudi Post | SPL", "source": "https://splonline.com.sa/ar/open-data/", "retrievedAt": as_of,
        "regionsUrl": "https://splonline.com.sa/media/1875/area.xlsx", "citiesUrl": "https://splonline.com.sa/media/1876/cities.xlsx",
        "regionsSha256": hashlib.sha256(regions_file.read_bytes()).hexdigest(), "citiesSha256": hashlib.sha256(cities_file.read_bytes()).hexdigest(),
        "sourceCityRecords": len(source_ids), "regions": len(regions), "displayCityNames": sum(len(r["cities"]) for r in regions),
        "remoteAreaClassification": "Not supplied by SPL city data. Carrier confirmation is required.",
        "coverageMeaning": "Geographic directory only; carrier serviceability is independent.",
    }
    output.with_name("saudi-directory-source.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return metadata


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--regions", type=Path, required=True)
    parser.add_argument("--cities", type=Path, required=True)
    parser.add_argument("--as-of", required=True)
    args = parser.parse_args()
    target = Path(__file__).resolve().parents[2] / "merchant-os/src/lib/geography/saudi-regions.json"
    print(json.dumps(build(args.regions, args.cities, target, args.as_of), ensure_ascii=False))
