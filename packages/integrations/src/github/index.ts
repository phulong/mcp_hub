import type { Integration, ToolDef } from "../types.js";
import { listRepos } from "./tools/list-repos.js";
import { createIssue } from "./tools/create-issue.js";
import { searchCode } from "./tools/search-code.js";
import { gh } from "./api.js";

export const github: Integration = {
  id: "github", name: "GitHub",
  oauth: {
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    scopes: ["repo", "read:user"],
    clientIdEnv: "GITHUB_CLIENT_ID", clientSecretEnv: "GITHUB_CLIENT_SECRET",
  },
  tools: [listRepos, createIssue, searchCode] as unknown as ToolDef[],
  async fetchAccountLabel(token) {
    return (await gh("/user", token).catch(() => null))?.login;
  },
};
