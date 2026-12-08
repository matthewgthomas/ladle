#!/usr/bin/env python3
"""Build Ladle's private recipe records and a compact analytical projection."""

import argparse
import csv
import hashlib
import json
import math
import re
import tempfile
from collections import Counter, defaultdict
from itertools import chain
from pathlib import Path
from urllib.parse import urlparse

try:
    from .ingredient_parser import normalise_name, parse_ingredient
except ImportError:
    from ingredient_parser import normalise_name, parse_ingredient


ROOT = Path(__file__).resolve().parents[1]
ORIGINAL_RECIPES = ROOT / "data/editorial/original-recipes.json"
SCHEMA_VERSION = 1
INGREDIENT_FIELDS = (
    "id", "name", "family", "parent", "grams", "include_in_mass", "role", "optional",
    "distinctiveness_weight", "confidence",
)
TAG_FIELDS = ("techniques", "formats", "flavours", "culinary_associations", "serving_temperature")
ROLE_IDS = {"main", "seasoning", "garnish", "process"}
TECHNIQUES = {
    "baking": r"\bbak(?:e|es|ed|ing)\b",
    "roasting": r"\broast(?:s|ed|ing)?\b",
    "grilling": r"\bgrill(?:s|ed|ing)?\b",
    "griddling": r"\bgriddl(?:e|es|ed|ing)\b",
    "boiling": r"\bboil(?:s|ed|ing)?\b",
    "simmering": r"\bsimmer(?:s|ed|ing)?\b",
    "poaching": r"\bpoach(?:es|ed|ing)?\b",
    "steaming": r"\bsteam(?:s|ed|ing)?\b",
    "shallow_frying": r"\b(?:pan-fry|shallow.fr(?:y|ies|ied|ying))\b",
    "deep_frying": r"\bdeep.fr(?:y|ies|ied|ying)\b",
    "stir_frying": r"\bstir.fr(?:y|ies|ied|ying)\b",
    "sauteing": r"\b(?:saut[eé](?:ed|ing)?|fr(?:y|ies|ied|ying))\b",
    "blending": r"\b(?:blitz|blend)(?:es|s|ed|ing)?\b",
    "chilling": r"\bchill(?:s|ed|ing)?\b",
    "marinating": r"\bmarinat(?:e|es|ed|ing)\b",
    "fermentation": r"\bferment(?:s|ed|ing|ation)?\b",
    "emulsification": r"\bemulsif(?:y|ies|ied|ying|ication)\b",
    "braising": r"\bbrais(?:e|es|ed|ing)\b",
}
FORMATS = {
    "soup": r"\bsoup\b", "stew": r"\bstew\b", "salad": r"\bsalad\b",
    "dumpling": r"\bdumplings?\b", "flatbread": r"\bflatbreads?\b",
    "custard": r"\bcustard\b", "noodle_dish": r"\bnoodles?\b",
    "rice_dish": r"\b(?:rice|risotto)\b", "pancake": r"\bpancakes?\b",
    "sauce": r"\bsauce\b", "dip": r"\bdip\b", "bread": r"\bbread\b",
    "cake": r"\bcakes?\b", "pasta": r"\b(?:pasta|spaghetti|lasagna|lasagne)\b",
    "pie": r"\b(?:pie|tart)\b", "casserole": r"\bcasserole\b",
    "biscuit": r"\b(?:biscuit|cookie)s?\b", "sandwich": r"\bsandwich(?:es)?\b",
}


def read_json(path):
    with Path(path).open(encoding="utf-8") as stream:
        return json.load(stream)


def write_json(path, value, compact=False):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as file:
        temporary_path = Path(file.name)
        try:
            options = {"separators": (",", ":")} if compact else {"indent": 2}
            json.dump(value, file, ensure_ascii=False, allow_nan=False, **options)
            file.write("\n")
            file.flush()
            temporary_path.replace(path)
        except Exception:
            temporary_path.unlink(missing_ok=True)
            raise


