import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // 읽기 전용 시연판(Vercel)에서 읽는 원본 복사본만 서버 파일에 포함한다.
  // 원본 data/(Google 토큰 포함)는 포함하지 않는다. 파일이 없으면 아무것도 포함되지 않는다.
  outputFileTracingIncludes: {
    "/*": ["./demo-data/db.json"],
  },
  // 원본 data/ 폴더(실제 db.json·Google 토큰·Obsidian 설정·백업)는 어떤 서버 파일에도 넣지 않는다.
  // 저장소가 process.cwd()/data 경로를 쓰기 때문에 추적기가 폴더 전체를 넣으려 하므로 명시적으로 뺀다.
  outputFileTracingExcludes: {
    "/*": ["./data/**/*"],
  },
};

export default nextConfig;
