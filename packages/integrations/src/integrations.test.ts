import { afterEach, describe, expect, it, vi } from "vitest";
import { allTools, findTool, findIntegration, integrationOfTool, integrations } from "./index.js";

const ctx = { accessToken: "tok", userId: "u" };
const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const calls: { url: string; init: any }[] = [];
const mock = (fn: (url: string) => unknown, status = 200) =>
  vi.stubGlobal("fetch", (url: any, init: any) => { calls.push({ url: String(url), init }); return reply(fn(String(url)), status); });
afterEach(() => { vi.unstubAllGlobals(); calls.length = 0; });

describe("registry", () => {
  it("has unique, prefixed tool names", () => {
    const names = allTools.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const i of integrations) for (const t of i.tools) expect(t.name.startsWith(`${i.id}_`)).toBe(true);
  });
  it("marks write tools as not read-only", () => {
    for (const n of ["github_create_issue", "gmail_send_email", "slack_post_message", "notion_create_page"]) expect(findTool(n)!.readOnly).toBe(false);
    for (const n of ["github_list_repos", "gmail_read_message", "slack_list_channels", "notion_search"]) expect(findTool(n)!.readOnly).toBe(true);
  });
  it("looks things up", () => {
    expect(findIntegration("slack")!.name).toBe("Slack");
    expect(integrationOfTool("notion_search")!.id).toBe("notion");
    expect(findTool("zzz")).toBeUndefined();
  });
});

describe("github", () => {
  it("lists repos with bearer auth", async () => {
    mock(() => [{ full_name: "a/b", private: true, html_url: "u", description: null }]);
    const r: any = await findTool("github_list_repos")!.handler({ per_page: 5 }, ctx);
    expect(r[0].full_name).toBe("a/b");
    expect(calls[0].init.headers.Authorization).toBe("Bearer tok");
  });
  it("creates an issue", async () => {
    mock(() => ({ number: 3, html_url: "http://i/3" }));
    expect(await findTool("github_create_issue")!.handler({ owner: "o", repo: "r", title: "t" }, ctx)).toEqual({ number: 3, url: "http://i/3" });
    expect(calls[0].init.method).toBe("POST");
  });
  it("searches code and surfaces API errors", async () => {
    mock(() => ({ items: [{ repository: { full_name: "o/r" }, path: "a.ts", html_url: "h" }] }));
    expect(await findTool("github_search_code")!.handler({ query: "x y", per_page: 1 }, ctx)).toEqual([{ repo: "o/r", path: "a.ts", url: "h" }]);
    expect(calls[0].url).toContain("q=x%20y");
    mock(() => ({ message: "Bad credentials" }), 401);
    await expect(findTool("github_list_repos")!.handler({ per_page: 1 }, ctx)).rejects.toThrow(/401/);
  });
  it("derives account label", async () => {
    mock(() => ({ login: "octo" }));
    expect(await findIntegration("github")!.fetchAccountLabel!("t", {})).toBe("octo");
  });
});

describe("gmail", () => {
  it("lists messages with metadata", async () => {
    mock((u) => u.includes("/messages?") ? { messages: [{ id: "m1" }] } : { id: "m1", threadId: "t", snippet: "hi", payload: { headers: [{ name: "Subject", value: "S" }, { name: "From", value: "f@x" }] } });
    const r: any = await findTool("gmail_list_messages")!.handler({ query: "is:unread", max_results: 1 }, ctx);
    expect(r[0]).toMatchObject({ id: "m1", subject: "S", from: "f@x" });
  });
  it("reads plain-text body from nested parts", async () => {
    mock(() => ({ id: "m", payload: { headers: [], parts: [{ mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: Buffer.from("xin chào").toString("base64url") } }] }] } }));
    expect(((await findTool("gmail_read_message")!.handler({ id: "m" }, ctx)) as any).body).toBe("xin chào");
  });
  it("sends an RFC 2822 message base64url-encoded", async () => {
    mock(() => ({ id: "s1", threadId: "t1" }));
    await findTool("gmail_send_email")!.handler({ to: "a@b.co", subject: "Chào", body: "nd" }, ctx);
    const raw = JSON.parse(calls[0].init.body).raw;
    const text = Buffer.from(raw, "base64url").toString();
    expect(text).toContain("To: a@b.co");
    expect(text).toContain("=?UTF-8?B?");
    expect(findTool("gmail_send_email")!.input.safeParse({ to: "not-an-email", subject: "", body: "" }).success).toBe(false);
  });
});