def csv_rows(path, required):
    with Path(path).open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        missing = set(required) - set(reader.fieldnames or [])
        if missing:
            raise ValueError(f"{path.name} needs columns: {', '.join(sorted(missing))}")
        for row in reader:
            if None in row or any(row[field] is None for field in required):
                raise ValueError(f"Malformed CSV record in {path.name}, line {reader.line_num}")
            yield row


def available_recipe_rows(source, originals=()):
    rows = {}
    imported = csv_rows(source / "recipes.csv", ("id", "name"))
    for row in chain(imported, originals):
        identity = row["id"].strip()
        if not identity.isdigit() or identity in rows or not row["name"].strip():
            raise ValueError(f"Invalid or duplicate source recipe ID {identity!r}")
        rows[identity] = row
    return rows


def source_provenance(source, source_id):
    directory = source / "recipes-txt"
    for filename in (f"{int(source_id):05d}.txt", f"{source_id}.txt"):
        path = directory / filename
        if path.exists():
            with path.open(encoding="utf-8-sig", errors="replace") as stream:
                for line_number, line in enumerate(stream):
                    if line_number >= 12 or not line.strip():
                        break
                    if line.startswith("Source: "):
                        url = line.removeprefix("Source: ").strip()
                        return url if valid_url(url) else None
    return None


def valid_url(url):
    parsed = urlparse(url)
    return parsed.scheme in {"http", "https"} and bool(parsed.hostname) and not parsed.username


def finite_positive(value):
    return type(value) in {int, float} and math.isfinite(value) and value > 0


def build_aliases(ontology, overrides):
    if ontology.get("schema_version") != SCHEMA_VERSION:
        raise ValueError("Unsupported ontology schema version")
    parents = ontology["parents"]
    families = ontology["families"]
    for identity, row in parents.items():
        if row["family"] not in families:
            raise ValueError(f"Unknown parent family on {identity}")
        lineage = {identity}
        while row.get("parent"):
            identity = row["parent"]
            if identity not in parents or identity in lineage:
                raise ValueError(f"Invalid ontology hierarchy at {identity}")
            lineage.add(identity)
            row = parents[identity]

    aliases = {}
    for identity, entry in ontology["ingredients"].items():
        if not re.fullmatch(r"[a-z0-9_]+", identity):
            raise ValueError(f"Invalid ingredient ID {identity!r}")
        if entry["family"] not in families or (entry.get("parent") and entry["parent"] not in parents):
            raise ValueError(f"Unknown ingredient family or parent for {identity}")
        if entry.get("default_role", "main") not in ROLE_IDS:
            raise ValueError(f"Unknown culinary role for {identity}")
        if "distinctiveness_weight" in entry and not finite_positive(entry["distinctiveness_weight"]):
            raise ValueError(f"Invalid distinctive ingredient weight for {identity}")
        conversion = entry.get("conversion_rules", {})
        values = list(conversion.get("household_g", {}).values())
        if "density_g_ml" in conversion:
            values.append(conversion["density_g_ml"])
        if any(not finite_positive(value) for value in values):
            raise ValueError(f"Invalid conversion rule for {identity}")
        for name in [entry["name"], *entry.get("aliases", [])]:
            key = normalise_name(name)
            existing = aliases.get(key)
            if not key or (existing and existing != identity):
                raise ValueError(f"Ingredient alias conflict for {name!r}: {existing}, {identity}")
            aliases[key] = identity

    for raw, identity in overrides.get("aliases", {}).items():
        if identity not in ontology["ingredients"] or not normalise_name(raw):
            raise ValueError(f"Invalid alias override for {raw!r}: {identity!r}")
        aliases[normalise_name(raw)] = identity

    for line_id, correction in overrides.get("lines", {}).items():
        if set(correction) - {"id", "grams", "role", "optional", "include_in_mass", "confidence", "note"}:
            raise ValueError(f"Unknown override field on ingredient line {line_id}")
        if "id" in correction and correction["id"] not in ontology["ingredients"]:
            raise ValueError(f"Unknown canonical ingredient in override for line {line_id}")
        if "grams" in correction and correction["grams"] is not None and not finite_positive(correction["grams"]):
            raise ValueError(f"Invalid gram override for line {line_id}")
        if "role" in correction and correction["role"] not in ROLE_IDS:
            raise ValueError(f"Invalid culinary role for line {line_id}")
        if "confidence" in correction and correction["confidence"] not in {"measured", "estimated", "reviewed"}:
            raise ValueError(f"Invalid weight confidence for line {line_id}")
        for flag in ("optional", "include_in_mass"):
            if flag in correction and type(correction[flag]) is not bool:
                raise ValueError(f"{flag} must be boolean on ingredient line {line_id}")
    return aliases


