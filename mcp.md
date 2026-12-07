# MCP Hub — Nền tảng quản lý & kết nối MCP cho Claude

> Tài liệu khởi tạo dự án (project spec). Dùng làm README ban đầu, tài liệu thiết kế, hoặc làm prompt để giao cho AI coding agent (Claude Code) dựng project.

---

## 1. Tổng quan

**MCP Hub** là một nền tảng tương tự Composio Connect: cho phép người dùng kết nối tài khoản các ứng dụng (GitHub, Gmail, Slack, Notion…), chọn tool muốn bật, rồi nhận **một URL MCP duy nhất** để dán vào Claude (Custom Connector), Claude Code, Cursor hoặc bất kỳ MCP client nào.

### Mục tiêu
- Một chỗ duy nhất để **tạo, cấu hình, bảo mật và giám sát** các MCP server.
- Người dùng không cần tự viết hay tự host MCP server.
- Token của bên thứ ba được lưu **mã hóa**, tự động refresh.
- Có log/audit cho mọi lần gọi tool.

### Đối tượng sử dụng
- Cá nhân muốn Claude truy cập app của mình.
- Team/doanh nghiệp muốn quản lý tập trung quyền truy cập của AI.

---

## 2. Tính năng

### MVP (v0.1)
- [ ] Đăng ký / đăng nhập (email + Google).
- [ ] Kết nối tài khoản bên thứ ba qua OAuth (bắt đầu với **GitHub**, sau đó **Gmail**, **Slack**).
- [ ] Tạo **MCP Server** (một "profile" gồm nhiều app + danh sách tool được bật).
- [ ] Sinh URL MCP: `https://api.mcphub.dev/mcp/{server_id}`.
- [ ] Endpoint MCP chuẩn **Streamable HTTP** (`initialize`, `tools/list`, `tools/call`).
- [ ] OAuth 2.1 giữa MCP client (Claude) và MCP Hub.
- [ ] Bật/tắt từng tool.
- [ ] Log lịch sử gọi tool (thời gian, tool, trạng thái, thời lượng).

### v0.2
- [ ] Thêm app: Notion, Google Calendar, Google Drive, Linear, Jira.
- [ ] Sinh tool tự động từ **OpenAPI spec**.
- [ ] Đăng ký **MCP server bên ngoài** (proxy tới server MCP có sẵn của bên thứ ba).
- [ ] Rate limit theo user / server.
- [ ] Tool "xác nhận trước khi ghi" (yêu cầu confirm cho thao tác ghi/xóa).

### v1.0
- [ ] Workspace / team, phân quyền (Owner, Admin, Member).
- [ ] API key cho truy cập lập trình.
- [ ] Dashboard thống kê (số lần gọi, tỉ lệ lỗi, tool dùng nhiều nhất).
- [ ] Tool search (meta-tool giúp Claude tìm tool khi có quá nhiều tool).
- [ ] Billing (Stripe).

---

## 3. Kiến trúc

```
┌──────────────┐   OAuth 2.1 + Streamable HTTP   ┌───────────────────────────────┐        ┌─────────────┐
│  Claude /    │ ──────────────────────────────▶ │          MCP Hub              │ ─────▶ │  GitHub API │
│  MCP client  │                                 │  ┌─────────────────────────┐  │        ├─────────────┤
└──────────────┘                                 │  │ Auth server (OAuth 2.1) │  │ ─────▶ │  Gmail API  │
                                                 │  ├─────────────────────────┤  │        ├─────────────┤
┌──────────────┐        HTTPS (web UI)           │  │ MCP gateway / router    │  │ ─────▶ │  Slack API  │
│  Dashboard   │ ──────────────────────────────▶ │  ├─────────────────────────┤  │        └─────────────┘
│  (Next.js)   │                                 │  │ Integration registry    │  │
└──────────────┘                                 │  ├─────────────────────────┤  │
                                                 │  │ Token vault (encrypted) │  │
                                                 │  └─────────────────────────┘  │
                                                 │     Postgres  ·  Redis        │
                                                 └───────────────────────────────┘
```

