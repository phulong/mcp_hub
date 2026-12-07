export async function api(base: string, path: string, token: string, init: RequestInit = {}) {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "User-Agent": "mcp-hub", ...(init.headers ?? {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${new URL(base).host} API ${res.status}: ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : {};
}
