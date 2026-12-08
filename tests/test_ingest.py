"""Regression coverage for ingredient parsing and private recipe imports."""

import tempfile
import unittest
from pathlib import Path

from scripts.ingredient_parser import parse_ingredient
from scripts.ingest import ROOT, build_aliases, build_dataset, read_json, write_json


ONTOLOGY = read_json(ROOT / "data/ontology.json")
ALIASES = build_aliases(ONTOLOGY, {})


class IngredientParsingTests(unittest.TestCase):
    def parse(self, line, override=None):
        return parse_ingredient(line, ONTOLOGY, ALIASES, override)

    def test_exact_metric_mass_and_preparation(self):
        row = self.parse("250g tomatoes, finely chopped")
        self.assertEqual(row["id"], "tomato")
        self.assertEqual(row["grams"], 250)
        self.assertEqual(row["confidence"], "measured")
        self.assertEqual(row["preparation"], ["finely chopped"])
        self.assertEqual(row["original"], "250g tomatoes, finely chopped")

    def test_fractions_and_density(self):
        row = self.parse("1½ teaspoons ground cumin")
        self.assertEqual(row["quantity"]["min"], 1.5)
        self.assertEqual(row["canonical_unit"], "tsp")
        self.assertEqual(row["id"], "cumin")
        self.assertEqual(row["grams"], 3.225)
        flour = self.parse("1 tbsp plain flour")
        oil = self.parse("1 tbsp olive oil")
        self.assertLess(flour["grams"], oil["grams"])
        self.assertEqual(self.parse("2 1/4 teaspoons ground cumin")["quantity"]["max"], 2.25)

    def test_mixed_unit_and_metric_ranges(self):
        row = self.parse("200–250ml stock")
        self.assertEqual(row["quantity"]["min"], 200)
        self.assertEqual(row["quantity"]["max"], 250)
        self.assertEqual(row["grams"], 227.25)
        mixed = self.parse("900g/2lb - 1kg/2lb 4oz chicken wings")
        self.assertEqual(mixed["grams"], 950)
        self.assertEqual(mixed["id"], "chicken_wing")
        self.assertEqual(mixed["confidence"], "estimated")

    def test_pack_sizes_and_household_quantities(self):
        self.assertEqual(self.parse("1 tin chopped tomatoes, 400g")["grams"], 400)
        self.assertEqual(self.parse("2 x 400ml cans coconut milk")["grams"], 808)
        self.assertEqual(self.parse("2 cloves garlic, finely chopped")["grams"], 8)
        self.assertEqual(self.parse("2 medium onions")["grams"], 220)
        self.assertEqual(self.parse("2 aubergines cut into slices")["grams"], 580)

    def test_fresh_and_dry_ingredients_remain_distinct(self):
        self.assertEqual(self.parse("4g fresh coriander")["id"], "fresh_coriander")
        self.assertEqual(self.parse("4g ground coriander")["id"], "ground_coriander")
        self.assertEqual(self.parse("1 aubergine")["id"], self.parse("1 eggplant")["id"])
        self.assertNotEqual(self.parse("200g rice")["id"], self.parse("200g cooked rice")["id"])

    def test_unknown_and_unquantified_ingredients_are_retained(self):
        herb = self.parse("A handful of parsley")
        self.assertEqual(herb["id"], "parsley")
        self.assertIsNone(herb["grams"])
        self.assertIn("unquantified", herb["quality_flags"])
        mystery = self.parse("200g nameless ingredient")
        self.assertIsNone(mystery["id"])
        self.assertEqual(mystery["grams"], 200)
        self.assertIn("unknown_ingredient", mystery["quality_flags"])
        salt = self.parse("Salt, to taste")
        self.assertEqual(salt["id"], "salt")
        self.assertIsNone(salt["grams"])

    def test_processing_and_optional_exclusions(self):
        self.assertTrue(self.parse("100g butter, plus extra for greasing")["include_in_mass"])
        process = self.parse("500ml water for boiling")
        self.assertEqual(process["role"], "process")
        self.assertFalse(process["include_in_mass"])
        chilli = self.parse("1 Scotch bonnet chilli (optional)")
        self.assertTrue(chilli["optional"])
        self.assertFalse(chilli["include_in_mass"])

    def test_negative_and_invalid_quantities_are_flagged(self):
        invalid = self.parse("-250g tomatoes")
        self.assertIsNone(invalid["grams"])
        self.assertEqual(invalid["quantity"]["min"], -250)
        self.assertIn("negative_quantity", invalid["quality_flags"])
        self.assertIn("invalid_quantity", self.parse("1/0 tsp cumin")["quality_flags"])

    def test_citrus_uses_yield_or_the_stated_volume(self):
        self.assertAlmostEqual(self.parse("juice ½ lemon")["grams"], 20)
        self.assertAlmostEqual(self.parse("juice 8 limes (250ml/9fl oz), plus extra wedges to serve")["grams"], 257.5)
        self.assertEqual(self.parse("½ lemon juiced")["id"], "lemon_juice")


class DatasetTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.source = Path(self.directory.name)
        (self.source / "recipes.csv").write_text(
            "id,name,serves\n1,Tomato eggs,Serves 2\n2,Tomato eggs,Serves 4\n",
            encoding="utf-8",
        )
        (self.source / "ingredients.csv").write_text(
            "ingredient_id,recipe_id,ingredient\n1,1,250g tomatoes\n2,1,2 eggs\n"
            "3,1,unidentified herb\n4,2,2 tins cherry tomatoes\n5,2,4 eggs\n",
            encoding="utf-8",
        )
        (self.source / "methods.csv").write_text(
            "step_id,recipe_id,step\n1,1,Simmer and poach.\n1,2,Bake.\n",
            encoding="utf-8",
        )
        (self.source / "recipes-txt").mkdir()
        (self.source / "recipes-txt/00001.txt").write_text(
            "Private recipe title\nSource: https://example.test/eggs\n\nPrivate content\n",
            encoding="utf-8",
        )
        self.selection = {"dishes": [{
            "id": "tomato-eggs", "name": "Tomato eggs", "aliases": ["Eggs with tomato"],
            "source_ids": ["1", "2"], "representative_source_id": "1", "puzzle_eligible": True,
        }]}
        self.overrides = {"lines": {"3": {"id": "basil", "grams": 12, "note": "Use weighed serving."}}}

    def test_import_is_reproducible_and_preserves_variants(self):
        first = build_dataset(self.source, self.selection, ONTOLOGY, self.overrides)
        second = build_dataset(self.source, self.selection, ONTOLOGY, self.overrides)
        self.assertEqual(first, second)
        projection, working, quality = first
        self.assertEqual(projection["dishes"][0]["recipe_ids"], ["recipe-1", "recipe-2"])
        self.assertEqual(projection["dishes"][0]["representative_recipe_id"], "recipe-1")
        self.assertEqual(quality["library"]["duplicate_source_titles"], {"tomato eggs": ["1", "2"]})
        self.assertEqual(projection["recipes"][0]["source_url"], "https://example.test/eggs")
        self.assertEqual(working["recipes"][0]["ingredients"][2]["override_note"], "Use weighed serving.")
        self.assertEqual(projection["recipes"][0]["ingredients"][2]["grams"], 12)
        self.assertEqual(projection["recipes"][0]["ingredients"][2]["id"], "basil")
        self.assertEqual(projection["recipes"][0]["techniques"], ["simmering", "poaching"])
        self.assertEqual(projection["recipes"][0]["source_rights"], "unconfirmed")
        self.assertNotIn("source_methods", projection["recipes"][0])
        self.assertNotIn("original", projection["recipes"][0]["ingredients"][2])
        path = self.source / "projection.json"
        write_json(path, projection, compact=True)
        self.assertEqual(read_json(path), projection)

    def test_representative_clearance_does_not_extend_to_variants(self):
        self.selection["dishes"][0]["source_rights"] = "permission-confirmed"
        projection, _, _ = build_dataset(self.source, self.selection, ONTOLOGY)
        self.assertEqual([recipe["source_rights"] for recipe in projection["recipes"]],
                         ["permission-confirmed", "unconfirmed"])

    def test_original_recipe_can_supply_a_playable_reference(self):
        originals = [{"id": "3", "name": "Ladle toast", "ingredients": ["80g bread", "20g butter"]}]
        self.selection["dishes"].append({
            "id": "toast", "name": "Toast", "source_ids": ["3"], "representative_source_id": "3",
            "source_rights": "approved", "formats": ["bread"], "techniques": ["grilling"],
        })
        projection, _, _ = build_dataset(self.source, self.selection, ONTOLOGY, originals=originals)
        recipe = next(row for row in projection["recipes"] if row["id"] == "recipe-3")
        self.assertEqual(recipe["source_rights"], "approved")
        self.assertIsNone(recipe["source_url"])
        self.assertEqual(recipe["included_ingredient_mass_g"], 100)
        self.assertTrue(projection["dishes"][0]["guess_eligible"])

        originals[0]["id"] = "1"
        with self.assertRaisesRegex(ValueError, "duplicate source recipe ID"):
            build_dataset(self.source, self.selection, ONTOLOGY, originals=originals)

    def test_alias_conflicts_and_broken_references_fail(self):
        self.selection["dishes"].append({
            "id": "other", "name": "Óther", "aliases": ["Eggs With Tomato"], "source_ids": ["2"],
        })
        with self.assertRaisesRegex(ValueError, "alias collision"):
            build_dataset(self.source, self.selection, ONTOLOGY)
        self.selection["dishes"].pop()
        self.selection["dishes"][0]["representative_source_id"] = "3"
        with self.assertRaisesRegex(ValueError, "representative source"):
            build_dataset(self.source, self.selection, ONTOLOGY)

    def test_override_validation_rejects_unknown_id_and_negative_weight(self):
        with self.assertRaisesRegex(ValueError, "Unknown canonical ingredient"):
            build_dataset(self.source, self.selection, ONTOLOGY, {"lines": {"3": {"id": "missing"}}})
        with self.assertRaisesRegex(ValueError, "Invalid gram override"):
            build_dataset(self.source, self.selection, ONTOLOGY, {"lines": {"3": {"grams": -10}}})

    def test_unknowns_lower_quality_even_when_a_guess_is_possible(self):
        projection, working, quality = build_dataset(self.source, self.selection, ONTOLOGY)
        self.assertTrue(projection["dishes"][0]["guess_eligible"])
        self.assertFalse(projection["dishes"][0]["puzzle_eligible"])
        self.assertEqual(len(working["recipes"][0]["ingredients"]), 3)
        self.assertEqual(len(projection["recipes"][0]["ingredients"]), 2)
        self.assertEqual(quality["unknown_ingredients"][0]["key"], "unidentified herb")


if __name__ == "__main__":
    unittest.main()
