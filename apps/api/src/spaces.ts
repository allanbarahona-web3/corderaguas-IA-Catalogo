import { S3Client } from '@aws-sdk/client-s3';

export function spacesClient(env: NodeJS.ProcessEnv): { client: S3Client; bucket: string } {
  const { DO_SPACES_REGION: region, DO_SPACES_BUCKET: bucket, DO_SPACES_ACCESS_KEY_ID: accessKeyId, DO_SPACES_SECRET_ACCESS_KEY: secretAccessKey } = env;
  if (!region || !/^[a-z0-9-]+$/.test(region) || !bucket || !/^[a-z0-9][a-z0-9.-]*$/.test(bucket) || !accessKeyId || !secretAccessKey) throw new Error('Spaces configuration unavailable');
  const endpoint = new URL(env.DO_SPACES_ENDPOINT || `https://${region}.digitaloceanspaces.com`);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) throw new Error('Spaces configuration unavailable');
  return { client: new S3Client({ region, endpoint: endpoint.href, credentials: { accessKeyId, secretAccessKey }, maxAttempts: 2 }), bucket };
}
