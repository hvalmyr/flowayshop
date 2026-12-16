import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {decodeUpload,sanitizeRaster,MAX_IMAGE_BYTES} from '../src/lib/image-codec.ts';
test('valid JPEG/PNG/WebP are re-encoded without private metadata',async()=>{
  for(const format of ['jpeg','png','webp']){
    const bytes=await sharp({create:{width:24,height:30,channels:3,background:'#345645'}}).toFormat(format).withMetadata({orientation:1}).toBuffer();
    const out=await sanitizeRaster(decodeUpload(bytes.toString('base64')));
    const m=await sharp(out).metadata();assert.equal(m.format,'webp');assert.equal(m.width,24);assert.equal(m.height,30);assert.equal(m.exif,undefined);assert.equal(m.icc,undefined);
  }
});
test('SVG, disguised HTML, executable and oversize inputs denied before decode',()=>{
  for(const bytes of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),Buffer.from('<html>bad</html>'),Buffer.from('MZ123456789012'),Buffer.alloc(MAX_IMAGE_BYTES+1)])assert.throws(()=>decodeUpload(bytes.toString('base64')));
  assert.throws(()=>decodeUpload('not canonical!'));
});
test('invalid raster and oversized dimensions rejected',async()=>{
  const header=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0]);
  await assert.rejects(sanitizeRaster(header));
  const oversized=await sharp({create:{width:12001,height:1,channels:3,background:'white'}}).png().toBuffer();
  await assert.rejects(sanitizeRaster(oversized));
});
