import { z } from "zod";
import type { ToolDef } from "../../types.js";
import { gh } from "../api.js";

const input = z.object({
  query: z.string().min(1).describe("Cú pháp tìm kiếm code của GitHub, vd: 'useState repo:owner/name'"),
  per_page: z.number().int().min(1).max(50).default(10),
});

export const searchCode: ToolDef<typeof input> = {
  name: "github_search_code",
  title: "Search code on GitHub",
  description: "Tìm kiếm code trên GitHub theo từ khóa/qualifier.",
  input,
  readOnly: true,
  async handler({ query, per_page }, { accessToken }) {
    const r = await gh(`/search/code?q=${encodeURIComponent(query)}&per_page=${per_page}`, accessToken);
    return r.items.map((i: any) => ({ repo: i.repository.full_name, path: i.path, url: i.html_url }));
  },
};