### Thành phần
| Thành phần | Vai trò |
|---|---|
| **Dashboard** | UI cho người dùng: kết nối app, tạo server, bật/tắt tool, xem log. |
| **Auth server** | OAuth 2.1 (PKCE, Dynamic Client Registration) để MCP client lấy access token. |
| **MCP gateway** | Nhận request MCP, xác thực token, tra `server_id` → danh sách tool, định tuyến `tools/call` tới integration tương ứng. |
| **Integration registry** | Định nghĩa mỗi app: thông tin OAuth, danh sách tool (name, description, input schema, handler). |
| **Token vault** | Lưu access/refresh token của bên thứ ba, mã hóa AES-256-GCM (envelope encryption với KMS). |
| **Worker** | Refresh token sắp hết hạn, dọn log cũ, gửi webhook. |

---

## 4. Tech stack

| Lớp | Công nghệ |
|---|---|
| Ngôn ngữ | TypeScript (Node.js 22+) |
| Monorepo | pnpm workspaces + Turborepo |
| Dashboard | Next.js 15 (App Router), Tailwind CSS, shadcn/ui |
| API / MCP gateway | Hono |
| MCP SDK | `@modelcontextprotocol/sdk` |
| Database | PostgreSQL 16 + Drizzle ORM |
| Cache / rate limit / session | Redis |
| Auth người dùng | Better Auth (hoặc Clerk / WorkOS) |
| Validation | Zod |
| Queue | BullMQ |
| Mã hóa | `node:crypto` (AES-256-GCM) + KMS (AWS KMS / GCP KMS) |
| Test | Vitest, Playwright, MCP Inspector |
| Deploy | Docker; Fly.io / Railway / Render (hoặc Cloudflare Workers cho gateway) |
| Giám sát | OpenTelemetry, Sentry |

---

## 5. Cấu trúc thư mục

```
mcp-hub/
├── apps/
│   ├── web/                      # Dashboard Next.js
│   │   ├── app/
│   │   │   ├── (auth)/login/
│   │   │   ├── dashboard/
│   │   │   ├── servers/[id]/
│   │   │   ├── connections/
│   │   │   └── logs/
│   │   └── components/
│   ├── gateway/                  # MCP gateway + OAuth server (Hono)
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── mcp/
│   │   │   │   ├── handler.ts         # Streamable HTTP transport
│   │   │   │   └── router.ts          # tools/list, tools/call
│   │   │   ├── oauth/
│   │   │   │   ├── metadata.ts        # /.well-known/*
│   │   │   │   ├── register.ts        # Dynamic Client Registration
│   │   │   │   ├── authorize.ts
│   │   │   │   └── token.ts
│   │   │   ├── connect/               # OAuth tới app bên thứ ba
│   │   │   │   ├── start.ts
│   │   │   │   └── callback.ts
│   │   │   └── middleware/
│   │   │       ├── auth.ts
│   │   │       └── rate-limit.ts
│   │   └── Dockerfile
│   └── worker/                   # Job nền (refresh token, cleanup)
├── packages/
│   ├── db/                       # Drizzle schema + migrations
│   ├── integrations/             # Định nghĩa từng app
│   │   ├── src/
│   │   │   ├── types.ts
│   │   │   ├── registry.ts
│   │   │   ├── github/
│   │   │   │   ├── index.ts
│   │   │   │   └── tools/
│   │   │   │       ├── list-repos.ts
│   │   │   │       ├── create-issue.ts
│   │   │   │       └── search-code.ts
│   │   │   ├── gmail/
│   │   │   └── slack/
│   ├── crypto/                   # Mã hóa / giải mã token
│   └── shared/                   # Types, utils, zod schemas dùng chung
├── docker-compose.yml            # Postgres + Redis cho local
├── turbo.json
├── pnpm-workspace.yaml
├── .env.example
└── README.md
```

