"""Parse working ingredient lines without inventing masses for uncertain units."""

import re
import unicodedata
from fractions import Fraction


VULGAR_FRACTIONS = {
    "¼": "1/4", "½": "1/2", "¾": "3/4", "⅓": "1/3", "⅔": "2/3",
    "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8", "⅕": "1/5",
}
NUMBER = r"(?:\d+\s+\d+/\d+|\d+/\d+|\d+\.\d+|\.\d+|\d+)"
RANGE = re.compile(rf"^(?P<low>{NUMBER})(?:\s*(?:-|to)\s*(?P<high>{NUMBER}))?(?![\d./])")
SIGNED_NUMBER = re.compile(r"^\s*-\s*\d")
APPROXIMATE = re.compile(r"^(about|approx(?:imately)?\.?|around|roughly)\s+", re.I)
SIZE = re.compile(r"^(very small|very large|extra large|small|medium sized|medium|large|extra-large)\b[ -]*", re.I)
QUALITATIVE = re.compile(r"^(?:(?:a|an|good|generous|small|large)\s+)*(handful|splash|pinch|knob|drizzle|dash|bunch|sprigs?|thumb[- ]sized(?: piece)?|squeeze)\b(?:\s+of)?\s*", re.I)
PREPARATION_START = re.compile(
    r"^(?:very\s+)?(?:(?:finely|roughly|thinly|coarsely|freshly|thickly)\s+)?"
    r"(?:chopped|sliced|grated|minced|shredded|diced|crushed|ground|"
    r"peeled|softened|melted|drained|rinsed|trimmed|cubed|deseeded|hulled|"
    r"halved|quartered|defrosted|sifted|beaten|heated|hot|cold|ripe|"
    r"skinless|boneless|shelled|rindless)\s+",
    re.I,
)
TRAILING_MODIFIER = re.compile(
    r"^(?:\s*[,;(]|\s+(?:and cut|broken|chopped|sliced|grated|minced|shredded|diced|"
    r"crushed|peeled|softened|melted|drained|rinsed|trimmed|cubed|"
    r"deseeded|halved|quartered|defrosted|sifted|beaten|toasted|"
    r"finely|roughly|thinly|coarsely|stalks|leaves|cut|for|plus|to|"
    r"or|made|at|from|optional|warmed|chilled|seeded|washed|cleaned|"
    r"shelled|torn|crusts removed|mature|crumbled|juiced|and grated|"
    r"cut|thawed|fresh or|well scrubbed|hulled|sieved|soaked|jointed|"
    r"include some|very finely|skinned)\b)",
    re.I,
)
OPTIONAL = re.compile(r"\boptional\b|(?:,\s*|\(\s*)if (?:you )?(?:like|want)\s*\)?$", re.I)
PROCESS = re.compile(r"\bfor (?:greasing|dusting|flouring|rinsing|boiling|brushing the tin|frying|deep[- ]frying)\b", re.I)
PLUS_EXTRA = re.compile(r"\b(?:plus|and) (?:a little |some )?extra\b", re.I)
GARNISH = re.compile(r"\b(?:to serve|to garnish|for garnish|for serving|to decorate)\b", re.I)
PACKAGED_MASS = re.compile(rf"(?P<size>{NUMBER})\s*(?P<unit>kg|g|ml|l)\b", re.I)
IMPERIAL = rf"{NUMBER}\s*(?:fl\s*oz|lb|oz)(?:\s*{NUMBER}\s*oz)?"
DUAL_UNIT = re.compile(rf"^\s*/\s*(?:half\s+pint|(?:{NUMBER}\s*-\s*)?{IMPERIAL}(?:\s*-\s*{IMPERIAL})?)\b\s*", re.I)
METRIC_RANGE = re.compile(rf"^(?P<left>{NUMBER})\s*(?P<leftunit>kg|g|ml|l)\s*/\s*"
                          rf"{IMPERIAL}\s*-\s*(?P<right>{NUMBER})\s*(?P<rightunit>kg|g|ml|l)", re.I)
