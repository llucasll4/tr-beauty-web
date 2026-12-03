import {Platform,StyleSheet} from 'react-native';
// Apply only to named presentation styles, never mutate React Native globally.
// Use native serif fonts, so the redesign adds no font downloads.
export function calmStyles(styles){
  const headingFont=Platform.select({web:'Georgia, "Times New Roman", serif',ios:'Georgia',android:'serif',default:'serif'});
  const out={};
  for(const [name,original] of Object.entries(styles)){
    if(!original||typeof original!=='object'){out[name]=original;continue;}
    const style={...original};
    // Preserve icon fonts, numeric dashboard indicators and small labels.
    if(style.fontSize>=19&&/(title|heading|greeting|brand|balance|pageName)/i.test(name)&&!/(subtitle|icon|badge|button|input|label|kpi)/i.test(name)&&!style.fontFamily){
      style.fontFamily=headingFont;
      style.fontWeight='500';
    }
    // Full-size actions use a soft pill shape. Keep icon buttons and touch sizes.
    if(typeof style.borderRadius==='number'&&style.borderRadius>=9&&style.borderRadius<=26&&
       /(primary|confirm|submit|continue|save|login|signup|register|book|outline|secondary|retry|details|guestCard)Button$|^(primary|button|primaryAction|secondaryAction|details)$/i.test(name)&&
       !(style.width===style.height&&typeof style.width==='number'))style.borderRadius=999;
    if(typeof style.borderRadius==='number'&&style.borderRadius>=12&&style.borderRadius<=22&&
       /(card|panel|dialog|sheet)$/i.test(name)&&!/(photo|image|avatar|swatch)/i.test(name))style.borderRadius=22;
    if(typeof style.borderRadius==='number'&&style.borderRadius>=10&&style.borderRadius<=20&&
       /^(search|searchWrap|searchBox|input|inputWrap|inputContainer)$/i.test(name))style.borderRadius=20;
    // Keep existing elevation, but soften the shadow. No new shadows in the gallery.
    if(typeof style.shadowOpacity==='number')style.shadowOpacity=Math.min(style.shadowOpacity,.12);
    out[name]=style;
  }
  return StyleSheet.create(out);
}
