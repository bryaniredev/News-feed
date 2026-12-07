// Fetches every source, extracts reader-mode article bodies and writes the
// static JSON that the site reads from site/data/.
//
//   node scripts/fetch.mjs
//
// Env:
//   OUT_DIR            output directory (default: site/data)
//   PREVIOUS_SITE_URL  live site URL; a source that fails this run keeps the
//                      recent items it had in the previous deployment.

import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEWS_SOURCES, REVIEW_SOURCES, SPORT_SOURCES, TECH_SOURCES, TREND_REGIONS } from './sources.mjs';
import { cleanFragment, extractArticle, fetchText, hashId, log, mapLimit, parseDykHooks, parseFeed, scrapeArticleLinks, stripHtml } from './lib.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT_DIR = path.resolve(process.env.OUT_DIR || path.join(ROOT, 'site/data'));
const ARTICLE_DIR = path.join(OUT_DIR, 'articles');
const PREVIOUS = (process.env.PREVIOUS_SITE_URL || '').replace(/\/$/, '');
const DAY = 864e5;
const EXTRACT_CONCURRENCY = 6;
// A failing source keeps the previous run's items only while they are this fresh.
const MAX_STALE_DAYS = 2;
const WIKI_UA = 'NewsstandFeed/1.0 (https://github.com/bryaniredev/News-feed; personal news reader)';

/* --------------------------------------------------------- list sources */

async function itemsFromFeeds(feeds = [], limit) {
  const errors = [];
  const accept = 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5';
  for (const feedUrl of feeds) {
    try {
      // Retry once after a network error (timeouts, dropped connections), not after an HTTP error.
      const { text } = await fetchText(feedUrl, { accept }).catch((err) => {
        if (/^HTTP /.test(err.message)) throw err;
        log(`  retrying ${feedUrl}: ${err.message}`);
        return fetchText(feedUrl, { accept });
      });
      const items = parseFeed(text).filter((i) => i.url && i.title);
      if (items.length) {
        log(`  feed ok: ${feedUrl} (${items.length})`);
        return items.slice(0, limit);
      }
      errors.push(`${feedUrl}: empty`);
    } catch (err) {
      errors.push(`${feedUrl}: ${err.message}`);
    }
  }
  if (errors.length) log(`  feeds failed: ${errors.join(' | ')}`);
  return [];
}

async function itemsFromPage(src, limit) {
  const { text, url } = await fetchText(src.page);
  const links = scrapeArticleLinks(text, url, { pattern: src.linkPattern, limit });
  log(`  scraped ${links.length} links from ${src.page}`);
  if (!links.length) {
    // Show what the page did link to, to help fix the source's linkPattern.
    const hrefs = [...new Set([...text.matchAll(/href=["']([^"'#]+)["']/g)].map((m) => m[1]))].slice(0, 25);
    log(`  page was ${url} (${text.length} bytes); first links: ${hrefs.join(' ')}`);
  }
  return links.map((l) => ({ ...l, summary: '', published: null, image: '', scraped: true }));
}

// Applies a source's include/exclude/age filters.
function keep(src, items, { requireDate = false } = {}) {
  const maxAge = (src.maxAgeDays ?? 7) * DAY;
  let shopping = 0;
  const kept = items.filter((i) => {
    if (src.exclude?.test(`${i.title} ${i.url}`)) {
      shopping++;
      return false;
    }
    if (src.include && !src.include.test(i.url)) return false;
    if (i.published ? Date.now() - Date.parse(i.published) > maxAge : requireDate) return false;
    return true;
  });
  if (shopping) log(`  ${src.name}: skipped ${shopping} shopping posts`);
  return kept;
}

async function listGeneric(src) {
  let items = keep(src, await itemsFromFeeds(src.feeds, 200));
  if (!items.length && src.page) items = keep(src, await itemsFromPage(src, 60));
  return items.slice(0, src.limit);
}

async function listWikipediaDyk(src) {
  // Today's set, straight from the Main Page template.
  const { text } = await fetchText('https://en.wikipedia.org/w/api.php?action=parse&page=Template:Did_you_know&prop=text&format=json&formatversion=2', {
    ua: WIKI_UA,
    accept: 'application/json',
  });
  const published = new Date().toISOString();
  return parseDykHooks(JSON.parse(text).parse.text)
    .slice(0, src.limit)
    .map((hook) => ({ title: `Did you know ${hook.text}`, url: hook.url, summary: '', image: '', published }));
}

/* -------------------------------------------------- enrich with reader */

// "Attack on Titan 3 Review - IGN" → "Attack on Titan 3 Review"
function siteless(title, siteName) {
  if (!siteName) return title;
  const esc = siteName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return title.replace(new RegExp(`\\s+[-|–—]\\s+${esc}\\s*$`, 'i'), '').trim() || title;
}

