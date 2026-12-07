import { z } from "zod";
import type { ToolDef } from "../../types.js";
import { gh } from "../api.js";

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
    const issue = await gh(`/repos/${owner}/${repo}/issues`, accessToken, {
      method: "POST",
      body: JSON.stringify({ title, body }),
    });
    return { number: issue.number, url: issue.html_url };
  },
};
