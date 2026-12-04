const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const helper=import('data:text/javascript;base64,'+fs.readFileSync(path.join(__dirname,'..','utils','portfolioVariants.js')).toString('base64'));
const original='works/legacy.jpg',other='works/second.jpg';
const thumb='works/variants/abc-123/thumb.webp',feed='works/variants/abc-123/feed.webp';
test('legacy photos retain original; invalid variants never become URLs',async()=>{
  const {variantPath,hasVariants,portfolioFiles}=await helper;
  const p={image_path:original,extra_image_paths:[other]};
  assert.equal(variantPath(p,'thumb'),original);
  assert.equal(hasVariants(p),false);
  assert.deepEqual(portfolioFiles(p),[original,other]);
  p.image_variants={[original]:{thumb:'https://untrusted.example/image',feed,detail:original}};
  assert.equal(variantPath(p,'thumb'),original);
  assert.equal(variantPath(p,'feed'),feed);
  assert.deepEqual(portfolioFiles(p),[original,feed,other]);
});
test('complete variants preserve originals and deduplicate cleanup',async()=>{
  const {variantPath,hasVariants,portfolioFiles}=await helper;
  const p={image_path:original,extra_image_paths:[other],image_variants:{[original]:{thumb,feed,detail:original},[other]:{thumb:other,feed:other,detail:other}}};
  assert.equal(hasVariants(p),true);
  assert.equal(variantPath(p,'thumb'),thumb);
  assert.equal(variantPath(p,'detail',other),other);
  assert.deepEqual(portfolioFiles(p),[original,thumb,feed,other]);
});