function isExtractable(url) {
  return /^https?:/.test(url || '') && !/\.(jpe?g|png|gif|gifv|webp|mp4|pdf)(\?|$)/i.test(url) && !/(news\.google\.com|youtube\.com|youtu\.be|imgur\.com|twitter\.com|x\.com)/i.test(url);
}

async function enrich(src, rawItems) {
  return mapLimit(rawItems, EXTRACT_CONCURRENCY, async (raw) => {
    const item = {
      id: hashId(raw.url),
      source: src.id,
      section: src.section,
      title: raw.title,
      url: raw.url,
      summary: raw.summary || '',
      image: raw.image || '',
      published: raw.published || null,
      author: raw.author || '',
    };
    if (src.kind === 'wikipedia-dyk') item.fact = true;

    let article = null;
    if (isExtractable(raw.url)) {
      try {
        article = await extractArticle(raw.url);
      } catch (err) {
        log(`    extract failed ${raw.url}: ${err.message}`);
      }
    }
    // Sites that block article fetches or paywall them often put the full text in the feed.
    const feedBody = raw.contentHtml ? cleanFragment(raw.contentHtml, raw.url) : null;
    if (feedBody && feedBody.textContent.length > 800 && feedBody.textContent.length > (article?.textContent?.length || 0) * 1.5) {
      article = { ...(article || {}), ...feedBody };
    }
    if (article) {
      // Link text scraped from a listing page is often messy ("7 2d ago … Review 2d ago - …").
      if (article.title && (raw.scraped || !item.title)) item.title = siteless(article.title, article.siteName);
      item.image = item.image || article.image;
      item.summary = item.summary || article.summary;
      item.published = item.published || article.published;
      item.author = item.author || article.author;
      if (article.score != null) {
        item.score = Number(article.score);
        item.scoreMax = Number(article.scoreMax) || 10;
      }
      if (article.platforms?.length) item.platforms = article.platforms;
      if (article.contentHtml) {
        item.hasContent = true;
        item.readingMinutes = article.readingMinutes;
        item._content = article.contentHtml;
        item._text = article.textContent;
      }
      // Keep a page-text sample for filters like "is this a PS5 review?".
      item._pageText = (article.textContent || '').slice(0, 4000);
    }
    item.summary = stripHtml(item.summary).slice(0, 300);
    return item;
  }).then((items) => items.filter(Boolean));
}

/* ------------------------------------------------------- IGN reviews */

