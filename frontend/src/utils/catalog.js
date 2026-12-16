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

export function assessStock(fish, candidate, { liters, fishIds, fishCounts = {}, quantity }) {
  const residents = fishIds.map((id) => fish.find((item) => item.id === id));
  const species = [...new Map([...residents.filter(Boolean), candidate].map((item) => [item.id, item])).values()];
  const conflicts = [];
  const checks = [];
  const missing = [];

  if (residents.includes(undefined)) missing.push('Có loài trong bể đã rời danh mục.');
  if (fishIds.some((id) => !fishCounts[id])) missing.push('Chưa ghi đủ số lượng cá đang nuôi.');
  if (species.some((item) => item.dataStatus !== 'reviewed')) missing.push('Có hồ sơ đang cần rà soát.');
  if (species.some((item) => !(Number(item.minTankLiters) > 0))) missing.push('Thiếu mốc dung tích của một loài.');

  const tooLarge = species.filter((item) => Number(item.minTankLiters) > liters);
  if (tooLarge.length) conflicts.push(`Dưới mốc dung tích của ${tooLarge.map((item) => item.name).join(', ')}.`);
  if (!tooLarge.length && species.every((item) => fitsTank(item, liters))) {
    checks.push('Đạt mốc dung tích riêng của từng loài đã biết.');
  }

  for (const [field, label, unit] of [['temperature', 'Nhiệt độ', ' °C'], ['ph', 'pH', '']]) {
    const range = sharedRange(species, field);
    if (!range) missing.push(`Thiếu dữ liệu ${label.toLocaleLowerCase('vi')} để đối chiếu.`);
    else if (range[0] > range[1]) conflicts.push(`${label} không có khoảng chung.`);
    else checks.push(`${label} chung ${range[0]}–${range[1]}${unit}.`);
  }

  const ids = new Set(species.map((item) => item.id));
  if (ids.has('white-cloud-minnow') && ids.has('goldfish')) {
    conflicts.push('Cá vàng lớn có thể ăn cá mây trắng.');
  }
  if (candidate.id === 'betta' && quantity > 1) {
    missing.push('Kiểm tra giới tính cá betta. Hồ sơ khuyến nghị nuôi riêng cá đực.');
  }

  const minimumSchools = { guppy: 3, neon: 5, molly: 3, 'zebra-danio': 5, 'white-cloud-minnow': 5 };
  if (!quantity) missing.push('Chưa nhập số cá muốn thêm.');
  for (const item of species) {
    const minimum = minimumSchools[item.id];
    if (!minimum || item.dataStatus !== 'reviewed') continue;
    const current = fishIds.includes(item.id) ? fishCounts[item.id] : 0;
    if (current == null || (item.id === candidate.id && !quantity)) continue;
    const total = current + (item.id === candidate.id ? quantity : 0);
    if (total < minimum) missing.push(`${item.name} sẽ có ${total} con, dưới nhóm ${minimum} con theo OATA.`);
  }

  const groups = new Set(species.map((item) => item.compatibilityGroup));
  const waterGroups = new Set(species.map((item) => item.group));
  if (waterGroups.has('tropical') && waterGroups.has('coldwater')) missing.push('Các loài thuộc nhóm nhiệt độ khác nhau. Đối chiếu nhiệt độ bể thực tế.');
  if (groups.has('separate') && (species.length > 1 || fishIds.includes(candidate.id))) {
    conflicts.push('Có loài được ghi là nên nuôi riêng.');
  } else if (species.length > 1 && (groups.size > 1 || groups.has(undefined))) {
    missing.push('Cần đối chiếu thêm tính cách và kiểu nuôi chung.');
  }
  return { conflicts, checks, missing };
}
