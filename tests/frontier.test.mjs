import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, decode } from '../src/save.mjs';
import { execute } from '../src/engine.mjs';
import { activeSite, siteArt } from '../src/frontier.mjs';
import { view } from '../src/ui.mjs';
const now=Date.UTC(2026,11,11,12), roll=()=>0.25;
function start(){const s=fresh();execute(s,'start',[495],now,roll);execute(s,'travel',['woodland',false],now,roll);return s;}
const run=(s,a,args=[])=>execute(s,a,args,now,roll);
test('older v2 save migrates without removing the party',()=>{
  const s=start();delete s.frontier;
  const migrated=decode(JSON.stringify(s));
  assert.equal(migrated.team[0].id,495);
  assert.deepEqual(migrated.frontier,{active:null,sites:[]});
});
test('discover, enter, choose once, branch, save and return',()=>{
  const s=start();run(s,'frontier-reveal');run(s,'frontier-reveal');
  assert.equal(s.frontier.sites.length,1);
  run(s,'frontier-enter',[0]);assert.equal(activeSite(s).id,0);
  assert.equal(activeSite(s).kind,'spring');
  const p=s.team[0];p.hp=1;run(s,'frontier-resolve',[0,'rest']);const healed=p.hp;
  assert.ok(healed>1);run(s,'frontier-resolve',[0,'rest']);assert.equal(p.hp,healed);
  run(s,'frontier-reveal');assert.equal(s.frontier.sites[1].from,0);
  run(s,'frontier-enter',[1]);
  const resumed=decode(JSON.stringify(s));assert.equal(activeSite(resumed).id,1);
  assert.equal(siteArt(activeSite(resumed)),siteArt(activeSite(s)));
  run(resumed,'travel',['striaton',false]);assert.equal(resumed.loc,'woodland');
  run(resumed,'frontier-leave');assert.equal(activeSite(resumed).id,0);
  run(resumed,'frontier-leave');assert.equal(activeSite(resumed),null);
  run(resumed,'travel',['striaton',false]);assert.equal(resumed.loc,'striaton');
});
test('story choice discovers a real place and cannot be replayed',()=>{
  const s=start();
  const scene={title:'Следы',setup:'Видны следы.',actor:'ranger',dialogue:'Посмотрим?',theme:'tracks',choices:[{intent:'observe',label:'Осмотреть',result:'Мы видим тропу.'},{intent:'leave',label:'Уйти',result:'Ты ушёл.'}]};
  run(s,'story-batch',[{scenes:[scene]},'procedural',s.revision]);
  const t=s.director.thread;assert.ok(t);
  run(s,'story-choice',[t.id,0,0]);run(s,'story-choice',[t.id,0,0]);
  assert.equal(s.frontier.sites.length,1);
  assert.deepEqual(decode(JSON.stringify(s)),s);
});
test('reject invalid graph and inaccessible nodes',()=>{
  const s=start();run(s,'frontier-reveal');run(s,'frontier-enter',[99]);assert.equal(activeSite(s),null);
  s.frontier.sites[0].from=0;assert.throws(()=>decode(JSON.stringify(s)));
});
test('generated encounter is a real battle and no travel during combat',()=>{
  const s=start();run(s,'frontier-reveal');run(s,'frontier-enter',[0]);
  run(s,'frontier-resolve',[0,'follow']);assert.equal(s.battle.kind,'wild');
  run(s,'frontier-leave');assert.equal(activeSite(s).id,0);
  const resumed=decode(JSON.stringify(s));assert.equal(resumed.battle.kind,'wild');
});

test('world and map render the discovered site and its local choices',()=>{
  const s=start();run(s,'frontier-reveal');
  assert.match(view(s,{page:'world'},now),/За пределами маршрута/);
  assert.match(view(s,{page:'map',target:s.loc},now),/Родник/);
  run(s,'frontier-enter',[0]);
  const world=view(s,{page:'world'},now);
  assert.match(world,/<svg/);assert.match(world,/Восстановить силы/);
  assert.match(view(s,{page:'map'},now),/Местные тропы/);
  run(s,'frontier-resolve',[0,'rest']);
  assert.match(view(s,{page:'world'},now),/Событие завершено/);
});
