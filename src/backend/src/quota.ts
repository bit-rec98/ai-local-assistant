import type { AuthConfig, FetchLike, QuotaResult, QuotaStore } from './types.ts';

/**
 * Daily quotas stored in Supabase Postgres (see ../supabase/migrations), so they survive restarts of
 * the free Render instance. Only the backend can call the function: it uses the secret key.
 */
export function createSupabaseQuotaStore(config: AuthConfig, fetchImpl: FetchLike = fetch): QuotaStore {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: config.supabaseSecretKey,
  };
  // New secret keys (sb_secret_...) go only in the apikey header; legacy service_role keys are JWTs
  // and are also sent as a bearer token.
  if (!config.supabaseSecretKey.startsWith('sb_')) {
    headers.Authorization = `Bearer ${config.supabaseSecretKey}`;
  }

  return {
    async consume(userId) {
      const res = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/consume_chat_quota`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          p_user_id: userId,
          p_user_limit: config.dailyUserLimit,
          p_global_limit: config.dailyGlobalLimit,
        }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`Quota check failed with status ${res.status}: ${detail.slice(0, 300)}`);
      }
      return (await res.json()) as QuotaResult;
    },
  };
}

/** In-memory quotas for local development with AUTH_DISABLED=true. Resets on restart. */
export function createMemoryQuotaStore(config: Pick<AuthConfig, 'dailyUserLimit' | 'dailyGlobalLimit'>): QuotaStore {
  let day = '';
  const counts = new Map<string, number>();
  return {
    async consume(userId) {
      const today = new Date().toISOString().slice(0, 10);
      if (today !== day) {
        day = today;
        counts.clear();
      }
      const user = counts.get(userId) ?? 0;
      const global = counts.get('*') ?? 0;
      if (user >= config.dailyUserLimit) return { allowed: false, reason: 'user' };
      if (global >= config.dailyGlobalLimit) return { allowed: false, reason: 'global' };
      counts.set(userId, user + 1);
      counts.set('*', global + 1);
      return { allowed: true, remaining: config.dailyUserLimit - user - 1 };
    },
  };
}
