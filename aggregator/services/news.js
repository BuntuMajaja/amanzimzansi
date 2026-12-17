/**
 * News service — fetches water-crisis headlines from South African RSS feeds.
 * Falls back to curated static headlines if feeds are unavailable or time out.
 */
const Parser = require('rss-parser');
const parser = new Parser({ timeout: 3000, headers: { 'User-Agent': 'AmanziMzansi/1.0' } });

const FEEDS = [
  { url: 'https://www.news24.com/rss/technology.xml', source: 'News24', keywords: ['water', 'johannesburg', 'infrastructure', 'protest', 'crisis', 'drought', 'burst'] },
  { url: 'https://www.dailymaverick.co.za/feed/', source: 'Daily Maverick', keywords: ['water', 'johannesburg', 'infrastructure', 'protest', 'crisis', 'municipal'] },
  { url: 'https://www.iol.co.za/rss/breaking-news', source: 'IOL', keywords: ['water', 'johannesburg', 'protest', 'crisis', 'infrastructure'] },
];

const STATIC_FALLBACK_HEADLINES = [
  {
    title: 'Johannesburg Water crisis deepens as infrastructure decays across Gauteng',
    source: 'News24',
    date: '2026-07-01',
    url: 'https://www.news24.com',
  },
  {
    title: 'Communities in Gauteng demand accountability as water shortages persist',
    source: 'Daily Maverick',
    date: '2026-06-28',
    url: 'https://www.dailymaverick.co.za',
  },
  {
    title: 'Municipal infrastructure failures cost SA billions — report',
    source: 'IOL',
    date: '2026-06-22',
    url: 'https://www.iol.co.za',
  },
];

function matchesKeywords(title, keywords) {
  const lower = title.toLowerCase();
  return keywords.some(function(k) { return lower.includes(k); });
}

async function fetchFeed(feed) {
  try {
    const parsed = await parser.parseURL(feed.url);
    return (parsed.items || [])
      .filter(function(item) { return item.title && matchesKeywords(item.title, feed.keywords); })
      .slice(0, 5)
      .map(function(item) {
        var d = item.pubDate || item.isoDate || item['dc:date'] || '';
        return {
          title: item.title.trim(),
          source: feed.source,
          date: d ? new Date(d).toISOString().split('T')[0] : '',
          url: item.link || item.guid || '',
        };
      });
  } catch (err) {
    return [];
  }
}

async function fetchNews() {
  try {
    const results = await Promise.all(FEEDS.map(function(f) { return fetchFeed(f); }));
    const merged = results.flat();
    if (merged.length === 0) throw new Error('no headlines');
    // Deduplicate by title
    var seen = {};
    var deduped = merged.filter(function(h) {
      var key = h.title.toLowerCase().slice(0, 80);
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });
    return deduped.slice(0, 6);
  } catch (err) {
    return STATIC_FALLBACK_HEADLINES;
  }
}

module.exports = { fetchNews, STATIC_FALLBACK_HEADLINES };