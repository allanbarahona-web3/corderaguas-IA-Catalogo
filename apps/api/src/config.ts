export interface AppConfig {
  port: number;
  allowedOrigins: string[];
  voiceEnabled: boolean;
  catalogIndexPath: string;
  realtimeModel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const portValue = env.PORT ?? '3000';
  if (!/^\d+$/.test(portValue) || Number(portValue) < 1 || Number(portValue) > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const voiceValue = env.VOICE_ENABLED ?? 'false';
  if (voiceValue !== 'true' && voiceValue !== 'false') {
    throw new Error('VOICE_ENABLED must be true or false');
  }

  const allowedOrigins = (env.ALLOWED_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  for (const origin of allowedOrigins) {
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error('ALLOWED_ORIGINS must contain valid HTTP(S) origins');
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) {
      throw new Error('ALLOWED_ORIGINS must contain valid HTTP(S) origins without paths');
    }
  }

  const catalogIndexPath = env.CATALOG_INDEX_PATH ?? 'local-data/catalog-index.json';
  if (!catalogIndexPath.trim() || catalogIndexPath.includes('\0')) {
    throw new Error('CATALOG_INDEX_PATH must be a non-empty file path');
  }
  const realtimeModel = env.OPENAI_REALTIME_MODEL ?? 'gpt-realtime-2.1-mini';
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(realtimeModel)) {
    throw new Error('OPENAI_REALTIME_MODEL must be a valid model identifier');
  }
  return { port: Number(portValue), allowedOrigins, voiceEnabled: voiceValue === 'true', catalogIndexPath, realtimeModel };
}