def tag_list(row, field):
    values = row.get(field, [])
    if not isinstance(values, list) or any(not isinstance(value, str) or not value.strip() for value in values):
        raise ValueError(f"{row['id']}: {field} must contain non-empty strings")
    if len(set(values)) != len(values):
        raise ValueError(f"{row['id']}: {field} contains a duplicate")
    return values


def validate_selection(selection, raw_recipes):
    if not isinstance(selection, dict) or not isinstance(selection.get("dishes"), list) or not selection["dishes"]:
        raise ValueError("Selection needs a non-empty dishes array")
    dish_ids = set()
    source_owners = {}
    names = {}
    for dish in selection["dishes"]:
        identity = dish.get("id", "")
        if not re.fullmatch(r"[a-z0-9]+(?:[-_][a-z0-9]+)*", identity) or identity in dish_ids:
            raise ValueError(f"Invalid or duplicate dish ID {identity!r}")
        dish_ids.add(identity)
        name = dish.get("name", "")
        if not isinstance(name, str) or not normalise_name(name):
            raise ValueError(f"{identity}: missing dish name")
        for field in (*TAG_FIELDS, "aliases"):
            tag_list(dish, field)
        for value in [name, *dish.get("aliases", [])]:
            normalised = normalise_name(value)
            if not normalised:
                raise ValueError(f"{identity}: invalid dish alias {value!r}")
            owner = names.setdefault(normalised, identity)
            if owner != identity:
                raise ValueError(f"Dish alias collision for {value!r}: {owner}, {identity}")
        recipe_ids = dish.get("source_ids")
        if not isinstance(recipe_ids, list) or not recipe_ids:
            raise ValueError(f"{identity}: source_ids must name at least one recipe")
        recipe_ids = list(map(str, recipe_ids))
        if len(set(recipe_ids)) != len(recipe_ids):
            raise ValueError(f"{identity}: duplicate recipe variant")
        if str(dish.get("representative_source_id", recipe_ids[0])) not in recipe_ids:
            raise ValueError(f"{identity}: representative source must be one of source_ids")
        for source_id in recipe_ids:
            if source_id not in raw_recipes:
                raise ValueError(f"{identity}: source recipe {source_id} not found")
            owner = source_owners.setdefault(source_id, identity)
            if owner != identity:
                raise ValueError(f"Recipe {source_id} is assigned to both {owner} and {identity}")
        if dish.get("source_url") and not valid_url(dish["source_url"]):
            raise ValueError(f"{identity}: invalid attribution URL")
    return source_owners


def known_tags(text, vocabulary, maximum):
    scores = [(tag, len(re.findall(pattern, text, re.I))) for tag, pattern in vocabulary.items()]
    return [tag for tag, count in sorted(scores, key=lambda entry: -entry[1])[:maximum] if count]


