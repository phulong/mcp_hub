"use client";
import { useCallback, useEffect, useState } from "react";
import Shell from "../../components/Shell";
import { api } from "../../lib";

function TokenForm({ i, onDone }: { i: any; onDone: () => void }) {
  const [token, setToken] = useState(""), [err, setErr] = useState("");
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setErr(""); try { await api("/connections/token", { method: "POST", json: { provider: i.id, token } }); setToken(""); onDone(); } catch (x) { setErr((x as Error).message); } }}>
      <p className="muted">{i.tokenHelp.help}</p>
      <input type="password" placeholder={i.tokenHelp.label} value={token} onChange={(e) => setToken(e.target.value)} required />{" "}
      <button>Kết nối</button>{err && <p className="err">{err}</p>}
    </form>
  );
}

export default function Connections() {
  const [catalog, setCatalog] = useState<any[]>([]), [conns, setConns] = useState<any[]>([]), [msg, setMsg] = useState("");
  const load = useCallback(() => { api("/integrations").then(setCatalog); api("/connections").then(setConns); }, []);
  useEffect(() => {
    load();
    const q = new URLSearchParams(location.search);
    if (q.get("connected")) setMsg(`Đã kết nối ${q.get("connected")}`);
    if (q.get("error")) setMsg(`Lỗi: ${q.get("error")}`);
  }, [load]);
  const act = async (path: string, init: RequestInit) => { await api(path, init); load(); };
  return (
    <Shell title="Kết nối ứng dụng">
      {msg && <p className="card">{msg}</p>}
      <div className="grid">
        {catalog.map((i) => (
          <div className="card" key={i.id}>
            <b>{i.name}</b>
            <p className="muted">{i.tools.length} tool · scope: {i.scopes.join(", ") || "mặc định"}</p>
            {i.kind === "token" ? <TokenForm i={i} onDone={load} /> : i.configured ? <a className="btn" href={`/connect/${i.id}/start`}>Kết nối</a> : <span className="tag bad">Chưa cấu hình OAuth app</span>}
          </div>
        ))}
      </div>
      <h2>Tài khoản đã kết nối</h2>
      <div className="card">
        {conns.length === 0 ? <span className="muted">Chưa có kết nối.</span> : (
          <table><thead><tr><th>App</th><th>Tài khoản</th><th>Trạng thái</th><th /></tr></thead><tbody>
            {conns.map((c) => (
              <tr key={c.id}><td>{c.provider}</td><td>{c.accountLabel ?? "—"}</td>
                <td><span className={`tag ${c.status === "active" ? "ok" : "bad"}`}>{c.status}</span></td>
                <td className="row">
                  {c.status !== "revoked" && <button className="alt" onClick={() => act(`/connections/${c.id}/revoke`, { method: "POST" })}>Thu hồi</button>}
                  <button className="danger" onClick={() => confirm("Xóa kết nối?") && act(`/connections/${c.id}`, { method: "DELETE" })}>Xóa</button>
                </td></tr>
            ))}
          </tbody></table>
        )}
      </div>
    </Shell>
  );
}
