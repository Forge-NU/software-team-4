# Public data scripts

Two scripts that fill the database with real buildings and dining locations, so we don't type
them in by hand. Run them manually from `backend/` with the virtual environment active.

```bash
python -m scripts.pull_public_data   # writes data/scraped/buildings.csv and dining_locations.csv
# review and fix the CSVs (see below)
python -m scripts.load_public_data   # loads the reviewed CSVs into the database
```

## Reviewing the output

Nothing goes into the database until someone has read the CSVs. Every row has the URL it came
from and the date it was pulled. Things to check:

- **Buildings:** OpenStreetMap includes everything inside its outline of campus, so delete rows
  that aren't Northeastern buildings (like the YMCA or Ruggles station) and fix typos (like
  "West Villlage G").
- **Dining locations:** any row with something in the `notes` column needs attention.
  - No coordinates: the building wasn't found in OpenStreetMap. Fill in `latitude` and
    `longitude` by hand, or the loader skips the row.
  - No hours: OpenStreetMap doesn't have them. Fill in `opening_hours` from nudining.com, in
    OpenStreetMap's format, like `Mo-Fr 07:00-22:00; Sa,Su 10:00-18:00; Su closed`.
  - Hours from OpenStreetMap can be old, so check them against nudining.com too.
- Commit the reviewed CSVs, so the review shows up in the pull request.

Running the pull again overwrites both CSVs, so use `git diff` to redo your fixes.

## Loading

The loader is safe to run again. Buildings are matched by name and dining locations by name and
building, so it updates rows instead of adding copies. It only overwrites a row that is a
placeholder or came from the same source, so anything entered by hand or imported from Airtable
is kept. Blank or unreadable hours leave the saved hours alone.

`python -m app.initial_data` resets these tables to the seed CSVs, so run the loader again after
it.

## Sources

Checked on 2026-11-26.

| Source | What we take | robots.txt | Terms | Used? |
| --- | --- | --- | --- | --- |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) through the [Overpass API](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) (`overpass-api.de`, with `overpass.kumi.systems` as a backup) | Building names and coordinates. Locations and `opening_hours` of cafes and restaurants. | openstreetmap.org asks people not to scrape its web pages and to use the API or bulk downloads instead. overpass-api.de disallows `/api/` for crawlers like search engines; the API itself is meant for scripts. | Open Database License (ODbL). Free to reuse if we credit "© OpenStreetMap contributors" and say the data is under the ODbL. The Overpass policy allows about 10,000 requests and 1 GB a day. We send one request per run. | Yes. The app needs to show OpenStreetMap credit wherever it shows this data. |
| [Husky Card Services dining page](https://huskycard.northeastern.edu/dining-halls) | Boston dining locations, their building, and whether they take Dining Dollars and Husky Dollars. | Allows all crawlers, with `Crawl-delay: 30`. We make one request per run. | No website terms of use found for northeastern.edu, only a [privacy policy](https://www.northeastern.edu/privacy-information/). We only take facts. | Yes. |
| [nudining.com](https://nudining.com) (Northeastern Dining) | Would have had hours and menus. | `User-agent: *` / `Disallow: /`: every crawler except Google and Facebook is blocked. | Couldn't load them. | No. |
| Dine On Campus (`dineoncampus.com`, the platform behind nudining.com) | Would have had hours. | Allows crawlers, but says `ai-train=no`. | The site refuses automated requests (HTTP 403), so the terms couldn't be read. | No. |

Since the official hours can't be scraped, most dining hours have to be entered by hand. Asking
Northeastern Dining for permission or a data export would fix that.
