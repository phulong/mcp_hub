import "./globals.css";
export const metadata = { title: "MCP Hub" };
export default function Root({ children }: { children: React.ReactNode }) {
  return (<html lang="vi"><body>{children}</body></html>);
}
