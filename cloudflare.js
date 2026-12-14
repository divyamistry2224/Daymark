// The public workers.dev hostname has no trusted identity provider. Expose
// public datasets and the device-only planner, even if other bindings exist.
import app from "./dist/server/index.js";

export default {
  fetch(request, env, context) {
    if (new URL(request.url).pathname === "/source.zip") {
      return Response.redirect("https://github.com/divyamistry2224/Daymark/archive/refs/heads/main.zip", 302);
    }
    const clean = new Request(request);
    clean.headers.delete("oai-authenticated-user-id");
    return app.fetch(clean, { DB: env.DB }, context);
  },
};
