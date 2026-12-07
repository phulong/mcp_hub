import { z } from "zod";

export interface ToolContext { accessToken: string; userId: string }

export interface ToolDef<I extends z.ZodObject<any> = z.ZodObject<any>> {
  name: string;
  title: string;
  description: string;
  input: I;
  readOnly: boolean;
  handler: (args: z.infer<I>, ctx: ToolContext) => Promise<unknown>;
}

export interface OAuthConfig {
  authorizeUrl: string;
  tokenUrl: string;
  scopes: string[];
  clientIdEnv: string;
  clientSecretEnv: string;
  /** Extra query params for the authorize URL (e.g. access_type=offline). */
  authorizeParams?: Record<string, string>;
  /** How client credentials reach the token endpoint. Default "body". */
  tokenAuth?: "body" | "basic";
  /** Send the token request as JSON instead of form-encoding. */
  tokenJson?: boolean;
  /** Query-param name carrying scopes (Slack uses "scope" for bot, default "scope"). */
  scopeSeparator?: string;
}

export interface TokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresInSec?: number;
  scopes?: string[];
  accountLabel?: string;
}

export interface Integration {
  id: string;
  name: string;
  /** OAuth providers set this; token-based providers (e.g. Telegram bot) set `tokenAuth` instead. */
  oauth?: OAuthConfig;
  /** Paste-a-token connection: validate it and return an account label. */
  tokenConnect?: { label: string; help: string; validate: (token: string) => Promise<string> };
  tools: ToolDef[];
  /** Normalise the provider's token response (some wrap tokens differently). */
  parseToken?: (raw: any) => TokenResult;
  /** Best-effort label for the connected account. */
  fetchAccountLabel?: (accessToken: string, raw: any) => Promise<string | undefined>;
}
