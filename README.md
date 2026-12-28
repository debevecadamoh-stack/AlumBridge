# Alumbridge

Helps a high school find past donors to contact and non-donors who resemble its top donors.

- `index.html`: homepage walkthrough and the "Your school" page
- `model.js`: file reading, name matching, Donor Match, % similar, donation estimates
- `zip-home-values.csv`: median home value by ZIP (about 2010, from the open-source uszipcode dataset)
- `sample-*.csv`: a made-up school; every person and donation is invented

## Run it locally

    python3 -m http.server 8000

Then open http://localhost:8000. The page loads CSV files, so opening `index.html` directly won't work.

## Works only as a Claude artifact for now

Yearbook photo reading, Claude's name matching and column mapping, and the download buttons use
`window.claude`. Elsewhere they are hidden or skipped, and the calculations still run. Hosting this
on its own needs a server that calls the Claude API and keeps the API key off the page.

## Not built yet

School logins, secure storage, billing, outcome tracking.
