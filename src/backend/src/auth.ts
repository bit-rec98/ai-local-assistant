import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload } from 'jose';
import type { AuthConfig, AuthUser, FetchLike } from './types.ts';

export class AuthError extends Error {
  readonly status = 401;
}

export type TokenVerifier = (token: string) => Promise<AuthUser>;

/** Reads "Bearer <token>" from an Authorization header. */
export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return match?.[1] ?? null;
}

function userFromClaims(payload: JWTPayload & { email?: unknown; role?: unknown; is_anonymous?: unknown }): AuthUser {
  if (!payload.sub) throw new AuthError('Token has no subject');
  if (payload.role !== 'authenticated') throw new AuthError('Not a signed-in user');
  // Anonymous sign-ins (if ever enabled in Supabase) must not unlock the chat.
  if (payload.is_anonymous === true) throw new AuthError('Anonymous users are not allowed');
  return { id: payload.sub, email: typeof payload.email === 'string' ? payload.email : undefined };
}

/**
 * Verifies Supabase access tokens.
 *
 * - Projects with asymmetric signing keys (the default for new projects): the signature is checked
 *   locally against the project's public keys (JWKS), which jose caches.
 * - Projects still on the legacy shared secret (HS256): Supabase recommends asking the Auth server,
 *   so the token is checked with GET /auth/v1/user.
 */
export function createSupabaseVerifier(config: AuthConfig, fetchImpl: FetchLike = fetch): TokenVerifier {
  const issuer = `${config.supabaseUrl}/auth/v1`;
  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));

  return async (token) => {
    let alg: string | undefined;
    try {
      alg = decodeProtectedHeader(token).alg;
    } catch {
      throw new AuthError('Malformed token');
    }

    if (alg && !alg.startsWith('HS')) {
      try {
        const { payload } = await jwtVerify(token, jwks, { issuer, audience: 'authenticated' });
        return userFromClaims(payload);
      } catch (err) {
        if (err instanceof AuthError) throw err;
        throw new AuthError('Invalid or expired token');
      }
    }

    // Legacy HS256 tokens: let the Auth server validate them.
    const res = await fetchImpl(`${issuer}/user`, {
      headers: { apikey: config.supabaseSecretKey, Authorization: `Bearer ${token}` },
    });
    if (res.status === 401 || res.status === 403) throw new AuthError('Invalid or expired token');
    if (!res.ok) throw new Error(`Supabase auth check failed with status ${res.status}`);
    const user = (await res.json()) as { id?: string; email?: string; is_anonymous?: boolean; role?: string };
    return userFromClaims({ sub: user.id, email: user.email, is_anonymous: user.is_anonymous, role: 'authenticated' });
  };
}
