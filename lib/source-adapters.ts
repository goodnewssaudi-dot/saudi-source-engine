type Source = {
  id: string;
  name: string;
  website: string;
  domain: string;
  status: string;
  connector: string;
  metadata?: Record<string, unknown>;
};
type FeedItem = { title: string; description: string; url: string; publishedAt: string | null };
type Page = { response: Response; text: string; url: string; contentType: string };

const UA = "SaudiSourceEngine/1.0 (+https://saudi-source-engine.vercel.app)";
const samePublisher = (host: string, originHost: string) => {
  const base = (value: string) => value.toLowerCase().replace(/^www\./, "");
  const a = base(host), b = base(originHost);
  return a === b || a.endsWith("." + b) || b.endsWith("." + a);
};
function safe(raw: string, origin: string): string | null {
  try {
    const url = new URL(raw, origin);
    const root = new URL(origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!samePublisher(url.hostname, root.hostname)) return null;
    url.protocol = "https:";
    url.hash = "";
    return url.toString();
  } catch { return null; }
}
function decode(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, " ").trim();
}
function attr(tag: string, name: string): string {
  const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(['\"])(.*?)\\1", "i"));
  return match?.[2] ? decode(match[2]) : "";
}
async function fetchPublisher(raw: string, source: Source): Promise<Page> {
  const url = safe(raw, source.website);
  if (!url) throw new Error("رابط الاستخراج خارج نطاق الناشر أو غير صالح");
  const response = await fetch(url, {
    redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(9000),
    headers: {
      "user-agent": UA,
      accept: "text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/feed+json,application/json,application/xml,text/xml;q=0.9,*/*;q=0.7",
      "accept-language": "ar,en-US;q=0.8,en;q=0.7"
    }
  });
  const finalUrl = response.url || url;
  if (!samePublisher(new URL(finalUrl).hostname, new URL(source.website).hostname)) {
    throw new Error("حوّل الناشر الطلب إلى نطاق خارجي");
  }
  const text = (await response.text()).slice(0, 2_000_000);
  if (!response.ok) throw new Error("HTTP " + response.status + " عند " + finalUrl);
  return { response, text, url: finalUrl, contentType: response.headers.get("content-type") || "" };
}
function normalizeArticleUrl(raw: string, baseUrl: string, source: Source): string {
  try {
    const url = new URL(raw, baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (!samePublisher(url.hostname, new URL(source.website).hostname)) return "";
    url.protocol = "https:";
    url.hash = "";
    return url.toString();
  } catch { return ""; }
}
function unique(items: FeedItem[]): FeedItem[] {
  const seen = new Set<string>();
  return items.filter(item => {
    if (!item.title || item.title.length < 6 || !item.url || seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  });
}
function parseFeed(body: string, feedUrl: string, source: Source): FeedItem[] {
  let json: any = null;
  try { json = JSON.parse(body); } catch { /* XML feed */ }
  if (json && Array.isArray(json.items)) {
    return unique(json.items.map((item: any) => ({
      title: decode(String(item.title || "")),
      description: decode(String(item.summary || item.content_text || item.content_html || "")).slice(0, 5000),
      url: normalizeArticleUrl(String(item.url || item.external_url || ""), feedUrl, source),
      publishedAt: item.date_published || item.date_modified || null
    })));
  }
  const blocks = [...body.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)\s*>/gi)];
  return unique(blocks.map(match => {
    const block = match[2];
    const title = decode((block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [,""])[1]);
    const atom = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i);
    const link = (block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i) || [,""])[1];
    const guid = (block.match(/<guid\b[^>]*>([\s\S]*?)<\/guid>/i) || [,""])[1];
    const description = (block.match(/<(?:description|summary|content:encoded)\b[^>]*>([\s\S]*?)<\/(?:description|summary|content:encoded)>/i) || [,""])[1];
    const date = (block.match(/<(?:pubDate|published|updated|dc:date)\b[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated|dc:date)>/i) || [,""])[1];
    return {
      title,
      description: decode(description).slice(0, 5000),
      url: normalizeArticleUrl(decode(atom?.[1] || link || guid), feedUrl, source),
      publishedAt: date ? decode(date) : null
    };
  }));
}
function isArticleUrl(raw: string, source: Source): boolean {
  try {
    const url = new URL(raw);
    if (!samePublisher(url.hostname, new URL(source.website).hostname)) return false;
    const path = url.pathname.toLowerCase();
    if (path === "/" || /\.(jpg|jpeg|png|gif|webp|pdf|xml|css|js|svg)$/i.test(path)) return false;
    if (/\/(category|categories|tag|tags|author|authors|topic|topics|collection|collections|hot-topics|section|sections|archive|archives|subscribe|subscription|search|about|contact|privacy|terms)(\/|$)/i.test(path)) return false;
    if (/\/(news\/search|list|lists|feed|feeds|latest|home|thema|audio|podcast|podcasts|video|videos|event|events|newsletter|newsletters|catalog|promotion|prime|opinion|financial|guide|directory)(\/|$)/i.test(path)) return false;
    if (/\/(et-awards|maison-et-jardin|f-art-de-vivre|rechner|calculator|tools|economie\/(?:entreprises|international|economie-social|patrimoine))(\/|$)/i.test(path)) return false;
    if (/\/international\/[^/]+\/?$/i.test(path) || /\/opinion\/[^/]+\/?$/i.test(path)) return false;
    return path.split("/").filter(Boolean).length >= 2 || path.split("/").filter(Boolean).at(-1)!.length >= 14;
  } catch { return false; }
}
function titleFromHtml(html: string): string {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(match => match[0]);
  for (const meta of metas) {
    const key = (attr(meta, "property") || attr(meta, "name") || attr(meta, "itemprop")).toLowerCase();
    if (key === "og:title" || key === "twitter:title" || key === "headline") {
      const value = attr(meta, "content");
      if (value.length > 5) return value.slice(0, 300);
    }
  }
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1) { const value = decode(h1[1]); if (value.length > 5) return value.slice(0, 300); }
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return title ? decode(title[1]).slice(0, 300) : "";
}
function descriptionFromHtml(html: string): string {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const meta = match[0];
    const key = (attr(meta, "name") || attr(meta, "property")).toLowerCase();
    if (key === "description" || key === "og:description") return attr(meta, "content").slice(0, 5000);
  }
  return "";
}
function publishedFromHtml(html: string): string | null {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const meta = match[0];
    const key = (attr(meta, "property") || attr(meta, "name") || attr(meta, "itemprop")).toLowerCase();
    if (/published_time|datepublished|pubdate/.test(key)) {
      const value = attr(meta, "content");
      if (value && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
    }
  }
  const time = html.match(/<time\b[^>]*datetime=["']([^"']+)["']/i);
  if (time && !Number.isNaN(Date.parse(time[1]))) return new Date(time[1]).toISOString();
  return null;
}
function articleSignal(html: string): boolean {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(match => match[0]);
  const hasPublishedMeta = metas.some(meta => {
    const key = (attr(meta, "property") || attr(meta, "name") || attr(meta, "itemprop")).toLowerCase();
    const value = attr(meta, "content");
    return /article:published_time|datepublished|pubdate/.test(key) && value.length > 5 && !Number.isNaN(Date.parse(value));
  });
  const hasOgArticleType = metas.some(meta =>
    (attr(meta, "property") || attr(meta, "name")).toLowerCase() === "og:type" &&
    /article|news/i.test(attr(meta, "content"))
  );
  const jsonLd = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .some(match => /"@type"\s*:\s*"(?:NewsArticle|Article|ReportageNewsArticle|AnalysisNewsArticle|OpinionNewsArticle)"/i.test(match[1]) &&
      /"datePublished"\s*:\s*"[^"]+"/i.test(match[1]));
  const articleTime = /<article\b/i.test(html) && /<time\b[^>]*datetime=["'][^"']+["']/i.test(html);
  return jsonLd || articleTime || hasOgArticleType || hasPublishedMeta;
}
function titleSimilarity(a: string, b: string): number {
  const words = (value: string) => new Set(value.toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").split(/\s+/).filter(word => word.length > 2));
  const left = words(a), right = words(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const word of left) if (right.has(word)) common++;
  return common / Math.min(left.size, right.size);
}
function isGenericTitle(title: string): boolean {
  const value = title.replace(/\s+/g, " ").trim();
  return /^(?:TASS:|Special projects|Press Releases|Privacy Policy|Anti-Corruption|Best Stocks to Buy Now|Personal Finance|SZ Gute Werke|أخبار اليوم|الاشتراك في النشرة الإخبارية|الدليل السويسري|الجغرافيا السياسية|تحقيقات ميدانية|NIKKEI (?:Prime|FT the World|Tech Foresight)|Space Minds Podcast|Commercial Space Transformers Video Series|Leading Women in Space|Stellar Dispatch|Editorial Calendar|Actualit[eé]s High Tech|Découvrez les conseils|F, l'art de vivre|Le Figaro Magazine|Lire .* en ligne|Sachsen-Anhalt - aktuelle Themen|.*aktuelle Themen & Nachrichten.*|1\. Bundesliga|2\. Bundesliga|Champions League|Europa League|Premier League|TSV .* aktuelle Themen|Travel.?tourism stories|Japan Wire|Request a paid subscription|Entreprises: actualités et vidéos|International: actualités et vidéos|Economie et social : actualité|Gestion de patrimoine: actualités|.*ニュース・最新情報.*|.*最新論考.*|.*グローバルオピニオン.*|Economic Challenges:|Election présidentielle 2027: résultats|Einkommensrechner|Immobilienrechner|Gehaltsrechner|BFM Business Pro:)/i.test(value) ||
    /\b(?:podcast|video series|editorial calendar|privacy policy|terms & conditions|advertising contact|subscribe now|newsletter|product of the year awards)\b/i.test(value) ||
    /^(?:Home|Homepage|Archives?|Topics?|Latest News|News|About Us|Contact Us)$/i.test(value);
}
function itemFromPage(page: Page): FeedItem | null {
  if (!/^text\/html|application\/xhtml/i.test(page.contentType) || !articleSignal(page.text)) return null;
  const title = titleFromHtml(page.text);
  const publishedAt = publishedFromHtml(page.text);
  const path = new URL(page.url).pathname;
  const segments = path.split("/").filter(Boolean);
  const articlePath = segments.length >= 2 || /\/articles?\//i.test(path);
  if (!title || isGenericTitle(title) || (!articlePath && !publishedAt)) return null;
  return { title, description: descriptionFromHtml(page.text), url: page.url, publishedAt };
}
function linksFromHtml(html: string, baseUrl: string, source: Source): FeedItem[] {
  const items: FeedItem[] = [];
  for (const match of html.matchAll(/<a\b[^>]*href\s*=\s*(['"])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = normalizeArticleUrl(match[2], baseUrl, source);
    const title = decode(match[3]).slice(0, 300);
    if (url && isArticleUrl(url, source) && title.length >= 10) items.push({ title, description: "", url, publishedAt: null });
  }
  return unique(items);
}
async function fetchArticlePages(urls: string[], source: Source, fallback: FeedItem[] = []): Promise<FeedItem[]> {
  const uniqueUrls = [...new Set(urls.filter(url => isArticleUrl(url, source))) ].slice(0, 30);
  const items: FeedItem[] = [];
  for (let i = 0; i < uniqueUrls.length; i += 10) {
    const chunk = uniqueUrls.slice(i, i + 10);
    const pages = await Promise.all(chunk.map(async url => {
      try { return await fetchPublisher(url, source); } catch { return null; }
    }));
    pages.forEach((page, index) => {
      if (!page) return;
      const item = itemFromPage(page);
      const original = fallback.find(entry => entry.url === page.url || entry.url === chunk[index]);
      if (item && (!original || titleSimilarity(item.title, original.title) >= 0.35)) items.push(item);
    });
  }
  return unique(items).slice(0, 50);
}
async function readRss(source: Source) {
  const endpoint = String(source.metadata?.feed_url || source.metadata?.endpoint || "");
  if (!endpoint) throw new Error("لم يُحدد رابط RSS لهذا المصدر");
  const page = await fetchPublisher(endpoint, source);
  if (!/<(?:rss|feed|rdf:RDF)(?:\s|>)/i.test(page.text) && !page.text.trim().startsWith("{")) {
    throw new Error("استجابة المصدر ليست RSS/Atom/JSON Feed");
  }
  const items = parseFeed(page.text, page.url, source);
  if (!items.length) throw new Error("خلاصة RSS لم تنتج أخبارًا صالحة");
  return { url: page.url, httpStatus: page.response.status, contentType: page.contentType, format: "xml", responseChars: page.text.length, items: items.slice(0, 100) };
}
async function readJson(source: Source) {
  const endpoint = String(source.metadata?.endpoint || source.metadata?.feed_url || "");
  if (!endpoint) throw new Error("لم تُحدد واجهة JSON لهذا المصدر");
  const page = await fetchPublisher(endpoint, source);
  const data = JSON.parse(page.text);
  const raw = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : Array.isArray(data.data) ? data.data : [];
  const items = unique(raw.map((entry: any) => {
    const attributes = entry.attributes || entry;
    const titleValue = attributes.title;
    const title = decode(typeof titleValue === "string" ? titleValue : titleValue?.rendered || "");
    const url = normalizeArticleUrl(attributes.link || attributes.url || attributes.external_url || attributes.path?.alias || "", page.url, source);
    const descriptionValue = attributes.excerpt?.rendered || attributes.summary || attributes.content?.rendered || attributes.content_text || "";
    return { title, description: decode(String(descriptionValue)).slice(0, 5000), url, publishedAt: attributes.date || attributes.date_gmt || attributes.date_published || attributes.created || null };
  }));
  if (!items.length) throw new Error("واجهة JSON لم تُنتج عناصر إخبارية");
  return { url: page.url, httpStatus: page.response.status, contentType: page.contentType, format: "json", responseChars: page.text.length, items: items.slice(0, 100) };
}
async function readSitemap(source: Source) {
  const endpoint = String(source.metadata?.endpoint || "");
  if (!endpoint) throw new Error("لم تُحدد خريطة الموقع لهذا المصدر");
  const root = await fetchPublisher(endpoint, source);
  const sitemapUrls = [...root.text.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map(match => normalizeArticleUrl(decode(match[1]), root.url, source)).filter(Boolean);
  let articleUrls: string[] = [];
  if (/<sitemapindex\b/i.test(root.text)) {
    const children = await Promise.all(sitemapUrls.slice(0, 20).map(async url => {
      try { return await fetchPublisher(url, source); } catch { return null; }
    }));
    for (const child of children) if (child) {
      articleUrls.push(...[...child.text.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map(match => normalizeArticleUrl(decode(match[1]), child.url, source)).filter(url => url && isArticleUrl(url, source)));
    }
  } else {
    articleUrls = sitemapUrls.filter(url => isArticleUrl(url, source));
  }
  const items = await fetchArticlePages(articleUrls, source);
  if (!items.length) throw new Error("خريطة الموقع لم تنتج صفحات مقالات قابلة للتحقق");
  return { url: root.url, httpStatus: root.response.status, contentType: root.contentType, format: "sitemap", responseChars: root.text.length, items };
}
async function readHtml(source: Source, category = false) {
  const endpoint = String(source.metadata?.endpoint || source.website);
  const page = await fetchPublisher(endpoint, source);
  const own = isArticleUrl(page.url, source) ? itemFromPage(page) : null;
  const links = linksFromHtml(page.text, page.url, source);
  const urls = [...(own ? [own.url] : []), ...links.map(item => item.url)];
  const items = await fetchArticlePages(urls, source, links);
  if (own && !items.some(item => item.url === own.url)) items.unshift(own);
  const clean = unique(items);
  if (!clean.length) throw new Error("صفحة الناشر لم تنتج مقالات قابلة للتحقق");
  return { url: page.url, httpStatus: page.response.status, contentType: page.contentType, format: category ? "category" : "html", responseChars: page.text.length, items: clean.slice(0, 50) };
}
export async function extractSourceFeed(source: Source) {
  switch (source.connector) {
    case "rss": return readRss(source);
    case "json": return readJson(source);
    case "sitemap": return readSitemap(source);
    case "html": return readHtml(source, false);
    case "category": return readHtml(source, true);
    default: throw new Error("طريقة الاستخراج غير معتمدة لهذا المصدر");
  }
}
