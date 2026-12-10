const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

function loadSource(relativePath){
  const source=fs.readFileSync(path.join(__dirname,'..',relativePath),'utf8');
  return import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
}
const calendar=loadSource('utils/calendar.js');
const service=loadSource('utils/services.js');
const tokens=loadSource('theme/tokens.js');

test('São Paulo: UTC to local calendar day crosses midnight correctly',async()=>{
  const {localDateKey}=await calendar;
  assert.equal(localDateKey(new Date('2026-11-11T02:30:00.000Z')),'2026-11-10');
  assert.equal(localDateKey(new Date('2026-11-11T03:30:00.000Z')),'2026-11-11');
});

test('Month navigation crosses year boundaries with stable ISO month keys',async()=>{
  const {offsetMonth,monthLabel}=await calendar;
  assert.equal(offsetMonth('2026-12',1),'2027-01');
  assert.equal(offsetMonth('2027-01',-1),'2026-12');
  assert.match(monthLabel('2026-11'),/Novembro de 2026/);
});

test('Calendar grid begins Monday, includes blank cells and disables closed days',async()=>{
  const {buildCalendar}=await calendar;
  const cells=buildCalendar('2037-11',new Set(['2037-11-01','2037-11-03','2037-11-04']),
    new Set([2,3,4,5,6]));
  assert.equal(cells.length%7,0);
  assert.equal(cells[0],null); // 1 Nov 2037 is Sunday, week starts Monday.
  assert.equal(cells[6].key,'2037-11-01');
  assert.equal(cells[6].enabled,false); // Sunday is closed.
  assert.equal(cells.find(x=>x?.key==='2037-11-03').enabled,true);
  assert.equal(cells.find(x=>x?.key==='2037-11-02').enabled,false);
});

test('Calendar disables dates outside known bookable set',async()=>{
  const {buildCalendar}=await calendar;
  const cells=buildCalendar('2037-11',new Set(['2037-11-10']));
  assert.equal(cells.filter(x=>x?.enabled).length,1);
});

test('Home service illustrations match the approved brand artwork and service variants',async()=>{
  const {iconKeyForHomeService,iconForHomeService}=await service;
  const cases=[['Alongamento molde F1 + decoração','extensionArt'],['Alongamento molde F1 + esmaltação simples','extensionSimple'],['Banho de gel + Decoração','gelArt'],['Banho de gel + esmaltação','polish'],['Manutenção','extensionSimple'],['Nail Art','gelArt'],['Serviço especial','polish']];
  for(const [name,key] of cases){
    assert.equal(iconKeyForHomeService(name),key);
    const uri=iconForHomeService(name);
    assert.match(uri,/^data:image\/webp;base64,/);
    const bytes=Buffer.from(uri.split(',')[1],'base64');
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    assert.equal(bytes.readUInt32LE(4)+8,bytes.length);
    assert.equal(bytes.toString('ascii',8,12),'WEBP');
  }
  assert.equal(new Set(cases.slice(0,4).map(([name])=>iconForHomeService(name))).size,4);
});

test('Original TR Beauty Concept palette remains pixel-exact',async()=>{
  const {brandColors,homeColors,palette}=await tokens;
  assert.equal(brandColors.background,'#FDFBF7');
  assert.equal(brandColors.nude,'#EBE5DF');
  assert.equal(brandColors.mocha,'#7A655B');
  assert.equal(homeColors.background,'#FAF9F5');
  assert.equal(homeColors.brown,'#402816');
  assert.equal(palette.warmNude,'#EBE3D9');
});

test('Guest calendar disables Sundays and Mondays without fetching business hours',async()=>{
 const {buildCalendar,futureDates,isOpenWeekday}=await calendar;
 const keys=new Set(futureDates(new Date('2026-12-09T15:00:00Z')).map(d=>d.key));
 const cells=buildCalendar('2027-01',keys);
 for(const key of ['2027-01-03','2027-01-04','2027-01-10','2027-01-11']){
  const c=cells.find(x=>x?.key===key);assert.equal(c.enabled,false);assert.equal(c.closed,true);assert.equal(isOpenWeekday(key),false);
 }
 for(const key of ['2027-01-01','2027-01-02','2027-01-05'])assert.equal(cells.find(x=>x?.key===key).enabled,true);
 assert.equal(buildCalendar('2027-01',keys,new Set([3,4,5,6])).find(x=>x?.key==='2027-01-05').enabled,false);
});
