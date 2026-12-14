import { openDatabase } from "./database.js";
const DB = openDatabase();
import http from "node:http";
import app from "./dist/server/index.js";
const i = process.argv.indexOf("--port");
http
  .createServer(async (req, res) => {
    try {
      const result = await app.fetch(
        new Request(new URL(req.url, "http://localhost")),
        { DB },
      );
      res.writeHead(result.status, Object.fromEntries(result.headers));
      res.end(Buffer.from(await result.arrayBuffer()));
    } catch {
      res.writeHead(500);
      res.end("Request failed");
    }
  })
  .listen(
    Number(i >= 0 ? process.argv[i + 1] : process.env.PORT || 3030),
    "0.0.0.0",
  );
