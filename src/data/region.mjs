// Schematic coordinates belong to this project's map and are not game map tiles.
export const region = {
  id: 'unova', name: 'Юнова', season: 14, firstEpisode: 9, lastEpisode: 16,
  start: 'striaton',
};
export const legacyLocations = ['striaton', 'route-2', 'woodland', 'route-3', 'nacrene', 'forest-edge'];
const locations = [
  { id: 'striaton', name: 'Страйатон-Сити', label: 'Страйатон', biome: 'town', art: 'striaton', episode: 5, x: 68, y: 72,
    note: 'Тихие сады, покецентр и первый стадион.', gym: 1 },
  { id: 'route-2', name: 'Маршрут 2', label: 'Маршрут 2', biome: 'meadow', art: 'meadow', episode: 5, x: 80, y: 85,
    note: 'Ветер перебирает высокую траву на южной тропе.', levels: [4, 9], pool: [[504, 30], [506, 30], [509, 22], [519, 13], [522, 5]], trainer: 'Путник на южной тропе' },
  { id: 'woodland', name: 'Лесная просека', label: 'Просека', biome: 'forest', art: 'forest', episode: 9, x: 84, y: 49,
    note: 'Под кронами тихо. У старых корней остаются следы.', levels: [7, 12], pool: [[519, 23], [506, 16], [540, 18], [543, 16], [527, 10], [554, 7], [511, 3], [513, 3], [515, 3], [610, 1]], trainer: 'Исследовательница просеки', secret: 'Укрытие под корнями' },
  { id: 'route-3', name: 'Маршрут 3', label: 'Маршрут 3', biome: 'meadow', art: 'meadow', episode: 10, x: 50, y: 53,
    note: 'Тропы расходятся к воде и известняковым склонам.', levels: [10, 15], pool: [[519, 25], [522, 25], [524, 16], [527, 16], [506, 12], [551, 6]], trainer: 'Тренер с развилки' },
  { id: 'pond', name: 'Пруд маршрута 3', label: 'Пруд', biome: 'water', art: 'pond', episode: 10, x: 28, y: 69,
    note: 'У настила поднимаются пузырьки. В зарослях шуршит камыш.', levels: [9, 13], pool: [[535, 52], [519, 22], [515, 8], [506, 18]], secret: 'Скрытый настил' },
  { id: 'wellspring', name: 'Пещера Уэллспринг', label: 'Пещера', biome: 'cave', art: 'cave', episode: 10, x: 62, y: 28,
    note: 'Капли падают с известняка, у стен видны свежие борозды.', levels: [10, 15], pool: [[524, 49], [527, 40], [529, 11]], trainer: 'Спелеолог', secret: 'Грот с тихим озером' },
  { id: 'nacrene', name: 'Накрин-Сити', label: 'Накрин', biome: 'town', art: 'nacrene', episode: 14, x: 34, y: 36,
    note: 'Кирпичные улицы и стадион у музея.', gym: 2 },
  { id: 'forest-edge', name: 'Лесная тропа', label: 'Тропа', biome: 'forest', art: 'forest', episode: 16, x: 16, y: 18,
    note: 'У городской окраины тропа уходит в тень.', levels: [13, 19], pool: [[540, 25], [543, 22], [532, 20], [524, 15], [527, 12], [610, 6]], trainer: 'Патруль лесной тропы', secret: 'Поляна папоротников' },
];
export const places = Object.fromEntries(locations.map(place => [place.id, place]));
export const routes = [
  ['striaton', 'route-2', 1], ['striaton', 'woodland', 2], ['striaton', 'route-3', 2],
  ['woodland', 'route-3', 2], ['route-3', 'pond', 1], ['route-3', 'wellspring', 2],
  ['route-3', 'nacrene', 3], ['nacrene', 'forest-edge', 2],
];
export const isOpen = (id, episode) => Object.hasOwn(places, id) && places[id].episode <= episode;
export const pathTime = (from, to) => routes.find(([a, b]) =>
  (a === from && b === to) || (b === from && a === to))?.[2];
export const gymTeams = {
  1: { firstLevel: 10, team: starter => [506, { 495: 513, 498: 515, 501: 511 }[starter] ?? 511] },
  2: { firstLevel: 17, team: () => [507, 505] },
};
