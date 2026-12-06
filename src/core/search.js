export function normalizeSearch(text = '') {
  return String(text).toLowerCase().normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/[øłđı]/g, char => ({ ø: 'o', ł: 'l', đ: 'd', ı: 'i' })[char])
    .replace(/['’]/g, '')
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim();
}

function editDistance(left, right) {
  const a = [...left];
  const b = [...right];
  const rows = [Array.from({ length: b.length + 1 }, (_, index) => index)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let distance = Math.min(row[j - 1] + 1, rows[i - 1][j] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        distance = Math.min(distance, rows[i - 2][j - 2] + 1);
      }
      row.push(distance);
    }
    rows.push(row);
  }
  return rows[a.length][b.length];
}

function rankQuery(name, query) {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1 + (name.length - query.length) / 100;
  if (name.split(' ').some(word => word.startsWith(query))) return 2;
  if (name.includes(query)) return 3;
  if (query.length < 4) return Infinity;
  const limit = query.length > 7 ? 2 : 1;
  const parts = [name, ...name.split(' ')];
  const distance = Math.min(...parts.flatMap(part => [part, part.slice(0, query.length)])
    .filter(part => Math.abs(part.length - query.length) <= limit)
    .map(part => editDistance(part, query)));
  return distance <= limit ? 4 + distance / 10 : Infinity;
}

export function searchDishes(catalogue, input, excludedIds = [], limit = 8) {
  const query = normalizeSearch(input).slice(0, 100);
  if (!query) return [];
  const excluded = new Set(excludedIds);
  const dishes = Array.isArray(catalogue) ? catalogue : catalogue.dishes;
  return dishes.filter(dish => dish.guess_eligible !== false && !excluded.has(dish.id))
    .map(dish => {
      const primary = rankQuery(normalizeSearch(dish.name), query);
      const alternative = Math.min(...(dish.aliases ?? []).map(alias => rankQuery(normalizeSearch(alias), query) + 0.05));
      return { dish, rank: Math.min(primary, alternative) };
    })
    .filter(match => Number.isFinite(match.rank))
    .sort((a, b) => a.rank - b.rank || a.dish.name.localeCompare(b.dish.name, 'en') || a.dish.id.localeCompare(b.dish.id, 'en'))
    .slice(0, limit)
    .map(match => match.dish);
}
