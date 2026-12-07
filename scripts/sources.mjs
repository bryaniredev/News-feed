// Every source the app shows. `feeds` are tried in order; if none of them
// returns items, the `page` is scraped for article links instead.
//
// Optional per-source filters:
//   exclude     regex tested against each item's title and URL; matches are dropped
//   include     regex the item's URL must match
//   maxAgeDays  drop items published longer ago than this (default 7)

// Shopping posts: deals, coupons, discounts, gift guides and "8 Best X (2026)" buying guides.
const SHOPPING =
  /\b(deals?|coupons?|promo codes?|discount(s|ed)?|black friday|cyber monday|prime day|gift guides?|lowest price|price drops?|\d+ ?% off|\d+ percent off)\b|[$£€]\s?\d[\d.,]*\s+off\b|^\s*(the\s+)?\d+\s+best\b|\bbest\b.*\(20\d\d\)|\/(deals|coupons?|shopping)\//i;

export const NEWS_SOURCES = [
  {
    id: 'unilad',
    name: 'UNILAD',
    section: 'news',
    color: '#e4002b',
    page: 'https://www.unilad.com/',
    feeds: ['https://www.unilad.com/rss', 'https://www.unilad.com/feed', 'https://www.unilad.com/rss.xml'],
    limit: 25,
  },
  {
    id: 'rte-news',
    name: 'RTÉ News',
    section: 'news',
    color: '#00a19a',
    page: 'https://www.rte.ie/news/headlines/',
    feeds: ['https://www.rte.ie/feeds/rss/?index=/news/', 'https://www.rte.ie/news/rss/news-headlines.xml'],
    limit: 25,
  },
  {
    id: 'yahoo-finance',
    name: 'Yahoo Finance',
    section: 'news',
    color: '#6001d2',
    // Yahoo's general RSS feeds are gone; its per-ticker headline feed covers the big indexes.
    page: 'https://finance.yahoo.com/topic/latest-news/',
    feeds: ['https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC,%5EDJI,%5EIXIC,%5EFTSE,%5EGDAXI&region=US&lang=en-US'],
    linkPattern: /^\/(news|m\/[^/]+)\/[^/]+\.html$/,
    exclude: SHOPPING,
    limit: 20,
  },
  {
    // Stands in for r/todayilearned: Wikipedia's "Did you know…?" facts, one card per fact.
    id: 'wiki-dyk',
    name: 'Did You Know',
    section: 'news',
    color: '#36c',
    kind: 'wikipedia-dyk',
    page: 'https://en.wikipedia.org/wiki/Main_Page',
    limit: 27,
  },
  {
    id: 'atlas-obscura',
    name: 'Atlas Obscura',
    section: 'news',
    color: '#9c6b30',
    page: 'https://www.atlasobscura.com/',
    feeds: ['https://www.atlasobscura.com/feeds/latest'],
    exclude: SHOPPING,
    limit: 15,
  },
  {
    id: 'smithsonian',
    name: 'Smithsonian',
    section: 'news',
    color: '#1b4f8a',
    page: 'https://www.smithsonianmag.com/smart-news/',
    feeds: ['https://www.smithsonianmag.com/rss/smart-news/', 'https://www.smithsonianmag.com/rss/latest_articles/'],
    exclude: SHOPPING,
    limit: 15,
  },
];

export const TECH_SOURCES = [
  {
    id: 'verge',
    name: 'The Verge',
    section: 'tech',
    color: '#5200ff',
    page: 'https://www.theverge.com/',
    feeds: ['https://www.theverge.com/rss/index.xml'],
    exclude: SHOPPING,
    limit: 20,
  },
  {
    id: 'engadget',
    name: 'Engadget',
    section: 'tech',
    color: '#00b2e3',
    page: 'https://www.engadget.com/',
    feeds: ['https://www.engadget.com/rss.xml'],
    exclude: SHOPPING,
    limit: 20,
  },
  {
    id: 'ars',
    name: 'Ars Technica',
    section: 'tech',
    color: '#ff4e00',
    page: 'https://arstechnica.com/',
    feeds: ['https://feeds.arstechnica.com/arstechnica/index'],
    exclude: SHOPPING,
    limit: 20,
  },
  {
    id: 'wired',
    name: 'WIRED',
    section: 'tech',
    color: '#111111',
    page: 'https://www.wired.com/',
    feeds: ['https://www.wired.com/feed/rss'],
    exclude: SHOPPING,
    limit: 20,
  },
  {
    // Stands in for r/Futurology.
    id: 'new-atlas',
    name: 'New Atlas',
    section: 'tech',
    color: '#e5322d',
    page: 'https://newatlas.com/',
    feeds: ['https://newatlas.com/index.rss'],
    exclude: SHOPPING,
    limit: 20,
  },
  {
    id: 'singularity-hub',
    name: 'Singularity Hub',
    section: 'tech',
    color: '#0a8f8f',
    page: 'https://singularityhub.com/',
    feeds: ['https://singularityhub.com/feed/'],
    exclude: SHOPPING,
    limit: 15,
  },
];

export const REVIEW_SOURCES = [
  {
    id: 'ign-ps5',
    name: 'IGN PS5 Reviews',
    section: 'reviews',
    color: '#bf1313',
    kind: 'ign-reviews',
    page: 'https://www.ign.com/reviews/games/ps5',
    // Fallback: IGN's article feeds, filtered down to PS5 game reviews.
    feeds: ['https://feeds.feedburner.com/ign/games-reviews', 'https://www.ign.com/rss/v2/articles/feed?categories=review'],
    maxAgeDays: 7,
    limit: 30,
  },
  {
    id: 'pushsquare',
    name: 'Push Square',
    section: 'reviews',
    color: '#0072ce',
    page: 'https://www.pushsquare.com/reviews/ps5',
    feeds: ['https://www.pushsquare.com/feeds/reviews', 'https://www.pushsquare.com/feeds/latest'],
    linkPattern: /^\/reviews\/ps5\/[^/]+$/,
    include: /\/reviews\/ps5\//,
    maxAgeDays: 7,
    limit: 20,
  },
];

export const SPORT_SOURCES = [
  {
    id: 'bbc-football',
    name: 'BBC Sport Football',
    section: 'sports',
    color: '#1d7a46',
    page: 'https://www.bbc.com/sport/football',
    feeds: ['https://feeds.bbci.co.uk/sport/football/rss.xml'],
    limit: 25,
  },
  {
    id: 'bbc-f1',
    name: 'BBC Sport F1',
    section: 'sports',
    color: '#ffd230',
    page: 'https://www.bbc.com/sport/formula1',
    feeds: ['https://feeds.bbci.co.uk/sport/formula1/rss.xml'],
    limit: 25,
  },
  {
    id: 'rte-sport',
    name: 'RTÉ Sport',
    section: 'sports',
    color: '#00a19a',
    page: 'https://www.rte.ie/sport/',
    feeds: ['https://www.rte.ie/feeds/rss/?index=/sport/'],
    limit: 25,
  },
];

export const TREND_REGIONS = [
  { id: 'IE', name: 'Ireland', page: 'https://trends.google.com/trending?geo=IE&hl=en-US' },
  { id: 'GB', name: 'United Kingdom', page: 'https://trends.google.com/trending?geo=GB&hl=en-US' },
];
