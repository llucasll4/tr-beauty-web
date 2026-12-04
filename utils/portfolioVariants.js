// Pure helpers shared by public views and the admin. Only relative portfolio paths.
const sizes=['thumb','feed','detail'];
export function portfolioPaths(photo){
  return [photo?.image_path,...(Array.isArray(photo?.extra_image_paths)?photo.extra_image_paths:[])].filter(x=>typeof x==='string'&&x.length);
}
function validVariant(original,value){
  return value===original || (typeof value==='string'&&/^works\/variants\/[a-z0-9-]+\/(thumb|feed|detail)\.webp$/.test(value));
}
export function variantPath(photo,size='feed',original=photo?.image_path){
  if(!original)return null;
  const value=Object.prototype.hasOwnProperty.call(photo?.image_variants||{},original)?photo.image_variants[original]?.[size]:null;
  return validVariant(original,value)?value:original;
}
export function hasVariants(photo){
  const paths=portfolioPaths(photo);
  return paths.length>0&&paths.every(original=>sizes.every(size=>validVariant(original,photo?.image_variants?.[original]?.[size])));
}
export function portfolioFiles(photo){
  return [...new Set(portfolioPaths(photo).flatMap(original=>[original,...sizes.map(size=>variantPath(photo,size,original))]))];
}
