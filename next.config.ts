import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 受付システムは検索エンジンに載せない
  async headers() {
    return [
      ...["/review/:path*","/api/review/:path*","/dsp/:path*","/api/dsp/:path*","/admin/dsp/:path*","/api/admin/dsp/:path*"].map(source=>({source,headers:[{key:"Cache-Control",value:"private, no-store, max-age=0"},{key:"Referrer-Policy",value:"no-referrer"},{key:"X-Frame-Options",value:"DENY"}]})),
      {source:"/company/:path*",headers:[{key:"Cache-Control",value:"private, no-store, max-age=0"},{key:"Referrer-Policy",value:"no-referrer"},{key:"X-Frame-Options",value:"DENY"}]},
      {source:"/api/company/:path*",headers:[{key:"Cache-Control",value:"private, no-store, max-age=0"},{key:"Referrer-Policy",value:"no-referrer"},{key:"X-Frame-Options",value:"DENY"}]},
      {
        source: "/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
};

export default nextConfig;