CITRUS_VOLUME = re.compile(rf"(?P<amount>{NUMBER})\s*(?P<unit>ml|l)\b", re.I)
CITRUS_USE = re.compile(r"^(juice|zest)\s+(?:and\s+(?:juice|zest)\s+)?(?:of\s+)?(.+)", re.I)
CITRUS_NAME = re.compile(r"^(?:an?\s+)?(lemon|lime)s?\b", re.I)
UNIT_PLURAL = {
    "g": ("g", "gram", "grams"), "kg": ("kg", "kilogram", "kilograms"),
    "ml": ("ml", "millilitre", "millilitres", "milliliter", "milliliters"),
    "l": ("l", "litre", "litres", "liter", "liters"),
    "tsp": ("tsp", "tsps", "teaspoon", "teaspoons"),
    "tbsp": ("tbsp", "tbsps", "tbs", "tablespoon", "tablespoons"),
    "cup": ("cup", "cups"), "oz": ("oz", "ounce", "ounces"),
    "lb": ("lb", "lbs", "pound", "pounds"),
    "can": ("tin", "tins", "can", "cans"),
    "pack": ("pack", "packs", "pkt", "pkts", "packet", "packets", "bag", "bags", "carton", "cartons",
             "tub", "tubs", "glass", "glasses", "block", "blocks"),
    "slice": ("slice", "slices", "rasher", "rashers"),
    "clove": ("clove", "cloves"), "head": ("head", "heads"),
    "sprig": ("sprig", "sprigs"), "stalk": ("stalk", "stalks", "stick", "sticks"),
    "leaf": ("leaf", "leaves"), "fillet": ("fillet", "fillets"),
    "sheet": ("sheet", "sheets"), "ball": ("ball", "balls"),
    "pot": ("pot", "pots"), "jar": ("jar", "jars"), "bottle": ("bottle", "bottles"),
    "cube": ("cube", "cubes"),
}
UNIT_NAMES = {alias: unit for unit, aliases in UNIT_PLURAL.items() for alias in aliases}
UNIT = re.compile(r"^(" + "|".join(sorted(UNIT_NAMES, key=len, reverse=True)) + r")\b\.?\s*(?:of\s+)?", re.I)
WORD_QUANTITIES = {"a": "1", "an": "1", "one": "1", "half": "1/2", "a half": "1/2"}
WORD_QUANTITY = re.compile(r"^(a half|half|one|an|a)\b(?:\s+(?:of )?(?:an?\s+))?\s+", re.I)
COUNT_UNITS = set(UNIT_PLURAL) - {"g", "kg", "ml", "l", "tsp", "tbsp", "cup", "oz", "lb"}
PACKAGE_UNITS = {"can", "pack", "pot", "jar", "bottle"}
SIZE_FACTOR = {
    "very small": 0.65, "small": 0.75, "medium": 1, "medium sized": 1,
    "large": 1.25, "very large": 1.45, "extra large": 1.45, "extra-large": 1.45,
}


def unicode_text(value):
    for character, fraction in VULGAR_FRACTIONS.items():
        value = re.sub(rf"(?<=\d){character}", f" {fraction}", value)
        value = value.replace(character, fraction)
    return unicodedata.normalize("NFKC", value).translate(str.maketrans("’‘–—−⁄", "''---/"))


def normalise_name(value):
    value = unicodedata.normalize("NFKD", unicode_text(value).lower())
    value = "".join(character for character in value if not unicodedata.combining(character))
    value = re.sub(r"['’]", "", value)
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", value)).strip()


def fraction_value(text):
    return float(sum(Fraction(part) for part in text.split()))


def read_quantity(text):
    """Return quantity bounds and remaining normalized text."""
    approximate = bool(APPROXIMATE.match(text))
    candidate = APPROXIMATE.sub("", text)
    metric_range = METRIC_RANGE.match(candidate)
    if metric_range:
        units = {"g": (1, "g"), "kg": (1000, "g"), "ml": (1, "ml"), "l": (1000, "ml")}
        left_factor, base_unit = units[metric_range["leftunit"].lower()]
        right_factor, other_base = units[metric_range["rightunit"].lower()]
        if base_unit == other_base:
            minimum = fraction_value(metric_range["left"]) * left_factor
            maximum = fraction_value(metric_range["right"]) * right_factor
            return {
                "text": metric_range.group(), "min": min(minimum, maximum), "max": max(minimum, maximum),
                "approximate": approximate, "reversed": minimum > maximum,
            }, f"{base_unit} {candidate[metric_range.end():]}"
    number = RANGE.match(candidate)
    word = WORD_QUANTITY.match(candidate)
    if not (number or word):
        return None, text
    if number:
        minimum = fraction_value(number["low"])
        maximum = fraction_value(number["high"]) if number["high"] else minimum
        quantity_text = number.group()
        end = number.end()
    else:
        minimum = maximum = fraction_value(WORD_QUANTITIES[word[1].lower()])
        quantity_text = word.group().strip()
        end = word.end()
    return {
        "text": quantity_text, "min": min(minimum, maximum), "max": max(minimum, maximum),
        "approximate": approximate, "reversed": minimum > maximum,
    }, candidate[end:].lstrip()


