const defaults = {
  algorithmVersion: 'ladle-similarity-1',
  dimensions: { ingredients: 0.55, technique: 0.20, format: 0.15, flavour: 0.10 },
  ingredientMeasures: { exactIngredient: 0.50, familyIngredient: 0.25, distinctiveIngredient: 0.25 },
  idfCap: 3,
  incidentalWeights: { seasoning: 0.45, garnish: 0.25, optional: 0.35 },
  liquidMassWeights: { water: 0.30, stock: 0.55 },
  techniqueParents: {},
  formatParents: {},
  hierarchyCredit: 0.4,
  thresholds: { cold: 10, warm: 20, hot: 35, sizzling: 55 },
};

function sum(values) {
  return Array.from(values).reduce((total, value) => total + value, 0);
}

function increment(vector, key, amount) {
  vector.set(key, (vector.get(key) ?? 0) + amount);
}

function normalize(vector) {
  const mass = sum(vector.values());
  return new Map([...vector].map(([key, value]) => [key, value / mass]));
}

export function weightedJaccard(left, right) {
  let overlap = 0;
  let coverage = 0;
  const keys = [...new Set([...left.keys(), ...right.keys()])].sort();
  for (const key of keys) {
    const a = left.get(key) ?? 0;
    const b = right.get(key) ?? 0;
    overlap += Math.min(a, b);
    coverage += Math.max(a, b);
  }
  return coverage > 0 ? overlap / coverage : null;
}

function weightedAverage(values, weights) {
  const available = Object.keys(weights).filter(key => values[key] != null && weights[key] > 0);
  const weight = sum(available.map(key => weights[key]));
  return weight ? sum(available.map(key => weights[key] * values[key])) / weight : null;
}

function analyticalIngredients(recipe) {
  return (recipe?.ingredients ?? []).filter(ingredient => ingredient.id && ingredient.role !== 'process');
}

export function selectReferenceCorpus(analytical) {
  const recipes = new Map(analytical.recipes.map(recipe => [String(recipe.id), recipe]));
  return analytical.dishes.map(dish => recipes.get(String(dish.representative_recipe_id))).filter(Boolean);
}

export function createSimilarityContext(corpus, configuration = {}) {
  const config = {
    ...defaults,
    ...configuration,
    dimensions: { ...defaults.dimensions, ...configuration.dimensions },
    ingredientMeasures: { ...defaults.ingredientMeasures, ...configuration.ingredientMeasures },
    incidentalWeights: { ...defaults.incidentalWeights, ...configuration.incidentalWeights },
    liquidMassWeights: { ...defaults.liquidMassWeights, ...configuration.liquidMassWeights },
    thresholds: { ...defaults.thresholds, ...configuration.thresholds },
  };
  const validWeights = weights => Object.values(weights).every(weight => Number.isFinite(weight) && weight >= 0);
  const measures = config.ingredientMeasures;
  if (!validWeights(config.dimensions) || !(config.dimensions.ingredients > 0)
    || !validWeights(measures) || !(sum(Object.values(measures)) > 0)
    || !validWeights(config.incidentalWeights) || !validWeights(config.liquidMassWeights)
    || !validWeights(config.ingredientWeights ?? {}) || !Number.isFinite(config.idfCap) || config.idfCap < 1
    || !Number.isFinite(config.hierarchyCredit) || config.hierarchyCredit < 0 || config.hierarchyCredit > 1) {
    throw new Error('Similarity weights must be finite and non-negative, with a positive ingredient weight.');
  }
  const thresholds = ['cold', 'warm', 'hot', 'sizzling'].map(level => config.thresholds[level]);
  if (thresholds.some((threshold, index) => !Number.isInteger(threshold) || threshold <= (thresholds[index - 1] ?? 0) || threshold > 100)) {
    throw new Error('Temperature cutoffs must be increasing whole percentages between 1 and 100.');
  }
  const occurrences = new Map();
  const dishes = new Map();
  for (const recipe of corpus) {
    const dishId = recipe.dish_id ?? recipe.id;
    const ids = dishes.get(dishId) ?? new Set();
    for (const ingredient of analyticalIngredients(recipe)) ids.add(ingredient.id);
    dishes.set(dishId, ids);
  }
  for (const ids of dishes.values()) {
    for (const id of ids) increment(occurrences, id, 1);
  }
  return {
    config,
    idf(id) {
      return Math.min(config.idfCap, 1 + Math.log((dishes.size + 1) / ((occurrences.get(id) ?? 0) + 1)));
    },
  };
}

function canWeigh(ingredient) {
  return ingredient.include_in_mass !== false && !ingredient.optional && Number.isFinite(ingredient.grams) && ingredient.grams > 0;
}

