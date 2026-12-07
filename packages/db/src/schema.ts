import { pgTable, uuid, text, timestamp, boolean, integer, primaryKey, customType } from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
const id = () => uuid("id").primaryKey().defaultRandom();
const now = (n = "created_at") => timestamp(n, { withTimezone: true }).defaultNow();

export const users = pgTable("users", {
  id: id(), email: text("email").notNull().unique(), name: text("name"), passwordHash: text("password_hash"), createdAt: now(),
});

export const connections = pgTable("connections", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  accountLabel: text("account_label"),
  encryptedAccess: bytea("encrypted_access").notNull(),
  encryptedRefresh: bytea("encrypted_refresh"),
  encryptedDek: bytea("encrypted_dek").notNull(),
  scopes: text("scopes").array(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  status: text("status").default("active"),
  createdAt: now(),
});

export const mcpServers = pgTable("mcp_servers", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  createdAt: now(),
});

export const serverTools = pgTable("server_tools", {
  serverId: uuid("server_id").notNull().references(() => mcpServers.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").references(() => connections.id, { onDelete: "cascade" }),
  toolName: text("tool_name").notNull(),
  enabled: boolean("enabled").default(true),
  requireConfirm: boolean("require_confirm").default(false),
}, (t) => [primaryKey({ columns: [t.serverId, t.toolName] })]);

export const oauthClients = pgTable("oauth_clients", {
  clientId: text("client_id").primaryKey(),
  clientName: text("client_name"),
  redirectUris: text("redirect_uris").array().notNull(),
  createdAt: now(),
});

export const oauthTokens = pgTable("oauth_tokens", {
  id: id(),
  clientId: text("client_id").references(() => oauthClients.clientId),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  serverId: uuid("server_id").notNull().references(() => mcpServers.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  refreshHash: text("refresh_hash").unique(),
  scopes: text("scopes").array(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const toolCalls = pgTable("tool_calls", {
  id: id(),
  serverId: uuid("server_id").notNull().references(() => mcpServers.id, { onDelete: "cascade" }),
  toolName: text("tool_name").notNull(),
  status: text("status").notNull(),
  durationMs: integer("duration_ms"),
  errorMessage: text("error_message"),
  createdAt: now(),
});

export const oauthCodes = pgTable("oauth_codes", {
  codeHash: text("code_hash").primaryKey(),
  clientId: text("client_id").notNull().references(() => oauthClients.clientId),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  serverId: uuid("server_id").notNull().references(() => mcpServers.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  scopes: text("scopes").array(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
