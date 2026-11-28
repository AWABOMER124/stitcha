# Saudi directory source

The Saudi city directory includes all 3,077 city records in Saudi Post | SPL's
published open-data workbook, retrieved on 2026-11-29. Matching region workbooks
are used; their administrative-area IDs are not interchangeable with IDs from
other SPL APIs. Source URLs and SHA-256 checksums are recorded in
`saudi-directory-source.json`.

- Publisher and attribution: Saudi Post | SPL, https://splonline.com.sa/ar/open-data/
- Cities: https://splonline.com.sa/media/1876/cities.xlsx
- Regions: https://splonline.com.sa/media/1875/area.xlsx

Existing Wasla region/city IDs and labels are preserved. Equal normalized city
labels in the same region are displayed once and retain every source city ID.
Repeated labels across different regions remain separate. The customer's region,
district, written address, short address and optional map pin disambiguate delivery.
Regenerate with `ops/shipping/import_saudi_directory.py` and the two source files.

This is a geographic directory, not a claim about any carrier's serviceability.
The source does not define carrier remote areas, remote-area surcharges, or a
guarantee that the workbook lists every newly created locality. Carrier coverage
must be checked independently. City names outside the published list can still
be entered manually within the chosen region.