function massVectors(left, right, config) {
  const ambiguous = new Set();
  for (const ingredients of [left, right]) {
    const weighed = new Set(ingredients.filter(canWeigh).map(ingredient => ingredient.id));
    for (const ingredient of ingredients) {
      if (!Number.isFinite(ingredient.grams) && !ingredient.optional && !weighed.has(ingredient.id)) ambiguous.add(ingredient.id);
    }
  }
  return [left, right].map(ingredients => {
    const exact = new Map();
    const family = new Map();
    for (const ingredient of ingredients) {
      if (!canWeigh(ingredient) || ambiguous.has(ingredient.id)) continue;
      const factor = config.liquidMassWeights[ingredient.id]
        ?? (ingredient.family === 'liquids' ? config.liquidMassWeights[ingredient.parent] : undefined)
        ?? 1;
      const mass = ingredient.grams * factor;
      if (mass <= 0) continue;
      increment(exact, ingredient.id, mass);
      increment(family, ingredient.family ?? 'other', mass);
    }
    return { exact: normalize(exact), family: normalize(family) };
  });
}

function presenceVector(ingredients, context) {
  const { config, idf } = context;
  const vector = new Map();
  for (const ingredient of ingredients) {
    const importance = config.ingredientWeights?.[ingredient.id] ?? ingredient.distinctiveness_weight ?? idf(ingredient.id);
    const bounded = Math.min(config.idfCap, Math.max(0, importance));
    const roleFactor = config.incidentalWeights[ingredient.role] ?? 1;
    const optionalFactor = ingredient.optional ? config.incidentalWeights.optional : 1;
    const weight = bounded * roleFactor * optionalFactor;
    if (weight > (vector.get(ingredient.id) ?? 0)) vector.set(ingredient.id, weight);
  }
  return vector;
}

function normalizeTag(tag) {
  return tag.toLowerCase().normalize('NFKD').replace(/\p{Mark}/gu, '').trim().replace(/[^a-z0-9]+/g, '_');
}

function tagVector(tags, parents, credit) {
  const vector = new Map();
  for (const tag of tags ?? []) {
    const id = normalizeTag(typeof tag === 'string' ? tag : tag.id ?? tag.name ?? '');
    if (!id) continue;
    const weight = typeof tag === 'string' ? 1 : tag.weight ?? (tag.primary === false ? 0.35 : 1);
    const parent = parents[id];
    vector.set(id, Math.max(weight, vector.get(id) ?? 0));
    if (parent) vector.set(parent, Math.max(weight * credit, vector.get(parent) ?? 0));
  }
  return vector;
}

function compareTags(left, right, parents = {}, credit) {
  const a = tagVector(left, parents, credit);
  const b = tagVector(right, parents, credit);
  return a.size && b.size ? weightedJaccard(a, b) : null;
}

export function compareDishes(left, right, context = createSimilarityContext([left, right])) {
  const { config } = context;
  const a = analyticalIngredients(left);
  const b = analyticalIngredients(right);
  const [aMass, bMass] = massVectors(a, b, config);
  const aPresence = presenceVector(a, context);
  const bPresence = presenceVector(b, context);
  const values = {
    exactIngredient: aMass.exact.size && bMass.exact.size ? weightedJaccard(aMass.exact, bMass.exact) : null,
    familyIngredient: aMass.family.size && bMass.family.size ? weightedJaccard(aMass.family, bMass.family) : null,
    distinctiveIngredient: aPresence.size && bPresence.size ? weightedJaccard(aPresence, bPresence) : null,
    technique: compareTags(left.techniques, right.techniques, config.techniqueParents, config.hierarchyCredit),
    format: compareTags(left.formats, right.formats, config.formatParents, config.hierarchyCredit),
    flavour: compareTags(left.flavours, right.flavours),
  };
  values.ingredients = weightedAverage(values, config.ingredientMeasures);
  if (values.ingredients === null) throw new Error('Both recipes must have comparable ingredient data.');
  values.overall = weightedAverage(values, config.dimensions);
  const rightIds = new Set(b.map(ingredient => ingredient.id));
  return {
    ...values,
    sharedIngredients: [...new Set(a.map(ingredient => ingredient.id))].filter(id => rightIds.has(id)).sort(),
    available: Object.keys(config.dimensions).filter(key => values[key] != null),
    algorithmVersion: config.algorithmVersion,
  };
}

export function temperatureFor(score, thresholds = defaults.thresholds) {
  const percent = Math.round(100 * score);
  if (percent >= thresholds.sizzling) return 'Sizzling';
  if (percent >= thresholds.hot) return 'Hot';
  if (percent >= thresholds.warm) return 'Warm';
  if (percent >= thresholds.cold) return 'Cold';
  return 'Freezing';
}
