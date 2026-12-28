import { DurableObject } from "cloudflare:workers";

/* Serves the static site, plus one small endpoint: /api/likes.
   Likes only: one per visitor per video, and a visitor can take back only
   their own. The visitor id is a random string from the browser; no names,
   emails or IP addresses are stored. */

const VIDEOS = new Set([
  "tel-aviv-municipality",
  "ramat-gan-smart-city",
  "wehomize",
  "light-rail",
  "btkn-open",
  "maccabi-healthcare",
  "ac-cleaning",
  "hitech",
  "animation",
  "turgeman-realestate",
  "xl-energy",
  "shacham",
]);
const VISITOR = /^[a-f0-9-]{16,40}$/;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

export class VideoLikes extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS likes (video TEXT NOT NULL, visitor TEXT NOT NULL, PRIMARY KEY (video, visitor)) WITHOUT ROWID"
    );
  }

  list(visitor) {
    const counts = {};
    for (const row of this.sql.exec("SELECT video, COUNT(*) AS n FROM likes GROUP BY video")) {
      counts[row.video] = row.n;
    }
    const mine = visitor
      ? this.sql.exec("SELECT video FROM likes WHERE visitor = ?", visitor).toArray().map((r) => r.video)
      : [];
    return { counts, mine };
  }

  set(video, visitor, liked) {
    if (liked) this.sql.exec("INSERT OR IGNORE INTO likes (video, visitor) VALUES (?, ?)", video, visitor);
    else this.sql.exec("DELETE FROM likes WHERE video = ? AND visitor = ?", video, visitor);
    const count = this.sql.exec("SELECT COUNT(*) AS n FROM likes WHERE video = ?", video).one().n;
    return { video, liked, count };
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/likes") return env.ASSETS.fetch(request);

    const store = env.LIKES.get(env.LIKES.idFromName("gallery"));

    if (request.method === "GET") {
      const visitor = request.headers.get("x-visitor") || "";
      return json(await store.list(VISITOR.test(visitor) ? visitor : ""));
    }
    if (request.method === "POST") {
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) return json({ error: "forbidden" }, 403);
      let body;
      try {
        body = await request.json();
      } catch (e) {
        return json({ error: "bad request" }, 400);
      }
      if (!body || !VIDEOS.has(body.video) || !VISITOR.test(body.visitor || "") || typeof body.liked !== "boolean") {
        return json({ error: "bad request" }, 400);
      }
      return json(await store.set(body.video, body.visitor, body.liked));
    }
    return json({ error: "method not allowed" }, 405);
  },
};
