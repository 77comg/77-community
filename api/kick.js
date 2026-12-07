// Vercel serverless function: GET /api/kick  -> live Kick data for the 77 community
// Set env KICK_CHANNELS="a20z,xlooka,l7ih,i7vw3" (optional) and KICK_CLIENT_ID / KICK_CLIENT_SECRET (optional, official API fallback)
const SLUGS = (process.env.KICK_CHANNELS || "a20z,xlooka,l7ih,i7vw3").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
const H = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
  accept: "application/json, text/plain, */*",
  referer: "https://kick.com/",
  "accept-language": "en-US,en;q=0.9"
};
const get = async (u, h = H) => { const r = await fetch(u, { headers: h }); if (!r.ok) throw new Error(u + " " + r.status); return r.json(); };
const dur = ms => { const s = Math.floor((+ms || 0) / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? h + "h " + m + "m" : m + "m"; };

let tok = null;
async function official() { // optional: official Kick public API for live status
  const id = process.env.KICK_CLIENT_ID, sec = process.env.KICK_CLIENT_SECRET;
  if (!id || !sec) return {};
  if (!tok || tok.exp < Date.now()) {
    const r = await fetch("https://id.kick.com/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: sec }) });
    const j = await r.json(); tok = { t: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  }
  const q = SLUGS.map(s => "slug=" + encodeURIComponent(s)).join("&");
  const j = await get("https://api.kick.com/public/v1/channels?" + q, { authorization: "Bearer " + tok.t, accept: "application/json" });
  const out = {};
  (j.data || []).forEach(c => out[c.slug.toLowerCase()] = { live: !!(c.stream && c.stream.is_live), viewers: c.stream && c.stream.viewer_count, title: c.stream_title, cat: c.category && c.category.name, thumb: c.stream && c.stream.thumbnail });
  return out;
}

async function channel(slug) {
  const o = { slug }, clips = [], videos = [];
  try {
    const c = await get("https://kick.com/api/v2/channels/" + slug);
    o.f = c.followers_count ?? c.followersCount;
    o.a = (c.user && c.user.profile_pic) || c.profile_pic;
    const ls = c.livestream;
    o.live = !!(ls && (ls.is_live ?? true));
    if (ls) { o.viewers = ls.viewer_count; o.title = ls.session_title; o.cat = ls.categories && ls.categories[0] && ls.categories[0].name; o.thumb = ls.thumbnail && (ls.thumbnail.url || ls.thumbnail.src); }
    (c.previous_livestreams || []).slice(0, 4).forEach(v => videos.push({ ch: slug, t: v.session_title, th: v.thumbnail && (v.thumbnail.src || v.thumbnail.url), v: v.views, d: dur(v.duration), u: "https://kick.com/" + slug + "/videos/" + (v.video && v.video.uuid || v.uuid || ""), at: v.start_time || v.created_at }));
  } catch (e) {}
  try {
    const j = await get("https://kick.com/api/v2/channels/" + slug + "/clips?sort=view&time=all");
    (j.clips || j.data || []).slice(0, 4).forEach(k => clips.push({ ch: slug, t: k.title, th: k.thumbnail_url || k.thumbnail, v: k.view_count ?? k.views, u: "https://kick.com/" + slug + "/clips/" + k.id }));
  } catch (e) {}
  return { o, clips, videos };
}

module.exports = async (req, res) => {
  res.setHeader("cache-control", "s-maxage=30, stale-while-revalidate=120");
  res.setHeader("content-type", "application/json; charset=utf-8");
  const [rs, off] = await Promise.all([Promise.all(SLUGS.map(channel)), official().catch(() => ({}))]);
  const channels = rs.map(r => Object.assign({}, r.o, off[r.o.slug] || {}));
  const clips = rs.flatMap(r => r.clips).sort((a, b) => (b.v || 0) - (a.v || 0));
  const videos = rs.flatMap(r => r.videos).sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
  res.status(200).end(JSON.stringify({ channels, clips, videos, updated: Date.now() }));
};
