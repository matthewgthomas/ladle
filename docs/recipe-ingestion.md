# Recipe ingestion

The imported library contains 11,569 recipes, 109,302 ingredient lines and 37,548 method steps. Each imported recipe has ingredient rows, method rows and a companion text file. The source titles contain 64 groups that coincide after name normalisation. Matching titles help an editor find variants. An editor assigns sources to dishes in the selection file.

The selection contains 371 dishes and 399 source recipes. The working report tracks ingredient mappings, weight estimates and unquantified ingredients across the full selection.

## Import and review

Place the source CSVs and companion `recipes-txt/` files in `recipes/`. The importer joins the CSVs on their recipe IDs. The text files supply attribution URLs when present. To use another source directory with the same layout, pass `--source /path/to/recipes`.

```sh
python3 scripts/ingest.py
python3 -m unittest discover -s tests -p 'test_*.py'
```

Add a dish to `data/editorial/dishes.json` with a stable ID, canonical display name, optional search aliases and one or more `source_ids`. Set `representative_source_id` to the source used for guesses. Keep alternate recipe IDs in the same dish record unless they describe distinct playable dishes. Separate dish IDs must have distinct names and aliases after normalisation.

The importer and dish editor also load [Ladle’s original recipe records](../data/editorial/original-recipes.json). Their numeric IDs share the dish roster’s source ID namespace. Original records supply an ingredient list, and the dish roster supplies techniques, formats and release status.

Add curated `techniques`, `formats`, `flavours`, `culinary_associations` and `serving_temperature` as available. The importer can infer technique and format from literal cues in the method and title. Review these tags before using them in clues. `review_status` records the current editorial workflow. Setting `puzzle_eligible` requests a mass-quality check for the representative recipe. The approved puzzle and schedule are maintained in the editorial puzzle files.

Read `data/work/quality.json` after an import. The report shows unmapped ingredient names, their source recipe IDs, ambiguous quantities, missing tags, title duplicates, variants, unused corrections and the mass completeness of each representative. Use `data/work/recipes.json` to find the original lines and their ingredient IDs. Both outputs are private.

## Correct mappings and weights

| Change | Where to edit |
| --- | --- |
| Define a canonical ingredient, display family or parent | `data/ontology.json` |
| Add routine spelling, plural or synonym mappings | The canonical ingredient’s `aliases` in `data/ontology.json` |
| Correct a recurring ambiguous term | `aliases` in `data/overrides/ingredients.json` |
| Correct a particular source row | `lines` in `data/overrides/ingredients.json`, keyed by `ingredient_id` |
| Store a recipe variant or correct dish metadata | `data/editorial/dishes.json` |

An override may specify `id`, `grams`, `confidence`, `role`, `optional` and `include_in_mass`. Add a brief `note` with the conversion or editorial reasoning. Use `grams: null` to preserve an ingredient with no defensible weight. Use the `process` role for discarded components and ingredients that belong solely to an accompaniment. Assign a role of `main` to retained liquid where the source calls for it.

Run the importer again after changes. Source ingredients and all variants remain available in the working records. Corrections in the override file persist across imports.

## Mass and confidence

Ingredient mass is the best available estimate of edible weight before preparation. Metric cup and UK spoon conversions use 250 ml per cup, 15 ml per tablespoon and 5 ml per teaspoon. Volume requires an ingredient-specific density. Count conversions use ingredient-specific edible weights and approximate size factors. Explicit ranges use their midpoint and retain both bounds in the working data. An unweighed handful remains available for ingredient presence, and an editorial estimate may supply its mass where the reference needs it.

Optional items and components marked as process-only are outside the displayed mass by default. An unconfirmed mapping with a weight is tracked as unmapped mass. Recipes with unknown measurements retain their parsed bounds, units, preparation and quality flags. The puzzle compiler can present a specifically labelled view when the reference has a dominant liquid component. Culinary comparison has its own documented liquid weighting in `data/similarity.json`.

## Author Ladle ingredient profiles

The [ingredient profiles](../data/editorial/ingredient-profiles.json) supply the proportions for puzzles and guess comparisons. Each entry uses the existing `recipe-<source ID>` key and lists canonical ingredient IDs with estimated edible weights in grams for one batch. Choose amounts that suit the dish, including its defining ingredients and any ingredients used in clues. Retained cooking liquid can contribute to the fingerprint. Discarded cooking liquid and separately served accompaniments stay outside the fingerprint.

A number gives an ingredient’s weight and uses its ontology role. Use an object with `grams` to mark `optional: true` or set a `role` of `main`, `seasoning`, `garnish` or `process`. Use `grams: null` for ingredient presence when there is no defensible weight. Water defaults to the process role, so set its role to `main` when it belongs in the dish.

The exporter requires a profile for each guessable representative and scheduled or practice puzzle reference when using the default projection. Add a profile when introducing a new dish or switching to a different representative. To use profiles with another projection, pass `--profiles /path/to/ingredient-profiles.json`. Source links and rights status come from the existing attribution fields.

## Preview and review the comparisons

```sh
node scripts/export-game.mjs --mode preview
```

The exporter reads `data/work/projection.json` and applies the Ladle profiles. It compiles each puzzle's fingerprint and comparisons, checks clues and schedules, and writes the nearest-neighbour and candidate report alongside the private preview. Review surprising neighbours against the authored profiles and use the working rows to check source mappings.

The projection contains the compact factual ingredient data, analytical tags, dish and recipe IDs and attribution links. The preview’s `dataset_version` accounts for the projection and the applied profiles. The raw source titles, original ingredient wording, methods and other source text remain in the private working records. `data/schemas/` describes the selection and projection formats. The importer validates identifiers, aliases, links, source references, weights and editorial corrections before writing those outputs.

The supplied source files identify Good Food as the recipe source. The dish roster records clearance for the representative source. When a puzzle uses a different reference, record clearance in that puzzle’s `source_rights` field. The release exporter requires cleared rights and approved puzzle versions, and a licensed image or original artwork for publication must follow its own terms. Keep `recipes/` and `data/work/` out of version control and deployment.