---

## 6. Database schema

```sql
-- Người dùng
users (
  id              uuid primary key,
  email           text unique not null,
  name            text,
  created_at      timestamptz default now()
)

-- Kết nối tới app bên thứ ba
connections (
  id                    uuid primary key,
  user_id               uuid references users(id) on delete cascade,
  provider              text not null,          -- 'github' | 'gmail' | 'slack' ...
  account_label         text,                   -- vd: email / username bên thứ ba
  encrypted_access      bytea not null,
  encrypted_refresh     bytea,
  encrypted_dek         bytea not null,         -- data key đã được KMS mã hóa
  scopes                text[],
  expires_at            timestamptz,
  status                text default 'active',  -- active | expired | revoked
  created_at            timestamptz default now()
)

-- MCP server (profile) người dùng tạo
mcp_servers (
  id              uuid primary key,
  user_id         uuid references users(id) on delete cascade,
  name            text not null,
  slug            text unique not null,         -- dùng trong URL
  created_at      timestamptz default now()
)

-- Tool được bật trong mỗi server
server_tools (
  server_id       uuid references mcp_servers(id) on delete cascade,
  connection_id   uuid references connections(id) on delete cascade,
  tool_name       text not null,                -- vd: 'github_create_issue'
  enabled         boolean default true,
  require_confirm boolean default false,
  primary key (server_id, tool_name)
)

-- OAuth client (Claude, Cursor...) đăng ký động
oauth_clients (
  client_id       text primary key,
  client_name     text,
  redirect_uris   text[] not null,
  created_at      timestamptz default now()
)

-- Token MCP Hub cấp cho MCP client
oauth_tokens (
  id              uuid primary key,
  client_id       text references oauth_clients(client_id),
  user_id         uuid references users(id) on delete cascade,
  server_id       uuid references mcp_servers(id) on delete cascade,
  token_hash      text unique not null,         -- chỉ lưu hash
  refresh_hash    text unique,
  scopes          text[],
  expires_at      timestamptz not null,
  revoked_at      timestamptz
)

-- Log gọi tool
tool_calls (
  id              uuid primary key,
  server_id       uuid references mcp_servers(id) on delete cascade,
  tool_name       text not null,
  status          text not null,                -- success | error
  duration_ms     integer,
  error_message   text,
  created_at      timestamptz default now()
)
```

> Không lưu nội dung input/output đầy đủ vào log mặc định (tránh lộ dữ liệu cá nhân). Chỉ lưu metadata; cho phép bật log chi tiết theo từng server khi debug.

---

## 7. Luồng hoạt động

### 7.1. Người dùng kết nối app (ví dụ GitHub)
1. Dashboard → "Connect GitHub" → `GET /connect/github/start`.
2. Redirect sang GitHub OAuth với `state` (chống CSRF) và scope tối thiểu.
3. GitHub gọi về `GET /connect/github/callback?code=...`.
4. Đổi `code` lấy token → mã hóa → lưu vào `connections`.

### 7.2. Claude kết nối tới MCP Hub
1. Người dùng dán `https://api.mcphub.dev/mcp/{slug}` vào Claude → Settings → Connectors → Add custom connector.
2. Claude gọi endpoint, nhận `401` + header `WWW-Authenticate` trỏ tới `/.well-known/oauth-protected-resource`.
3. Claude đọc metadata, đăng ký client (`POST /oauth/register`), mở trang `/oauth/authorize` (PKCE).
4. Người dùng đăng nhập MCP Hub và bấm **Allow** → Claude nhận `code` → đổi lấy access token tại `/oauth/token`.
5. Claude gọi `initialize` → `tools/list` → thấy các tool đã bật.

