# MCP Hub

Kết nối app (GitHub, Gmail, Slack, Notion) → chọn tool → nhận **một URL MCP** để dán vào Claude. Thiết kế đầy đủ: [mcp.md](mcp.md).

## Chạy local
```bash
pnpm install
cp .env.example .env        # đặt AUTH_SECRET, LOCAL_MASTER_KEY và OAuth app của provider
docker compose up -d        # Postgres + Redis
pnpm --filter @mcphub/db migrate
pnpm dev                    # web :3000, gateway :8787, worker
```
Mở http://localhost:3000 → đăng ký → **Kết nối** một app → **MCP Servers** → tạo server, bật tool → copy URL
`http://localhost:8787/mcp/<slug>`. Claude cần HTTPS công khai: dùng `cloudflared tunnel --url http://localhost:8787`
rồi đặt `GATEWAY_URL` bằng URL tunnel.

## Cấu trúc
| Đường dẫn | Vai trò |
|---|---|
| `apps/gateway` | Hono: OAuth 2.1 server (PKCE + DCR), MCP Streamable HTTP, API dashboard, luồng connect |
| `apps/web` | Dashboard Next.js (proxy `/api`, `/connect` sang gateway) |
| `apps/worker` | BullMQ: refresh token sắp hết hạn (5 phút), dọn log/token cũ (hằng ngày) |
| `packages/db` | Drizzle schema + migration (`drizzle/`) |
| `packages/crypto` | Envelope encryption AES-256-GCM, KMS `local` / `aws` |
| `packages/core` | Token vault: lưu/giải mã/refresh connection, OAuth tới provider |
| `packages/integrations` | Định nghĩa app + tool (github, gmail, slack, notion) |

## Thêm integration
Tạo `packages/integrations/src/<app>/index.ts` xuất một `Integration` (OAuth config + `ToolDef[]`, tên tool dạng `<app>_<action>`),
rồi thêm vào `registry.ts`. Tool ghi/xóa phải đặt `readOnly: false`.

## Test
`pnpm test` — integration test dùng PGlite (Postgres chạy trong tiến trình) với migration thật, không cần Docker.

## Chưa có / hạn chế đã biết
- Đăng nhập Google, workspace/team, API key, Stripe, tool search, tạo tool từ OpenAPI, proxy MCP ngoài: **chưa làm**.
- KMS `aws` chưa test với AWS thật; `gcp` chưa triển khai.
- Gmail cần Google OAuth verification trước khi mở cho người dùng thật.
- MCP gateway chạy stateless (không có SSE/notification).
- Dockerfile và đường chạy Postgres thật (`createDb`, `migrate`) chưa được kiểm chứng trên máy này (Docker chưa chạy).
