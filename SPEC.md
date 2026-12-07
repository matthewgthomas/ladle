# Ladle

## Product design and technical implementation specification

**Tagline:** A daily dollop of deduction.

**Version:** 0.1  
**Status:** Ready for design and prototype development  
**Platform:** Responsive web application, hosted on GitHub Pages

---

# 1. Product vision

Ladle is a daily culinary deduction game in which players identify a mystery dish by interpreting its ingredient fingerprint, comparing it with other dishes and uncovering clues.

Inspired by [Tradle](https://games.oec.world/en/tradle/) and Wordle, Ladle combines the satisfaction of logical deduction with the pleasure of discovering food, cooking techniques and culinary cultures.

Each day, every player encounters the same mystery dish and has six attempts to identify it.

The game should be beautiful, approachable, intellectually satisfying and occasionally surprising. It should appeal to curious people who enjoy food, not exclusively accomplished cooks or culinary experts.

## 1.1 Design principles

- **Every wrong guess is useful.** Incorrect answers provide meaningful information that helps the player reason towards the correct answer.
- **Discovery over competition.** Learning something interesting is part of the reward.
- **Reasoning over recall.** Players should be able to narrow down possibilities through deduction.
- **Data as an experience.** Ingredient proportions and culinary relationships should become beautiful, intuitive visual puzzles.
- **Cultural curiosity and generosity.** Celebrate the diversity, interconnectedness and evolution of culinary traditions.
- **Small daily pleasures.** A puzzle should typically take two to five minutes.
- **Craftsmanship.** The interface should feel thoughtfully designed, not like a generic AI-generated application.

## 1.2 Core differentiators

Ladle's distinctive features are:

1. An interactive ingredient treemap representing a mystery dish.
2. Meaningful similarity feedback comparing the player's guesses with the target dish.
3. Progressive, player-selectable clues.
4. A delightful reveal that teaches players something about the dish.
5. A growing, interconnected database of culinary knowledge derived from real recipes.

# 2. Scope

## 2.1 Minimum viable product

The MVP must include:

- A daily mystery dish.
- An interactive ingredient fingerprint.
- Six attempts to identify the dish.
- Searchable, autocomplete-based dish selection.
- Deterministic similarity feedback.
- Progressive ingredient reveals.
- Player-selectable clues.
- Scoring.
- A final dish reveal.
- Spoiler-free sharing.
- Local statistics and game-state persistence.
- A recipe ingestion and validation pipeline.
- Automated calculation of culinary relationships.
- A puzzle scheduling mechanism.
- GitHub Actions deployment to GitHub Pages.
- Responsive and accessible design.
- Mobile-first experience, using the same UI on desktop (similar to Tradle and Wordle).

Aim for approximately 365 guessable dishes, subject to the available recipe library, with at least 30 carefully reviewed daily puzzles before public launch.

## 2.2 Out of scope for the MVP

- User accounts.
- Multiplayer.
- Global leaderboards.
- Server-side infrastructure.
- Runtime calls to AI models.
- User-submitted recipes through the public website.
- Monetisation.
- Multiple game modes.
- Native mobile applications.

The architecture should accommodate these features in future without requiring them now.

# 3. Core gameplay

## 3.1 Starting a puzzle

On visiting Ladle, the player immediately sees the current daily puzzle.

No registration, splash screen or mandatory tutorial should obstruct gameplay.

The starting screen contains:

- Ladle branding.
- Daily puzzle number and date.
- The ingredient fingerprint.
- One revealed ingredient.
- Two or three broad characteristics of the dish.
- A dish-search input.
- Remaining guesses.
- Access to game instructions and optional hints.

Starting characteristics may include:

- Sweet or savoury.
- Served hot, cold or at room temperature.
- Broad cooking method.
- Broad dish category.
- Whether the dish is cooked or uncooked.

Starting clues should be curated individually. The dominant ingredient does not always have to be the first revealed ingredient if revealing it would make the puzzle trivial.

## 3.2 Guessing a dish

Players enter a dish name into a search field.

Autocomplete presents matching dishes from Ladle's database.

Search must support:

- Case-insensitive matching.
- Diacritics and accent-insensitive matching.
- Alternative names.
- Transliteration variants.
- Common spelling mistakes.
- Partial names.

Only a recognised dish selected from the database can be submitted as a guess.

Invalid inputs, repeated guesses and abandoned searches must not consume attempts.

The autocomplete interface must not reveal similarity scores, puzzle eligibility or other information that would give away the answer before submission.

## 3.3 Feedback

Following an incorrect guess, the game displays:

- Overall similarity to the mystery dish.
- Ingredient similarity.
- Cooking technique similarity, where available.
- Dish format similarity, where available.
- Flavour similarity, where available.
- Relevant shared ingredients that have already been revealed.
- A new clue, according to the clue schedule.

Feedback should remain visible throughout the game.

The player should be able to identify their closest previous guess at a glance.

Feedback must be derived deterministically from the underlying database. The same guess against the same puzzle version must always produce the same result.

## 3.4 Clue schedule

| Incorrect guesses made | New information |
|---|---|
| 0 | Initial fingerprint, one ingredient and starting characteristics |
| 1 | Reveal an additional ingredient |
| 2 | Player chooses a clue category |
| 3 | Reveal an additional ingredient |
| 4 | Player chooses another clue category |
| 5 | Reveal a distinctive final clue |
| 6 | Puzzle ends and the dish is revealed |

A correct answer immediately ends the puzzle successfully.

The clue sequence must be configurable per puzzle.

Clues should never unnecessarily repeat information the player has already unlocked.

## 3.5 Player-selected clues

After the second and fourth incorrect guesses, the player chooses one of four clue categories:

- **Ingredients:** reveal an unidentified ingredient.
- **Technique:** learn something about the cooking process.
- **Flavour:** discover a defining sensory characteristic.
- **Culinary context:** learn something about the dish's traditions, associations or typical serving context.

These scheduled clues are free.

Unavailable or exhausted clue categories should be visibly disabled.

## 3.6 Optional hints: Spoonfuls

Players may request up to two additional hints per puzzle, called Spoonfuls.

A Spoonful reveals another curated clue without consuming a guess, but incurs a scoring penalty.

Spoonfuls must:

- Be optional.
- Clearly communicate the scoring penalty before activation.
- Never duplicate an existing clue.
- Draw from the same available clue pool as scheduled clues.

Hint use must not be treated as a failure or undermine the celebratory tone of the game.

# 4. The ingredient fingerprint

The ingredient fingerprint is Ladle's signature visual mechanic.

It represents a reference recipe as a treemap whose rectangles correspond to ingredients or ingredient groups.

The area of each rectangle is proportional to its contribution to the included recipe's total ingredient weight.

## 4.1 Treemap requirements

- Display approximately five to eight meaningful blocks where possible. (Or fewer, if the recipe is simpler.)
- Show rounded ingredient percentages.
- Conceal unidentified ingredient names.
- Use colours associated with broad ingredient families.
- Maintain consistent colours across dishes.
- Allow blocks to be inspected by touch, mouse and keyboard.
- Reveal ingredient labels progressively.
- Retain stable block positions throughout a puzzle.
- Adapt gracefully to narrow mobile screens.

The treemap should not recalculate its layout whenever an ingredient is revealed. Players should develop familiarity with the visual fingerprint.

## 4.2 Ingredient families

An initial colour taxonomy might include:

| Ingredient family | Visual direction |
|---|---|
| Vegetables and fungi | Leaf and earthy greens |
| Fruit | Berry and orchard tones |
| Grains and starches | Ochre and golden tones |
| Meat | Rust and terracotta |
| Fish and seafood | Slate and sea blue |
| Dairy | Cream and pale lavender |
| Eggs | Golden yellow |
| Legumes | Muted earthy tones |
| Nuts and seeds | Warm browns |
| Fats and oils | Olive and amber |
| Herbs and spices | Deep botanical tones |
| Liquids | Blue-grey |
| Sweeteners | Caramel tones |

The final palette should be developed by the designer and checked for accessibility.

Colours should communicate broad families, not function as exact ingredient identifiers.

Players must also be able to access ingredient family information in text form.

## 4.3 Small ingredients

Small ingredients may be grouped into meaningful categories such as:

- Aromatics.
- Spices.
- Seasonings.
- Garnishes.
- Other ingredients.

However, a small ingredient may be essential to distinguishing a dish.

For example, saffron, Sichuan pepper, miso, tamarind and cardamom may represent very little weight while being central to a dish's identity.

The system must therefore distinguish between:

- **Ingredient mass:** used to determine treemap area.
- **Ingredient distinctiveness:** used to influence similarity and clue selection.

Grouped display ingredients must remain individually represented in the analytical database.

## 4.4 Recipe variation

The fingerprint represents one particular reference recipe, not the universally correct version of a dish.

Following the reveal, the interface should explain this.

Different recipes for the same dish may contain different ingredients and proportions. These differences should be retained in the data model rather than silently discarded.

# 5. Culinary similarity engine

The similarity engine is the intellectual core of Ladle.

It should answer the question:

> How similar are these two dishes, and in what ways?

The engine must be transparent, reproducible, configurable and independent of the frontend.

## 5.1 Similarity dimensions

Initial default weights:

| Dimension | Weight |
|---|---:|
| Ingredients | 55% |
| Cooking techniques | 20% |
| Dish format | 15% |
| Flavour characteristics | 10% |

These weights are provisional and must be configurable without editing application code.

If a dimension cannot be reliably assessed for either dish, exclude it and renormalise the remaining weights.

Always retain ingredient similarity as a required dimension.

The game should indicate unavailable information rather than inventing a comparison.

## 5.2 Ingredient similarity

Represent each recipe as a vector of normalised ingredient proportions.

Begin with weighted Jaccard similarity:

S(A,B) = sum(min(Aᵢ,Bᵢ)) / sum(max(Aᵢ,Bᵢ))

Here, Aᵢ and Bᵢ are the respective proportions of ingredient i in dishes A and B.

This provides a symmetric similarity score between zero and one.

However, proportions alone are insufficient because:

- Different ingredients may be reasonable substitutes.
- Common ingredients are not necessarily informative.
- Small ingredients may define a dish.
- Different preparations may use different quantities.
- Water and stock may dominate recipe weights.

The production similarity engine should combine three ingredient measures:

| Measure | Initial weighting |
|---|---:|
| Exact ingredient proportion overlap | 50% |
| Ingredient family proportion overlap | 25% |
| Distinctive ingredient overlap | 25% |

The first measure uses exact canonical ingredient identifiers.

The second aggregates ingredient proportions to shared ingredient families and applies the same overlap method.

The third compares ingredient presence using distinctiveness weights.

## 5.3 Ingredient distinctiveness

Use a corpus-based measure inspired by inverse document frequency.

For example:

IDF(i) = 1 + log((N + 1) / (df(i) + 1))

Where:

- N is the number of distinct dishes in the reference corpus.
- df(i) is the number of distinct dishes containing ingredient i.

Use weighted Jaccard similarity over ingredient presence vectors, weighted by these distinctiveness scores.

This should generally make shared distinctive ingredients more informative than shared ubiquitous ingredients such as salt.

However, rarity alone does not imply culinary importance.

Provide an editorial mechanism to:

- Reduce the importance of incidental ingredients.
- Increase the importance of defining ingredients.
- Identify garnishes.
- Identify optional ingredients.
- Override misleading automated distinctiveness.

Cap extreme weights to prevent rare ingredients from dominating comparisons.

## 5.4 Ingredient ontology

Ingredients should use a controlled hierarchical vocabulary.

For example:

- Vegetable
  - Allium
    - Onion
      - Red onion
      - White onion
      - Shallot
    - Garlic
- Dairy
  - Cheese
    - Hard cheese
      - Parmesan
      - Pecorino
- Grain
  - Rice
    - Arborio rice
    - Basmati rice
    - Glutinous rice

Exact matches should generally contribute more than matches at broader family levels.

The ontology should support synonyms, spelling variants and relationships between related ingredients.

Avoid collapsing meaningfully different ingredients into a single identifier.

For example, fresh coriander leaves and coriander seeds are related but have distinct culinary uses.

## 5.5 Cooking technique similarity

Cooking techniques should use a controlled vocabulary with hierarchical relationships.

Examples include:

- Dry heat
  - Baking
  - Roasting
  - Grilling
  - Griddling
- Moist heat
  - Boiling
  - Simmering
  - Poaching
  - Steaming
- Fat-based cooking
  - Shallow frying
  - Deep frying
  - Stir-frying
  - Sautéing
- No-heat preparation
  - Blending
  - Chilling
  - Marinating
- Transformation
  - Fermentation
  - Curing
  - Smoking
  - Emulsification

Calculate similarity using weighted overlap of specific techniques and broader technique families.

Primary techniques should receive greater weight than incidental preparation steps.

For instance, baking should matter more to identifying a cake than the fact that its ingredients were stirred.

## 5.6 Dish format similarity

Represent the physical or structural form of a dish using controlled tags.

Examples:

- Soup.
- Stew.
- Salad.
- Filled pastry.
- Dumpling.
- Flatbread.
- Layered dessert.
- Custard.
- Noodle dish.
- Rice dish.
- Pancake.
- Sauce.
- Dip.
- Bread.
- Cake.

Dishes may have multiple tags and hierarchical relationships.

Use tag overlap, with partial credit for related categories.

## 5.7 Flavour similarity

Use curated sensory descriptors, initially including:

- Sweet.
- Sour.
- Salty.
- Bitter.
- Umami.
- Spicy-hot.
- Herbal.
- Smoky.
- Fruity.
- Tangy.
- Rich.
- Earthy.
- Floral.
- Nutty.

The MVP may represent these as binary or ordinal tags.

Future versions may use graded sensory profiles.

Flavour tags derived automatically from ingredients should be treated as estimates and reviewed before being used as authoritative puzzle clues.

## 5.8 Overall similarity

Calculate a weighted mean of the available component similarities.

For all four available components:

S = 0.55 × ingredient similarity  
+ 0.20 × technique similarity  
+ 0.15 × format similarity  
+ 0.10 × flavour similarity

Convert the result to a 0–100 scale for storage and display.

Exact answer matching must be based on dish identifiers and explicitly accepted aliases, not similarity scores.

A different dish scoring 100% must not automatically be treated as correct.

## 5.9 Temperature feedback

Translate similarity into a culinary temperature metaphor.

Initial provisional thresholds:

| Similarity | Feedback |
|---|---|
| 0–19% | Freezing |
| 20–39% | Cold |
| 40–59% | Warm |
| 60–79% | Hot |
| 80–100% | Sizzling |
| Correct answer | Dish discovered! |

Thresholds must be calibrated against real recipe comparisons.

Avoid presenting similarity as a probability that the player's answer is correct.

A score of 80% means culinary similarity according to the current model, not an 80% probability of being the mystery dish.

## 5.10 Explanations

Generate explanations using deterministic templates and structured comparison results.

For example:

- You share three revealed ingredients with the mystery dish.
- Your cooking technique is closely related.
- The mystery dish has a different structure.
- Your guess is richer in the revealed primary ingredient.
- You are getting closer in ingredients, but further away in technique.

Explanations must respect the puzzle's current reveal state.

Do not name concealed ingredients, reveal undisclosed cultural associations or expose the defining answer through comparison explanations.

## 5.11 Culinary geography

Cultural context should be stored as multiple associations rather than one definitive country of origin.

A dish may be associated with several regions, communities or culinary traditions.

Do not calculate geographical distance as a core measure of culinary similarity.

Related dishes may be separated geographically, while dishes from the same country may have little culinary resemblance.

# 6. Recipe library and data ingestion

The product owner has provided an existing library of recipes containing ingredient lists.

The developer must build a reusable ingestion pipeline rather than manually encoding every recipe into the application.

The recipe library is in the `recipes/` folder, which contains the following:

- `recipes.csv`: Names and IDs of recipes, prep time, cooking time, number of people the recipe servces, and difficulty.
- `ingredients.csv`: IDs of recipes and ingredients, the ingredient and its measure/amount.
- `methods.csv`: Recipe ID, step ID, and text for each cooking step.
- `recipes-txt/`: A folder containing one plain text file per recipe; the filename is the recipe ID.

The library contains approximately 11,500 recipes. You do not need to include each of these in Ladle. For the MVP, aim for around one year's worth of recipes (365). Propose a list of recipes to the product owner to sign off on inclusion/exclusion.

## 6.1 Processing workflow

The pipeline should perform the following operations:

1. Import raw recipes.
2. Extract recipe titles, ingredients and any available metadata.
3. Parse ingredient quantities and units.
4. Standardise ingredient names.
5. Convert quantities into estimated gram weights.
6. Map ingredients to the controlled ontology.
7. Identify recipe variants and duplicate dishes.
8. Calculate ingredient proportions.
9. Enrich available culinary metadata.
10. Flag uncertain or incomplete information.
11. Apply editorial corrections.
12. Validate processed records.
13. Calculate culinary relationships.
14. Generate candidate puzzles.
15. Export static, versioned application data.

Processing should be reproducible and idempotent.

Adding or updating recipes should not require changes to frontend code.

## 6.2 Input formats

Support an extensible set of import adapters.

Potential formats include:

- CSV.
- Plain text.

Only implement adapters required by the actual recipe collection initially.

Retain raw ingredient lines alongside parsed values in the working data.

## 6.3 Ingredient parsing

The parser must handle common formats, including:

- 250g tomatoes
- 2 medium onions
- 1½ teaspoons ground cumin
- 200–250ml stock
- A handful of parsley
- Salt, to taste
- 1 tin chopped tomatoes, 400g
- 2 cloves garlic, finely chopped
- 100g butter, plus extra for greasing

Each parsed ingredient should include:

- Original text.
- Original quantity.
- Original unit.
- Canonical ingredient identifier.
- Preparation modifiers.
- Estimated weight in grams, if available.
- Weight conversion method.
- Confidence or quality classification.
- Optionality.
- Culinary role.

Unknown or ambiguous lines must be flagged rather than silently dropped.

## 6.4 Unit conversion

Use a maintained conversion table supporting:

- Grams and kilograms.
- Millilitres and litres.
- Teaspoons and tablespoons.
- Cups, with the measurement convention recorded.
- Common household units.
- Ingredient-specific densities.
- Estimated edible weights of individual ingredients.

Volume-to-weight conversions must be ingredient-specific where material.

A tablespoon of flour must not automatically be assigned the same mass as a tablespoon of oil.

Quantity ranges may use the midpoint as a default estimate, while retaining the original range.

Qualitative quantities must not be presented as precise measurements.

## 6.5 Unquantified ingredients

Ingredients such as salt to taste, a handful of herbs or a splash of oil should remain in the recipe database even when their weights cannot be reliably estimated.

Such ingredients may contribute to ingredient-presence similarity without contributing to mass-based similarity.

Use editorially approved estimates where appropriate.

Recipes with substantial uncertainty in defining or major ingredients must be excluded from daily-puzzle eligibility until reviewed.

They may still be eligible as guesses if sufficient other information is available and the resulting comparisons are reliable.

## 6.6 Ingredient mass conventions

Retain original and converted masses in the database.

Use a configurable analytical mass policy:

- Normally use edible ingredient weights before cooking.
- Exclude water used exclusively for boiling, rinsing or other processes where it is not retained.
- Include water and stock forming part of the finished dish.
- Distinguish dry ingredients from cooked or rehydrated ingredients.
- Record when conversions are estimates.
- Document exclusions and substitutions.

Where a large liquid component makes a fingerprint uninformative, permit an editorially selected alternative view showing proportions of non-liquid ingredients.

Such views must be clearly labelled and must not silently change the underlying recipe.

Ingredient similarity may use a separately documented liquid-weighting policy so that the presence of water does not overwhelm meaningful culinary relationships.

## 6.7 Ingredient normalisation

Create an ingredient alias dictionary.

Examples:

| Raw ingredient name | Canonical identifier |
|---|---|
| Aubergine | aubergine |
| Eggplant | aubergine |
| Scallion | spring_onion |
| Green onion | spring_onion |
| Confectioners' sugar | icing_sugar |
| Garbanzo beans | chickpea |

Retain distinctions where relevant.

Examples include:

- Fresh versus dried herbs.
- Fresh versus dried mushrooms.
- Sweet versus smoked paprika.
- Raw versus cooked rice.
- Whole milk versus coconut milk.

Provide an easy mechanism to review and correct automated mappings.

## 6.8 Recipe enrichment

Ingredient lists alone cannot reliably establish every cooking technique, flavour characteristic or culinary association.

Where additional metadata exists in the source recipes, extract it.

Where it does not exist, allow a combination of:

- Rule-based inference.
- Optional offline AI-assisted enrichment.
- Manual editorial enrichment.

AI-assisted enrichment must:

- Run during content preparation, not during gameplay.
- Use structured output validated against a schema.
- Record model and prompt provenance.
- Cache results.
- Flag uncertainty.
- Avoid inventing missing ingredient quantities.
- Require review before unverified claims are published as clues.

The core pipeline should remain usable without an AI API.

## 6.9 Recipe variants

Separate the concepts of a recipe and a dish.

A dish may have multiple source recipes.

For example:

- Dish: shakshuka.
- Recipe A: tomato and pepper shakshuka.
- Recipe B: tomato-heavy shakshuka.
- Recipe C: a version with additional vegetables.

Preserve these recipes individually.

A daily puzzle should use one selected reference recipe.

For comparing guesses:

- Start with one curated representative recipe per dish.
- Subsequently support multiple representative variants.
- If comparing against multiple variants, use a documented aggregation method.
- Test that dishes with many variants do not acquire unfairly high similarity scores.

Allow sufficiently distinct named variants to exist as separate dishes.

Accepted alternate answers must be explicitly curated.

## 6.10 Editorial review

Provide an editorial workflow that does not require modifying application code.

At minimum, provide:

- A recipe-quality report.
- A list of unknown ingredients.
- A list of ambiguous quantities.
- Duplicate and alias conflict reports.
- A report of missing culinary metadata.
- Ingredient mapping override files.
- Dish metadata override files.
- A puzzle preview facility.
- A list of the closest culinary neighbours of every candidate puzzle.

Manual corrections must survive subsequent pipeline runs.

Store corrections separately from automatically generated data.

## 6.11 Content rights

Treat the supplied recipe library as working source material, not automatically publishable content.

Only publish data that the product owner has the necessary rights to distribute.

Retain source attribution where applicable.

Do not republish copyrighted recipe instructions, photographs or expressive descriptions without appropriate permission.

The pipeline must distinguish private working data from public application data.

# 7. Data model

Use structured, versioned JSON for the public application.

The working pipeline may use JSON, CSV, Parquet or a local SQLite database as appropriate.

A live database server is not required.

## 7.1 Core entities

| Entity | Purpose |
|---|---|
| Ingredient | Canonical ingredient and taxonomy |
| Recipe | A particular recipe and ingredient quantities |
| Dish | The culinary concept players can guess |
| Relationship | Calculated similarity between dishes or recipes |
| Puzzle | A curated playable mystery |
| Schedule | Mapping between dates and puzzle versions |
| Player state | Browser-local progress and statistics |

## 7.2 Ingredient schema

Required or supported fields:

- `id`
- `name`
- `aliases`
- `family_id`
- `parent_id`
- `colour_family`
- `default_role`
- `conversion_rules`
- `distinctiveness_weight`
- `editorial_overrides`

## 7.3 Recipe schema

- `id`
- `dish_id`
- `source_id`
- `source_url`
- `source_title`
- `source_rights`
- `servings`
- `ingredients`
- `techniques`
- `raw_ingredient_mass_g`
- `included_ingredient_mass_g`
- `mass_policy`
- `quality_flags`
- `review_status`

Each ingredient record contains its canonical identifier, original quantity and unit, converted mass, optionality, role and quality classification.

## 7.4 Dish schema

Illustrative example:

```json
{
  "id": "shakshuka",
  "name": "Shakshuka",
  "aliases": ["Shakshouka", "Chakchouka"],
  "representative_recipe_id": "shakshuka-001",
  "recipe_ids": ["shakshuka-001"],
  "techniques": ["simmering", "poaching"],
  "formats": ["one_pan", "eggs_in_sauce"],
  "flavours": ["savoury", "tangy", "rich", "spiced"],
  "culinary_associations": [
    "North Africa",
    "Middle East"
  ],
  "serving_temperature": ["hot"],
  "description": "Eggs poached in a spiced tomato sauce.",
  "image": null,
  "guess_eligible": true,
  "puzzle_eligible": false,
  "review_status": "draft"
}
```

These values are illustrative, not validated recipe-library records.

## 7.5 Puzzle schema

- `id`
- `version`
- `dish_id`
- `reference_recipe_id`
- `difficulty`
- `initial_reveals`
- `starting_characteristics`
- `treemap_configuration`
- `automatic_reveal_order`
- `hint_pools`
- `final_clue`
- `accepted_dish_ids`
- `editorial_explanation`
- `relationship_data_version`
- `review_status`

## 7.6 Relationship schema

- Source dish or recipe identifier.
- Target dish identifier.
- Ingredient proportion similarity.
- Ingredient family similarity.
- Distinctive ingredient similarity.
- Combined ingredient similarity.
- Technique similarity.
- Format similarity.
- Flavour similarity.
- Overall similarity.
- Available dimensions.
- Shared canonical ingredients.
- Supporting explanation metadata.
- Algorithm version.
- Dataset version.

Keep full-precision numerical results internally.

Round only for display.

## 7.7 Validation

Use machine-readable schemas and automated validation.

Reject or flag:

- Duplicate identifiers.
- Alias collisions.
- Unknown ingredient identifiers.
- Negative ingredient quantities.
- Invalid or contradictory metadata.
- Invalid similarity values.
- Missing reference recipes.
- Broken relationships.
- Unreviewed daily puzzles.
- Invalid clue identifiers.
- Duplicate or missing scheduled dates.

For mass-eligible recipes, normalised included ingredient proportions must sum to one within a defined floating-point tolerance.

# 8. Calculating culinary relationships

All required similarity calculations should be reproducible offline and performed during data preparation or site build.

For N representative dishes, calculate N(N−1)/2 unique symmetric pairwise relationships where applicable.

For example:

- 100 dishes: 4,950 pairs.
- 500 dishes: 124,750 pairs.
- 1,000 dishes: 499,500 pairs.

These are manageable scales for a batch analytical pipeline, although the resulting public data should not necessarily be loaded in its entirety by the browser.

Where daily puzzles use non-representative recipes, additionally calculate those reference recipes' relationships to every eligible guess.

## 8.1 Recommended implementation

Use Python for the data pipeline.

Suggested libraries:

- pandas or Polars for tabular processing.
- NumPy and SciPy for numerical operations.
- Pydantic or JSON Schema for validation.
- RapidFuzz for ingredient and alias matching.
- pytest for testing.

The precise library choices may be adjusted by the developer.

Keep the implementation modular and avoid requiring complex infrastructure.

## 8.2 Public data optimisation

The frontend should not need to download a full global similarity matrix.

Instead, export:

- A compact searchable dish catalogue.
- A date-to-puzzle manifest.
- A separate data file for each puzzle version.
- Per-puzzle comparison scores against all valid guesses.
- Additional relationship data only where required.

Load puzzle data on demand.

Use compact integer or rounded numerical representations for public data if necessary, while retaining full precision in the working pipeline.

## 8.3 Calibration

The data-processing pipeline must produce a report of each candidate dish's nearest culinary neighbours.

Review examples such as:

- Shakshuka and menemen.
- Gnocchi and other potato dumplings.
- Pesto and other herb-based sauces.
- Tiramisu and other layered desserts.
- Risotto and other rice-based dishes.
- Jollof rice and other seasoned rice dishes.
- Pierogi and other filled dumplings.

Review both surprising high-similarity and surprising low-similarity relationships.

Use these comparisons to calibrate ingredient hierarchy, distinctiveness weights, component weights and temperature thresholds.

Do not optimise the engine solely against a handful of familiar European dishes.

## 8.4 Future culinary network

The relationship data should be reusable beyond the core game.

A future version could represent dishes as nodes in a network, connected by culinary similarity.

Players could explore:

- Families of dishes.
- Ingredient-based clusters.
- Shared cooking techniques.
- Regional adaptations.
- Unexpected culinary relationships.

For future visualisation, support exporting a sparse nearest-neighbour edge list.

This network is not required for the MVP.

# 9. Puzzle generation and editorial curation

Not every recipe in the library will make a good puzzle.

Distinguish the full guessable dish database from the smaller set of curated daily puzzles.

## 9.1 Puzzle eligibility

A candidate daily puzzle should have:

- A clear, recognisable dish identity.
- A sufficiently complete reference recipe.
- Reliable major ingredient quantities.
- A useful ingredient fingerprint.
- Sufficient distinctive clues.
- Several meaningful near misses in the guess database.
- An understandable reveal.
- Appropriate source attribution.
- Completed editorial review.

## 9.2 Automated candidate assessment

Generate candidate puzzle metrics including:

- Ingredient count.
- Ingredient-weight completeness.
- Dominance of the largest ingredient.
- Ingredient diversity.
- Distinctiveness of ingredient combinations.
- Number of close culinary neighbours.
- Similarity to the nearest incorrect guess.
- Availability of clues.
- Potential ambiguity with other dishes.
- Availability of reliable culinary metadata.

These metrics should assist editorial selection, not automatically determine whether a puzzle is good.

## 9.3 Difficulty

Difficulty should be adjustable by:

- The number of initially revealed ingredients.
- The specificity of starting clues.
- The distinctiveness of the fingerprint.
- The number of plausible similar dishes.
- The sequence of ingredient reveals.
- The strength of the final clue.

Avoid equating unfamiliar culinary traditions with difficult puzzles.

## 9.4 Scheduling

Use a version-controlled schedule mapping dates to approved puzzle identifiers.

The schedule should balance:

- Sweet and savoury dishes.
- Different culinary traditions.
- Different techniques.
- Different difficulty levels.
- Familiar and surprising dishes.
- Different ingredient fingerprints.

Avoid scheduling very similar dishes on consecutive days.

Do not select an unreviewed recipe automatically as a fallback.

When no approved puzzle is scheduled, show a friendly message and offer an archive puzzle instead.

# 10. Daily puzzle mechanics

## 10.1 Daily reset

Use midnight UTC as the initial global rollover convention.

This ensures that all players are offered the same daily puzzle at the same moment.

Display the next puzzle countdown in the player's local time.

Determine the current puzzle from the static schedule and current date. No daily server process is required.

If the date changes while a player is playing, allow them to finish the previous puzzle before switching to the new one.

## 10.2 Versioning

Once a puzzle has been published, its recipe, clues, answer set and comparison scores should remain stable.

Changes to the similarity algorithm or ingredient database must not silently alter historical puzzle results.

Publish new puzzle versions where corrections are necessary.

Retain sufficient version information to reproduce historical gameplay.

## 10.3 Archive

Provide a simple archive of previously published puzzles.

Archive puzzles should:

- Be playable at any time.
- Use the same gameplay rules.
- Have independent saved progress.
- Not affect daily streaks.
- Avoid revealing their answers in the archive listing.

Unpublished future puzzles must not appear in the public interface.

# 11. Scoring

Players begin with a potential score of 1,000 points.

- Each incorrect guess: −140 points.
- Each optional Spoonful: −90 points.
- Scheduled clues: free.
- Unsolved puzzle: zero points.

For successful puzzles:

Score = max(0, 1000 − 140 × incorrect guesses − 90 × optional hints)

| Solved on guess | No Spoonfuls | One Spoonful | Two Spoonfuls |
|---|---:|---:|---:|
| 1 | 1,000 | 910 | 820 |
| 2 | 860 | 770 | 680 |
| 3 | 720 | 630 | 540 |
| 4 | 580 | 490 | 400 |
| 5 | 440 | 350 | 260 |
| 6 | 300 | 210 | 120 |

Do not award points for speed.

Players should feel free to take their time, reflect and enjoy the puzzle.

Display the number of guesses used more prominently than the numerical score.

# 12. Progression and statistics

Store statistics locally in the player's browser.

Include:

- Daily puzzles played.
- Daily puzzles solved.
- Solve percentage.
- Current consecutive-day solving streak.
- Longest solving streak.
- Guess distribution.
- Average successful score.
- Archive puzzles completed.
- Total dishes discovered.

A missed or failed daily puzzle breaks the solving streak.

Statistics should distinguish daily puzzles from archive practice.

Provide a clear explanation that progress is stored on the current browser and may be lost if browser data is cleared.

Include local export and import of progress if practical.

## 12.1 Solved dishes

Collect dishes the player guesses correctly in daily and archive puzzles.

Each entry includes:

- Dish name.
- Ingredient fingerprint.
- Culinary associations.
- Short description.
- Interesting culinary fact, where reviewed.
- Reference recipe or source link.

The collection should feel like a growing personal cookbook.

It can be implemented initially as a simple gallery or searchable list.

# 13. Final reveal

The reveal is an important emotional and educational moment.

## 13.1 Successful puzzle

When the player guesses correctly:

- Reveal all ingredient labels.
- Celebrate with a short, tasteful animation.
- Display the dish name.
- Display a photograph or illustration, where available.
- Show guesses used and final score.
- Explain what makes the dish distinctive.
- Offer a recipe or source link.
- Provide a share button.
- Link to Solved dishes after a daily or archive solve.

## 13.2 Unsuccessful puzzle

Use a warm and encouraging message.

For example:

> Today's dish was a tricky one. Here's what was cooking…

Reveal the same educational information available to successful players.

Failure should not deprive someone of the pleasure of discovering the dish.

## 13.3 Educational content

Where verified content is available, include:

- A short explanation of the dish.
- A defining cooking technique.
- Why a particular ingredient matters.
- Cultural or historical context.
- Related dishes and how they differ.

Keep the reveal concise, with optional access to further information.

# 14. Sharing

Create spoiler-free shareable results.

Example:

```text
🥄 Ladle #014
Solved in 3/6
🟨🟧🟩
720 points · 0 spoonfuls

https://example.github.io/ladle/
```

Use temperature-related symbols or colours to indicate the sequence of guesses.

Never include:

- The answer.
- Revealed ingredients.
- Incorrect guess names.
- Specific culinary clues.

Support:

- Native web sharing where available.
- Copying to clipboard as a fallback.
- A clear confirmation after successful copying.

Shared links should use the canonical site URL.

# 15. User experience

## 15.1 Main screen

The daily puzzle is the home screen.

The primary information hierarchy is:

1. Ladle identity and puzzle number.
2. Mystery ingredient fingerprint.
3. Starting and unlocked clues.
4. Dish-search input.
5. Guess button.
6. Previous guess feedback.
7. Secondary navigation.

Do not overwhelm the player with explanations before the first guess.

Provide an optional guided tutorial using a dedicated practice puzzle.

## 15.2 Feedback layout

Previous guesses should appear as compact comparison rows or expandable cards.

The most recent guess should be immediately visible.

Each comparison should communicate:

- Guessed dish.
- Overall temperature.
- Ingredient similarity.
- Technique similarity.
- Format similarity.
- Flavour similarity.
- A concise explanation.

Detailed numerical scores may be available on expansion.

The main view should prioritise useful information over excessive precision.

## 15.3 Mobile experience

Design mobile-first.

Requirements:

- Comfortable one-handed interaction.
- Touch-friendly ingredient blocks.
- Accessible autocomplete.
- No horizontal scrolling at ordinary viewport sizes.
- No intrusive sticky elements obscuring the puzzle.
- Responsive treemap.
- Clear keyboard behaviour.
- Compact comparison history.

## 15.4 Navigation

Keep navigation simple:

- Today's Ladle.
- Archive.
- Solved dishes.
- Statistics.
- How to play.
- About.

The main puzzle must remain the clear focal point.

# 16. Visual identity

## 16.1 Creative direction

Ladle should feel like an independent food publication crossed with a lovingly crafted daily puzzle.

Draw inspiration from:

- Illustrated cookbooks.
- Food market typography.
- Contemporary editorial design.
- Mid-century culinary illustrations.
- Cut-paper collage.
- Ingredient labels and recipe cards.
- Beautifully designed independent games.

Avoid:

- Generic SaaS dashboards.
- Excessive rounded cards.
- Large gradients.
- Glassmorphism.
- Gratuitous decorative icons.
- Overuse of shadows.
- A clinical or overly statistical appearance.
- Generic AI-generated website aesthetics.

## 16.2 Colour palette

Suggested starting direction:

- Warm paper or parchment background.
- Deep ink or charcoal text.
- Tomato red accent.
- Botanical greens.
- Mustard yellow.
- Aubergine purple.
- Terracotta.

Use saturated ingredient colours selectively.

The interface surrounding the fingerprint should remain relatively quiet so that the food data becomes the visual focal point.

## 16.3 Typography

Explore a distinctive editorial serif for the wordmark and selected headings, combined with a highly legible sans-serif for gameplay.

Use typography to create character and hierarchy rather than adding unnecessary decorative elements.

Self-host appropriately licensed fonts where practical.

## 16.4 Branding

The Ladle logo should work:

- As a wordmark.
- As a small favicon.
- As a monochrome symbol.
- On a mobile home screen.
- In shared results.

Explore a ladle silhouette combined with geometric ingredient shapes.

## 16.5 Motion

Potential animations:

- Ingredient labels gently emerging.
- A subtle rising-temperature effect after guesses.
- Treemap colours settling into place.
- Ingredient blocks transforming into a finished dish illustration during the reveal.
- A small ladle tipping to celebrate completion.

Prioritise motion that communicates changes in game state.

Respect reduced-motion preferences.

A sophisticated dish-transformation animation is a stretch goal, not an MVP dependency.

## 16.6 Tone of voice

Warm, curious, playful and concise.

Example microcopy:

- What's cooking?
- Take a guess.
- Have another taste.
- You're getting warmer.
- A little spoonful of help?
- Something delicious is taking shape.
- Today's helping is served.
- Dish discovered!
- Fancy second helpings?

Avoid childish language, excessive food puns or patronising responses.

# 17. Technical architecture

## 17.1 Frontend

Recommended stack:

- Svelte with TypeScript.
- Vite.
- CSS with design tokens.
- D3 hierarchy or an equivalent treemap layout implementation.
- SVG or accessible HTML for rendering the treemap.
- Vitest for unit testing.
- Playwright for browser testing.

An alternative lightweight frontend stack is acceptable if it delivers equivalent results.

The application should be statically built and require no backend.

## 17.2 Data pipeline

Recommended stack:

- Python.
- Structured source and override files.
- Reproducible command-line entry points.
- Schema validation.
- Automated numerical tests.
- Static JSON exports.

The data pipeline must be independently executable without running the frontend.

## 17.3 Data flow

```text
Recipe library
      |
      v
Import adapters
      |
      v
Parse and normalise ingredients
      |
      v
Ingredient ontology + editorial overrides
      |
      v
Recipe and dish database
      |
      +--------------------------+
      |                          |
      v                          v
Similarity engine         Puzzle generation
      |                          |
      +------------+-------------+
                   |
                   v
          Editorial validation
                   |
                   v
           Versioned JSON export
                   |
                   v
          Static frontend build
                   |
                   v
              GitHub Pages
```

## 17.4 Suggested repository structure

```text
ladle/
├── .github/
│   └── workflows/
│       ├── validate.yml
│       └── deploy.yml
├── data/
│   ├── source/
│   ├── taxonomy/
│   ├── overrides/
│   ├── fixtures/
│   ├── processed/
│   └── editorial/
├── pipeline/
│   ├── importers/
│   ├── parsing/
│   ├── normalisation/
│   ├── enrichment/
│   ├── similarity/
│   ├── puzzles/
│   ├── validation/
│   └── export/
├── public/
│   ├── data/
│   ├── images/
│   └── icons/
├── src/
│   ├── components/
│   ├── game/
│   ├── stores/
│   ├── styles/
│   └── utilities/
├── tests/
├── docs/
├── README.md
└── package.json
```

Exclude private or restricted source recipes from public version control and deployment artifacts.

If necessary, run the ingestion pipeline locally using private data, then publish only approved generated outputs.

## 17.5 Game state

Implement an explicit game-state model covering:

- Loading.
- Not started.
- Active puzzle.
- Awaiting clue selection.
- Correctly solved.
- Unsolved.
- Previously completed.
- Puzzle unavailable.
- Recoverable error.

Store state after every successful guess or clue action.

Reloading the browser must restore the exact puzzle state without consuming guesses or repeating hints.

Use versioned local storage keys.

## 17.6 Routing

Support GitHub Pages project-site deployment under a subpath, for example:

`https://username.github.io/ladle/`

Configure asset and data paths accordingly.

Use static routes, hash-based routes or another GitHub Pages-compatible routing solution.

Direct navigation and refresh must work for supported public URLs.

## 17.7 GitHub Actions

Implement workflows that:

1. Install pinned dependencies.
2. Validate data schemas.
3. Run pipeline and similarity tests.
4. Validate puzzle schedules.
5. Run frontend tests.
6. Build the static site.
7. Run appropriate browser smoke tests.
8. Upload the static deployment artifact.
9. Deploy to GitHub Pages following successful checks on the main branch.

Pull requests must run validation without deploying to production.

Where the private recipe source is not available to CI, validate and build against the approved generated dataset and representative test fixtures.

## 17.8 Security and privacy

Never include API keys, private recipe files or other secrets in the frontend bundle.

If optional AI-assisted enrichment is used, run it locally or in an appropriately secured build environment.

Sanitise any imported text rendered in the application.

No personal information is required to play.

Do not add tracking or third-party analytics by default.

## 17.9 Static-site limitations

Because the game runs entirely in the browser, determined players can inspect public puzzle data and discover answers.

This is an acceptable MVP trade-off.

Do not introduce misleading encryption or obfuscation and describe it as genuine protection.

The game should prevent accidental spoilers, not attempt to provide strong anti-cheating security.

Avoid publishing future puzzle data earlier than necessary if practical.

If strong answer secrecy or competitive global leaderboards become important, introduce a backend in a future version.

# 18. Accessibility

Aim for WCAG 2.2 AA conformance.

Requirements include:

- Keyboard-operable gameplay.
- Visible focus states.
- Appropriate text contrast.
- Semantic headings.
- Accessible autocomplete.
- Screen-reader announcements of guess results.
- Non-colour alternatives for temperature feedback.
- Text alternatives to the ingredient treemap.
- Reduced-motion support.
- Meaningful image alt text.
- Usability at increased text sizes.

The treemap's accessible representation should expose currently revealed information, not concealed ingredient identities.

Hidden answers must not accidentally appear in accessibility labels, image alt text or tooltips.

# 19. Performance

Ladle should feel immediate.

Initial performance targets:

- Interactive within approximately two seconds on a representative mid-range mobile device and ordinary network connection.
- Initial application code and required gameplay data below 500 KB compressed, excluding optional reveal imagery, where feasible.
- Immediate local guess feedback after puzzle data has loaded.
- No runtime AI dependencies.
- No unnecessary loading of future or archived puzzles.

Lazy-load reveal imagery and secondary content.

Measure actual performance on mobile hardware rather than relying exclusively on development machines.

# 20. Sample puzzles

These examples demonstrate the desired mechanics. Their ingredients and proportions are provisional and must be replaced or verified using the actual recipe library.

## Puzzle 1: Shakshuka

Difficulty: Easy–medium.

Initial clues:

- Tomato: approximately 43%.
- Savoury.
- Served hot.
- Cooked in a pan.

Possible incorrect guesses:

- Ratatouille.
- Menemen.
- Huevos rancheros.
- Eggs in purgatory.

Useful reveals:

- Peppers.
- Eggs.
- Eggs are cooked whole in the sauce rather than stirred through it.

Learning opportunity:

Different preparations of tomatoes and eggs across culinary traditions.

## Puzzle 2: Pesto alla genovese

Difficulty: Easy.

Initial clues:

- Basil is the largest component of the reference recipe.
- Uncooked preparation.
- Savoury.

Possible incorrect guesses:

- Chimichurri.
- Salsa verde.
- Pistou.

Useful reveals:

- Olive oil.
- Hard cheese.
- Pine nuts.

Learning opportunity:

The differences between herb-based sauces.

## Puzzle 3: Gnocchi

Difficulty: Easy–medium.

Initial clues:

- Potato is the largest ingredient.
- Served hot.

Possible incorrect guesses:

- Mashed potatoes.
- Potato pancakes.
- Potato dumplings.
- Pierogi.

Useful reveals:

- Flour.
- Shaped before cooking.
- Boiled.

Learning opportunity:

How similar ingredients can be transformed into radically different dishes.

## Puzzle 4: Tiramisu

Difficulty: Medium.

Initial clues:

- A rich dairy ingredient dominates.
- Sweet.
- Served chilled.

Possible incorrect guesses:

- Cheesecake.
- Trifle.
- Mousse.

Useful reveals:

- Mascarpone.
- Coffee.
- Ladyfingers.
- Layered rather than baked.

Learning opportunity:

How soaking, layering and chilling create distinctive dessert structures.

## Puzzle 5: Okonomiyaki

Difficulty: Medium–hard.

Initial clues:

- Cabbage is the largest ingredient.
- Savoury.
- Cooked on a hot surface.

Possible incorrect guesses:

- Coleslaw.
- Frittata.
- Vegetable fritters.
- Pajeon.

Useful reveals:

- Flour.
- Eggs.
- A savoury batter.
- Associated with Japanese cooking.

Learning opportunity:

Related traditions of savoury pancakes and griddled foods.

## Puzzle 6: Jollof rice

Difficulty: Medium.

Initial clues:

- Rice dominates.
- Cooked in seasoned liquid.
- Savoury.

Possible incorrect guesses:

- Pilaf.
- Biryani.
- Tomato rice.
- Paella.

Useful reveals:

- Tomatoes.
- Peppers.
- West African culinary associations.

Learning opportunity:

The diversity of rice dishes and regional interpretations.

## Puzzle 7: Mapo tofu

Difficulty: Medium–hard.

Initial clues:

- Tofu is the primary ingredient.
- Served hot.
- Savoury.

Possible incorrect guesses:

- Tofu stir-fry.
- Braised tofu.
- Other tofu-based stews.

Useful reveals:

- Fermented chilli bean paste.
- Minced meat, in the selected reference recipe.
- Sichuan pepper.
- A distinctive numbing and spicy flavour.

Learning opportunity:

The importance of small, highly distinctive flavouring ingredients.

# 21. Testing

## 21.1 Data pipeline tests

Test:

- Quantity parsing.
- Fraction and range parsing.
- Unit conversion.
- Ingredient-specific densities.
- Ingredient aliases.
- Unknown ingredients.
- Missing quantities.
- Ingredient grouping.
- Recipe deduplication.
- Multiple recipe variants.
- Editorial override persistence.
- Schema validation.
- Reproducibility.

Include a representative fixture collection covering difficult real-world ingredient descriptions.

## 21.2 Similarity tests

Verify:

- Scores remain within their expected bounds.
- Identical complete ingredient vectors score one.
- Disjoint ingredient vectors score zero.
- Symmetric measures are symmetric.
- Missing dimensions are correctly excluded.
- Remaining weights are renormalised.
- Shared rare ingredients can influence distinctive-ingredient similarity.
- Ubiquitous ingredients do not overwhelm meaningful differences.
- Unknown quantities do not become fabricated zeros.
- Algorithm changes are versioned.

Maintain a set of human-reviewed dish comparisons as regression tests.

## 21.3 Gameplay tests

Verify:

- Correct answers end puzzles successfully.
- Six incorrect guesses end puzzles unsuccessfully.
- Invalid and duplicate guesses do not consume attempts.
- Aliases resolve correctly.
- Clues unlock according to the schedule.
- Spoonfuls incur the correct penalty.
- Previously revealed clues are not repeated.
- Browser refresh preserves state.
- Dates roll over correctly.
- Historical puzzle states remain stable.
- Archive games do not affect daily streaks.
- Shared results contain no spoilers.

## 21.4 Browser and accessibility tests

Test current versions of:

- Chrome.
- Firefox.
- Safari.
- Mobile Chrome.
- Mobile Safari.

Include:

- Narrow mobile viewports.
- Keyboard-only interaction.
- Screen-reader checks.
- Reduced motion.
- Increased text size.
- Unavailable local storage.
- Failed puzzle-data requests.
- GitHub Pages subpath deployment.

# 22. Playtesting and success criteria

Recruit approximately 15–20 initial playtesters with varying levels of culinary knowledge.

Observe players rather than relying exclusively on questionnaires.

Initial targets:

| Measure | Target |
|---|---|
| Puzzles solved within six guesses | 70–85% |
| Typical completion time | 2–5 minutes |
| Players reporting useful and fair feedback | At least 80% |
| Players expressing interest in returning | At least 50% |
| Major misleading comparisons | Investigate every occurrence |
| Valid but unsupported dish guesses | Record and review |

These are provisional hypotheses, not established product benchmarks.

Investigate:

- Whether players understand the ingredient fingerprint.
- Whether colours help or confuse.
- Whether similarity feedback supports deduction.
- Whether clue choice is enjoyable.
- Whether the autocomplete database is sufficiently comprehensive.
- Whether players understand ingredient proportions.
- Whether difficult puzzles feel fair.
- Whether the final reveal provides a satisfying reward.

The primary measure of success is whether people enjoy working out the answer.

# 23. Implementation milestones

## Milestone 1: Data discovery and culinary engine

Deliver:

- Assessment of the supplied recipe library.
- Initial ingestion adapter.
- Ingredient ontology.
- Quantity parsing and normalisation.
- Recipe and dish schemas.
- Initial similarity calculations.
- Culinary neighbour review report.
- Data-quality and ambiguity reports.

Acceptance criterion:

A representative collection of at least 20 dishes can be processed reproducibly, with understandable and reviewable culinary relationships.

## Milestone 2: Playable vertical slice

Deliver:

- Responsive frontend.
- Ingredient treemap.
- Dish autocomplete.
- Six-guess gameplay.
- Similarity feedback.
- Progressive clues.
- Scoring.
- Final reveal.
- At least five curated puzzles.

Acceptance criterion:

A player can complete a full puzzle using real processed recipe data, without manual intervention or runtime API calls.

## Milestone 3: Design refinement

Deliver:

- Visual identity.
- Typography.
- Ingredient colour system.
- Refined interaction design.
- Mobile optimisation.
- Accessible feedback.
- Reveal animations.
- Playtesting prototype.

Acceptance criterion:

Ladle feels like a coherent, distinctive and enjoyable game rather than a technical proof of concept.

## Milestone 4: Content expansion

Deliver:

- Expanded guessable dish database.
- At least 30 reviewed daily puzzles.
- Calibrated similarity engine.
- Curated clue sequences.
- Educational reveal content.
- Puzzle scheduling.
- Editorial documentation.

Acceptance criterion:

The game has enough validated content for an initial month of daily play.

## Milestone 5: Public launch

Deliver:

- GitHub Pages deployment.
- Automated CI/CD.
- Persistent local statistics.
- Archive.
- Spoiler-free sharing.
- Cross-browser verification.
- Accessibility review.
- Performance checks.
- Maintenance documentation.

Acceptance criterion:

Ladle can be played publicly, and new recipes and puzzles can be added without modifying the frontend.

# 24. Future roadmap

## 24.1 Emoji Kitchen

Guess a dish from ingredient and cooking-process emojis.

Example:

🥔 → 🔪 → 💧🔥 → 🧈🥛 → 🥄

## 24.2 Culinary Cousins

A harder mode beginning with no ingredient fingerprint.

Players navigate the culinary similarity space using feedback from successive guesses.

## 24.3 The Culinary Atlas

An interactive network of dishes and their relationships.

Players explore shared ingredients, cooking techniques, transformations and culinary traditions.

## 24.4 The Test Kitchen

Unlimited practice puzzles.

Support filters for:

- Difficulty.
- Culinary tradition.
- Ingredient family.
- Dish type.
- Cooking technique.

## 24.5 Second Helpings

Themed collections such as:

- The Great Dumpling Debate.
- A World of Flatbreads.
- Fermented Things.
- 100 Ways with Potatoes.
- The Many Lives of Chocolate.
- A World of Pancakes.

## 24.6 Ingredient transformations

Show intermediate cooking stages and challenge players to identify the finished dish.

## 24.7 Personal cookbook

Allow players to bookmark discovered dishes and export a personal collection of recipes.

# 25. Developer deliverables

Provide:

- Complete source repository.
- Functional static web application.
- Reproducible data-processing pipeline.
- Documented schemas.
- Ingredient ontology.
- Conversion and alias dictionaries.
- Editorial override mechanisms.
- Similarity calculation implementation.
- Data-quality reporting.
- Puzzle validation and scheduling tools.
- Automated tests.
- GitHub Actions workflows.
- Deployment instructions.
- Recipe ingestion instructions.
- Design tokens and reusable components.
- Documentation for adding, reviewing and publishing new puzzles.

The README must explain how to:

1. Run Ladle locally.
2. Import new recipes.
3. Review parsing problems.
4. Correct ingredient mappings.
5. Enrich dish metadata.
6. Recalculate culinary relationships.
7. Preview candidate puzzles.
8. Approve and schedule puzzles.
9. Build the site.
10. Deploy to GitHub Pages.

# 26. Definition of done

Ladle is ready for its initial public release when:

- Players can complete a daily puzzle entirely within their browser.
- All gameplay is deterministic and reproducible.
- Ingredient fingerprints accurately represent their reference recipes under the documented mass policy.
- Incorrect guesses produce meaningful and comprehensible feedback.
- The recipe library can be expanded without changing application code.
- Daily puzzles are editorially reviewed.
- The game works on desktop and mobile.
- Progress survives browser refreshes.
- No private data or secrets are published.
- Deployment is automated.
- The interface is accessible and visually distinctive.
- The game is enjoyable enough that players want another helping tomorrow.

Above all, Ladle should make people more curious about food.
