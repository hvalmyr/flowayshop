import sharp from 'sharp';
export const MAX_IMAGE_BYTES=20*1024*1024;
const MAX_PIXELS=40000000;
export class InvalidImage extends Error {constructor(){super('Invalid image');}}
function sniff(bytes:Buffer):'jpeg'|'png'|'webp'{
  if(bytes.length<12||bytes.length>MAX_IMAGE_BYTES)throw new InvalidImage();
  if(bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return 'jpeg';
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
  if(bytes.subarray(0,4).toString('ascii')==='RIFF'&&bytes.subarray(8,12).toString('ascii')==='WEBP')return 'webp';
  throw new InvalidImage();
}
export function decodeUpload(value:unknown):Buffer{
  if(typeof value!=='string'||value.length>Math.ceil(MAX_IMAGE_BYTES/3)*4||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))throw new InvalidImage();
  const bytes=Buffer.from(value,'base64');
  if(bytes.toString('base64')!==value)throw new InvalidImage();
  sniff(bytes);return bytes;
}
export async function sanitizeRaster(bytes:Buffer):Promise<Buffer>{
  const kind=sniff(bytes);
  try{
    const img=sharp(bytes,{limitInputPixels:MAX_PIXELS,limitInputChannels:4,failOn:'warning',sequentialRead:true});
    const m=await img.metadata();
    if(m.format!==kind||!m.width||!m.height||m.width*m.height>MAX_PIXELS||m.width>12000||m.height>12000||(m.pages??1)!==1)throw new InvalidImage();
    // Decode and re-encode, never keep source metadata or SVG/HTML.
    return await img.autoOrient().resize({width:2000,height:2000,fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer();
  }catch{throw new InvalidImage();}
}