def read_source_rows(source, selected):
    ingredients, methods = defaultdict(list), defaultdict(list)
    recipe_ingredient_ids, method_recipes, txt_sources = set(), set(), set()
    counts = Counter()
    ingredient_ids = set()
    for row in csv_rows(source / "ingredients.csv", ("ingredient_id", "recipe_id", "ingredient")):
        line_id, source_id = row["ingredient_id"], row["recipe_id"]
        if not line_id or line_id in ingredient_ids:
            raise ValueError(f"Duplicate or missing ingredient line ID {line_id!r}")
        ingredient_ids.add(line_id)
        counts["ingredient_lines"] += 1
        recipe_ingredient_ids.add(source_id)
        if source_id in selected:
            ingredients[source_id].append(row)

    method_file = source / "methods.csv"
    if method_file.exists():
        for row in csv_rows(method_file, ("step_id", "recipe_id", "step")):
            counts["method_lines"] += 1
            source_id = row["recipe_id"]
            method_recipes.add(source_id)
            if source_id in selected:
                methods[source_id].append(row)
    for path in (source / "recipes-txt").glob("*.txt"):
        if path.stem.isdigit():
            txt_sources.add(str(int(path.stem)))
    counts.update({
        "recipes_with_ingredients": len(recipe_ingredient_ids),
        "recipes_with_methods": len(method_recipes),
        "recipe_text_files": len(txt_sources),
    })
    return ingredients, methods, dict(counts)


def recipe_record(dish, raw, lines, methods, ontology, aliases, overrides, source):
    source_id = raw["id"]
    quantities = []
    for line in lines:
        line_id = line["ingredient_id"]
        correction = overrides.get("lines", {}).get(line_id)
        ingredient = parse_ingredient(line["ingredient"], ontology, aliases, correction)
        ingredient.update({"source_ingredient_id": line_id, "override_note": correction.get("note") if correction else None})
        quantities.append(ingredient)

    ingredient_mass = round(sum(row["grams"] or 0 for row in quantities), 3)
    theoretical_mass = round(sum(row["grams"] or 0 for row in quantities if row["include_in_mass"]), 3)
    included = [row for row in quantities if row["id"] and row["include_in_mass"]]
    included_mass = round(sum(row["grams"] for row in included), 3)
    unmapped_mass = round(theoretical_mass - included_mass, 3)
    unquantified_main = [row for row in quantities if row["role"] == "main" and not row["optional"] and not row["grams"]]
    main_coverage = 1 - len(unquantified_main) / max(1, sum(row["role"] == "main" and not row["optional"] for row in quantities))

    flags = sorted({flag for row in quantities for flag in row["quality_flags"]})
    source_methods = sorted(methods, key=lambda step: (int(step["step_id"]) if step["step_id"].isdigit() else math.inf, step["step_id"]))
    techniques = dish.get("techniques") or known_tags(" ".join(row["step"] for row in source_methods), TECHNIQUES, 2)
    formats = dish.get("formats") or known_tags(dish["name"], FORMATS, 2)
    flavours = dish.get("flavours", [])
    if not included_mass:
        flags.append("no_canonical_mass")
    if not techniques:
        flags.append("missing_techniques")
    if not formats:
        flags.append("missing_formats")
    if not flavours:
        flags.append("missing_flavours")
    by_ingredient = Counter()
    for row in included:
        by_ingredient[row["id"]] += row["grams"]

    is_representative = source_id == str(dish.get("representative_source_id", dish["source_ids"][0]))
    source_url = dish.get("source_url") if is_representative else None
    if not source_url and not isinstance(raw.get("ingredients"), list):
        source_url = source_provenance(source, source_id)
    return {
        "id": f"recipe-{source_id}", "dish_id": dish["id"], "source_id": source_id,
        "source_url": source_url,
        "source_rights": dish.get("source_rights", "unconfirmed") if is_representative else "unconfirmed",
        "source_title": raw["name"],
        "servings": raw.get("serves"), "source_metadata": raw, "source_methods": source_methods,
        "ingredients": quantities, "techniques": techniques, "formats": formats, "flavours": flavours,
        "metadata_provenance": {"techniques": "editorial" if dish.get("techniques") else "method inference",
                                "formats": "editorial" if dish.get("formats") else "title inference",
                                "flavours": "editorial" if flavours else "unavailable"},
        "raw_ingredient_mass_g": ingredient_mass, "included_ingredient_mass_g": included_mass,
        "mass_policy": "estimated edible weight before preparation; excludes optional, process-only and unquantified lines",
        "quality_flags": flags, "review_status": dish.get("review_status", "draft"),
        "quality": {
            "ingredient_count": len({row["id"] for row in quantities if row["id"] and row["role"] != "process"}),
            "included_ingredient_count": len(by_ingredient),
            "weight_completeness": round(sum(row["include_in_mass"] and bool(row["id"]) for row in quantities)
                                         / max(1, sum(not row["optional"] and row["role"] != "process" for row in quantities)), 4),
            "major_ingredient_weight_completeness": round(main_coverage, 4),
            "dominant_fraction": round(max(by_ingredient.values(), default=0) / included_mass, 4) if included_mass else None,
            "ingredient_families": sorted({row["family"] for row in included}),
            "unmapped_mass_g": unmapped_mass,
        },
    }


