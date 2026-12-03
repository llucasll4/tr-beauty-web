// CALM / TR BEAUTY — shared design system.
export const calmPalette = Object.freeze({
  forest:'#0F5132', mint:'#B7D9C1', ivory:'#FAF9F4', stone:'#D6D3C8',
  ink:'#17392C', paper:'#FFFFFF', muted:'#526358', soft:'#E9F1E9',
  green:'#27734D', danger:'#A63D40', gold:'#A87837',
});
const c=calmPalette;
// Keep the existing semantic aliases so every feature uses the same palette.
export const brandColors=Object.freeze({
  background:c.ivory, white:c.paper, ink:c.ink, muted:c.muted,
  nude:c.soft, mocha:c.forest, border:c.stone,
});
export const homeColors=Object.freeze({background:c.ivory,brown:c.forest,bronze:'#38694D'});
export const palette=Object.freeze({
  paper:c.paper,cream:c.ivory,ivory:c.ivory,nude:c.stone,warmNude:c.mint,
  softNude:c.soft,warmBorder:c.stone,profileBackground:c.ivory,
  profileMuted:c.muted,profileGreen:c.green,profileRed:c.danger,soft:c.soft,
  ink:c.ink,warmInk:c.ink,mocha:c.forest,bronze:'#38694D',brown:c.forest,
  gold:c.gold,green:c.green,danger:c.danger,muted:c.muted,
});
export const spacing=Object.freeze({xs:4,sm:8,md:12,lg:16,xl:24,xxl:32});
export const radii=Object.freeze({sm:8,md:14,lg:20,xl:24,pill:999});
