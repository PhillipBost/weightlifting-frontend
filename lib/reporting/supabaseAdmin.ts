import { createClient } from '@supabase/supabase-js';
import { createClient as createServerClient } from '@/lib/supabase/server';

const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL!;
const supabaseServiceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY!;
const basicAuthUser = process.env.BASIC_AUTH_USER;
const basicAuthPass = process.env.BASIC_AUTH_PASSWORD;

/**
 * Creates a server-only service-role Supabase client with optional Basic proxy
 * authentication headers matching existing admin API routes.
 */
export function getSupabaseAdmin() {
  const customHeaders: Record<string, string> = {};
  if (basicAuthUser && basicAuthPass) {
    customHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(
      `${basicAuthUser}:${basicAuthPass}`
    ).toString('base64')}`;
  }

  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: customHeaders },
  });
}

export interface AuthenticatedSessionUser {
  id: string;
  email: string | null;
  role: string;
}

/**
 * Resolves the current authenticated user (if any) and their authoritative
 * role from public.profiles.
 */
export async function getAuthenticatedUserWithRole(): Promise<AuthenticatedSessionUser | null> {
  try {
    const serverSupabase = await createServerClient();
    const {
      data: { user },
      error,
    } = await serverSupabase.auth.getUser();

    if (error || !user) {
      return null;
    }

    const supabaseAdmin = getSupabaseAdmin();
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    return {
      id: user.id,
      email: user.email ?? null,
      role: (profile?.role || 'default').toLowerCase(),
    };
  } catch {
    return null;
  }
}
