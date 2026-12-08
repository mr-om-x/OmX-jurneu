import { region } from './data/region.mjs';
import { record } from './journal.mjs';

export function episode(s, season, next, now) {
  if (season !== region.season || !Number.isInteger(next) || next <= s.ep || next > region.lastEpisode) return;
  s.ep = next;
  record(s, 'episode', `Отмечен просмотр · сезон ${season}, серия ${next}.`, now);
}
