import 'server-only';
import { createPaymentChatDatabase } from './postgres-repository';
import { createGroblePaymentChatModule } from './groble-module';
import { createRuntimeCache } from './runtime-cache';
import { requireVerifiedSchoolUser } from '@/lib/auth/require-user';
import { getServerEnv } from '@/lib/env/server';
import { logPaymentChatError } from './payment-chat-diagnostics';
import { paymentChatTls } from './payment-chat-tls';

async function createRuntime() {
  const env = getServerEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required');
  const caPath = process.env.DATABASE_SSL_CA_PATH;
  const database = createPaymentChatDatabase(connectionString, { pool: {
    max: 5,
    ssl: paymentChatTls(connectionString, caPath, process.env.DATABASE_SSL_CA_PEM),
  } });
  try {
    const integration = await createGroblePaymentChatModule({ pool: database.pool, source: process.env,
      appOrigin: env.NEXT_PUBLIC_APP_URL,
      requireUserId: async () => (await requireVerifiedSchoolUser()).user.id,
      onUnexpectedError: error => logPaymentChatError('request', error) });
    return { handle: integration.handle, database };
  } catch (error) {
    try { await database.close(); } catch (cleanup) { logPaymentChatError('runtime', cleanup); }
    throw error;
  }
}

// Cache infrastructure only; authentication is evaluated for every request.
const shared = globalThis as typeof globalThis & { sajuGrobleRuntime?: ReturnType<typeof createRuntimeCache<Awaited<ReturnType<typeof createRuntime>>>> };
export async function handlePaymentChatRequest(request: Request): Promise<Response> {
  try {
    const getRuntime = shared.sajuGrobleRuntime ??= createRuntimeCache(createRuntime);
    const runtime = await getRuntime();
    return await runtime.handle(request);
  } catch (error) {
    logPaymentChatError('runtime', error);
    return Response.json({ code: 'PROVIDER_UNAVAILABLE', message: '서비스 연결 설정을 준비하고 있어요.' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
  }
}
