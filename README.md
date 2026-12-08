# Ladle

A daily dollop of deduction. Read a mystery dish’s ingredient fingerprint, compare your guesses and discover the dish in six attempts.

## Play locally

Use Node.js 22 or newer and Python 3.12 or newer. From this directory, run:

```sh
python3 scripts/ingest.py
node scripts/export-game.mjs --report data/work/neighbours.json
npm run dev
```

Open [Ladle on localhost](http://localhost:4173/). The game has no server-side application or runtime dependencies. The dev command builds the static site and serves it over loopback.

The preview includes 371 approved daily puzzles, one for each guessable dish, and a separate practice puzzle. The preview calendar runs from 17 December 2026 through 22 December 2027 UTC. Outside that window, use the archive or practice link. See the [dish selection](docs/dish-selection.md) for the opening puzzles and holiday dates.

## Import and review recipes

Run `npm run edit:dishes` and open [the local dish editor](http://127.0.0.1:4174/). It uses the library in `recipes/` and runs separately from the game on loopback. Use `npm run edit:dishes -- --source /path/to/recipes` for a different library directory.

Search the roster to edit dish details, or search the library by recipe title or source ID to preview ingredients and add a dish. You can remove dishes, add or replace source recipes, and choose which recipe represents each dish. Dishes linked to puzzles keep their IDs. When you replace a recipe used by a puzzle, the old recipe stays attached as a variant.

**Save changes** validates and writes `data/editorial/dishes.json`. Rerun ingestion and export to refresh the game preview. The Pages build excludes the editor and the local library.

1. Put the supplied CSVs and optional recipe text in `recipes/`, or pass another directory with `python3 scripts/ingest.py --source /path/to/recipes`. The [dish roster](data/editorial/dishes.json) maps canonical dish IDs to source recipe IDs. Set a representative recipe and add additional source IDs for variants.
2. Inspect `data/work/quality.json` for ambiguous quantities, low-confidence measurements, unmapped ingredients, duplicates and missing metadata. The [ingestion reference](docs/recipe-ingestion.md) explains the working files and conversion policy.
3. Correct shared aliases, unit conversions and ingredient taxonomy in [the ontology](data/ontology.json). Put recipe-specific corrections in [ingredient overrides](data/overrides/ingredients.json). Enrich dish names, aliases, techniques, formats, flavours, associations and attribution in the dish roster. Re-run ingestion after an edit.
4. Maintain the [Ladle ingredient profiles](data/editorial/ingredient-profiles.json) for every playable representative and puzzle reference. Recalculate with `node scripts/export-game.mjs --report data/work/neighbours.json`, then review near misses and candidate metrics. [Recipe ingestion](docs/recipe-ingestion.md#author-ladle-ingredient-profiles) covers the profiles. [Similarity and calibration](docs/similarity.md) describes the comparison engine.

Raw recipe text and methods belong in the local working directory. The game exporter combines the analytical projection with Ladle’s own ingredient profiles, keeps the recipe links, and outputs the playable fields and editorial copy.

## Preview and schedule puzzles

Run `npm run edit:reveals` and open [the local reveal editor](http://127.0.0.1:4175/). Browse every daily and practice reveal by dish, puzzle number or date. Edit the copy, illustration path and alt text, or recipe attribution alongside a live preview. **Save changes** validates and writes your edits to [puzzles.json](data/editorial/puzzles.json). The editor runs on loopback outside the Pages build. Regenerate the game preview with `node scripts/export-game.mjs`, then run `npm run dev`.

Edit [puzzles](data/editorial/puzzles.json) to select a reference recipe, reveal order, free clue pools and final clue. Use the puzzle’s `treemap_configuration` to group small ingredients or document exclusions. Edit the [schedule](data/editorial/schedule.json) to assign dates and puzzle numbers. Keep dates and numbers consecutive and dates in UTC. The practice entry points to an independent puzzle.

Regenerate the preview and visit the puzzle’s scheduled date or its archive link. To preview a draft scheduled for the future without changing the live schedule, put its ID and version in the practice slot of a temporary schedule file, then export with `--schedule /path/to/temporary-schedule.json` and open `#practice`. The compiler validates hint availability, canonical IDs, normalized mass totals, and per-puzzle comparisons. The preview can also be exercised with the Playwright clock used in [the browser tests](tests/browser/smoke.mjs).

The `launch_date` field at the top of the [editorial schedule](data/editorial/schedule.json) sets the public UTC date for puzzle #1. To move launch, edit that field and deploy again. The release build shifts the full calendar from that one date and uses the existing approved puzzle files. The dated entries in the editorial schedule still drive the local preview. To keep holiday puzzles on their calendar dates when launch moves, start the dated entries on the new launch date, place the holiday puzzles in their date slots and regenerate the release snapshot. For corrections to a published recipe, clue order, accepted answer or score data, use a new puzzle version.

## Build and deploy

```sh
npm run build
```

The build writes `dist/`. Its relative asset paths and hash routes work under a GitHub Pages project subpath.

After recording clearance for the representative sources and puzzle references, regenerate the projection and export the approved schedule.

```sh
python3 scripts/ingest.py
npm run export:release
npm run build -- --release
```

Commit the approved files in `public/data/` and enable **Settings → Pages → Build and deployment → GitHub Actions** in the repository. The [Pages workflow](.github/workflows/deploy.yml) validates and deploys on `main` and is scheduled daily at 18:11 UTC. Before launch, players can already play puzzle #1. It stays on the home page throughout launch day, and puzzle #2 takes over at the following midnight UTC. The release build stages the following UTC date’s approved puzzle so it can appear on time. Approved future answers in a public repository remain inspectable in source. The workspace’s local draft export is excluded from version control.

## Verify

```sh
npm ci
npm test
npm run test:pipeline
node scripts/export-game.mjs --validate-editorial
npm run validate:data
npx playwright install chromium firefox webkit
npm run build
npm run test:browser
LADLE_BROWSER=firefox npm run test:browser
LADLE_BROWSER=webkit npm run test:browser
```

Pull requests run data and game tests and exercise all three browser engines against [a synthetic fixture](tests/fixtures/ci/), which needs no copy of the recipe library. The browser checks cover the Pages subpath, keyboard guessing, mobile layout, clues, refresh, sharing, midnight rollover for fresh visits and open tabs, delayed puzzle availability, unavailable browser storage and recovery from failed data requests.

## Interface

The signature treemap uses a consistent culinary palette and a fixed layout within each puzzle. Fraunces sets headlines, DM Sans sets gameplay text, and both are self-hosted under their included licenses. Theme tokens and responsive styles live in `src/styles.css`. Reusable templates live in `src/views.js`, and the ingredient palette and tile renderer live in `src/fingerprint.js`. The DOM-independent game, search, treemap and similarity functions live in `src/core/`.

Each dish has an [original cut-paper SVG reveal illustration](public/images/dishes/). The [Shakshuka SVG](public/images/dishes/shakshuka.svg) follows the composition and colours of the [original ImageGen artwork](public/images/shakshuka.webp). A puzzle’s `image` field supplies the asset path and descriptive alt text. Daily and practice Banana Bread share one illustration.
