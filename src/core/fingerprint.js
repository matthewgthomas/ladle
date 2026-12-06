function totalOf(entries, field) {
  return entries.reduce((sum, entry) => sum + entry[field], 0);
}

function assignPercentages(blocks) {
  const allocated = blocks.map((block, index) => {
    const percent = block.proportion * 100;
    return { index, base: Math.floor(percent), remainder: percent % 1 };
  });
  const remaining = 100 - totalOf(allocated, 'base');
  const leading = new Set(allocated.toSorted((a, b) => b.remainder - a.remainder)
    .slice(0, remaining).map(entry => entry.index));
  return blocks.map((block, index) => ({
    ...block, percentage: allocated[index].base + Number(leading.has(index)),
  }));
}

export function fingerprintForRecipe(recipe, {
  groups = [], order = [], preferred = [], maximum = 8, minimum = 0.03, excludeFamilies = [],
} = {}) {
  const byId = new Map();
  for (const ingredient of recipe.ingredients) {
    if (ingredient.include_in_mass === false || ingredient.optional || ingredient.role === 'process'
      || !Number.isFinite(ingredient.grams) || ingredient.grams <= 0 || excludeFamilies.includes(ingredient.family)) continue;
    const existing = byId.get(ingredient.id);
    byId.set(ingredient.id, {
      id: ingredient.id,
      name: ingredient.name,
      family: ingredient.family ?? 'other',
      grams: (existing?.grams ?? 0) + ingredient.grams,
      ingredient_ids: [ingredient.id],
    });
  }
  const total = totalOf([...byId.values()], 'grams');
  if (!total) return [];
  const configuredGroups = [];
  for (const group of groups) {
    const grouped = group.ingredient_ids.map(id => byId.get(id)).filter(Boolean);
    if (!grouped.length) continue;
    for (const ingredient of grouped) byId.delete(ingredient.id);
    configuredGroups.push({
      id: group.id, name: group.name, family: group.family ?? 'other',
      grams: totalOf(grouped, 'grams'), ingredient_ids: grouped.map(ingredient => ingredient.id),
    });
  }
  const seen = new Set([...order, ...preferred]);
  const ingredients = [...byId.values()].sort((a, b) => b.grams - a.grams);
  const retained = ingredients.filter(ingredient => seen.has(ingredient.id));
  const remainder = ingredients.filter(ingredient => !seen.has(ingredient.id));
  const fallbackSlots = maximum - retained.length - configuredGroups.length;
  const keptIndividually = remainder.filter(ingredient => ingredient.grams / total >= minimum);
  const individualCount = remainder.length <= fallbackSlots && keptIndividually.length === remainder.length
    ? remainder.length : Math.max(0, Math.min(fallbackSlots - 1, keptIndividually.length));
  const fillers = remainder.slice(0, individualCount);
  const others = remainder.slice(individualCount);
  const blocks = [...retained, ...configuredGroups, ...fillers];
  if (others.length) {
    const aromatics = others.every(ingredient => ingredient.family === 'herbs'
      || recipe.ingredients.some(row => row.id === ingredient.id && ['garnish', 'seasoning'].includes(row.role)));
    blocks.push({
      id: 'ladle-other-ingredients',
      name: others.length === 1 ? others[0].name : aromatics ? 'Seasonings' : 'Other ingredients',
      family: others.length === 1 ? others[0].family : aromatics ? 'herbs' : 'other',
      grams: totalOf(others, 'grams'),
      ingredient_ids: others.map(ingredient => ingredient.id),
    });
  }
  const ordering = new Map(order.map((id, index) => [id, index]));
  blocks.sort((a, b) => (ordering.get(a.id) ?? Infinity) - (ordering.get(b.id) ?? Infinity) || b.grams - a.grams);
  return assignPercentages(blocks.map(({ grams, ...block }) => ({ ...block, proportion: grams / total })));
}

export function layoutTreemap(blocks, { width = 100, height = 100 } = {}) {
  if (width <= 0 || height <= 0) return [];
  const positive = blocks.filter(block => Number.isFinite(block.proportion) && block.proportion > 0);
  function split(items, x, y, w, h) {
    if (!items.length) return [];
    if (items.length === 1) return [{ ...items[0], x, y, width: w, height: h }];
    const total = totalOf(items, 'proportion');
    let partition = 1;
    let firstMass = items[0].proportion;
    while (partition < items.length - 1) {
      const next = firstMass + items[partition].proportion;
      if (Math.abs(total / 2 - next) >= Math.abs(total / 2 - firstMass)) break;
      firstMass = next;
      partition++;
    }
    const fraction = firstMass / total;
    return w >= h
      ? [...split(items.slice(0, partition), x, y, w * fraction, h),
        ...split(items.slice(partition), x + w * fraction, y, w * (1 - fraction), h)]
      : [...split(items.slice(0, partition), x, y, w, h * fraction),
        ...split(items.slice(partition), x, y + h * fraction, w, h * (1 - fraction))];
  }
  return split(positive, 0, 0, width, height);
}
