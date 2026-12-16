import {S3Client,PutObjectCommand,GetObjectCommand} from '@aws-sdk/client-s3';
import {MAX_IMAGE_BYTES} from './image-codec';
export interface AssetStore{put(key:string,bytes:Buffer,mime:string):Promise<void>;get(key:string):Promise<Buffer>}
const safeKey=/^(?:original|derivative)\/[a-f0-9]{64}\/[a-f0-9]{64}(?:\.webp)?$/;
function check(key:string){if(!safeKey.test(key))throw new Error('Invalid object key');}
export function localS3():AssetStore{
  if(process.env.NODE_ENV==='production'||process.env.PAYMENT_MODE!=='disabled')throw new Error('M1 storage is local only');
  const endpoint=new URL(process.env.FLOWAY_S3_ENDPOINT??'');
  if(endpoint.protocol!=='http:'||endpoint.hostname!=='127.0.0.1'||endpoint.port!=='8333'||endpoint.pathname!=='/'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash)throw new Error('Only loopback S3 fixture allowed');
  const accessKeyId=process.env.FLOWAY_S3_ACCESS_KEY,secretAccessKey=process.env.FLOWAY_S3_SECRET_KEY;
  if(!accessKeyId||!secretAccessKey||process.env.FLOWAY_S3_BUCKET!=='floway-m1')throw new Error('Missing local S3 configuration');
  const client=new S3Client({endpoint:endpoint.href,region:'us-east-1',forcePathStyle:true,credentials:{accessKeyId,secretAccessKey},
    requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED',maxAttempts:2});
  const bucket='floway-m1';
  return{
    async put(key,bytes,mime){check(key);if(bytes.length>MAX_IMAGE_BYTES)throw new Error('Object too large');
      await client.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:bytes,ContentType:mime,CacheControl:'no-store'}),{abortSignal:AbortSignal.timeout(20000)});
    },
    async get(key){check(key);const r=await client.send(new GetObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(20000)});
      if(!r.Body||typeof r.ContentLength!=='number'||r.ContentLength>MAX_IMAGE_BYTES)throw new Error('Invalid object size');
      const chunks:Buffer[]=[];let total=0;
      for await(const chunk of r.Body as AsyncIterable<Uint8Array>){const b=Buffer.from(chunk);total+=b.length;if(total>MAX_IMAGE_BYTES)throw new Error('Object too large');chunks.push(b);}
      if(total!==r.ContentLength)throw new Error('Truncated object');
      return Buffer.concat(chunks,total);
    }
  };
}
