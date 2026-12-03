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
  const cells=buildCalendar('2026-11',new Set(['2026-11-01','2026-11-03','2026-11-04']),
    new Set([2,3,4,5,6]));
  assert.equal(cells.length%7,0);
  assert.equal(cells[0],null); // 1 Nov 2026 is Sunday, week starts Monday.
  assert.equal(cells[6].key,'2026-11-01');
  assert.equal(cells[6].enabled,false); // Sunday is closed.
  assert.equal(cells.find(x=>x?.key==='2026-11-03').enabled,true);
  assert.equal(cells.find(x=>x?.key==='2026-11-02').enabled,false);
});

test('Calendar disables dates outside known bookable set',async()=>{
  const {buildCalendar}=await calendar;
  const cells=buildCalendar('2026-11',new Set(['2026-11-10']));
  assert.equal(cells.filter(x=>x?.enabled).length,1);
});

test('Home service icon mapping stays nail-specific, not water drops',async()=>{
  const {emojiForHomeService}=await service;
  for(const name of ['Banho de gel','Manutenção','Alongamento','Esmaltação']){
    assert.equal(emojiForHomeService(name),'💅');
  }
  assert.equal(emojiForHomeService('Nail Art'),'🎨');
  assert.equal(emojiForHomeService('Serviço especial'),'✨');
});

test('CALM reference palette stays exact across shared theme aliases',async()=>{
  const {calmPalette,brandColors,homeColors,palette}=await tokens;
  assert.equal(calmPalette.forest,'#0F5132');
  assert.equal(calmPalette.mint,'#B7D9C1');
  assert.equal(calmPalette.ivory,'#FAF9F4');
  assert.equal(calmPalette.stone,'#D6D3C8');
  assert.equal(brandColors.background,calmPalette.ivory);
  assert.equal(brandColors.nude,calmPalette.soft);
  assert.equal(brandColors.mocha,calmPalette.forest);
  assert.equal(brandColors.border,calmPalette.stone);
  assert.equal(homeColors.background,calmPalette.ivory);
  assert.equal(homeColors.brown,calmPalette.forest);
  assert.equal(palette.warmNude,calmPalette.mint);
});
test('CALM main action and body text meet WCAG AA normal-text contrast',async()=>{
  const {calmPalette:c}=await tokens;
  const lum=hex=>hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255)
    .map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4)
    .reduce((sum,x,i)=>sum+x*[0.2126,0.7152,0.0722][i],0);
  const contrast=(a,b)=>(Math.max(lum(a),lum(b))+0.05)/(Math.min(lum(a),lum(b))+0.05);
  for(const [fg,bg] of [[c.paper,c.forest],[c.ink,c.ivory],[c.muted,c.ivory],[c.forest,c.mint]]) {
    assert.ok(contrast(fg,bg)>=4.5,fg+' on '+bg);
  }
});
