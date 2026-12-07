"use client";
import { useEffect, useState } from "react";
import Shell from "../../components/Shell";
import { api } from "../../lib";

export default function Dashboard() {
  const [s, setS] = useState<any>(null);
  useEffect(() => { api("/stats").then(setS).catch(() => {}); }, []);
  return (
    <Shell title="Tổng quan (30 ngày)">
      {!s ? <p className="muted">Đang tải…</p> : (<>
        <div className="grid">
          <div className="card stat"><b>{s.total}</b>Lượt gọi tool</div>
          <div className="card stat"><b>{(s.errorRate * 100).toFixed(1)}%</b>Tỉ lệ lỗi</div>
          <div className="card stat"><b>{s.avgMs} ms</b>Thời lượng TB</div>
        </div>
        <h2>Tool dùng nhiều nhất</h2>
        <div className="card">
          {s.topTools.length === 0 ? <span className="muted">Chưa có lượt gọi nào.</span> :
            <table><tbody>{s.topTools.map((t: any) => <tr key={t.toolName}><td>{t.toolName}</td><td>{t.calls}</td></tr>)}</tbody></table>}
        </div>
      </>)}
    </Shell>
  );
}
