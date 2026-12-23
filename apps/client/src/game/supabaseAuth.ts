export interface SupabaseAuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  userId: string;
  email: string;
  heroName?: string;
}

const SESSION_KEY = "varendal_auth_session_v1";
const HERO_NAME_KEY = "varendal_hero_name_v1";

function getAuthConfig(): { url: string; publishableKey: string } | null {
  const url = String(import.meta.env.VITE_SUPABASE_URL ?? "")
    .trim()
    .replace(/\/+$/, "");
  const publishableKey = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "").trim();
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

export function isSupabaseAuthConfigured(): boolean {
  return getAuthConfig() !== null;
}

export function getSavedHeroName(): string | null {
  try {
    const val = window.localStorage.getItem(HERO_NAME_KEY)?.trim();
    return val || null;
  } catch {
    return null;
  }
}

export function saveHeroName(name: string): void {
  try {
    const clean = name.trim().slice(0, 18);
    if (clean) window.localStorage.setItem(HERO_NAME_KEY, clean);
  } catch {
    // ignore storage restrictions
  }
}

export function getStoredAuthSession(): SupabaseAuthSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SupabaseAuthSession;
    if (!parsed?.accessToken || !parsed?.userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function storeAuthSession(session: SupabaseAuthSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(SESSION_KEY);
    } else {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore
  }
}

function parseTokenResponse(
  json: Record<string, unknown>,
  fallbackHeroName?: string
): SupabaseAuthSession | null {
  const accessToken = typeof json.access_token === "string" ? json.access_token : "";
  const refreshToken = typeof json.refresh_token === "string" ? json.refresh_token : "";
  const expiresIn = Number(json.expires_in ?? 3600);
  const user = (json.user ?? {}) as Record<string, unknown>;
  const userId = typeof user.id === "string" ? user.id : "";
  const email = typeof user.email === "string" ? user.email : "";
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const heroName =
    (typeof meta.hero_name === "string" && meta.hero_name.trim()) || fallbackHeroName;
  if (!accessToken || !userId) return null;
  return {
    accessToken,
    refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
    userId,
    email,
    heroName,
  };
}

export async function refreshAuthSessionIfNeeded(): Promise<SupabaseAuthSession | null> {
  const current = getStoredAuthSession();
  if (!current) return null;
  // Still valid for > 2 minutes
  if (current.expiresAt - Date.now() > 120_000) return current;
  const cfg = getAuthConfig();
  if (!cfg || !current.refreshToken) return current;

  try {
    const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: {
        apikey: cfg.publishableKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: current.refreshToken }),
    });
    if (!res.ok) {
      storeAuthSession(null);
      return null;
    }
    const json = (await res.json()) as Record<string, unknown>;
    const next = parseTokenResponse(json, current.heroName);
    if (next) storeAuthSession(next);
    return next;
  } catch {
    return current;
  }
}

export async function signInWithPassword(
  email: string,
  password: string
): Promise<{ session?: SupabaseAuthSession; error?: string }> {
  const cfg = getAuthConfig();
  if (!cfg) return { error: "Supabase Auth is not configured in .env." };

  try {
    const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: cfg.publishableKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: email.trim(), password }),
    });
    const json = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      const msg =
        String(json.error_description || json.msg || json.message || "Invalid email or password.");
      return { error: msg };
    }
    const session = parseTokenResponse(json);
    if (!session) return { error: "Unexpected authentication response." };
    storeAuthSession(session);
    if (session.heroName) saveHeroName(session.heroName);
    return { session };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Network error while signing in." };
  }
}

export async function signUpWithPassword(
  email: string,
  password: string,
  heroName: string
): Promise<{ session?: SupabaseAuthSession; needsEmailConfirm?: boolean; error?: string }> {
  const cfg = getAuthConfig();
  if (!cfg) return { error: "Supabase Auth is not configured in .env." };

  try {
    const cleanHero = heroName.trim().slice(0, 18);
    const res = await fetch(`${cfg.url}/auth/v1/signup`, {
      method: "POST",
      headers: {
        apikey: cfg.publishableKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: email.trim(),
        password,
        data: cleanHero ? { hero_name: cleanHero } : undefined,
      }),
    });
    const json = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      const msg =
        String(json.msg || json.error_description || json.message || "Could not create account.");
      return { error: msg };
    }
    const session = parseTokenResponse(json, cleanHero);
    if (session) {
      storeAuthSession(session);
      if (cleanHero) saveHeroName(cleanHero);
      return { session };
    }
    // Supabase project requires email confirmation before issuing access_token
    if (cleanHero) saveHeroName(cleanHero);
    return { needsEmailConfirm: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Network error while creating account." };
  }
}

export async function signOutSession(): Promise<void> {
  const current = getStoredAuthSession();
  storeAuthSession(null);
  const cfg = getAuthConfig();
  if (!cfg || !current?.accessToken) return;
  try {
    await fetch(`${cfg.url}/auth/v1/logout`, {
      method: "POST",
      headers: {
        apikey: cfg.publishableKey,
        Authorization: `Bearer ${current.accessToken}`,
      },
    });
  } catch {
    // ignore best-effort logout
  }
}
