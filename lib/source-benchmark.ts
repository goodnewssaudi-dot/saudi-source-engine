type Source = { id: string; name: string; website: string; domain: string; metadata?: Record<string, unknown> };
type Article = { title: string; url: string; publishedAt: string | null };
type MethodResult = { ok: boolean; count: number; samples: Article[]; attempts: number; config?: { endpoint: string; format: string }; error?: string };
type FetchResult = { ok: boolean; status: number; url: string; text: string; contentType: string; nextUrl?: string; error?: string };

const UA = "SaudiSourceEngine-Benchmark/1.0 (+https://saudi-source-engine.vercel.app)";
const TIMEOUT_MS = 6500;
const baseHost = (host: string) => host.toLowerCase().replace(/^www\./, "");
const samePublisher = (host: string, expected: string) => {
  const a = baseHost(host), b = baseHost(expected);
  return a === b || a.endsWith("." + b) || b.endsWith("." + a);
};
function safeUrl(raw: string, origin: string): string | null {
  try {
    const u = new URL(raw, origin);
    const root = new URL(origin);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!samePublisher(u.hostname, root.hostname)) return null;
    u.protocol = "https:";
    u.hash = "";
    return u.toString();
  } catch { return null; }
}
async function get(url: string, origin: string): Promise<FetchResult> {
  const safe = safeUrl(url, origin);
  if (!safe) return { ok: false, status: 0, url, text: "", contentType: "", error: "رابط خارج نطاق الناشر أو غير صالح" };
  try {
    const response = await fetch(safe, {
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "user-agent": UA,
        "accept": "text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/feed+json,application/json,application/xml,text/xml;q=0.9,*/*;q=0.7",
        "accept-language": "ar,en-US;q=0.8,en;q=0.7"
      }
    });
    const finalUrl = response.url || safe;
    if (!samePublisher(new URL(finalUrl).hostname, new URL(origin).hostname)) {
      return { ok: false, status: response.status, url: finalUrl, text: "", contentType: response.headers.get("content-type") || "", error: "تحويل إلى نطاق مختلف" };
    }
    const contentType = response.headers.get("content-type") || "";
    const text = await response.text();
    const linkHeader = response.headers.get("link") || "";
    const nextMatch = linkHeader.match(/<([^>]+)>;\\s*rel=(?:next|"next")/i);
    return { ok: response.ok, status: response.status, url: finalUrl, text, contentType, nextUrl: nextMatch?.[1] ? safeUrl(nextMatch[1], origin) || undefined : undefined, error: response.ok ? undefined : "HTTP " + response.status };
  } catch (error) {
    return { ok: false, status: 0, url: safe, text: "", contentType: "", error: error instanceof Error ? error.message : "Network error" };
  }
}
function decode(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/\s+/g, " ").trim();
}
function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(['\"])(.*?)\\1", "i"));
  return m?.[2] || "";
}
function titleFromHtml(html: string): string {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(m => m[0]);
  for (const m of metas) {
    const key = (attr(m, "property") || attr(m, "name")).toLowerCase();
    if (["og:title", "twitter:title", "headline"].includes(key)) {
      const value = decode(attr(m, "content"));
      if (value.length > 5) return value.slice(0, 300);
    }
  }
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1) { const value = decode(h1[1]); if (value.length > 5) return value.slice(0, 300); }
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return title ? decode(title[1]).slice(0, 300) : "";
}
function publishedFromHtml(html: string): string | null {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(m => m[0]);
  for (const m of metas) {
    const key = (attr(m, "property") || attr(m, "name") || attr(m, "itemprop")).toLowerCase();
    if (/published_time|article:published_time|datepublished|pubdate|date/.test(key)) {
      const value = attr(m, "content");
      if (value && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
    }
  }
  return null;
}
function linksFromHtml(html: string, origin: string): Article[] {
  const out: Article[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*(['"])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = safeUrl(m[2], origin);
    const title = decode(m[3]).slice(0, 300);
    if (url && title.length >= 12 && !/^(home|الرئيسية|اقرأ المزيد|read more|more|المزيد)$/i.test(title)) {
      out.push({ title, url, publishedAt: null });
    }
  }
  return uniqueArticles(out);
}
function uniqueArticles(items: Article[]): Article[] {
  const seen = new Set<string>();
  return items.filter(x => {
    if (!x.title || x.title.length < 6 || !x.url || seen.has(x.url)) return false;
    seen.add(x.url);
    return true;
  });
}

function paginationNext(page: FetchResult): string | null {
  if (page.nextUrl) return page.nextUrl;
  const linkTag = [...page.text.matchAll(/<(?:a|link)\\b[^>]*>/gi)].map(match => match[0]).find(value => /rel=(?:next|"next")/i.test(value));
  if (linkTag) {
    const href = attr(linkTag, "href");
    if (href) return safeUrl(href, page.url);
  }
  try {
    const json = JSON.parse(page.text);
    const next = json.next_url || json.next || json.links?.next || json.pagination?.next;
    if (typeof next === "string" && next) return safeUrl(next, page.url);
  } catch {}
  return null;
}
async function collectPaginated(first: FetchResult, origin: string, parse: (page: FetchResult) => Article[]): Promise<Article[]> {
  const seen = new Set<string>();
  const items: Article[] = [];
  let page: FetchResult | null = first;
  while (page && page.ok && !seen.has(page.url)) {
    seen.add(page.url);
    items.push(...parse(page));
    const next = paginationNext(page);
    if (!next || seen.has(next)) break;
    const following = await get(next, origin);
    page = following.ok ? following : null;
  }
  return uniqueArticles(items);
}
function parseFeed(text: string, feedUrl: string): Article[] {
  const json = (() => { try { const x = JSON.parse(text); return Array.isArray(x.items) ? x : null; } catch { return null; } })();
  if (json) return uniqueArticles((json.items || []).map((x: any) => ({
    title: decode(String(x.title || "")),
    url: safeUrl(String(x.url || x.external_url || ""), feedUrl) || "",
    publishedAt: x.date_published || x.date_modified || null
  })));
  const blocks = [...text.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)\s*>/gi)];
  return uniqueArticles(blocks.map(m => {
    const block = m[2];
    const title = decode((block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [,""])[1]);
    const linkTag = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i);
    const linkText = (block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i) || [,""])[1];
    const guid = (block.match(/<guid\b[^>]*>([\s\S]*?)<\/guid>/i) || [,""])[1];
    const rawUrl = linkTag?.[1] || linkText || guid;
    const date = (block.match(/<(?:pubDate|published|updated|dc:date)\b[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated|dc:date)>/i) || [,""])[1];
    return { title, url: safeUrl(decode(rawUrl), feedUrl) || "", publishedAt: date ? decode(date) : null };
  }));
}
function isArticlePath(url: string): boolean {
  try {
    const p = new URL(url).pathname.toLowerCase();
    if (p.split("/").filter(Boolean).length < 2 || /\.(jpg|jpeg|png|gif|webp|pdf|xml|css|js)$/i.test(p)) return false;
    if (/\/(category|categories|tag|tags|author|authors|topic|topics|collection|collections|hot-topics|section|sections|archive|archives|subscribe|subscription|search|about|contact|privacy|terms)(\/|$)/i.test(p)) return false;
    if (/\/news\/search(\/|$)/i.test(p)) return false;
    return true;
  } catch { return false; }
}
function articleSignal(html: string): boolean {
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map(m => m[0]);
  const metaArticle = metas.some(m => {
    const key = (attr(m, "property") || attr(m, "name") || attr(m, "itemprop")).toLowerCase();
    const value = attr(m, "content").toLowerCase();
    return (key === "og:type" && /article|news/.test(value)) ||
      key === "article:published_time" || key === "datepublished";
  });
  const jsonLd = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)]
    .some(m => /"@type"\s*:\s*"(?:NewsArticle|Article|ReportageNewsArticle|AnalysisNewsArticle|OpinionNewsArticle)"/i.test(m[1]) &&
      /"datePublished"\s*:/i.test(m[1]));
  const articleTime = /<article\b/i.test(html) && /<time\b[^>]*datetime=/i.test(html);
  const publishedMeta = metas.some(m => /article:published_time|datepublished/i.test((attr(m, "property") || attr(m, "name") || attr(m, "itemprop")).toLowerCase()));
  return metaArticle || jsonLd || articleTime || publishedMeta;
}
function titleSimilarity(a: string, b: string): number {
  const words = (s: string) => new Set(s.toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").split(/\s+/).filter(x => x.length > 2));
  const left = words(a), right = words(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const word of left) if (right.has(word)) common++;
  return common / Math.min(left.size, right.size);
}
function articleFromPage(page: FetchResult, fallbackTitle = ""): Article | null {
  if (!page.ok || !/^text\/html|application\/xhtml/i.test(page.contentType) || !isArticlePath(page.url) || !articleSignal(page.text)) return null;
  const title = titleFromHtml(page.text);
  if (!title || (fallbackTitle && titleSimilarity(title, fallbackTitle) < 0.35)) return null;
  return { title: fallbackTitle || title, url: page.url, publishedAt: publishedFromHtml(page.text) };
}
function isCategoryLink(item: Article): boolean {
  return /(news|latest|world|business|econom|politic|saudi|middle-east|الاخبار|الأخبار|اقتصاد|سياس|السعودي|عاجل|section|category)/i.test(item.url + " " + item.title);
}
async function homepage(source: Source, useConfiguredEndpoint = false): Promise<FetchResult> {
  const configured = typeof source.metadata?.extract_endpoint === "string" ? source.metadata.extract_endpoint : "";
  const endpoint = useConfiguredEndpoint && configured ? configured : source.website;
  return get(endpoint, source.website);
}
function result(items: Article[], attempts: number, error?: string, config?: { endpoint: string; format: string }): MethodResult {
  const clean = uniqueArticles(items).slice(0, 300);
  return { ok: clean.length > 0, count: clean.length, samples: clean.slice(0, 5), attempts, ...(config ? { config } : {}), ...(clean.length ? {} : { error: error || "لم تُستخرج أخبار صالحة" }) };
}
async function testRss(source: Source): Promise<MethodResult> {
  const home = await homepage(source);
  const candidates: string[] = [];
  const configured = typeof source.metadata?.feed_url === "string" ? source.metadata.feed_url : "";
  if (configured) candidates.push(configured);
  if (home.ok) {
    for (const m of home.text.matchAll(/<link\b[^>]*>/gi)) {
      const tag = m[0], type = attr(tag, "type").toLowerCase(), rel = attr(tag, "rel").toLowerCase();
      if (rel.includes("alternate") && /(rss|atom|feed\+json|xml)/.test(type)) candidates.push(attr(tag, "href"));
    }
  }
  const origin = new URL(source.website).origin;
  candidates.push("/feed", "/rss", "/rss.xml", "/feed.xml", "/atom.xml", "/news/rss");
  const urls = [...new Set(candidates.map(x => safeUrl(x, origin)).filter((x): x is string => Boolean(x)))].slice(0, 5);
  const responses = await Promise.all(urls.map(url => get(url, origin)));
  const parsed = responses.map(r => ({ response: r, items: r.ok ? parseFeed(r.text, r.url).filter(x => isArticlePath(x.url)) : [] })).sort((a, b) => b.items.length - a.items.length);
  const best = parsed[0];
  const format = best?.response.contentType.toLowerCase().includes("json") ? "json" : "xml";
  return result(best?.items || [], 1 + responses.length, "لم تُعثر على RSS/Atom صالح", best?.items.length ? { endpoint: best.response.url, format } : undefined);
}
async function testJsonApi(source: Source): Promise<MethodResult> {
  const origin = new URL(source.website).origin;
  const configured = typeof source.metadata?.extract_endpoint === "string" ? source.metadata.extract_endpoint : "";
  const candidates = [
    ...(configured ? [configured] : []),
    "/wp-json/wp/v2/posts?per_page=8&_fields=link,date,title",
    "/jsonapi/node/article?page%5Blimit%5D=8",
    "/feed.json"
  ].map(x => new URL(x, origin).toString());
  const responses = await Promise.all(candidates.map(url => get(url, origin)));
  let bestArticles: Article[] = [];
  let bestEndpoint = "";
  for (const r of responses) {
    if (!r.ok) continue;
    const found: Article[] = [];
    try {
      const data = JSON.parse(r.text);
      if (Array.isArray(data)) {
        for (const x of data) found.push({ title: decode(typeof x.title === "string" ? x.title : x.title?.rendered || ""), url: safeUrl(x.link || x.url || "", origin) || "", publishedAt: x.date || x.date_gmt || null });
      } else if (Array.isArray(data.items)) {
        found.push(...parseFeed(r.text, r.url));
      } else if (Array.isArray(data.data)) {
        for (const x of data.data) found.push({ title: decode(x.attributes?.title || x.title || ""), url: safeUrl(x.attributes?.path?.alias || x.attributes?.url || x.url || "", origin) || "", publishedAt: x.attributes?.created || null });
      }
    } catch { /* not a JSON API response */ }
    const clean = uniqueArticles(found).filter(x => isArticlePath(x.url));
    if (clean.length > bestArticles.length) { bestArticles = clean; bestEndpoint = r.url; }
  }
  return result(bestArticles, candidates.length, "لم تُعثر على واجهة JSON/API عامة قابلة للاستخراج", bestArticles.length ? { endpoint: bestEndpoint, format: "json" } : undefined);
}
async function testSitemap(source: Source): Promise<MethodResult> {
  const origin = new URL(source.website).origin;
  const [robots, standard] = await Promise.all([get(new URL("/robots.txt", origin).toString(), origin), get(new URL("/sitemap.xml", origin).toString(), origin)]);
  const sitemapUrls = new Set<string>([new URL("/sitemap.xml", origin).toString(), new URL("/sitemap_index.xml", origin).toString(), new URL("/news-sitemap.xml", origin).toString()]);
  const configured = typeof source.metadata?.extract_endpoint === "string" ? safeUrl(source.metadata.extract_endpoint, origin) : null;
  if (configured) sitemapUrls.add(configured);
  if (robots.ok) for (const m of robots.text.matchAll(/^sitemap:\s*(\S+)/gim)) {
    const u = safeUrl(m[1], origin); if (u) sitemapUrls.add(u);
  }
  const first = standard.ok ? standard : null;
  const responses = await Promise.all([...sitemapUrls].slice(0, 4).map(async u => u === first?.url ? first : get(u, origin)));
  let locations: string[] = [];
  for (const r of responses) if (r.ok && /<urlset|<sitemapindex/i.test(r.text)) {
    locations.push(...[...r.text.matchAll(/<loc>\s*([\s\S]*?)\s*<\/loc>/gi)].map(m => decode(m[1])).map(x => safeUrl(x, origin)).filter((x): x is string => Boolean(x)));
  }
  const unique = [...new Set(locations)];
  const articleUrls = unique.filter(isArticlePath).slice(0, 8);
  const pages = await Promise.all(articleUrls.slice(0, 5).map(url => get(url, origin)));
  const articles = pages.map(page => articleFromPage(page)).filter((x): x is Article => Boolean(x));
  const chosenSitemap = responses.find(r => r.ok && /<urlset|<sitemapindex/i.test(r.text));
  return result(articles, 2 + responses.length + pages.length, unique.length ? "لم يمكن التحقق من صفحات مقالات داخل خريطة الموقع" : "لم تُعثر على Sitemap صالح", articles.length && chosenSitemap ? { endpoint: chosenSitemap.url, format: "xml" } : undefined);
}
async function testHtml(source: Source): Promise<MethodResult> {
  const home = await homepage(source, true);
  if (!home.ok) return result([], 1, home.error || "تعذر فتح الصفحة المحددة");
  const links = linksFromHtml(home.text, home.url).filter(x => isArticlePath(x.url)).slice(0, 8);
  const pages = await Promise.all(links.slice(0, 5).map(x => get(x.url, source.website)));
  const articles = pages.map((page, i) => articleFromPage(page, links[i]?.title || "")).filter((x): x is Article => Boolean(x));
  return result(articles, 1 + pages.length, "لم يمكن استخراج صفحات مقالات فعلية من HTML", articles.length ? { endpoint: home.url, format: "html" } : undefined);
}
async function testCategory(source: Source): Promise<MethodResult> {
  const home = await homepage(source);
  if (!home.ok) return result([], 1, home.error || "تعذر فتح الصفحة الرئيسية");
  const origin = new URL(source.website).origin;
  const found = linksFromHtml(home.text, home.url).filter(isCategoryLink).map(x => x.url);
  const configured = typeof source.metadata?.extract_endpoint === "string" ? safeUrl(source.metadata.extract_endpoint, origin) : null;
  const common = ["/news", "/latest", "/world", "/business", "/category/news", "/section/news"].map(x => new URL(x, origin).toString());
  const categoryUrls = [...new Set([...(configured ? [configured] : []), ...found, ...common].map(x => safeUrl(x, origin)).filter((x): x is string => Boolean(x)))].slice(0, 4);
  const pages = await Promise.all(categoryUrls.map(url => get(url, origin)));
  const articleLinks = uniqueArticles(pages.filter(x => x.ok).flatMap(x => linksFromHtml(x.text, origin))).filter(x => isArticlePath(x.url)).slice(0, 8);
  const articlePages = await Promise.all(articleLinks.slice(0, 5).map(x => get(x.url, origin)));
  const articles = articlePages.map((page, i) => articleFromPage(page, articleLinks[i]?.title || "")).filter((x): x is Article => Boolean(x));
  return result(articles, 1 + pages.length + articlePages.length, "لم تُستخرج مقالات من صفحات الأقسام أو الأرشيف", articles.length ? { endpoint: categoryUrls[0], format: "category" } : undefined);
}
async function verifySamples(source: Source, samples: Article[]): Promise<{ passed: boolean; checked: number; valid: number; errors: string[]; verifiedSamples?: Article[] }> {
  const candidates = uniqueArticles(samples).filter(x => isArticlePath(x.url)).slice(0, 5);
  const errors: string[] = [];
  if (candidates.length < 2) return { passed: false, checked: 0, valid: 0, errors: ["يلزم عينتان من رابطين لمقالين فعليين"] };
  const tested = await Promise.all(candidates.map(async sample => {
    const pages = await Promise.all([get(sample.url, source.website), get(sample.url, source.website)]);
    const valid = pages.filter(page => articleFromPage(page, sample.title)).length;
    return { sample, valid, passed: valid === 2 };
  }));
  const verifiedSamples = tested.filter(x => x.passed).map(x => x.sample);
  for (const item of tested) if (!item.passed) errors.push("استُبعد رابط لم يجتز التحقق المزدوج: " + item.sample.url);
  const passed = verifiedSamples.length >= 2;
  return { passed, checked: tested.length * 2, valid: tested.reduce((sum, x) => sum + x.valid, 0), errors, verifiedSamples };
}
export async function benchmarkSource(source: Source) {
  const methods = await Promise.all([
    testRss(source), testJsonApi(source), testSitemap(source), testHtml(source), testCategory(source)
  ]);
  const names = ["RSS / Atom", "JSON / API", "Sitemap XML", "HTML parsing", "Category / Archive"];
  const methodResults = methods.map((m, i) => ({ method: names[i], ...m }));
  const best = [...methods].sort((a, b) => b.count - a.count)[0];
  const verification = best?.count ? await verifySamples(source, best.samples) : { passed: false, checked: 0, valid: 0, errors: ["لم تنتج أي طريقة عينات قابلة للتحقق"] };
  const allSamples = uniqueArticles(methods.flatMap(x => x.samples));
  const passed = Boolean(best?.count >= 2 && best.config && verification.passed && allSamples.length >= 2);
  return {
    id: source.id, name: source.name, website: source.website,
    status: passed ? "verified" : "unresolved",
    accepted: passed,
    methods: methodResults,
    bestMethod: names[methods.indexOf(best)],
    uniqueArticles: allSamples.length,
    verification,
    qualityPercent: verification.checked ? Math.round(verification.valid / verification.checked * 100) : 0,
    checkedAt: new Date().toISOString(),
    note: passed ? "اجتاز التحقق: طريقة استخراج واحدة على الأقل أخرجت عينتين موثقتين بنسبة سلامة 100%." : "لم يجتز جميع شروط القبول الصارمة."
  };
}


export async function extractConfiguredSource(source: Source) {
  const method = String(source.metadata?.extract_method || source.metadata?.extractor_method || "");
  const configuredEndpoint = String(source.metadata?.extract_endpoint || source.metadata?.feed_url || "")
    .replace(/&amp;/g, "&").replace(/&#38;/g, "&").trim();
  const endpoint = safeUrl(configuredEndpoint, source.website);
  if (!endpoint) throw new Error("رابط الاستخراج المعتمد غير صالح.");

  // The benchmark already selected and verified this exact endpoint.
  // Live scans therefore fetch the configured endpoint directly instead of
  // rediscovering five extraction methods and re-verifying the same pages twice.
  const response = await get(endpoint, source.website);
  if (!response.ok) throw new Error(response.error || "تعذر الوصول إلى نقطة الاستخراج المعتمدة.");

  let items: Article[] = [];
  let format = "xml";

  if (method === "RSS / Atom") {
    items = await collectPaginated(response, source.website, page => parseFeed(page.text, page.url).filter(item => isArticlePath(item.url)));
    format = response.contentType.toLowerCase().includes("json") ? "json" : "xml";
  } else if (method === "JSON / API") {
    format = "json";
    items = await collectPaginated(response, source.website, page => {
      try {
        const data = JSON.parse(page.text);
        const rows = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : Array.isArray(data.data) ? data.data : [];
        return uniqueArticles(rows.map((row: any) => ({
          title: decode(typeof row.title === "string" ? row.title : row.title?.rendered || row.attributes?.title || ""),
          url: safeUrl(row.link || row.url || row.attributes?.path?.alias || row.attributes?.url || "", source.website) || "",
          publishedAt: row.date || row.date_gmt || row.date_published || row.date_modified || row.attributes?.created || null
        }))).filter(item => isArticlePath(item.url));
      } catch { return []; }
    });
    if (!items.length) throw new Error("استجابة JSON لم تتضمن مقالات قابلة للاستخراج.");
  } else if (method === "Sitemap XML") {
    const visited = new Set<string>();
    const queue: FetchResult[] = [response];
    const sitemapEntries: Article[] = [];
    while (queue.length) {
      const sitemap = queue.shift()!;
      if (!sitemap.ok || visited.has(sitemap.url)) continue;
      visited.add(sitemap.url);
      if (/<sitemapindex\\b/i.test(sitemap.text)) {
        const childUrls = [...sitemap.text.matchAll(/<sitemap\\b[^>]*>[\\s\\S]*?<loc>\\s*([\\s\\S]*?)\\s*<\\/loc>[\\s\\S]*?<\\/sitemap>/gi)]
          .map(match => safeUrl(decode(match[1]), source.website))
          .filter((value): value is string => Boolean(value) && !visited.has(value));
        const children = await Promise.all(childUrls.map(url => get(url, source.website)));
        queue.push(...children.filter(child => child.ok));
        continue;
      }
      for (const match of sitemap.text.matchAll(/<url\\b[^>]*>([\\s\\S]*?)<\\/url>/gi)) {
        const block = match[1];
        const rawUrl = (block.match(/<loc>\\s*([\\s\\S]*?)\\s*<\\/loc>/i) || [,""])[1];
        const url = safeUrl(decode(rawUrl), source.website);
        if (!url || !isArticlePath(url)) continue;
        const rawTitle = (block.match(/<(?:news:title|title)>\\s*([\\s\\S]*?)\\s*<\\/(?:news:title|title)>/i) || [,""])[1];
        const rawDate = (block.match(/<(?:news:publication_date|lastmod)>\\s*([\\s\\S]*?)\\s*<\\/(?:news:publication_date|lastmod)>/i) || [,""])[1];
        sitemapEntries.push({ title: decode(rawTitle), url, publishedAt: rawDate ? decode(rawDate) : null });
      }
    }
    items = uniqueArticles(sitemapEntries.filter(item => item.title.length >= 6));
    const missingTitles = uniqueArticles(sitemapEntries.filter(item => item.title.length < 6));
    for (let i = 0; i < missingTitles.length; i += 12) {
      const pages = await Promise.all(missingTitles.slice(i, i + 12).map(item => get(item.url, source.website)));
      items.push(...pages.map(page => articleFromPage(page)).filter((item): item is Article => Boolean(item)));
    }
    items = uniqueArticles(items);
    format = "xml";
  } else if (method === "HTML parsing" || method === "Category / Archive") {
    items = await collectPaginated(response, source.website, page =>
      linksFromHtml(page.text, page.url).filter(item => isArticlePath(item.url)));
    format = "html";
  } else {
    throw new Error("طريقة الاستخراج المعتمدة غير معروفة.");
  }

  const clean = uniqueArticles(items);
  if (!clean.length) throw new Error("نقطة الاستخراج لم تُرجع مقالات صالحة.");

  return {
    url: response.url,
    httpStatus: response.status,
    contentType: response.contentType || (format === "html" ? "text/html" : format === "json" ? "application/json" : "application/xml"),
    format,
    method,
    responseChars: response.text.length,
    responseTruncated: false,
    items: clean.map(item => ({
      title: item.title,
      description: "",
      url: item.url,
      publishedAt: item.publishedAt
    }))
  };
}
