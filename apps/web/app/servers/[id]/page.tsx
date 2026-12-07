"use client";
import { use, useEffect, useState } from "react";
import Shell from "../../../components/Shell";
import { api } from "../../../lib";

type Row = { enabled: boolean; requireConfirm: boolean; connectionId: string };

export default function ServerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [server, setServer] = useState<any>(null), [catalog, setCatalog] = useState<any[]>([]), [conns, setConns] = useState<any[]>([]);
  const [rows, setRows] = useState<Record<string, Row>>({}), [saved, setSaved] = useState(""), [err, setErr] = useState("");

  useEffect(() => {
    Promise.all([api(`/servers/${id}`), api("/integrations"), api("/connections")]).then(([s, c, cn]) => {
      setServer(s); setCatalog(c); setConns(cn);
      setRows(Object.fromEntries(s.tools.map((t: any) => [t.toolName, { enabled: t.enabled, requireConfirm: t.requireConfirm, connectionId: t.connectionId }])));
    });
  }, [id]);

  const set = (tool: string, connectionId: string, patch: Partial<Row>) =>
    setRows((r) => ({ ...r, [tool]: { ...({ enabled: false, requireConfirm: false, connectionId } as Row), ...r[tool], ...patch } }));
  const save = async () => {
    setErr(""); setSaved("");
    try {
      await api(`/servers/${id}/tools`, { method: "PUT", json: { tools: Object.entries(rows).map(([toolName, r]) => ({ toolName, ...r })) } });
      setSaved("Đã lưu — có hiệu lực ở lần gọi tools/list tiếp theo.");
    } catch (e) { setErr((e as Error).message); }
  };
  if (!server) return <Shell title="Server"><p className="muted">Đang tải…</p></Shell>;
  const usable = conns.filter((c) => c.status === "active");

  return (
    <Shell title={server.name}>
      <div className="card">
        <p className="muted">Dán URL này vào Claude → Settings → Connectors → Add custom connector:</p>
        <code>{server.url}</code>
      </div>
      {catalog.map((i) => {
        const mine = usable.filter((c) => c.provider === i.id);
        return (
          <div className="card" key={i.id}>
            <div className="row sp"><b>{i.name}</b>{mine.length === 0 && <a className="btn alt" href="/connections">Cần kết nối</a>}</div>
            {mine.length > 0 && (
              <table><thead><tr><th>Bật</th><th>Tool</th><th>Xác nhận trước khi chạy</th><th>Tài khoản</th></tr></thead><tbody>
                {i.tools.map((t: any) => {
                  const r = rows[t.name]; const conn = r?.connectionId ?? mine[0].id;
                  return (
                    <tr key={t.name}>
                      <td><input type="checkbox" checked={!!r?.enabled} onChange={(e) => set(t.name, conn, { enabled: e.target.checked })} /></td>
                      <td><b>{t.title}</b> <span className={`tag ${t.readOnly ? "ok" : "bad"}`}>{t.readOnly ? "đọc" : "ghi"}</span><div className="muted">{t.description}</div></td>
                      <td>{!t.readOnly && <input type="checkbox" checked={!!r?.requireConfirm} onChange={(e) => set(t.name, conn, { requireConfirm: e.target.checked })} />}</td>
                      <td><select value={conn} onChange={(e) => set(t.name, e.target.value, {})}>{mine.map((c) => <option key={c.id} value={c.id}>{c.accountLabel ?? c.id.slice(0, 6)}</option>)}</select></td>
                    </tr>);
                })}
              </tbody></table>
            )}
          </div>);
      })}
      <div className="row"><button onClick={save}>Lưu thay đổi</button>{saved && <span>{saved}</span>}{err && <span className="err">{err}</span>}</div>
    </Shell>
  );
}