def compact_recipe(recipe):
    public = {field: recipe[field] for field in (
        "id", "dish_id", "source_id", "source_url", "source_rights", "techniques", "formats",
        "flavours", "included_ingredient_mass_g", "mass_policy", "review_status", "quality_flags",
    )}
    public["ingredients"] = [
        {field: row[field] for field in INGREDIENT_FIELDS} for row in recipe["ingredients"] if row["id"]
    ]
    return public


def report_quality(raw_recipes, source_counts, dishes, recipes, overrides):
    mapping_issues, weight_issues = defaultdict(Counter), []
    candidate_metrics = []
    source_names = defaultdict(list)
    for source_id, raw in raw_recipes.items():
        source_names[normalise_name(raw["name"])].append(source_id)
    source_lookup = {}
    applied_overrides = set()
    for recipe in recipes:
        source_lookup[recipe["id"]] = recipe
        for row in recipe["ingredients"]:
            if "unknown_ingredient" in row["quality_flags"] and row["role"] != "process":
                mapping_issues[row["mapping_key"]][recipe["source_id"]] += 1
            if set(row["quality_flags"]) - {"unknown_ingredient"}:
                weight_issues.append({
                    "source_id": recipe["source_id"], "ingredient_id": row["source_ingredient_id"],
                    "original": row["original"], "flags": row["quality_flags"],
                })
            if row["source_ingredient_id"] in overrides.get("lines", {}):
                applied_overrides.add(row["source_ingredient_id"])
    for dish in dishes:
        recipe = source_lookup[dish["representative_recipe_id"]]
        candidate_metrics.append({
            "dish_id": dish["id"], "recipe_id": recipe["id"], "puzzle_eligible": dish["puzzle_eligible"],
            "guess_eligible": dish["guess_eligible"], "metadata_provenance": recipe["metadata_provenance"],
            **recipe["quality"],
        })
    return {
        "schema_version": SCHEMA_VERSION,
        "library": {"recipes": len(raw_recipes), **source_counts,
                    "duplicate_source_titles": {name: ids for name, ids in sorted(source_names.items()) if len(ids) > 1}},
        "selected_dishes": len(dishes), "selected_recipes": len(recipes),
        "playable_guesses": sum(dish["guess_eligible"] for dish in dishes),
        "candidate_puzzles": sum(dish["puzzle_eligible"] for dish in dishes),
        "unknown_ingredients": [
            {"key": key, "count": sum(sources.values()), "source_ids": sorted(sources, key=int)}
            for key, sources in sorted(mapping_issues.items(), key=lambda item: (-sum(item[1].values()), item[0]))
        ],
        "ambiguous_or_unquantified": weight_issues,
        "missing_metadata": [
            {"recipe_id": recipe["id"], "fields": [flag.removeprefix("missing_") for flag in recipe["quality_flags"] if flag.startswith("missing_")]}
            for recipe in recipes if any(flag.startswith("missing_") for flag in recipe["quality_flags"])
        ],
        "dish_variants": {dish["id"]: dish["recipe_ids"] for dish in dishes if len(dish["recipe_ids"]) > 1},
        "unused_line_overrides": sorted(set(overrides.get("lines", {})) - applied_overrides),
        "recipe_metrics": candidate_metrics,
    }


