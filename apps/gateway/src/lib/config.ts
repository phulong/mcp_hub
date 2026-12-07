export interface Config {
  appUrl: string;
  gatewayUrl: string;
  authSecret: string;
  secureCookies: boolean;
  cookieDomain?: string;
  accessTtlSec: number;
  refreshTtlSec: number;
  rateLimit: { perTokenPerMin: number; perUserPerMin: number };
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const gatewayUrl = (env.GATEWAY_URL ?? "http://localhost:8787").replace(/\/$/, "");
  const authSecret = env.AUTH_SECRET ?? "";
  if (authSecret.length < 16 || authSecret === "change-me") throw new Error("AUTH_SECRET phải đặt và dài ≥ 16 ký tự");
  return {
    appUrl: (env.APP_URL ?? "http://localhost:3000").replace(/\/$/, ""),
    gatewayUrl, authSecret,
    secureCookies: gatewayUrl.startsWith("https://"),
    cookieDomain: env.COOKIE_DOMAIN || undefined,
    accessTtlSec: 3600, refreshTtlSec: 30 * 86400,
    rateLimit: {
      perTokenPerMin: Number(env.RATE_LIMIT_TOKEN_PER_MIN ?? 120),
      perUserPerMin: Number(env.RATE_LIMIT_USER_PER_MIN ?? 600),
    },
  };
}
