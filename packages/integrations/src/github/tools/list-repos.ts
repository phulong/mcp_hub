import { z } from "zod";
import type { ToolDef } from "../../types.js";
import { gh } from "../api.js";

const input = z.object({
  per_page: z.number().int().min(1).max(100).default(30).describe("Số repo trả về"),
});

export const listRepos: ToolDef<typeof input> = {
  name: "github_list_repos",
  title: "List GitHub repositories",
  description: "Liệt kê các repository của người dùng GitHub đã kết nối.",
  input,
  readOnly: true,
  async handler({ per_page }, { accessToken }) {
    const repos = await gh(`/user/repos?per_page=${per_page}&sort=updated`, accessToken);
    return repos.map((r: any) => ({ full_name: r.full_name, private: r.private, url: r.html_url, description: r.description }));
  },
};
