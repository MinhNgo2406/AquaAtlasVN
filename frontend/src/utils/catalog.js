const aliases = {
  betta: 'cá lia thia cá xiêm cá chọi',
  discus: 'cá đĩa discus',
  guppy: 'cá guppy cá bẩy màu',
  angelfish: 'cá ông tiên',
  'zebra-danio': 'cá ngựa vằn zebrafish',
  platy: 'cá hột lựu',
};

export function normalizeSearch(value) {
  return value.toLocaleLowerCase('vi').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    .trim().replace(/\s+/g, ' ');
}

export function matchesFish(fish, query) {
  const names = normalizeSearch([fish.name, fish.scientificName, aliases[fish.id]].filter(Boolean).join(' '));
  return names.includes(normalizeSearch(query));
}

function readRange(value) {
  const match = String(value ?? '').match(/^\s*(\d+(?:[.,]\d+)?)\s*[–—-]\s*(\d+(?:[.,]\d+)?)/);
  return match?.slice(1).map((number) => Number(number.replace(',', '.')));
}

export function sharedRange(fish, field) {
  const ranges = fish.map((item) => readRange(item[field]));
  if (!ranges.length || ranges.some((range) => !range || range[0] > range[1])) return null;
  return [Math.max(...ranges.map(([min]) => min)), Math.min(...ranges.map(([, max]) => max))];
}

export function fitsTank(fish, liters) {
  const minimum = Number(fish.minTankLiters);
  return minimum > 0 && minimum <= liters;
}

export function hasConflictingWater(first, second) {
  return ['temperature', 'ph'].some((field) => {
    const range = sharedRange([first, second], field);
    return range && range[0] > range[1];
  });
}

export function suggestFish(fish, query) {
  const term = normalizeSearch(query).replace(/^ca\s+/, '');
  if (term.length < 3) return [];
  const words = term.split(' ');
  const matches = fish.map((item) => {
    const name = normalizeSearch(item.name);
    const score = words.reduce((total, word) =>
      total + Number(word.length >= 3 && name.includes(word.slice(0, -1))), 0);
    return { item, score };
  });
  return matches.filter(({ score }) => score > 0)
    .sort((first, second) => second.score - first.score).slice(0, 3).map(({ item }) => item);
}
