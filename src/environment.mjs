const hour = 3_600_000;
const weathers = {
  town: ['clear', 'clear', 'cloud', 'rain', 'storm'],
  meadow: ['clear', 'clear', 'cloud', 'rain', 'storm'],
  forest: ['clear', 'cloud', 'rain', 'storm', 'fog', 'fog'],
  water: ['clear', 'cloud', 'rain', 'storm', 'fog'],
  cave: ['still', 'dripping', 'still'],
};
export const weatherLabels = {
  clear: 'Ясно', cloud: 'Облачно', rain: 'Дождь', storm: 'Гроза',
  fog: 'Туман', still: 'Сухо', dripping: 'Капель',
};
export const periodLabels = { dawn: 'Рассвет', day: 'День', dusk: 'Сумерки', night: 'Ночь' };

export function environment(place, now = Date.now()) {
  const time = (new Date(now)).getHours();
  const period = time < 5 || time >= 21 ? 'night' : time < 8 ? 'dawn' : time < 18 ? 'day' : 'dusk';
  const slot = Math.floor(now / (2 * hour));
  const seed = [...place.id].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const hash = Math.imul(slot ^ seed, 0x45d9f3b) >>> 0;
  const options = weathers[place.biome];
  return { period, weather: options[((hash ^ (hash >>> 16)) >>> 0) % options.length] };
}

export function weatherWeight(types, environment) {
  const { weather, period } = environment;
  let weight = 1;
  if (weather === 'rain' && types.includes(11)) weight *= 2;
  if (weather === 'rain' && types.includes(10)) weight *= 0.55;
  if (weather === 'storm' && types.includes(13)) weight *= 2.5;
  if (weather === 'dripping' && types.includes(5)) weight *= 1.45;
  if (weather === 'fog' && (types.includes(14) || types.includes(17))) weight *= 1.5;
  if (period === 'night' && (types.includes(17) || types.includes(14))) weight *= 1.6;
  if (period === 'day' && (types.includes(12) || types.includes(3))) weight *= 1.25;
  return weight;
}
