import { places, isOpen } from './data/region.mjs';
import { current, alive, ready, maxhp, rand } from './creatures.mjs';
import { wild } from './events.mjs';
import { beginBattle } from './battle.mjs';
import { record } from './journal.mjs';

export const freshFrontier = () => ({ active: null, sites: [] });
const LIMIT = 18;
export const types = {
  grove: { label:'Лесной уголок', note:'Между корнями видны свежие следы.', choices:[['follow','Пойти по следам'],['study','Наблюдать со спутником']], colors:['#adcaa1','#426f50','#254839','#e0cf97'] },
  spring: { label:'Родник', note:'На воде расходятся круги. У берега растут лечебные травы.', choices:[['rest','Восстановить силы'],['follow','Проверить движение у воды']], colors:['#a6cbd6','#477d79','#244d56','#9be1d8'] },
  grotto: { label:'Грот', note:'В камне видны блестящие прожилки, из глубины слышится шорох.', choices:[['follow','Исследовать шум'],['supply','Осмотреть припасы']], colors:['#858ba1','#545267','#292e3f','#c4b8cc'] },
  camp: { label:'Привал', note:'Уютное место защищено от ветра.', choices:[['rest','Отдохнуть'],['study','Потренироваться со спутником']], colors:['#efc391','#876c50','#4d5944','#f2d590'] },
  rescue: { label:'Бурелом', note:'Под ветвями слышно движение.', choices:[['aid','Помочь, потратив зелье'],['study','Осторожно наблюдать']], colors:['#b2b69a','#70614c','#403c30','#d1ad7c'] },
  lookout: { label:'Смотровой уступ', note:'Сверху заметны новые тропы. В траве лежит свёрток.', choices:[['supply','Проверить свёрток'],['study','Изучить окрестности']], colors:['#b6d2e7','#718aa0','#3d655c','#f7da99'] },
};
const kinds = Object.keys(types);
export const siteName = a => types[a.kind].label + ' №' + (a.id + 1);
export const activeSite = s => s.frontier?.sites.find(a => a.id === s.frontier.active) ?? null;
export const localSites = s => (s.frontier?.sites ?? []).filter(a => a.parent === s.loc);
const available = s => Boolean(s.team.length && !s.battle && !s.expedition && ready(s));
export function canReveal(s) {
  if (!available(s) || !places[s.loc]?.pool || !s.frontier) return false;
  const here=activeSite(s), sites=localSites(s);
  const links=sites.filter(a=>a.from===(here?.id??null));
  return sites.length<LIMIT && (!here||here.outcome!==null) && links.length<(here?2:3) && links.every(a=>a.outcome!==null);
}
export function reveal(s, now, random=Math.random, hint=null) {
  if (!canReveal(s)) return false;
  const here=activeSite(s), biome=places[s.loc].biome;
  const options=kinds.filter(k=>k!=='grotto'||['forest','cave'].includes(biome));
  const a={id:s.frontier.sites.length,parent:s.loc,from:here?.id??null,kind:hint==='shelter'?'camp':options[rand(0,options.length-1,random)],seed:rand(0,999999,random),outcome:null};
  s.frontier.sites.push(a);
  record(s,'explore','Обнаружено новое место · '+siteName(a),now);
  return true;
}
export function enterSite(s,id,now) {
  if(!available(s)||!Number.isInteger(id)) return;
  const a=s.frontier.sites[id],here=activeSite(s);
  if(!a||a.parent!==s.loc||a.id===here?.id||a.from!==(here?.id??null)) return;
  s.frontier.active=a.id; record(s,'travel','Свернул с маршрута · '+siteName(a),now);
}
export function leaveSite(s,now) {
  const here=activeSite(s);
  if(!here||s.battle||s.expedition) return;
  s.frontier.active=here.from;
  record(s,'travel','Вернулся · '+(activeSite(s)?siteName(activeSite(s)):places[s.loc].name),now);
}
export function resolveSite(s,id,action,now,random=Math.random) {
  const a=activeSite(s), p=current(s);
  if(!available(s)||!a||a.id!==id||a.outcome!==null||!alive(p)||!types[a.kind].choices.some(([key])=>key===action)) return;
  if(action==='aid'&&!s.potions) return;
  if(action==='follow') { if(!beginBattle(s,'wild',[wild(places[s.loc],now,random)],now))return; }
  else if(action==='rest') p.hp=Math.min(maxhp(p),p.hp+Math.floor(maxhp(p)/3));
  else if(action==='study') p.friend+=2;
  else if(action==='aid') {s.potions--;p.friend+=4;}
  else if(action==='supply') s.balls++;
  a.outcome=action;
  record(s,'explore',siteName(a)+' · '+types[a.kind].choices.find(([key])=>key===action)[1],now);
}
export function validFrontier(f,s) {
  if(!f||!Array.isArray(f.sites)||f.sites.length>LIMIT*Object.keys(places).length||
     (f.active!==null&&(!Number.isInteger(f.active)||f.active<0||f.active>=f.sites.length)))return false;
  const counts=new Map(), links=new Map();
  for(let i=0;i<f.sites.length;i++){
    const a=f.sites[i];
    if(!a||a.id!==i||!isOpen(a.parent,s.ep)||!places[a.parent].pool||!Object.hasOwn(types,a.kind)||!Number.isInteger(a.seed)||a.seed<0||a.seed>999999||
       (a.outcome!==null&&!types[a.kind].choices.some(([key])=>key===a.outcome)))return false;
    if(a.from!==null&&(!Number.isInteger(a.from)||a.from<0||a.from>=i||f.sites[a.from].parent!==a.parent||f.sites[a.from].outcome===null))return false;
    counts.set(a.parent,(counts.get(a.parent)??0)+1);
    const key=a.parent+':'+a.from;links.set(key,(links.get(key)??0)+1);
    if(counts.get(a.parent)>LIMIT||links.get(key)>(a.from===null?3:2))return false;
  }
  return f.active===null||(f.sites[f.active].parent===s.loc&&!s.expedition);
}
export function siteArt(a) {
  const [sky,mid,dark,light]=types[a.kind].colors;
  const roll=n=>((Math.imul(a.seed+n*729,1664525)+1013904223)>>>0)%1000/1000;
  let terrain='';
  for(let i=0;i<15;i++){
    const x=Math.floor(roll(i)*330),y=90+Math.floor(roll(i+20)*45),h=22+Math.floor(roll(i+40)*46);
    terrain+='<path d="M'+x+' '+(y-h)+' l-'+(h/2)+' '+h+' h'+h+' Z" fill="'+(i%2?dark:mid)+'" opacity=".8"/>';
  }
  const landmark=a.kind==='spring'?'<path d="M100 160 Q80 130 175 114 T270 90 L320 120 V160Z" fill="'+light+'"/>':a.kind==='camp'?'<path d="M122 126 L151 83 180 126Z" fill="'+light+'"/><path d="M151 94 L140 126 H161Z" fill="'+dark+'"/>':a.kind==='grotto'?'<ellipse cx="162" cy="99" rx="54" ry="42" fill="'+dark+'"/>':'';
  return '<svg viewBox="0 0 320 160" width="100%" role="img" aria-label="Пейзаж подлокации" style="display:block;border-radius:12px"><rect width="320" height="160" fill="'+sky+'"/><circle cx="'+(55+Math.floor(roll(90)*210))+'" cy="35" r="20" fill="'+light+'"/><path d="M0 104 Q80 30 157 91 T320 70 V160 H0Z" fill="'+mid+'"/><path d="M0 132 Q105 89 190 118 T320 98 V160 H0Z" fill="'+dark+'"/>'+terrain+landmark+'<path d="M135 160 Q195 131 166 119 T183 99" stroke="'+light+'" stroke-width="8" opacity=".65" fill="none"/></svg>';
}
