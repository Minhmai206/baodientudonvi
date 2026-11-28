const FEEDS = {
  world: "https://vnexpress.net/rss/the-gioi.rss",
  domestic: "https://vnexpress.net/rss/thoi-su.rss",
  sports: "https://vnexpress.net/rss/the-thao.rss"
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400"
  };
}

export default {
  async fetch(request) {
    const headers = corsHeaders();
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "GET") {
      return new Response("Method not allowed", { status: 405, headers });
    }

    const category = new URL(request.url).searchParams.get("category");
    if (!Object.prototype.hasOwnProperty.call(FEEDS, category)) {
      return new Response("Unknown news category", { status: 400, headers });
    }
    const feedUrl = FEEDS[category];

    try {
      const upstream = await fetch(feedUrl, {
        headers: { "User-Agent": "DailyNewsReader/1.0 (RSS)" },
        cf: { cacheTtl: 600, cacheEverything: true }
      });
      if (!upstream.ok) {
        return new Response(`RSS source returned HTTP ${upstream.status}`, {
          status: 502,
          headers: Object.assign({}, headers, { "Cache-Control": "no-store" })
        });
      }

      const xml = await upstream.text();
      if (!xml.includes("<rss") && !xml.includes("<feed")) {
        return new Response("RSS source returned an invalid feed", {
          status: 502,
          headers: Object.assign({}, headers, { "Cache-Control": "no-store" })
        });
      }

      return new Response(xml, {
        status: 200,
        headers: Object.assign({}, headers, {
          "Content-Type": "application/rss+xml; charset=utf-8",
          "Cache-Control": "public, max-age=600"
        })
      });
    } catch (error) {
      return new Response(`Unable to retrieve RSS: ${error.message}`, {
        status: 502,
        headers: Object.assign({}, headers, { "Cache-Control": "no-store" })
      });
    }
  }
};
