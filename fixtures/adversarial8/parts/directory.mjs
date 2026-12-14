// Kind "directory": catalogues of ad-tech, agencies, ad networks, ad blockers. Category names
// and product names are ad words; a few pages carry ONE genuinely paid listing.
export default function directory({ page, id, img, slug }) {
  // ---------------------------------------------------------------- d1 en, landscape table + one paid listing
  {
    const rows = [
      ['Ad server', 'Kestrel Ad Server', 'kestrel-adserver.example', 'First-party ad serving for publishers with direct-sold campaigns.', 'Open core'],
      ['SSP', 'Tidepool Exchange', 'tidepool-ssp.example', 'Supply-side platform with a focus on CTV and audio inventory.', 'Revenue share'],
      ['DSP', 'Northbid', 'northbid.example', 'Self-serve demand-side platform for mid-size agencies.', 'Percent of spend'],
      ['Ad verification', 'Clearsight', 'clearsight-verify.example', 'Measures viewability, invalid traffic and brand safety.', 'CPM fee'],
      ['Sponsored content', 'Promoted Labs', 'promotedlabs.example', 'Workflow tool for publishers producing branded and sponsored articles.', 'Per seat'],
      ['Ad blocking analytics', 'Blockmeter', 'blockmeter.example', 'Tells publishers what share of their audience blocks ads.', 'Free tier'],
      ['Consent', 'Ledgerline CMP', 'ledgerline.example', 'TCF 2.2 consent banner with server-side storage.', 'Per domain'],
    ];
    const paid = id(true);
    page('directory', 'dir-adtech-landscape-en', 'en', 'Ad tech landscape 2026: 7 categories, 140 vendors · Stackwise',
      `body{font:14px/1.45 "IBM Plex Sans",system-ui,sans-serif;background:#0e1116;color:#d8dee9}.nav{padding:14px 26px;border-bottom:1px solid #222a35;display:flex;gap:20px}.nav b{color:#88c0d0}.box{max-width:1150px;margin:0 auto;padding:24px}h1{color:#eceff4}table{width:100%;border-collapse:collapse;margin-top:16px}th{color:#81a1c1;text-align:left;font-weight:500;border-bottom:1px solid #2e3440;padding:8px}td{padding:10px 8px;border-bottom:1px solid #1d232c}td.cat span{border:1px solid #4c566a;border-radius:4px;padding:2px 6px;font-size:12px}td a{color:#8fbcbb}.paidrow{margin-top:22px;display:flex;gap:14px;align-items:center;background:#1b222c;border:1px solid #3b4252;border-radius:8px;padding:14px}.paidrow small{display:block;color:#a3a3a3;font-size:11px;text-transform:uppercase;letter-spacing:.08em}`,
      `<div class="nav"><b>Stackwise</b><span>Landscapes</span><span>Reviews</span><span>Jobs</span></div><div class="box"><h1>Ad tech landscape 2026</h1><p>A neutral map of the vendors publishers talk to. We take no money for inclusion in the table; the one Sponsored listing below the table is paid.</p><table><thead><tr><th>Category</th><th>Vendor</th><th>What it does</th><th>Pricing</th></tr></thead><tbody>${rows.map((r) => `<tr id="${id()}"><td class="cat"><span>${r[0]}</span></td><td><a href="https://${r[2]}">${r[1]}</a></td><td>${r[3]}</td><td>${r[4]}</td></tr>`).join('')}</tbody></table><div class="paidrow" id="${paid}">${img(64, 64, 'Vantaro')}<div><small>Sponsored listing</small><a href="https://vantaro-ads.example/lp/stackwise?ref=sl-2026">Vantaro: one SSP for web, app and CTV</a><br>Switch in a week. Free migration from your current wrapper.</div></div></div>`);
  }

  // ---------------------------------------------------------------- d2 en, ad blocker comparison cards (no ads)
  {
    const tools = [
      ['Hushfilter', 'Content blocker', 'Lists-based blocker with element picker and per-site switches.', 'Free', ['Ads', 'Trackers', 'Cookie banners']],
      ['AdQuiet', 'Ad blocker', 'Lightweight Manifest V3 blocker with a small default list.', 'Free', ['Ads', 'Trackers']],
      ['SkipSponsor', 'Video add-on', 'Skips sponsored segments in videos using crowd-sourced timestamps.', 'Free', ['Sponsored segments', 'Intros']],
      ['Sentry DNS', 'DNS blocker', 'Blocks ad and tracking domains for every device on your network.', '€2/month', ['Ads', 'Malware']],
      ['Promo Hider', 'Social add-on', 'Hides promoted posts and suggested accounts in social feeds.', 'Free', ['Promoted posts', 'Suggestions']],
      ['Lens Privacy', 'Browser', 'Browser with a built-in ad blocker and fingerprinting protection.', 'Free', ['Ads', 'Fingerprinting']],
    ];
    page('directory', 'dir-adblockers-compare-en', 'en', 'The best ad blockers in 2026, compared · Quiet Web',
      `body{font:16px/1.55 "Inter",system-ui,sans-serif;background:#f7f7fb;color:#18181b}.hdr{background:#4338ca;color:#fff;padding:26px 30px}.hdr h1{margin:0;font-size:30px}.gridz{max-width:1120px;margin:24px auto;display:grid;grid-template-columns:repeat(3,1fr);gap:18px;padding:0 20px}.tile{background:#fff;border-radius:14px;padding:18px;border:1px solid #e4e4e7}.kind{font-size:12px;color:#4338ca;font-weight:600}.tile h2{margin:4px 0;font-size:21px}.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.chips i{font-style:normal;background:#eef2ff;color:#3730a3;border-radius:20px;padding:2px 10px;font-size:12px}.cost{float:right;font-weight:700}`,
      `<div class="hdr"><h1>The best ad blockers in 2026, compared</h1><p>We tested 23 blockers on 400 pages. Nobody paid to be on this list.</p></div><div class="gridz">${tools.map((t) => `<article class="tile" id="${id()}"><span class="cost">${t[3]}</span><span class="kind">${t[1]}</span><h2><a href="https://${slug(t[0])}.example">${t[0]}</a></h2><p>${t[2]}</p><div class="chips">Blocks: ${t[4].map((c) => `<i>${c}</i>`).join('')}</div></article>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- d3 de, agency directory + one paid entry
  {
    const ags = [
      ['Werbeagentur Lindner & Kopp', 'Hamburg', 'Werbung, Kampagnen, Print', '28 Mitarbeitende'],
      ['Anzeigenservice Nord', 'Bremen', 'Anzeigenschaltung, Mediaplanung', '9 Mitarbeitende'],
      ['Gesponsert & Gesehen', 'Köln', 'Influencer-Marketing, Sponsoring', '14 Mitarbeitende'],
      ['Studio Reklame', 'Leipzig', 'Branding, Außenwerbung', '6 Mitarbeitende'],
      ['Promotion Süd GmbH', 'München', 'Promotion-Teams, Messen', '41 Mitarbeitende'],
      ['Kontor für Native Ads', 'Berlin', 'Native Advertising, Advertorials', '11 Mitarbeitende'],
    ];
    const pos = 2;
    const list = ags.map((a, k) => `<li class="ag" id="${id()}"><h3>${a[0]}</h3><span class="ort">${a[1]}</span><span class="lst">${a[2]}</span><span class="gr">${a[3]}</span></li>`);
    list.splice(pos, 0, `<li class="ag gs" id="${id(true)}"><h3><a href="https://brandwerk-digital.example/?utm_source=agenturfinder&amp;utm_medium=premiumeintrag">Brandwerk Digital</a></h3><span class="ort">Frankfurt</span><span class="lst">Performance Marketing, SEA, Social Ads</span><span class="gr">Jetzt kostenloses Erstgespräch sichern</span><em>Gesponserter Eintrag</em></li>`);
    page('directory', 'dir-agenturfinder-de', 'de', 'Agenturfinder: Werbeagenturen in Deutschland',
      `body{font:15px/1.5 Roboto,Arial,sans-serif;background:#f0f0ec;color:#2a2a2a}.kopf{background:#fff;padding:14px 28px;border-bottom:2px solid #e2001a;font-size:20px}.flt{max-width:980px;margin:16px auto 0;display:flex;gap:8px;padding:0 16px}.flt button{border:1px solid #bbb;background:#fff;border-radius:3px;padding:5px 12px}ul.agl{list-style:none;max-width:980px;margin:16px auto;padding:0 16px}.ag{background:#fff;margin-bottom:10px;padding:14px 18px;display:grid;grid-template-columns:1fr 140px;row-gap:2px}.ag h3{margin:0;grid-column:1/3;font-size:18px}.ag .ort{color:#e2001a}.ag .gr{grid-column:1/3;color:#666;font-size:13px}.gs{border:1px solid #e9c46a;background:#fffbea}.gs em{grid-column:1/3;font-style:normal;font-size:11px;color:#8a6d00}`,
      `<div class="kopf">Agenturfinder</div><div class="flt"><button>Werbung</button><button>Anzeigen</button><button>Sponsoring</button><button>Promotion</button><button>Alle Städte</button></div><ul class="agl">${list.join('')}</ul>`);
  }

  // ---------------------------------------------------------------- d4 fr, annuaire régies (no ads)
  {
    const reg = [
      ['Régie Publicitaire Atlantique', 'Presse quotidienne régionale', 'Display, publi-reportages, annonces légales'],
      ['Sponsor Média', 'Radio et podcasts', 'Parrainage d’émissions, spots audio'],
      ['Pub & Co', 'Affichage urbain', 'Mobilier urbain, abribus, écrans numériques'],
      ['Annonceurs Associés', 'Syndicat professionnel', 'Défense des intérêts des annonceurs'],
      ['La Régie du Contenu Sponsorisé', 'Web', 'Contenus sponsorisés, native advertising'],
    ];
    page('directory', 'dir-annuaire-regies-fr', 'fr', 'Annuaire des régies publicitaires · Médias & Territoires',
      `body{font:15px/1.6 Georgia,serif;background:#fff;color:#333}.bandeau{background:#1d3557;color:#f1faee;padding:20px 30px;font:22px Georgia}.ctn{max-width:900px;margin:0 auto;padding:20px}.fiche{display:flex;gap:16px;padding:16px 0;border-bottom:1px solid #ddd}.fiche h2{margin:0;font-size:19px;color:#1d3557}.fiche .sect{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#e63946}`,
      `<div class="bandeau">Médias &amp; Territoires</div><div class="ctn"><h1>Annuaire des régies publicitaires</h1><p>Liste établie par la rédaction à partir des déclarations au registre professionnel. Inscription gratuite.</p>${reg.map((r) => `<div class="fiche" id="${id()}">${img(90, 90, r[0].split(' ')[0])}<div><span class="sect">${r[1]}</span><h2>${r[0]}</h2><p>${r[2]}</p></div></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- d5 es, plugin marketplace + one paid
  {
    const plugs = [
      ['Ad Inserter Pro', 'Inserta anuncios en cualquier posición de tus entradas.', '4,7', '200.000+'],
      ['Sponsored Posts Manager', 'Gestiona y etiqueta tus artículos patrocinados con la mención legal correcta.', '4,4', '30.000+'],
      ['Publicidad Simple', 'Bloques de publicidad con rotación y estadísticas básicas.', '4,1', '50.000+'],
      ['Etiqueta Patrocinado', 'Añade una etiqueta «Patrocinado» configurable a las entradas.', '4,8', '9.000+'],
      ['Anti-AdBlock Aviso', 'Muestra un aviso amable a quien usa un bloqueador de anuncios.', '3,2', '70.000+'],
    ];
    const items = plugs.map((p) => `<div class="plg" id="${id()}">${img(72, 72, p[0].split(' ')[0])}<div><h3>${p[0]}</h3><p>${p[1]}</p><span class="val">★ ${p[2]} · ${p[3]} instalaciones</span></div></div>`);
    items.splice(1, 0, `<div class="plg dest" id="${id(true)}">${img(72, 72, 'Rankio')}<div><span class="mk">Destacado · Patrocinado</span><h3><a href="https://rankio-seo.example/wp?src=catalogo-destacado">Rankio SEO Suite</a></h3><p>Posiciona tu web en Google en 30 días. Prueba Rankio Pro gratis.</p></div></div>`);
    page('directory', 'dir-plugins-publicidad-es', 'es', 'Plugins de publicidad para WordPress · Catálogo',
      `body{font:15px/1.5 "Open Sans",Arial,sans-serif;background:#f1f1f1;color:#1e1e1e}.cab{background:#1e1e1e;color:#fff;padding:12px 22px}.cat{max-width:960px;margin:20px auto;padding:0 16px}.plg{display:flex;gap:14px;background:#fff;padding:14px;margin-bottom:8px;border:1px solid #dcdcde}.plg h3{margin:0 0 4px;font-size:17px}.plg p{margin:0}.val{font-size:12px;color:#646970}.dest{border-color:#72aee6}.mk{font-size:11px;color:#2271b1;font-weight:600}`,
      `<div class="cab">Catálogo de plugins · Categoría: Publicidad</div><div class="cat"><h1>Plugins de publicidad</h1><p>Mostrando 6 de 412 plugins en la categoría «Publicidad».</p>${items.join('')}</div>`);
  }

  // ---------------------------------------------------------------- d6 en, awesome-list README (no ads)
  {
    const secs = [
      ['Ad servers', [['Revel', 'Self-hosted ad server written in Go.'], ['Bannerboard', 'Simple house-ad rotation for small sites.']]],
      ['Header bidding', [['bidkit', 'Minimal header bidding wrapper, 9 kB.'], ['auction-sim', 'Simulate first-price auctions with recorded bids.']]],
      ['Ad blocking', [['filterlists-mirror', 'Daily mirror of popular ad filter lists.'], ['cosmetic-bench', 'Benchmark for cosmetic filtering engines.']]],
      ['Sponsored content tooling', [['disclose-lint', 'Lints articles for a missing “Sponsored” or “Ad” disclosure.'], ['promoted-detector', 'Research dataset of promoted posts across 12 social networks.']]],
    ];
    page('directory', 'dir-awesome-adtech-readme-en', 'en', 'awesome-adtech/README.md at main · code-forge',
      `body{font:14px/1.5 -apple-system,"Segoe UI",sans-serif;background:#fff;color:#1f2328}.repo{border-bottom:1px solid #d1d9e0;padding:14px 32px;font-size:18px}.repo span{color:#59636e}.md{max-width:880px;margin:24px auto;border:1px solid #d1d9e0;border-radius:6px;padding:32px}.md h1{border-bottom:1px solid #d1d9e0;padding-bottom:8px}.md h2{border-bottom:1px solid #d1d9e0;padding-bottom:6px;font-size:21px}.md li{margin:4px 0}.badges img{margin-right:4px}`,
      `<div class="repo"><span>openmeasure /</span> awesome-adtech</div><article class="md"><h1>Awesome Ad Tech</h1><p class="badges">${img(90, 20, 'awesome')}${img(110, 20, 'PRs welcome')}</p><p>A curated list of open-source tools for advertising technology, ad blocking and disclosure research. PRs welcome: one entry per PR.</p>${secs.map((s) => `<h2>${s[0]}</h2><ul>${s[1].map((e) => `<li id="${id()}"><a href="https://code-forge.example/${slug(e[0])}/${slug(e[0])}">${e[0]}</a> – ${e[1]}</li>`).join('')}</ul>`).join('')}<h2>License</h2><p>CC0</p></article>`);
  }

  // ---------------------------------------------------------------- d7 ja, tool comparison table (no ads)
  {
    const tl = [
      ['アドマネ', '広告運用管理', '複数媒体の広告をまとめて管理', '月額3万円〜'],
      ['PRタイムライン', 'PR・広報', 'プレスリリースの配信と効果測定', '月額1万円〜'],
      ['スポンサーノート', 'スポンサー管理', 'イベント協賛企業との契約を一元管理', '無料プランあり'],
      ['ステマチェッカー', 'コンプライアンス', '投稿に広告表記が付いているかを自動確認', '月額5千円〜'],
      ['広告ブロッカー計測', '分析', '広告ブロック利用率を計測', '無料'],
    ];
    page('directory', 'dir-tools-hikaku-ja', 'ja', '広告・PR担当者向けツール比較 2026 | マーケ道具箱',
      `body{font:14px/1.7 "Yu Gothic","Hiragino Sans",sans-serif;background:#f5f8fb;color:#222}.top{background:#0068b7;color:#fff;padding:14px 22px;font-weight:700}.wr{max-width:960px;margin:0 auto;padding:20px}table{width:100%;border-collapse:collapse;background:#fff}th{background:#e1edf7;padding:8px;border:1px solid #c5d6e5}td{padding:8px;border:1px solid #dbe5ee}.cat{display:inline-block;background:#fff3e0;color:#b25e00;padding:0 8px;border-radius:3px;font-size:12px}`,
      `<div class="top">マーケ道具箱</div><div class="wr"><h1>広告・PR担当者向けツール比較 2026</h1><p>編集部が実際に使って比較しました。掲載順に広告費は関係ありません。</p><table><tr><th>ツール名</th><th>カテゴリ</th><th>特徴</th><th>料金</th></tr>${tl.map((t) => `<tr id="${id()}"><td><b>${t[0]}</b></td><td><span class="cat">${t[1]}</span></td><td>${t[2]}</td><td>${t[3]}</td></tr>`).join('')}</table></div>`);
  }

  // ---------------------------------------------------------------- d8 it, ad network list with filter chips + one paid
  {
    const nets = [
      ['ReteAnnunci', 'Display, video', 'CPM medio 1,80 €', 'Pagamento a 60 giorni'],
      ['Sponsorizza.it', 'Contenuti sponsorizzati', 'CPC 0,30 €', 'Soglia minima 50 €'],
      ['PubbliMobile', 'In-app', 'CPM medio 0,90 €', 'Pagamento mensile'],
      ['Concessionaria Adriatica', 'Editoria locale', 'A trattativa', 'Contratto annuale'],
      ['Native Italia', 'Native advertising', 'CPC 0,22 €', 'Pagamento a 30 giorni'],
    ];
    const cards = nets.map((n) => `<div class="rete" id="${id()}"><b>${n[0]}</b><span>${n[1]}</span><span>${n[2]}</span><span>${n[3]}</span></div>`);
    cards.push(`<div class="rete pg" id="${id(true)}"><b><a href="https://monetix-adnetwork.example/it/editori?ref=elenco-reti">Monetix</a></b><span>Guadagna di più dal tuo sito: +38% di RPM medio</span><span>Iscriviti in 5 minuti</span><span class="nota">In evidenza a pagamento</span></div>`);
    page('directory', 'dir-reti-pubblicitarie-it', 'it', 'Elenco reti pubblicitarie per editori · Blog Editori Indipendenti',
      `body{font:15px/1.5 "Titillium Web",Arial,sans-serif;background:#fff;color:#1c1c1c}.intesta{padding:18px 26px;border-bottom:1px solid #ccc;font-size:22px}.fltr{display:flex;gap:8px;padding:12px 26px}.fltr a{border:1px solid #009246;color:#009246;padding:3px 12px;border-radius:14px;text-decoration:none;font-size:13px}.fltr a.on{background:#009246;color:#fff}.reti{padding:0 26px;max-width:900px}.rete{display:grid;grid-template-columns:200px 1fr 1fr 1fr;gap:10px;padding:12px 0;border-bottom:1px solid #eee}.pg{background:#f4fbf6}.nota{font-size:11px;color:#888;text-align:right}`,
      `<div class="intesta">Editori Indipendenti</div><h1 style="padding:0 26px">Reti pubblicitarie: l’elenco aggiornato</h1><div class="fltr"><a class="on" href="?f=tutte">Tutte</a><a href="?f=display">Display</a><a href="?f=sponsorizzato">Sponsorizzato</a><a href="?f=native">Native</a><a href="?f=annunci">Annunci testuali</a></div><div class="reti">${cards.join('')}</div>`);
  }
}