describe("slack", () => {
  it("lists channels, reads history, posts", async () => {
    mock((u) => u.includes("conversations.list") ? { ok: true, channels: [{ id: "C1", name: "general", num_members: 3 }] }
      : u.includes("history") ? { ok: true, messages: [{ ts: "1", user: "U", text: "yo" }] } : { ok: true, channel: "C1", ts: "9" });
    expect(((await findTool("slack_list_channels")!.handler({ limit: 5 }, ctx)) as any)[0].name).toBe("general");
    expect(((await findTool("slack_channel_history")!.handler({ channel: "C1", limit: 5 }, ctx)) as any)[0].text).toBe("yo");
    expect(await findTool("slack_post_message")!.handler({ channel: "C1", text: "hi" }, ctx)).toEqual({ channel: "C1", ts: "9" });
  });
  it("throws on Slack-level errors (HTTP 200, ok:false)", async () => {
    mock(() => ({ ok: false, error: "channel_not_found" }));
    await expect(findTool("slack_post_message")!.handler({ channel: "x", text: "y" }, ctx)).rejects.toThrow(/channel_not_found/);
  });
  it("parses the oauth.v2 response", () => {
    const t = findIntegration("slack")!.parseToken!({ ok: true, access_token: "xoxb", scope: "a,b", team: { name: "Acme" } });
    expect(t).toMatchObject({ accessToken: "xoxb", scopes: ["a", "b"], accountLabel: "Acme" });
    expect(() => findIntegration("slack")!.parseToken!({ ok: false, error: "bad_code" })).toThrow(/bad_code/);
  });
});

describe("notion", () => {
  it("searches, reads and creates pages", async () => {
    mock((u) => u.endsWith("/search") ? { results: [{ id: "p", object: "page", url: "u", properties: { Name: { type: "title", title: [{ plain_text: "Tiêu đề" }] } } }] }
      : u.includes("/blocks/") ? { results: [{ id: "b", type: "paragraph", paragraph: { rich_text: [{ plain_text: "x" }] } }] } : { id: "n", url: "nu" });
    expect(((await findTool("notion_search")!.handler({ query: "q" }, ctx)) as any)[0].title).toBe("Tiêu đề");
    expect(((await findTool("notion_get_page_content")!.handler({ page_id: "p" }, ctx)) as any)[0].text).toBe("x");
    expect(await findTool("notion_create_page")!.handler({ parent_page_id: "p", title: "T", content: "c" }, ctx)).toEqual({ id: "n", url: "nu" });
    expect(calls.at(-1)!.init.headers["Notion-Version"]).toBeTruthy();
  });
  it("parses the token response", () => {
    expect(findIntegration("notion")!.parseToken!({ access_token: "ntn", workspace_name: "WS" })).toMatchObject({ accessToken: "ntn", accountLabel: "WS" });
  });
});

describe("telegram", () => {
  it("validates a token via getMe and never leaks it in errors", async () => {
    const tg = findIntegration("telegram")!;
    mock(() => ({ ok: true, result: { username: "my_bot" } }));
    expect(await tg.tokenConnect!.validate("123:SECRET")).toBe("@my_bot");
    expect(calls[0].url).toBe("https://api.telegram.org/bot123:SECRET/getMe");
    mock(() => ({ ok: false, description: "Unauthorized" }), 401);
    const err = await tg.tokenConnect!.validate("123:SECRET").catch((e) => e);
    expect(err.message).toContain("Unauthorized");
    expect(err.message).not.toContain("SECRET");
  });
  it("reads updates and sends messages", async () => {
    mock((u) => u.endsWith("getUpdates") ? { ok: true, result: [{ update_id: 1, message: { chat: { id: 42, first_name: "Long" }, from: { username: "long" }, date: 1700000000, text: "hi" } }, { update_id: 2 }] }
      : { ok: true, result: { message_id: 9, chat: { id: 42 } } });
    expect(await findTool("telegram_get_updates")!.handler({ limit: 5 }, ctx)).toEqual([expect.objectContaining({ chat_id: 42, text: "hi", from: "long" })]);
    expect(await findTool("telegram_send_message")!.handler({ chat_id: 42, text: "yo" }, ctx)).toEqual({ message_id: 9, chat_id: 42 });
    expect(findTool("telegram_send_message")!.readOnly).toBe(false);
  });
});
