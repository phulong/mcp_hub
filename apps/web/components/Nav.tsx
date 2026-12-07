"use client";
import Link from "next/link";
import { api } from "../lib";

export default function Nav() {
  return (
    <nav>
      <b>MCP Hub</b>
      <Link href="/dashboard">Tổng quan</Link>
      <Link href="/connections">Kết nối</Link>
      <Link href="/servers">MCP Servers</Link>
      <Link href="/logs">Logs</Link>
      <span className="sp" />
      <a href="#" onClick={async (e) => { e.preventDefault(); await api("/auth/logout", { method: "POST" }); location.href = "/login"; }}>Đăng xuất</a>
    </nav>
  );
}
