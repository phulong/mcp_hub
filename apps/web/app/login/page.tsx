"use client";
import { useState } from "react";
import { api } from "../../lib";

export default function Login() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    try { await api(`/auth/${mode}`, { method: "POST", json: { email, password } }); location.href = "/dashboard"; }
    catch (x) { setErr((x as Error).message); }
  };
  return (
    <main style={{ maxWidth: 380 }}>
      <h1>MCP Hub</h1>
      <form className="card" onSubmit={submit}>
        <h2>{mode === "login" ? "Đăng nhập" : "Tạo tài khoản"}</h2>
        <p><input style={{ width: "100%" }} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required /></p>
        <p><input style={{ width: "100%" }} type="password" placeholder="Mật khẩu (≥ 8 ký tự)" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} /></p>
        {err && <p className="err">{err}</p>}
        <div className="row sp">
          <button>{mode === "login" ? "Đăng nhập" : "Đăng ký"}</button>
          <a href="#" onClick={(e) => { e.preventDefault(); setMode(mode === "login" ? "register" : "login"); }}>
            {mode === "login" ? "Chưa có tài khoản?" : "Đã có tài khoản?"}
          </a>
        </div>
      </form>
    </main>
  );
}
