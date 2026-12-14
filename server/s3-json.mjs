import { GetObjectCommand } from '@aws-sdk/client-s3';

export async function readS3Json(s3, Bucket, Key) {
  const { Body } = await s3.send(new GetObjectCommand({ Bucket, Key }));
  return JSON.parse(await Body.transformToString());
}
