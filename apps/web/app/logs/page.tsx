"use client";
import { useEffect, useState } from "react";
import Shell from "../../components/Shell";
import { api } from "../../lib";

export default function Logs() {
  const [logs, setLogs] = useState<any[]>([]);
  useEffect(() => { api("/logs?limit=200").then(setLogs); }, []);
  return (
    <Shell title="Lịch sử gọi tool">
      <div className="card">
        <p className="muted">Chỉ lưu metadata (không lưu nội dung input/output).</p>
        <table><thead><tr><th>Thời gian</th><th>Server</th><th>Tool</th><th>Trạng thái</th><th>ms</th><th>Lỗi</th></tr></thead><tbody>
          {logs.map((l) => (
            <tr key={l.id}><td>{new Date(l.createdAt).toLocaleString("vi-VN")}</td><td>{l.serverName}</td><td>{l.toolName}</td>
              <td><span className={`tag ${l.status === "success" ? "ok" : "bad"}`}>{l.status}</span></td><td>{l.durationMs}</td><td className="muted">{l.errorMessage}</td></tr>
          ))}
        </tbody></table>
        {logs.length === 0 && <p className="muted">Chưa có log.</p>}
      </div>
    </Shell>
  );
}
