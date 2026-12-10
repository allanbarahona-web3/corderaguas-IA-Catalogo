export interface AppConfig {
  port: number;
  bindAddress: string;
  allowedOrigins: string[];
  voiceEnabled: boolean;
  catalogIndexPath: string;
  catalogIndexSpacesKey?: string;
  realtimeModel: string;
  voiceSessionSeconds: number;
  voiceBetaOrigin?: string;
  voiceApiOrigin?: string;
  voiceBetaAccessCode?: string;
  voicePublicAccess?: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const portValue = env.PORT ?? '3000';
  if (!/^\d+$/.test(portValue) || Number(portValue) < 1 || Number(portValue) > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }
  const bindAddress = env.API_BIND_ADDRESS ?? '127.0.0.1';
  if (!['127.0.0.1', '0.0.0.0'].includes(bindAddress)) throw new Error('API_BIND_ADDRESS must be 127.0.0.1 or 0.0.0.0');

  const voiceValue = env.VOICE_ENABLED ?? 'false';
  if (voiceValue !== 'true' && voiceValue !== 'false') {
    throw new Error('VOICE_ENABLED must be true or false');
  }
  const voiceBetaOrigin = env.VOICE_BETA_ORIGIN || undefined;
  const voiceApiOrigin = env.VOICE_API_ORIGIN || undefined;
  const voiceBetaAccessCode = env.VOICE_BETA_ACCESS_CODE || undefined;
  const publicAccessValue = env.VOICE_PUBLIC_ACCESS ?? 'false';
  if (publicAccessValue !== 'true' && publicAccessValue !== 'false') throw new Error('VOICE_PUBLIC_ACCESS must be true or false');
  const voicePublicAccess = publicAccessValue === 'true';
  const publicVoice = voiceValue === 'true' && bindAddress !== '127.0.0.1';
  if (publicVoice) {
    if (env.CATALOG_PREVIEW_ENABLED === 'true') throw new Error('Public voice cannot serve the local catalog preview');
    for (const origin of [voiceBetaOrigin, voiceApiOrigin]) {
      let url: URL; try { url = new URL(origin || ''); } catch { throw new Error('Public voice requires exact HTTPS origins'); }
      if (url.protocol !== 'https:' || url.origin !== origin) throw new Error('Public voice requires exact HTTPS origins');
    }
    if (!voicePublicAccess && (!voiceBetaAccessCode || voiceBetaAccessCode.length < 24 || voiceBetaAccessCode.length > 256)) throw new Error('Public voice requires a beta access code of 24–256 characters');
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
  const catalogIndexSpacesKey = env.CATALOG_INDEX_SPACES_KEY || undefined;
  if (catalogIndexSpacesKey && (!/^[a-zA-Z0-9][a-zA-Z0-9/_\-.]*\.json$/.test(catalogIndexSpacesKey) || catalogIndexSpacesKey.includes('//') || catalogIndexSpacesKey.split('/').some(part => part === '.' || part === '..'))) throw new Error('CATALOG_INDEX_SPACES_KEY must be a valid JSON object key');
  const realtimeModel = env.OPENAI_REALTIME_MODEL ?? 'gpt-realtime-2.1-mini';
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(realtimeModel)) {
    throw new Error('OPENAI_REALTIME_MODEL must be a valid model identifier');
  }
  const duration = env.VOICE_SESSION_SECONDS ?? '120';
  if (!/^\d+$/.test(duration) || Number(duration) < 20 || Number(duration) > 600) {
    throw new Error('VOICE_SESSION_SECONDS must be an integer between 20 and 600');
  }
  if (publicVoice && (Number(duration) > (voicePublicAccess ? 180 : 120) || !voiceBetaOrigin || !allowedOrigins.includes(voiceBetaOrigin))) throw new Error('Public voice requires the allowed origin and a session limit within the configured access mode');
  return { port: Number(portValue), bindAddress, allowedOrigins, voiceEnabled: voiceValue === 'true', catalogIndexPath, realtimeModel, voiceSessionSeconds: Number(duration), ...(voicePublicAccess ? { voicePublicAccess } : {}), ...(catalogIndexSpacesKey ? { catalogIndexSpacesKey } : {}), ...(voiceBetaOrigin ? { voiceBetaOrigin } : {}), ...(voiceApiOrigin ? { voiceApiOrigin } : {}), ...(voiceBetaAccessCode ? { voiceBetaAccessCode } : {}) };
}