def build_dataset(source, selection, ontology, overrides=None, originals=()):
    source = Path(source)
    overrides = overrides or {}
    aliases = build_aliases(ontology, overrides)
    raw_recipes = available_recipe_rows(source, originals)
    selected = validate_selection(selection, raw_recipes)
    original_ids = {identity for identity in selected if isinstance(raw_recipes[identity].get("ingredients"), list)}
    lines, methods, counts = read_source_rows(source, selected.keys() - original_ids)
    for identity in original_ids:
        lines[identity] = [
            {"ingredient_id": f"original-{identity}-{number}", "ingredient": ingredient}
            for number, ingredient in enumerate(raw_recipes[identity]["ingredients"], start=1)
        ]
    dishes, recipes = [], []
    for entry in sorted(selection["dishes"], key=lambda dish: dish["id"]):
        source_ids = [str(recipe_id) for recipe_id in entry["source_ids"]]
        representative_id = str(entry.get("representative_source_id", source_ids[0]))
        editions = [
            recipe_record(entry, raw_recipes[identity], lines[identity], methods[identity],
                          ontology, aliases, overrides, source)
            for identity in source_ids
        ]
        representative = next(recipe for recipe in editions if recipe["source_id"] == representative_id)
        quality = representative["quality"]
        guess_eligible = entry.get("guess_eligible", True) and representative["included_ingredient_mass_g"] > 0
        mass_coverage = quality["unmapped_mass_g"] <= representative["included_ingredient_mass_g"] * 0.1
        puzzle_eligible = bool(
            entry.get("puzzle_eligible", False) and guess_eligible and mass_coverage
            and quality["included_ingredient_count"] >= 2
            and quality["major_ingredient_weight_completeness"] >= 0.8
            and not ({"negative_quantity", "invalid_quantity"} & set(representative["quality_flags"]))
        )
        dish = {
            "id": entry["id"], "name": entry["name"], "aliases": entry.get("aliases", []),
            "representative_recipe_id": representative["id"], "recipe_ids": [recipe["id"] for recipe in editions],
            "techniques": representative["techniques"], "formats": representative["formats"],
            "flavours": representative["flavours"], "culinary_associations": entry.get("culinary_associations", []),
            "serving_temperature": entry.get("serving_temperature", []),
            "guess_eligible": bool(guess_eligible), "puzzle_eligible": puzzle_eligible,
            "review_status": representative["review_status"],
        }
        dishes.append(dish)
        recipes.extend(editions)

    projection = {"schema_version": SCHEMA_VERSION, "dishes": dishes, "recipes": [compact_recipe(recipe) for recipe in recipes]}
    fingerprint = hashlib.sha256(json.dumps(projection, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:16]
    projection["dataset_version"] = f"recipes-{fingerprint}"
    return projection, {"schema_version": SCHEMA_VERSION, "recipes": recipes}, report_quality(raw_recipes, counts, dishes, recipes, overrides)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT / "recipes", help="Directory with supplied recipe CSVs")
    parser.add_argument("--selection", type=Path, default=ROOT / "data/editorial/dishes.json")
    parser.add_argument("--ontology", type=Path, default=ROOT / "data/ontology.json")
    parser.add_argument("--overrides", type=Path, default=ROOT / "data/overrides/ingredients.json")
    parser.add_argument("--output", type=Path, default=ROOT / "data/work", help="Private working output directory")
    parser.add_argument("--projection", type=Path, help="Override compact analytical projection output path")
    args = parser.parse_args(argv)
    try:
        overrides = read_json(args.overrides) if args.overrides.exists() else {}
        projection, working, quality = build_dataset(
            args.source, read_json(args.selection), read_json(args.ontology), overrides, read_json(ORIGINAL_RECIPES),
        )
        write_json(args.output / "recipes.json", working)
        write_json(args.output / "quality.json", quality)
        write_json(args.projection or args.output / "projection.json", projection, compact=True)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"Ingestion failed: {error}\n")
    print(f"Processed {quality['selected_recipes']} recipes for {quality['selected_dishes']} dishes from {quality['library']['recipes']} source recipes.")
    print(f"Review {args.output / 'quality.json'} for unmapped ingredients, mass estimates and candidate quality.")


if __name__ == "__main__":
    main()
