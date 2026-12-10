import { createServer } from "vite";
const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "silent" });
const nw = await vite.ssrLoadModule("/src/lib/paper/gold-m15-news.ts");
for (const t of ["2026-12-09T21:00:00Z","2026-12-11T14:00:00Z","2026-12-04T03:00:00Z"]) console.log(t, JSON.stringify(nw.newsOnNewYorkDay(Date.parse(t))));
await vite.close();