def extract_packaging(quantity, text):
    """Separate pack multiplier from the ingredient phrase, retaining declared pack mass."""
    if not quantity:
        return None, None, text
    prefix = PACKAGED_MASS.match(text.lstrip("x× "))
    if prefix:
        after_size = DUAL_UNIT.sub("", text.lstrip("x× ")[prefix.end():]).lstrip(" -")
        unit = UNIT.match(after_size)
        if unit and UNIT_NAMES[unit[1].lower()] in PACKAGE_UNITS:
            return UNIT_NAMES[unit[1].lower()], prefix, after_size[unit.end():]
    unit_match = UNIT.match(text)
    if unit_match:
        unit = UNIT_NAMES[unit_match[1].lower()]
        rest = DUAL_UNIT.sub("", text[unit_match.end():])
        package = UNIT.match(rest)
        if unit in {"g", "kg", "ml", "l"} and package and UNIT_NAMES[package[1].lower()] in PACKAGE_UNITS:
            rest = rest[package.end():]
        if unit in PACKAGE_UNITS:
            suffix = re.search(r"[,;(]\s*" + PACKAGED_MASS.pattern + r"\s*\)?\s*$", rest, re.I)
            if suffix:
                return unit, suffix, rest[:suffix.start()]
        return unit, None, rest
    return None, None, text


def resolve_name(candidate, aliases):
    # Prefix transformations are tried in order so "ground coriander" and
    # "cooked rice" retain their distinctions if the ontology defines them.
    candidates = [(candidate, [])]
    for prefix in (SIZE, PREPARATION_START, SIZE, PREPARATION_START):
        for text, modifiers in list(candidates):
            match = prefix.match(text)
            if match:
                candidates.append((text[match.end():].strip(), [*modifiers, match.group().strip()]))
    for text, modifiers in candidates:
        words = list(re.finditer(r"[\w'-]+", text))
        for end_word in reversed(words):
            prefix = text[:end_word.end()]
            identity = aliases.get(normalise_name(prefix))
            remainder = text[end_word.end():].strip()
            if identity and (not remainder or TRAILING_MODIFIER.match(text[end_word.end():])):
                return identity, [*modifiers, *([remainder.lstrip(",; ")] if remainder else [])], normalise_name(prefix)
    return None, [], normalise_name(re.split(r"[,;(]", candidate, maxsplit=1)[0])


def to_grams(quantity, unit, pack_mass, ingredient, policy, size):
    if not quantity:
        return None, "unquantified", "unknown"
    amount = (quantity["min"] + quantity["max"]) / 2
    rules = ingredient.get("conversion_rules", {})
    if pack_mass is not None:
        package_amount = fraction_value(pack_mass["size"])
        package_unit = pack_mass["unit"].lower()
        if package_unit in policy["mass_units"]:
            return amount * package_amount * policy["mass_units"][package_unit], "declared package mass", "estimated"
        if rules.get("density_g_ml"):
            return amount * package_amount * policy["volume_units_ml"][package_unit] * rules["density_g_ml"], "declared package volume", "estimated"
    if unit in policy["mass_units"]:
        confidence = "estimated" if quantity["approximate"] or quantity["min"] != quantity["max"] else "measured"
        return amount * policy["mass_units"][unit], "mass conversion", confidence
    if unit in policy["volume_units_ml"] and rules.get("density_g_ml"):
        return amount * policy["volume_units_ml"][unit] * rules["density_g_ml"], "ingredient density", "estimated"
    household = rules.get("household_g", {})
    count_weight = household.get(unit or "count")
    if count_weight is not None:
        return amount * count_weight * SIZE_FACTOR.get(size, 1), "estimated edible unit", "estimated"
    return None, "no conversion rule", "unknown"


