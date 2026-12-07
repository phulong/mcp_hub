import { randomBytes } from "node:crypto";

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "server";
export const newSlug = (name: string) => `${slugify(name)}-${randomBytes(3).toString("hex")}`;

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export function page(title: string, body: string) {
  return `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px system-ui;background:#f6f6f4;margin:0;display:grid;place-items:center;min-height:100vh}
main{background:#fff;padding:32px;border-radius:12px;max-width:420px;width:100%;box-shadow:0 1px 8px #0001}
h1{font-size:20px;margin:0 0 12px}input{width:100%;padding:10px;margin:6px 0 12px;box-sizing:border-box;border:1px solid #ccc;border-radius:8px}
button{padding:10px 18px;border:0;border-radius:8px;background:#111;color:#fff;cursor:pointer;font-size:15px}button.alt{background:#e5e5e5;color:#111}
.err{color:#b00020}.muted{color:#666;font-size:14px}</style><main>${body}</main></html>`;
}