### 7.3. Gọi tool
1. Claude gửi `tools/call { name: "github_create_issue", arguments: {...} }`.
2. Gateway: xác thực token → kiểm tra tool có trong `server_tools` và `enabled` → validate input bằng Zod.
3. Lấy connection tương ứng → giải mã token → (refresh nếu hết hạn) → gọi GitHub API.
4. Trả kết quả dạng MCP `content` → ghi `tool_calls`.

---

## 8. Endpoint

| Method | Path | Mô tả |
|---|---|---|
| `GET` | `/.well-known/oauth-protected-resource` | Metadata resource server |
| `GET` | `/.well-known/oauth-authorization-server` | Metadata authorization server |
| `POST` | `/oauth/register` | Dynamic Client Registration |
| `GET` | `/oauth/authorize` | Trang cấp quyền |
| `POST` | `/oauth/token` | Đổi code / refresh token |
| `POST` | `/oauth/revoke` | Thu hồi token |
| `POST` | `/mcp/:slug` | MCP Streamable HTTP endpoint |
| `GET` | `/mcp/:slug` | SSE stream (nếu server cần gửi notification) |
| `DELETE` | `/mcp/:slug` | Kết thúc session |
| `GET` | `/connect/:provider/start` | Bắt đầu OAuth tới app bên thứ ba |
| `GET` | `/connect/:provider/callback` | Callback OAuth bên thứ ba |
| `GET/POST/PATCH/DELETE` | `/api/servers`, `/api/connections`, `/api/logs` | API cho dashboard |

---

## 9. Định nghĩa một integration (mẫu)

```ts
// packages/integrations/src/types.ts
import { z } from "zod";

export interface ToolContext {
  accessToken: string;
  userId: string;
}

export interface ToolDef<I extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;                 // duy nhất toàn hệ thống, vd "github_create_issue"
  title: string;
  description: string;          // viết rõ để Claude chọn đúng tool
  input: I;
  readOnly: boolean;            // false = thao tác ghi/xóa
  handler: (args: z.infer<I>, ctx: ToolContext) => Promise<unknown>;
}

export interface Integration {
  id: string;                   // "github"
  name: string;
  oauth: {
    authorizeUrl: string;
    tokenUrl: string;
    scopes: string[];
    clientIdEnv: string;
    clientSecretEnv: string;
  };
  tools: ToolDef[];
}
```

```ts
// packages/integrations/src/github/tools/create-issue.ts
import { z } from "zod";
import type { ToolDef } from "../../types";

const input = z.object({
  owner: z.string().describe("Chủ sở hữu repo"),
  repo: z.string().describe("Tên repo"),
  title: z.string().min(1),
  body: z.string().optional(),
});

export const createIssue: ToolDef<typeof input> = {
  name: "github_create_issue",
  title: "Create GitHub issue",
  description: "Tạo issue mới trong một repository GitHub.",
  input,
  readOnly: false,
  async handler({ owner, repo, title, body }, { accessToken }) {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
      },
      body: JSON.stringify({ title, body }),
    });
    if (!res.ok) throw new Error(`GitHub API ${res.status}: ${await res.text()}`);
    const issue = await res.json();
    return { number: issue.number, url: issue.html_url };
  },
};
```

---

## 10. Bảo mật

- **Mã hóa token**: envelope encryption — mỗi connection có data key riêng (AES-256-GCM), data key được mã hóa bằng KMS master key.
- **Chỉ lưu hash** của access/refresh token mà MCP Hub cấp cho client.
- **Scope tối thiểu** với mỗi provider; hiển thị rõ scope cho người dùng trước khi kết nối.
- **Cô lập theo user**: mọi truy vấn đều lọc theo `user_id`; token MCP gắn với đúng một `server_id`.
- **Validate redirect URI** khi đăng ký client và khi authorize.
- **Audience/resource check**: token cấp cho `/mcp/{slug}` không dùng được cho server khác.
- **Prompt injection**: đánh dấu tool ghi/xóa (`readOnly: false`), hỗ trợ `require_confirm`, mô tả tool rõ ràng; không thực thi chỉ dẫn lấy từ nội dung dữ liệu.
- **Rate limit** theo token và theo user (Redis sliding window).
- **Thu hồi**: người dùng có thể revoke connection hoặc token client bất cứ lúc nào từ dashboard.
- **Secrets** chỉ đặt trong biến môi trường / secret manager, không commit vào repo.
- Lưu ý: scope nhạy cảm của Google (Gmail) cần **OAuth verification** (và có thể cả security assessment) trước khi mở cho người dùng thật.

