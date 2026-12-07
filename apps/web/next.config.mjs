const gateway = process.env.GATEWAY_URL ?? "http://localhost:8787";
/** Proxy API + connect flow so the dashboard is same-origin with the gateway session cookie. */
export default {
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${gateway}/api/:path*` },
      { source: "/connect/:path*", destination: `${gateway}/connect/:path*` },
    ];
  },
};
