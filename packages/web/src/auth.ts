/** Sign-in through Cognito's hosted page (authorization code + PKCE). The hosted page handles the password and MFA. */
export interface AppConfig {
  apiUrl: string;
  region: string;
  cognitoDomain: string;
  clientId: string;
  redirectUri: string;
}

let config: AppConfig | undefined;
export async function loadConfig(): Promise<AppConfig> {
  if (!config) config = (await (await fetch("/config.json", { cache: "no-store" })).json()) as AppConfig;
  return config;
}

const TOKEN_KEY = "wpm.idToken";
const VERIFIER_KEY = "wpm.verifier";

function b64url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function tokenExpiry(token: string): number {
  try {
    const payload = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/")));
    return Number(payload.exp) * 1000;
  } catch {
    return 0;
  }
}

export function currentToken(): string | null {
  const t = sessionStorage.getItem(TOKEN_KEY);
  if (!t || tokenExpiry(t) < Date.now() + 30_000) return null;
  return t;
}

export async function startLogin(): Promise<void> {
  const c = await loadConfig();
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)).buffer);
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const q = new URLSearchParams({
    response_type: "code", client_id: c.clientId, redirect_uri: c.redirectUri, scope: "openid email",
    code_challenge_method: "S256", code_challenge: challenge,
  });
  window.location.assign(`https://${c.cognitoDomain}/oauth2/authorize?${q}`);
}

/** Call on load: if the page was opened with ?code=, trade it for a token. */
export async function finishLoginIfReturning(): Promise<void> {
  const code = new URLSearchParams(window.location.search).get("code");
  if (!code) return;
  const c = await loadConfig();
  const verifier = sessionStorage.getItem(VERIFIER_KEY) ?? "";
  const res = await fetch(`https://${c.cognitoDomain}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", client_id: c.clientId, code, redirect_uri: c.redirectUri, code_verifier: verifier,
    }),
  });
  window.history.replaceState({}, "", window.location.pathname);
  sessionStorage.removeItem(VERIFIER_KEY);
  if (!res.ok) throw new Error("Sign-in failed. Try again.");
  const json = (await res.json()) as { id_token: string };
  sessionStorage.setItem(TOKEN_KEY, json.id_token);
}

export async function logout(): Promise<void> {
  const c = await loadConfig();
  sessionStorage.removeItem(TOKEN_KEY);
  window.location.assign(`https://${c.cognitoDomain}/logout?${new URLSearchParams({ client_id: c.clientId, logout_uri: c.redirectUri })}`);
}
