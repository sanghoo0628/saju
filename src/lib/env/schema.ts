import { z } from 'zod';

const optionalText = z.preprocess((v) => v === '' ? undefined : v, z.string().optional());
const optionalUrl = z.preprocess((v) => v === '' ? undefined : v, z.url().optional());
const dailyLimit = (fallback: number) => z.preprocess((v) => v === '' || v === undefined ? undefined : v,
  z.coerce.number().int().min(1).max(100000).default(fallback));
const flag = z.enum(['true', 'false']).default('false').transform(v => v === 'true');

export class ConfigurationError extends Error {
  constructor(public readonly fields: string[]) {
    super(`설정이 필요합니다: ${fields.join(', ')}`);
    this.name = 'ConfigurationError';
  }
}

const serverSchema = z.object({
  APP_ENV: z.enum(['development', 'preview', 'production']).default('development'),
  NEXT_PUBLIC_APP_URL: z.url().default('http://localhost:3000'),
  NEXT_PUBLIC_SUPABASE_URL: optionalUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optionalText,
  SUPABASE_SECRET_KEY: optionalText,
  ALLOWED_EMAIL_DOMAINS: z.string().default(''),
  SAJU_PROVIDER: z.enum(['mock', 'unconfigured', 'hrum']).default('unconfigured'),
  SAJU_FINGERPRINT_SECRET: optionalText,
  SAJU_API_BASE_URL: optionalUrl,
  SAJU_API_KEY: optionalText,
  // Daily billed HRUM calls (Asia/Seoul day). Per user and whole project; shared by all fortune routes.
  FORTUNE_DAILY_USER_LIMIT: dailyLimit(5),
  FORTUNE_DAILY_TOTAL_LIMIT: dailyLimit(15),
  PAYMENTS_ENABLED: flag,
  MOCK_PAYMENTS_ENABLED: flag,
  DATABASE_URL: optionalText,
  GROBLE_PAYMENT_URL: optionalUrl,
  GROBLE_PRODUCT_ID: optionalText,
  GROBLE_WEBHOOK_SECRET: optionalText,
  MATCHING_STRATEGY: z.enum(['legacy_demo_v1', 'saju_hybrid_v0_1']).optional(),
  // B legacy score HMAC key. Server-only, separate from SAJU_FINGERPRINT_SECRET.
  SCORE_HMAC_SECRET: optionalText,
  ACTIVITY_BOOKING_PROVIDER: z.enum(['disabled']).default('disabled'),
}).superRefine((v, ctx) => {
  const issue = (field: string) => ctx.addIssue({ code: 'custom', path: [field], message: 'Invalid configuration' });
  if (!!v.NEXT_PUBLIC_SUPABASE_URL !== !!v.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) issue('NEXT_PUBLIC_SUPABASE_URL/NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  if (v.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY && !v.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_')) issue('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  if (v.SAJU_FINGERPRINT_SECRET && v.SAJU_FINGERPRINT_SECRET.length < 32) issue('SAJU_FINGERPRINT_SECRET');
  if (v.SCORE_HMAC_SECRET && v.SCORE_HMAC_SECRET.length < 32) issue('SCORE_HMAC_SECRET');
  if (v.SAJU_API_BASE_URL && v.SAJU_API_BASE_URL.replace(/\/$/, '') !== 'https://api.hrum.ai/api/v1/partners/v1') issue('SAJU_API_BASE_URL');
  if (v.SAJU_PROVIDER === 'hrum' && v.SAJU_API_KEY && !v.SAJU_FINGERPRINT_SECRET) issue('SAJU_FINGERPRINT_SECRET');
  if (v.SAJU_API_KEY && /[\r\n\s]/.test(v.SAJU_API_KEY)) issue('SAJU_API_KEY');
  const domains = v.ALLOWED_EMAIL_DOMAINS.split(',').map(d => d.trim()).filter(Boolean);
  if (domains.some(d => !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(d))) issue('ALLOWED_EMAIL_DOMAINS');
  let appUrl: URL;
  try { appUrl = new URL(v.NEXT_PUBLIC_APP_URL); } catch { return; }
  if (appUrl.username || appUrl.password || appUrl.pathname !== '/' || appUrl.search || appUrl.hash) issue('NEXT_PUBLIC_APP_URL');
  if (v.APP_ENV === 'development' && !['localhost', '127.0.0.1', '[::1]'].includes(appUrl.hostname)) issue('APP_ENV');
  if (v.APP_ENV === 'preview' && appUrl.protocol !== 'https:') issue('NEXT_PUBLIC_APP_URL');
  if (v.MOCK_PAYMENTS_ENABLED) issue('MOCK_PAYMENTS_ENABLED');
  if (v.PAYMENTS_ENABLED) {
    if (appUrl.protocol !== 'https:') issue('NEXT_PUBLIC_APP_URL');
    if (!v.DATABASE_URL) issue('DATABASE_URL');
    if (!v.GROBLE_PAYMENT_URL) issue('GROBLE_PAYMENT_URL');
    else {
      const url = new URL(v.GROBLE_PAYMENT_URL);
      if (url.protocol !== 'https:' || !['groble.im','www.groble.im'].includes(url.hostname)
        || url.username || url.password || url.port || url.hash || !/^\/payment\/[^/]+\/?$/.test(url.pathname)) issue('GROBLE_PAYMENT_URL');
    }
    if (!v.GROBLE_PRODUCT_ID || v.GROBLE_PRODUCT_ID !== v.GROBLE_PRODUCT_ID.trim()) issue('GROBLE_PRODUCT_ID');
    if (!v.GROBLE_WEBHOOK_SECRET || /\s/.test(v.GROBLE_WEBHOOK_SECRET)) issue('GROBLE_WEBHOOK_SECRET');
  }
  if (v.APP_ENV === 'production') {
    if (appUrl.protocol !== 'https:') issue('NEXT_PUBLIC_APP_URL');
    if (!v.NEXT_PUBLIC_SUPABASE_URL) issue('NEXT_PUBLIC_SUPABASE_URL');
    if (v.NEXT_PUBLIC_SUPABASE_URL && !v.NEXT_PUBLIC_SUPABASE_URL.startsWith('https://')) issue('NEXT_PUBLIC_SUPABASE_URL');
    if (!domains.length) issue('ALLOWED_EMAIL_DOMAINS');
    if (v.SAJU_PROVIDER === 'mock') issue('SAJU_PROVIDER');
    if (!v.MATCHING_STRATEGY) issue('MATCHING_STRATEGY');
    if (v.MATCHING_STRATEGY === 'legacy_demo_v1' && !v.SCORE_HMAC_SECRET) issue('SCORE_HMAC_SECRET');
  }
});

export function parseServerEnv(source: Record<string, string | undefined>) {
  const result = serverSchema.safeParse(source);
  if (!result.success) throw new ConfigurationError([...new Set(result.error.issues.map(i => i.path.join('.')))]);
  if (source.VERCEL_ENV === 'production' && result.data.APP_ENV !== 'production')
    throw new ConfigurationError(['APP_ENV']);
  return result.data;
}