---

## 11. Biến môi trường (`.env.example`)

```bash
# App
APP_URL=http://localhost:3000
GATEWAY_URL=http://localhost:8787

# Database
DATABASE_URL=postgres://postgres:postgres@localhost:5432/mcphub
REDIS_URL=redis://localhost:6379

# Auth người dùng
AUTH_SECRET=change-me

# Mã hóa
KMS_PROVIDER=local            # local | aws | gcp
LOCAL_MASTER_KEY=base64-32-bytes-key

# Providers
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
SLACK_CLIENT_ID=
SLACK_CLIENT_SECRET=

# Giám sát
SENTRY_DSN=
```

---

## 12. Chạy local

```bash
# 1. Cài đặt
pnpm install

# 2. Khởi động Postgres + Redis
docker compose up -d

# 3. Migrate database
pnpm --filter @mcphub/db migrate

# 4. Chạy toàn bộ (web + gateway + worker)
pnpm dev

# 5. Test MCP endpoint bằng Inspector
npx @modelcontextprotocol/inspector
# → chọn transport "Streamable HTTP", URL: http://localhost:8787/mcp/<slug>
```

Để Claude kết nối được, gateway phải có **HTTPS công khai** — khi phát triển có thể dùng `cloudflared tunnel` hoặc `ngrok`.

---

## 13. Lộ trình

| Giai đoạn | Thời gian | Kết quả |
|---|---|---|
| **Phase 0** – Setup | 2–3 ngày | Monorepo, Docker, DB schema, CI (lint + test) |
| **Phase 1** – MCP core | 1 tuần | Gateway Streamable HTTP, 3 tool GitHub, test với Inspector |
| **Phase 2** – OAuth | 1 tuần | OAuth 2.1 server + DCR, kết nối thành công từ Claude |
| **Phase 3** – Dashboard | 1–2 tuần | Đăng nhập, kết nối app, tạo server, bật/tắt tool, xem log |
| **Phase 4** – Mở rộng | 2 tuần | Gmail, Slack, Notion; token vault với KMS; rate limit |
| **Phase 5** – Production | 1–2 tuần | Deploy, giám sát, Google verification, tài liệu người dùng |

---

## 14. Tiêu chí hoàn thành MVP

- [ ] Người dùng mới đăng ký, kết nối GitHub và tạo server trong dưới 3 phút.
- [ ] Dán URL vào Claude → hoàn tất OAuth → Claude liệt kê và gọi được tool GitHub.
- [ ] Tắt một tool trên dashboard → tool biến mất khỏi `tools/list` ngay lần gọi tiếp theo.
- [ ] Revoke connection → mọi lần gọi tool liên quan trả lỗi rõ ràng.
- [ ] Token trong DB luôn ở dạng mã hóa; không có secret nào trong log.
- [ ] Test coverage ≥ 70% cho `packages/integrations` và `apps/gateway`.

---

## 15. Tài liệu tham khảo

- Model Context Protocol — đặc tả & SDK: https://modelcontextprotocol.io
- MCP Authorization spec: https://modelcontextprotocol.io/specification (mục *Authorization*)
- MCP Inspector: https://github.com/modelcontextprotocol/inspector
- Claude custom connectors (remote MCP): https://support.claude.com
- OAuth 2.1 draft: https://oauth.net/2.1/