def parse_ingredient(raw, ontology, aliases, overrides=None):
    override = overrides or {}
    text = unicode_text(raw).strip()
    flags = []
    quantity = unit = unit_text = pack_mass = None
    qualitative = QUALITATIVE.match(text)
    citrus = CITRUS_USE.match(text)
    try:
        if SIGNED_NUMBER.match(text):
            flags.append("negative_quantity")
            quantity, rest = read_quantity(text[1:].lstrip())
            if quantity is not None:
                quantity["text"] = "-" + quantity["text"]
                quantity["min"], quantity["max"] = -quantity["max"], -quantity["min"]
            unit, pack_mass, candidate = extract_packaging(quantity, rest)
        elif citrus:
            quantity, rest = read_quantity(citrus[2])
            fruit = CITRUS_NAME.match(rest)
            candidate = f"{fruit[1]} {citrus[1]}" if fruit else text
            stated_volume = CITRUS_VOLUME.search(rest)
            if stated_volume and citrus[1].lower() == "juice":
                quantity, _ = read_quantity(stated_volume["amount"])
                unit = unit_text = stated_volume["unit"].lower()
        elif qualitative:
            unit = qualitative[1].lower()
            unit_text = qualitative.group().strip()
            candidate = text[qualitative.end():]
        else:
            quantity, rest = read_quantity(text)
            unit, pack_mass, candidate = extract_packaging(quantity, rest)
            if unit:
                unit_match = UNIT.match(rest)
                unit_text = unit_match[1] if unit_match else unit
            if quantity and quantity["reversed"]:
                flags.append("reversed_range")
    except (ValueError, ZeroDivisionError):
        flags.append("invalid_quantity")
        candidate = text

    # British sources put some count units after the ingredient, e.g. garlic cloves.
    identity, modifiers, mapping_key = resolve_name(candidate, aliases)
    if not identity and not unit and quantity:
        prefix = re.match(r"^(?:thin|thick)\s+", candidate, re.I)
        infix = re.match(r"^(.+?)\s+(cloves?|fillets?|slices?|rashers?|sprigs?|leaves|stalks?)\b(.*)", candidate, re.I)
        if prefix:
            unit, pack_mass, candidate = extract_packaging(quantity, candidate[prefix.end():])
            identity, modifiers, mapping_key = resolve_name(candidate, aliases)
        elif infix:
            unit = UNIT_NAMES[infix[2].lower()]
            unit_text = infix[2]
            candidate = (infix[1] + infix[3]).strip()
            identity, modifiers, mapping_key = resolve_name(candidate, aliases)
    juiced = re.match(r"^(lemon|lime)s?\s+juiced\b", candidate, re.I)
    if juiced:
        identity, modifiers, mapping_key = resolve_name(f"{juiced[1]} juice", aliases)
    size_match = SIZE.match(candidate)
    size = size_match[1].lower() if size_match else ""
    identity = override.get("id", identity)
    ingredient = ontology["ingredients"].get(identity, {})
    if not identity:
        flags.append("unknown_ingredient")

    has_extra = PLUS_EXTRA.search(text)
    process_only = PROCESS.search(text) and not has_extra
    garnish_only = GARNISH.search(text) and not has_extra
    role = override.get("role", "process" if process_only else "garnish" if garnish_only
                        else ingredient.get("default_role", "main"))
    optional = override.get("optional", bool(OPTIONAL.search(text) and not re.search(r"\bor\b", text, re.I)))
    grams, method, confidence = to_grams(quantity, unit, pack_mass, ingredient, ontology["conversion"], size)
    if "negative_quantity" in flags:
        grams, method, confidence = None, "invalid quantity", "unknown"
    if "grams" in override:
        grams, method = override["grams"], "editorial override"
        confidence = override.get("confidence", "estimated") if grams is not None else "unknown"
    if grams is None and role != "process" and not optional:
        flags.append("unquantified" if quantity is None else "ambiguous_weight")
    include_in_mass = override.get("include_in_mass", not optional and role != "process") and grams is not None
    return {
        "original": raw, "quantity": quantity, "unit": unit_text or unit, "canonical_unit": unit,
        "package_mass": pack_mass["size"] + pack_mass["unit"] if pack_mass else None,
        "id": identity, "name": ingredient.get("name"), "family": ingredient.get("family"),
        "parent": ingredient.get("parent"), "distinctiveness_weight": ingredient.get("distinctiveness_weight"),
        "grams": round(grams, 3) if grams is not None else None, "include_in_mass": include_in_mass,
        "role": role, "optional": optional, "preparation": modifiers, "method": method,
        "confidence": confidence, "quality_flags": flags, "mapping_key": mapping_key,
    }
