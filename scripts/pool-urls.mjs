#!/usr/bin/env node
// Round 6: candidate pages for the labelled-unit pool (shop and marketplace search results,
// search engines), in ten markets. Pages are chosen for the pool by the oracle alone
// (`npm run labelled -- <list> --oracle-only`), never by how Winnow does on them.
//   node scripts/pool-urls.mjs > audit/pool/candidates2.txt
const Q = {
  en: ['headphones', 'coffee maker', 'running shoes'],
  de: ['kopfhörer', 'kaffeemaschine'],
  fr: ['casque audio', 'cafetière'],
  es: ['auriculares', 'cafetera'],
  it: ['cuffie', 'macchina caffè'],
  pl: ['słuchawki', 'ekspres do kawy'],
  nl: ['koptelefoon', 'koffiezetapparaat'],
  pt: ['fone de ouvido', 'cafeteira'],
  ja: ['ヘッドホン', 'コーヒーメーカー'],
};
const S = [
  ['en', 'https://www.amazon.com/s?k=%s'], ['en', 'https://www.amazon.co.uk/s?k=%s'], ['de', 'https://www.amazon.de/s?k=%s'], ['fr', 'https://www.amazon.fr/s?k=%s'],
  ['es', 'https://www.amazon.es/s?k=%s'], ['it', 'https://www.amazon.it/s?k=%s'], ['nl', 'https://www.amazon.nl/s?k=%s'], ['pl', 'https://www.amazon.pl/s?k=%s'],
  ['pt', 'https://www.amazon.com.br/s?k=%s'], ['ja', 'https://www.amazon.co.jp/s?k=%s'], ['en', 'https://www.amazon.ca/s?k=%s'], ['en', 'https://www.amazon.com.au/s?k=%s'],
  ['en', 'https://www.ebay.com/sch/i.html?_nkw=%s'], ['en', 'https://www.ebay.co.uk/sch/i.html?_nkw=%s'], ['de', 'https://www.ebay.de/sch/i.html?_nkw=%s'], ['fr', 'https://www.ebay.fr/sch/i.html?_nkw=%s'],
  ['it', 'https://www.ebay.it/sch/i.html?_nkw=%s'], ['es', 'https://www.ebay.es/sch/i.html?_nkw=%s'],
  ['en', 'https://www.walmart.com/search?q=%s'], ['en', 'https://www.target.com/s?searchTerm=%s'], ['en', 'https://www.bestbuy.com/site/searchpage.jsp?st=%s'],
  ['en', 'https://www.etsy.com/search?q=%s'], ['en', 'https://www.homedepot.com/s/%s'], ['en', 'https://www.lowes.com/search?searchTerm=%s'], ['en', 'https://www.wayfair.com/keyword.php?keyword=%s'],
  ['en', 'https://www.newegg.com/p/pl?d=%s'], ['en', 'https://www.samsclub.com/s/%s'], ['en', 'https://www.kohls.com/search.jsp?search=%s'], ['en', 'https://www.macys.com/shop/featured/%s'],
  ['en', 'https://www.tesco.com/groceries/en-GB/search?query=%s'], ['en', 'https://www.argos.co.uk/search/%s/'], ['en', 'https://www.currys.co.uk/search?q=%s'], ['en', 'https://www.sainsburys.co.uk/gol-ui/SearchResults/%s'],
  ['de', 'https://www.otto.de/suche/%s/'], ['de', 'https://www.mediamarkt.de/de/search.html?query=%s'], ['de', 'https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q=%s'], ['de', 'https://www.kleinanzeigen.de/s-%s/k0'],
  ['de', 'https://www.zalando.de/katalog/?q=%s'], ['de', 'https://www.kaufland.de/s/?search_value=%s'],
  ['fr', 'https://www.cdiscount.com/search/10/%s.html'], ['fr', 'https://www.fnac.com/SearchResult/ResultList.aspx?Search=%s'], ['fr', 'https://www.leboncoin.fr/recherche?text=%s'], ['fr', 'https://www.carrefour.fr/s?q=%s'],
  ['fr', 'https://www.leroymerlin.fr/resultats/?q=%s'], ['fr', 'https://www.boulanger.com/resultats?tr=%s'],
  ['es', 'https://www.elcorteingles.es/search/?s=%s'], ['es', 'https://www.pccomponentes.com/buscar/?query=%s'], ['es', 'https://es.wallapop.com/app/search?keywords=%s'], ['es', 'https://www.mediamarkt.es/es/search.html?query=%s'],
  ['it', 'https://www.unieuro.it/online/?q=%s'], ['it', 'https://www.subito.it/annunci-italia/vendita/usato/?q=%s'], ['it', 'https://www.mediaworld.it/it/search.html?query=%s'],
  ['pl', 'https://allegro.pl/listing?string=%s'], ['pl', 'https://www.ceneo.pl/;szukaj-%s'], ['pl', 'https://www.olx.pl/oferty/q-%s/'], ['pl', 'https://www.x-kom.pl/szukaj?q=%s'],
  ['nl', 'https://www.bol.com/nl/nl/s/?searchtext=%s'], ['nl', 'https://www.coolblue.nl/zoeken?query=%s'], ['nl', 'https://www.marktplaats.nl/q/%s/'],
  ['pt', 'https://lista.mercadolivre.com.br/%s'], ['pt', 'https://www.magazineluiza.com.br/busca/%s/'], ['pt', 'https://www.americanas.com.br/busca/%s'],
  ['ja', 'https://search.rakuten.co.jp/search/mall/%s/'], ['ja', 'https://shopping.yahoo.co.jp/search?p=%s'], ['ja', 'https://www.yodobashi.com/?word=%s'],
  ['en', 'https://www.bing.com/search?q=%s'], ['en', 'https://www.bing.com/shop?q=%s'], ['en', 'https://duckduckgo.com/?q=%s'], ['en', 'https://search.yahoo.com/search?p=%s'],
  ['de', 'https://www.bing.com/search?q=%s&cc=de'], ['fr', 'https://www.bing.com/search?q=%s&cc=fr'], ['ja', 'https://search.yahoo.co.jp/search?p=%s'],
  ['en', 'https://www.trademe.co.nz/a/search?search_string=%s'], ['en', 'https://www.takealot.com/all?qsearch=%s'], ['en', 'https://www.flipkart.com/search?q=%s'],
  ['en', 'https://www.snapdeal.com/search?keyword=%s'], ['en', 'https://www.lazada.sg/catalog/?q=%s'], ['en', 'https://shopee.sg/search?keyword=%s'],
];
const out = [];
for (const [lang, t] of S) for (const q of Q[lang]) out.push(t.replace('%s', encodeURIComponent(q).replace(/%20/g, t.includes('/s/') || t.includes('/q-') ? '-' : '%20')));
console.log(out.join('\n'));
