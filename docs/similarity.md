# Culinary similarity review

The local preview contains 365 representative recipes. The relationship export compared all 66,430 distinct pairs in dataset `recipes-474c4d00c17e27b4`. It also compared every puzzle’s reference recipe with the entire guess catalogue separately.

`node scripts/export-game.mjs --report data/work/neighbours.json` rebuilds the preview and writes the eight closest neighbours for each dish, their component scores and a summary for each puzzle. Configurable weights, technique and format hierarchies, and temperature cutoffs live in [data/similarity.json](../data/similarity.json).

## How the scores read

| Pair | Similarity | What the comparison captures |
| --- | ---: | --- |
| Shakshuka and huevos rancheros | 22% | Eggs and related formats are useful clues. The two reference recipes have low exact ingredient overlap overall. |
| Jollof rice and vegetable biryani | 32% | A rice base and related techniques signal a plausible guess. |
| Pesto alla genovese and salsa verde | 29% | Both fall in a cluster of herb-heavy sauces with different defining ingredients. |
| Tiramisu and Eton mess trifle | 30% | Sweet, layered formats and some dairy overlap give the player a useful direction. |
| Falafel and hummus | 23% | Chickpeas connect them, while different preparations and formats limit the score. |
| Crème brûlée and crème caramel | 41% | Both are custards with closely related ingredients and technique. |
| Seafood paella and mushroom risotto | 47% | A similar rice-and-liquid structure makes this a close ingredient comparison. The game preserves the distinct dish identities. |
| Shakshuka and tiramisu | 2% | These reference recipes have very little in common. |

Two pairs merit further playtesting. Shakshuka and chicken katsu curry score 27% through mass from the vegetable family and shared simmering and sautéing tags, while the two references share no canonical ingredients. Ceviche and fattoush score 28%, ahead of ceviche and pico de gallo at 21%. Editors can inspect the component scores and use player feedback to decide which technique tags or families need finer granularity.

## Temperature cutoffs

The median pair scores 6.9%. The 90th, 97.5th and 99.9th percentiles are 21.4%, 32.4% and 58.4%. The preview uses the following cutoffs so a genuine near miss reads as Warm fairly early, with stronger similarities reserved for Hot and Sizzling.

| Display score | Feedback |
| --- | --- |
| 0–9% | Freezing |
| 10–19% | Cold |
| 20–34% | Warm |
| 35–54% | Hot |
| 55–100% | Sizzling |

Scores measure recipe similarity. The accepted dish ID determines a solve. The cutoffs are provisional and can be revised with playtest results.