async function listIgnReviews(src) {
  const cutoff = Date.now() - src.maxAgeDays * DAY;
  let raw = [];
  try {
    raw = await itemsFromPage({ ...src, linkPattern: /^\/articles\/[^/]*review[^/]*$/ }, src.limit);
  } catch (err) {
    log(`  IGN page failed: ${err.message}`);
  }
  const fromPage = raw.length > 0;
  if (!fromPage) {
    const feedItems = await itemsFromFeeds(src.feeds, 80);
    raw = feedItems.filter((i) => /review/i.test(i.title) && /\/articles\//.test(i.url));
  }
  // Drop anything the feed already dates as too old before fetching it.
  raw = raw.filter((i) => !i.published || Date.parse(i.published) >= cutoff);
  const items = await enrich(src, raw);
  return items.filter((i) => {
    if (!i.published || Date.parse(i.published) < cutoff) return false;
    if (fromPage) return true;
    const platforms = (i.platforms || []).join(' ');
    return /ps5|playstation 5/i.test(platforms) || /\bPS5\b|PlayStation 5/.test(i._pageText || '');
  });
}

/* -------------------------------------------------------------- trends */

async function fetchTrends(region) {
  const { text } = await fetchText(`https://trends.google.com/trending/rss?geo=${region.id}`, { accept: 'application/rss+xml, application/xml' });
  const items = parseFeed(text);
  const cutoff = Date.now() - DAY;
  const trends = items
    .map((i) => {
      const r = i.raw;
      const traffic = String(r['ht:approx_traffic'] ?? '').trim();
      const news = [].concat(r['ht:news_item'] || []).map((n) => ({
        title: stripHtml(String(n['ht:news_item_title'] ?? '')),
        url: String(n['ht:news_item_url'] ?? ''),
        source: String(n['ht:news_item_source'] ?? ''),
        image: String(n['ht:news_item_picture'] ?? ''),
      }));
      return {
        title: i.title,
        traffic,
        trafficNum: Number(traffic.replace(/[^\d]/g, '')) * (/k/i.test(traffic) ? 1e3 : /m/i.test(traffic) ? 1e6 : 1) || 0,
        published: i.published,
        image: String(r['ht:picture'] ?? '') || news.find((n) => n.image)?.image || '',
        imageSource: String(r['ht:picture_source'] ?? ''),
        news,
        search: `https://www.google.com/search?q=${encodeURIComponent(i.title)}`,
      };
    })
    .filter((t) => !t.published || Date.parse(t.published) >= cutoff)
    .sort((a, b) => b.trafficNum - a.trafficNum);
  return trends;
}

/* ---------------------------------------------------- previous deploy */

let previousFeed;
async function previousItems(sourceId) {
  if (!PREVIOUS) return [];
  if (previousFeed === undefined) {
    try {
      previousFeed = JSON.parse((await fetchText(`${PREVIOUS}/data/feed.json`, { accept: 'application/json' })).text);
    } catch {
      previousFeed = null;
    }
  }
  const cutoff = Date.now() - MAX_STALE_DAYS * DAY;
  const items = previousFeed?.items?.filter((i) => i.source === sourceId && Date.parse(i.published) >= cutoff) || [];
  // Bring their article bodies across too.
  await mapLimit(items, EXTRACT_CONCURRENCY, async (i) => {
    if (!i.hasContent) return;
    try {
      const art = JSON.parse((await fetchText(`${PREVIOUS}/data/articles/${i.id}.json`, { accept: 'application/json' })).text);
      i._content = art.contentHtml;
      i._text = art.textContent;
    } catch {
      i.hasContent = false;
    }
  });
  return items;
}

/* ------------------------------------------------------------------ main */

async function runSource(src) {
  log(`▶ ${src.name}`);
  const started = Date.now();
  let items = [];
  let error = null;
  try {
    if (src.kind === 'ign-reviews') items = await listIgnReviews(src);
    else if (src.kind === 'wikipedia-dyk') items = await enrich(src, await listWikipediaDyk(src));
    else items = keep(src, await enrich(src, await listGeneric(src)), { requireDate: src.section === 'reviews' });
  } catch (err) {
    error = err.message;
  }
  let stale = false;
  if (!items.length && src.kind !== 'ign-reviews') {
    const prev = await previousItems(src.id);
    if (prev.length) {
      items = prev;
      stale = true;
    }
  }
  if (!items.length && !error) error = 'No items found';
  log(`  ${src.name}: ${items.length} items${stale ? ' (kept from previous run)' : ''}${error ? `, error: ${error}` : ''} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  const newest = Math.max(0, ...items.map((i) => Date.parse(i.published) || 0));
  if (items.length) log(`    newest: ${newest ? new Date(newest).toISOString() : 'undated'}`);
  for (const i of items.slice(0, 6)) log(`    · ${i.title.slice(0, 110)}`);
  return {
    meta: { id: src.id, name: src.name, section: src.section, color: src.color, page: src.page, count: items.length, ok: items.length > 0, stale, error: items.length ? null : error },
    items,
  };
}

async function main() {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(ARTICLE_DIR, { recursive: true });

  const sources = [...NEWS_SOURCES, ...TECH_SOURCES, ...REVIEW_SOURCES, ...SPORT_SOURCES];
  const results = [];
  // A couple of sources at a time; each one fans out its own article fetches.
  await mapLimit(sources, 3, async (src, i) => {
    results[i] = await runSource(src);
  });

  const seen = new Set();
  const items = [];
  for (const r of results) {
    for (const item of r.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      if (item._content) {
        await writeFile(
          path.join(ARTICLE_DIR, `${item.id}.json`),
          JSON.stringify({ id: item.id, title: item.title, url: item.url, contentHtml: item._content, textContent: item._text }),
        );
      }
      delete item._content;
      delete item._text;
      delete item._pageText;
      items.push(item);
    }
  }

  const trends = { generatedAt: new Date().toISOString(), regions: {} };
  for (const region of TREND_REGIONS) {
    try {
      const list = await fetchTrends(region);
      trends.regions[region.id] = { name: region.name, page: region.page, ok: true, items: list };
      log(`▶ Trends ${region.id}: ${list.length}`);
    } catch (err) {
      let prev = null;
      if (PREVIOUS) {
        try {
          prev = JSON.parse((await fetchText(`${PREVIOUS}/data/trends.json`, { accept: 'application/json' })).text).regions?.[region.id];
        } catch {}
      }
      trends.regions[region.id] = prev?.items?.length
        ? { ...prev, stale: true }
        : { name: region.name, page: region.page, ok: false, error: err.message, items: [] };
      log(`▶ Trends ${region.id} failed: ${err.message}`);
    }
  }

  const feed = { generatedAt: new Date().toISOString(), sources: results.map((r) => r.meta), items };
  await writeFile(path.join(OUT_DIR, 'feed.json'), JSON.stringify(feed));
  await writeFile(path.join(OUT_DIR, 'trends.json'), JSON.stringify(trends));
  log(`Done: ${items.length} items, ${items.filter((i) => i.hasContent).length} with reader content.`);
  for (const s of feed.sources) log(`  ${s.ok ? '✓' : '✗'} ${s.name}: ${s.count}${s.error ? ` (${s.error})` : ''}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
