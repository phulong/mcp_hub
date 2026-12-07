"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Shell from "../../components/Shell";
import { api } from "../../lib";

export default function Servers() {
  const [servers, setServers] = useState<any[]>([]), [name, setName] = useState("");
  const load = () => api("/servers").then(setServers);
  useEffect(() => { load(); }, []);
  return (
    <Shell title="MCP Servers">
      <form className="card row" onSubmit={async (e) => { e.preventDefault(); const s = await api("/servers", { method: "POST", json: { name } }); location.href = `/servers/${s.id}`; }}>
        <input placeholder="Tên server mới" value={name} onChange={(e) => setName(e.target.value)} required />
        <button>Tạo server</button>
      </form>
      {servers.map((s) => (
        <div className="card" key={s.id}>
          <div className="row sp"><Link href={`/servers/${s.id}`}><b>{s.name}</b></Link>
            <button className="danger" onClick={async () => { if (confirm("Xóa server?")) { await api(`/servers/${s.id}`, { method: "DELETE" }); load(); } }}>Xóa</button></div>
          <p className="muted">URL: <code>{s.url}</code></p>
        </div>
      ))}
    </Shell>
  );
}
