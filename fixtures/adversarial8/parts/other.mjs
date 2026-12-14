// Kind "other-negative": a label word is ordinary content. Three pages also hold one real paid unit.
export default function other({ page, id, img, slug }) {
  // ---------------------------------------------------------------- o1 en, order history + one paid carousel
  {
    const orders = [
      ['Placed 2 Dec 2026', 'Annual gym membership, Fitwell Studios', '£0.00', 'Sponsored by employer', 'Paid through your Brightside Benefits allowance.'],
      ['Placed 28 Nov 2026', 'Noise-cancelling headphones', '£179.00', '', 'Delivered 30 Nov.'],
      ['Placed 19 Nov 2026', 'Cycle to Work scheme: Ridgeback hybrid', '£0.00', 'Sponsored by employer', 'Salary sacrifice, 12 instalments.'],
      ['Placed 3 Nov 2026', 'Kettle, brushed steel', '£34.99', '', 'Returned. Refund issued 9 Nov.'],
    ];
    const carousel = id(true);
    page('other-negative', 'on-order-history-employer-en', 'en', 'Your orders · Parcelport',
      `body{font:14px/1.45 Arial,sans-serif;background:#fff;color:#0f1111}.hdr{background:#131921;color:#fff;padding:10px 20px}.wrap{max-width:980px;margin:16px auto;padding:0 16px}.ord{border:1px solid #d5d9d9;border-radius:8px;margin-bottom:14px}.oh{background:#f0f2f2;padding:10px 16px;font-size:12px;color:#565959;display:flex;justify-content:space-between}.ob{padding:14px 16px;display:flex;gap:14px}.ben{display:inline-block;background:#e7f4e4;color:#1d6b26;font-size:12px;padding:1px 8px;border-radius:3px}.car{border-top:1px solid #ddd;padding-top:12px;margin-top:24px}.car .row{display:flex;gap:12px}.car .it{width:160px;font-size:13px}.car h2{font-size:17px;margin:0 0 8px}.car .dis{font-size:11px;color:#565959}`,
      `<div class="hdr">Parcelport</div><div class="wrap"><h1>Your orders</h1>${orders.map((o) => `<div class="ord" id="${id()}"><div class="oh"><span>${o[0]}</span><span>Total ${o[2]}</span></div><div class="ob">${img(90, 90, o[1].split(' ')[0])}<div><b>${o[1]}</b><br>${o[3] ? `<span class="ben">${o[3]}</span><br>` : ''}${o[4]}</div></div></div>`).join('')}<div class="car" id="${carousel}"><h2>Sponsored products related to your orders <span class="dis">ⓘ</span></h2><div class="row">${['Trail headlamp', 'Bike lock D-type', 'Foam roller'].map((p, k) => `<div class="it"><a href="https://parcelport.example/sspa/click?ad=${3301 + k}&amp;sp_csd=b3JkZXJz">${img(150, 110, p)}${p}</a><br>£${[24, 39, 18][k]}.99</div>`).join('')}</div></div></div>`);
  }

  // ---------------------------------------------------------------- o2 en, race results with PR column (no ads)
  {
    const res = [
      ['1', 'Siobhan Keane', 'F35', '36:02', 'PR'],
      ['2', 'Lukas Brandt', 'M40', '36:40', ''],
      ['3', 'Amara Osei', 'F', '37:15', 'PR'],
      ['4', 'Dan Whitlock', 'M50', '38:01', 'SB'],
      ['5', 'Priya Raman', 'F45', '38:44', 'PR'],
      ['6', 'Owen Lacey', 'M', '39:10', ''],
    ];
    page('other-negative', 'on-race-results-pr-en', 'en', 'Harbour 10K 2026: results · Eastgate AC',
      `body{font:15px/1.4 "Barlow",Arial,sans-serif;background:#fff;color:#111}.bn{background:#003b2f;color:#c9f27d;padding:18px 26px;font-size:24px;font-weight:800}.t{max-width:760px;margin:20px auto}table{width:100%;border-collapse:collapse}th,td{padding:8px;border-bottom:1px solid #e4e4e4;text-align:left}th{font-size:12px;text-transform:uppercase;color:#666}.pr{background:#c9f27d;color:#003b2f;font-weight:800;font-size:11px;padding:2px 6px;border-radius:3px}.key{font-size:13px;color:#666}`,
      `<div class="bn">EASTGATE AC</div><div class="t"><h1>Harbour 10K 2026: results</h1><p class="key">PR = personal record, SB = season’s best. 412 finishers.</p><table><tr><th>Pos</th><th>Name</th><th>Cat</th><th>Time</th><th></th></tr>${res.map((r) => `<tr id="${id()}"><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4] ? `<span class="pr">${r[4]}</span>` : ''}</td></tr>`).join('')}</table></div>`);
  }

  // ---------------------------------------------------------------- o3 en, pull request list with ad-ish labels (no ads)
  {
    const prs = [
      ['#981', 'Render “Sponsored” badge on partner tiles', ['ads', 'ui'], 'opened 2 days ago by ruthm'],
      ['#979', 'Remove promoted posts from RSS export', ['feeds', 'promoted'], 'opened 4 days ago by kjell'],
      ['#975', 'Ad slot sizes: add 320×100', ['ads'], 'opened last week by omar-s'],
      ['#972', 'Bump image library to 3.2', ['dependencies'], 'opened last week by depbot'],
      ['#970', 'Sponsored-content disclosure: use “Anzeige” for de locale', ['i18n', 'sponsored-content'], 'opened 2 weeks ago by lena-h'],
    ];
    page('other-negative', 'on-pull-requests-labels-en', 'en', 'Pull requests · tidewater/newsroom-web',
      `body{font:14px/1.5 -apple-system,"Segoe UI",sans-serif;background:#f6f8fa;color:#1f2328}.top{background:#fff;border-bottom:1px solid #d1d9e0;padding:14px 28px}.box{max-width:1000px;margin:20px auto;background:#fff;border:1px solid #d1d9e0;border-radius:6px}.bh{background:#f6f8fa;padding:12px 16px;border-bottom:1px solid #d1d9e0}.pr{padding:10px 16px;border-bottom:1px solid #eaeef2}.pr a{font-weight:600;color:#1f2328;text-decoration:none}.lb{display:inline-block;margin-left:6px;font-size:12px;padding:0 7px;border-radius:2em;background:#ddf4ff;color:#0969da}.mt{font-size:12px;color:#59636e}`,
      `<div class="top">tidewater / newsroom-web</div><div class="box"><div class="bh">5 Open PRs · 412 Closed</div>${prs.map((p) => `<div class="pr" id="${id()}"><a href="/tidewater/newsroom-web/pull/${p[0].slice(1)}">${p[1]}</a>${p[2].map((l) => `<span class="lb">${l}</span>`).join('')}<div class="mt">${p[0]} ${p[3]}</div></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- o4 en, internal mobility page (no ads)
  {
    const ppl = [
      ['Grace Mbeki', 'Senior Engineer → Staff Engineer', 'Promoted'],
      ['Tomás Ruiz', 'Support Lead', 'New role'],
      ['Yuki Sato', 'Designer II → Senior Designer', 'Promoted'],
      ['Femi Adeyemi', 'Data Analyst', 'Joined'],
    ];
    const roles = [
      ['Engineering Manager, Payments', 'Internal only', 'Closes 20 Dec'],
      ['Ad Sales Coordinator (Sponsorships team)', 'Internal + external', 'Closes 9 Jan'],
      ['Product Designer, Growth', 'Internal only', 'Closes 15 Jan'],
    ];
    page('other-negative', 'on-internal-mobility-en', 'en', 'Moves & roles · Fernhill intranet',
      `body{font:15px/1.5 "Source Sans 3",Arial,sans-serif;background:#f4f1ec;color:#2b2621}.nb{background:#2b2621;color:#f4f1ec;padding:12px 24px}.two{max-width:1040px;margin:20px auto;display:grid;grid-template-columns:1fr 1fr;gap:24px;padding:0 16px}.mv{display:flex;gap:12px;align-items:center;background:#fff;padding:10px;margin-bottom:8px;border-radius:6px}.mv img{border-radius:50%}.st{margin-left:auto;font-size:12px;font-weight:700;color:#7a4b00;background:#ffe8b3;padding:2px 8px;border-radius:10px}.role{background:#fff;padding:12px;margin-bottom:8px;border-left:4px solid #7a4b00}.role small{color:#776e64}`,
      `<div class="nb">Fernhill · People</div><div class="two"><section><h2>Recent moves</h2>${ppl.map((p) => `<div class="mv" id="${id()}">${img(44, 44, p[0][0])}<div><b>${p[0]}</b><br>${p[1]}</div><span class="st">${p[2]}</span></div>`).join('')}</section><section><h2>Open internal roles</h2>${roles.map((r) => `<div class="role" id="${id()}"><b>${r[0]}</b><br><small>${r[1]} · ${r[2]}</small></div>`).join('')}</section></div>`);
  }

  // ---------------------------------------------------------------- o5 en, reader-funded newsletter (no ads)
  {
    page('other-negative', 'on-newsletter-reader-funded-en', 'en', 'The Long Commute #212',
      `body{font:17px/1.65 Georgia,serif;background:#f5f2ea;color:#222}.mail{max-width:640px;margin:24px auto;background:#fff;padding:34px 40px}.mail h1{font-size:28px}.mail h2{font:700 13px/1 Arial;letter-spacing:.12em;text-transform:uppercase;color:#a33;margin-top:30px}.note{background:#f8f6f0;border:1px dashed #b9ad92;padding:14px;font-size:15px}.foot{font-size:13px;color:#888;text-align:center}`,
      `<div class="mail"><h1>The Long Commute #212</h1><p id="${id()}">Good morning. This issue is a little late because the 07:12 from Didcot was, for once, on time, and I wasn’t.</p><h2>Three links</h2><ul id="${id()}"><li><a href="https://railhistory.example/sleeper-cars">Why sleeper cars came back</a></li><li><a href="https://citylab-notes.example/bus-lanes">The bus lane that paid for itself</a></li><li><a href="https://maps-and-more.example/isochrones">Isochrone maps for every UK station</a></li></ul><h2>Who pays for this</h2><p class="note" id="${id()}">This newsletter is not sponsored. No ads, no sponsored links, no affiliate codes. It is paid for by 1,140 readers. If you’d like to sponsor an issue as a reader, it costs nothing extra: just <a href="https://thelongcommute.example/support">become a supporter</a>.</p><h2>From the mailbag</h2><p id="${id()}">Ana writes: “Is the Sponsored by line on the station clocks an ad?” Yes, Ana, and a rather good one. More next week.</p><p class="foot">You’re receiving this because you subscribed at thelongcommute.example.</p></div>`);
  }

  // ---------------------------------------------------------------- o6 de, university sponsored research (no ads)
  {
    const pj = [
      ['Robuste Sensorik für Offshore-Windparks', 'Gefördert von der Deutschen Forschungsgemeinschaft (DFG)', '2024–2027'],
      ['Leichtbau im Schienenfahrzeug', 'Industrieprojekt, gesponsert von einem Fahrzeughersteller (Sponsored Research Agreement)', '2025–2026'],
      ['Werbung und Kinder: Wahrnehmung von Kennzeichnungen', 'Gefördert vom Bundesministerium für Bildung und Forschung', '2023–2026'],
      ['Stiftungsprofessur Digitale Logistik', 'Gestiftet von der Hafenstiftung Nord', 'seit 2022'],
    ];
    page('other-negative', 'on-drittmittel-uni-de', 'de', 'Drittmittelprojekte · Fakultät für Ingenieurwissenschaften',
      `body{font:15px/1.6 "Frutiger",Arial,sans-serif;background:#fff;color:#1a1a1a}.uni{border-top:8px solid #00549f;padding:16px 28px;font-size:18px}.inhalt{max-width:900px;margin:0 auto;padding:0 20px}.proj{border:1px solid #d6dfe8;padding:14px 18px;margin:12px 0}.proj h3{margin:0;color:#00549f}.ft{font-size:13px;color:#4d4d4d}`,
      `<div class="uni">Universität am Fluss · Fakultät für Ingenieurwissenschaften</div><div class="inhalt"><h1>Drittmittelprojekte</h1><p>Die Fakultät wirbt jährlich rund 14 Mio. Euro an Drittmitteln ein. Gesponserte Forschung unterliegt unserer Transparenzrichtlinie: Ergebnisse werden veröffentlicht.</p>${pj.map((p) => `<div class="proj" id="${id()}"><h3>${p[0]}</h3><p>${p[1]}</p><span class="ft">Laufzeit ${p[2]}</span></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- o7 fr, sponsor-a-child charity (no ads)
  {
    const kids = [
      ['Awa, 8 ans', 'Sénégal', 'Awa aime le football et veut devenir infirmière.'],
      ['Mateo, 6 ans', 'Bolivie', 'Mateo commence l’école en mars. Il dessine des camions.'],
      ['Leila, 10 ans', 'Maroc', 'Leila est déjà parrainée depuis 2023 par une famille de Lyon.'],
    ];
    page('other-negative', 'on-parrainer-enfant-fr', 'fr', 'Parrainer un enfant · Les Mains Ouvertes',
      `body{font:16px/1.6 "Nunito",Arial,sans-serif;background:#fff8f0;color:#3a2e25}.hd{display:flex;justify-content:space-between;padding:16px 28px;background:#fff}.hd b{color:#e07a2f;font-size:20px}.hero{text-align:center;padding:30px}.enf{max-width:1000px;margin:0 auto;display:grid;grid-template-columns:repeat(3,1fr);gap:20px;padding:0 20px 40px}.carte{background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 8px #0001}.carte div{padding:14px}.btn{display:inline-block;background:#e07a2f;color:#fff;border-radius:22px;padding:6px 18px;text-decoration:none}`,
      `<div class="hd"><b>Les Mains Ouvertes</b><span>Association reconnue d’utilité publique</span></div><div class="hero" id="${id()}"><h1>Parrainez un enfant pour 28 € par mois</h1><p>Votre parrainage finance l’école, la cantine et le suivi médical. 66 % déductibles de vos impôts.</p></div><div class="enf">${kids.map((k) => `<div class="carte" id="${id()}">${img(320, 200, k[0])}<div><h3>${k[0]} · ${k[1]}</h3><p>${k[2]}</p><a class="btn" href="/parrainage/${slug(k[0])}">Parrainer</a></div></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- o8 en, ad agency portfolio (no ads)
  {
    const cs = [
      ['Fjord Oat Milk', 'Sponsored content series', 'A twelve-part sponsored series with a food magazine. 2.1M reads, 4:10 average time.'],
      ['Halden Rail', 'Out-of-home ads', 'Station takeovers in six cities. Shortlisted, Outdoor Ad of the Year.'],
      ['Copperleaf Insurance', 'Promoted posts', 'Always-on promoted posts with weekly creative rotation. Cost per lead down 31%.'],
      ['City of Maresby', 'Public information ad', 'A recycling campaign in eleven languages. Contamination down 18%.'],
    ];
    page('other-negative', 'on-agency-case-studies-en', 'en', 'Work · Northpaw Studio',
      `body{font:16px/1.5 "Space Grotesk",Arial,sans-serif;background:#111;color:#f2f2f2}.nv{display:flex;justify-content:space-between;padding:24px 40px;font-size:18px}.big{font-size:64px;line-height:1;padding:20px 40px;margin:0}.work{display:grid;grid-template-columns:1fr 1fr;gap:2px}.case{position:relative}.case .tx{padding:18px 40px 30px}.case .what{font-size:12px;text-transform:uppercase;letter-spacing:.14em;color:#f5c400}.case h2{margin:4px 0;font-size:28px}`,
      `<div class="nv"><b>Northpaw</b><span>Work · About · Contact</span></div><h1 class="big">Ads people<br>don’t skip.</h1><div class="work">${cs.map((c) => `<a class="case" id="${id()}" href="/work/${slug(c[0])}">${img(600, 340, c[0])}<div class="tx"><span class="what">${c[1]}</span><h2>${c[0]}</h2><p>${c[2]}</p></div></a>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- o9 en, ads API docs + one real house-network ad
  {
    const paid = id(true);
    page('other-negative', 'on-ads-api-docs-en', 'en', 'Promoted Posts API reference · Murmur Developers',
      `body{font:15px/1.6 "Inter",system-ui,sans-serif;background:#fff;color:#1b1b1f;display:grid;grid-template-columns:230px 1fr 260px}.side{border-right:1px solid #e6e6ea;padding:20px;min-height:100vh;font-size:14px}.side a{display:block;color:#444;padding:3px 0;text-decoration:none}.doc{padding:28px 40px;max-width:820px}pre{background:#16161d;color:#e6e6e6;padding:14px;border-radius:6px;overflow:auto;font-size:13px}code{font-family:Menlo,monospace}table{border-collapse:collapse;width:100%}td,th{border:1px solid #e6e6ea;padding:6px 8px;text-align:left;font-size:14px}.rail{padding:28px 18px}.cbad{border:1px solid #e6e6ea;border-radius:6px;padding:10px;font-size:13px}.cbad small{display:block;color:#888;margin-top:6px}`,
      `<nav class="side"><b>Ads API</b><a href="#auth">Authentication</a><a href="#posts">Promoted posts</a><a href="#targeting">Targeting</a><a href="#reports">Reports</a><a href="#labels">Disclosure labels</a></nav><main class="doc"><h1>Promoted Posts API</h1><p id="${id()}">Use this API to turn an existing post into a promoted post. Promoted posts are shown with a “Promoted” label to people outside your followers.</p><h2 id="posts">Create a promoted post</h2><pre id="${id()}"><code>POST /v3/ads/promoted_posts
{
  "post_id": "1849302",
  "budget": { "daily": 5000, "currency": "EUR" },
  "label": "Sponsored"
}</code></pre><h2 id="labels">Disclosure labels</h2><table id="${id()}"><tr><th>Value</th><th>Shown as</th></tr><tr><td><code>promoted</code></td><td>Promoted</td></tr><tr><td><code>sponsored</code></td><td>Sponsored</td></tr><tr><td><code>ad</code></td><td>Ad</td></tr><tr><td><code>paid_partnership</code></td><td>Paid partnership</td></tr></table><p id="${id()}">The label cannot be removed. Requests without a label default to <code>promoted</code>.</p></main><aside class="rail"><div class="cbad" id="${paid}"><a href="https://srv.inkcarbon-ads.example/c/9921?s=murmur-docs">${img(130, 100, 'Pipewright')}</a><a href="https://srv.inkcarbon-ads.example/c/9921?s=murmur-docs">Pipewright: CI that finishes before your coffee. Free for open source.</a><small>ads via InkCarbon</small></div></aside>`);
  }

  // ---------------------------------------------------------------- o10 en, ad preferences settings (no ads)
  {
    const t = [
      ['Personalised ads', 'Use your activity to choose which ads you see.', false],
      ['Sponsored content in your feed', 'Show posts that brands have paid to promote. You can turn down how often they appear but not off.', true],
      ['Ads based on partner data', 'Let advertisers use lists they upload to reach you.', false],
      ['Promoted suggestions in search', 'Show promoted accounts at the top of search results.', true],
    ];
    page('other-negative', 'on-ad-preferences-settings-en', 'en', 'Settings · Ad preferences · Murmur',
      `body{font:15px/1.5 system-ui,sans-serif;background:#f0f2f5;color:#050505}.set{max-width:680px;margin:30px auto;background:#fff;border-radius:10px;padding:6px 0}.set h1{font-size:22px;padding:12px 20px;margin:0;border-bottom:1px solid #e4e6eb}.tg{display:flex;gap:16px;align-items:center;padding:14px 20px;border-bottom:1px solid #f0f2f5}.tg p{margin:2px 0 0;color:#65676b;font-size:14px}.sw{margin-left:auto;width:44px;height:24px;border-radius:12px;background:#ccd0d5;position:relative;flex:none}.sw.on{background:#1877f2}.sw::after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff}.sw.on::after{left:23px}`,
      `<div class="set"><h1>Ad preferences</h1>${t.map((x) => `<div class="tg" id="${id()}"><div><b>${x[0]}</b><p>${x[1]}</p></div><span class="sw${x[2] ? ' on' : ''}" role="switch" aria-checked="${x[2]}" aria-label="${x[0]}"></span></div>`).join('')}<p style="padding:14px 20px;color:#65676b" id="${id()}">Advertisers you’ve seen most recently: Larkspur Bank, Corvan Cycling, Vertix Climbing.</p></div>`);
  }

  // ---------------------------------------------------------------- o11 pt, industry news article + one real "Publicidade" box
  {
    const paid = id(true);
    page('other-negative', 'on-noticia-publicidade-pt', 'pt', 'Investimento em publicidade digital cresce 8% em 2026 · Diário do Mercado',
      `body{font:18px/1.7 "Merriweather",Georgia,serif;background:#fff;color:#222}.mast{text-align:center;font:900 30px Georgia;padding:16px;border-bottom:1px solid #222}.art{display:grid;grid-template-columns:1fr 300px;gap:40px;max-width:1080px;margin:24px auto;padding:0 20px}.art h1{font-size:34px;line-height:1.2}.kick{font:700 13px Arial;color:#b5121b;text-transform:uppercase}.box{border-top:1px solid #ccc;padding-top:6px;font:13px Arial}.box .lb{color:#999;font-size:10px;text-transform:uppercase;letter-spacing:.1em}`,
      `<div class="mast">Diário do Mercado</div><div class="art"><article><span class="kick">Publicidade</span><h1>Investimento em publicidade digital cresce 8% em 2026</h1><p id="${id()}">O mercado brasileiro de publicidade digital deve movimentar R$ 41 bilhões neste ano, segundo levantamento divulgado nesta terça-feira por uma associação do setor.</p><p id="${id()}">Os formatos que mais cresceram foram o vídeo em plataformas de streaming e o conteúdo patrocinado em portais de notícias, que avançou 14%.</p><p id="${id()}">“O anunciante quer contexto”, afirma a diretora de uma agência paulista. Para ela, o publieditorial bem identificado ganhou espaço sobre o banner tradicional.</p><p id="${id()}">O relatório também aponta que 31% dos internautas usam algum bloqueador de anúncios no computador.</p></article><aside><div class="box" id="${paid}"><span class="lb">Publicidade</span><a href="https://ad.mercado-adserver.example/click?cid=58122&amp;pl=lateral">${img(300, 250, 'Conta PJ Aurora')}</a></div></aside></div>`);
  }

  // ---------------------------------------------------------------- o12 it, TV guide with "Pubblicità" breaks (no ads)
  {
    const sched = [
      ['20:30', 'Telegiornale della sera', ''],
      ['20:55', 'Pubblicità', 'pausa'],
      ['21:00', 'Il commissario delle Langhe – stagione 3, episodio 4', 'Fiction'],
      ['22:10', 'Spazio pubblicitario', 'pausa'],
      ['22:15', 'Sponsor: storia di una maglia – documentario sul calcio e gli sponsor', 'Documentario'],
      ['23:20', 'Promo: i programmi di domani', 'pausa'],
    ];
    page('other-negative', 'on-guida-tv-pubblicita-it', 'it', 'Guida TV stasera · Canale 7',
      `body{font:15px/1.4 "Roboto Condensed",Arial,sans-serif;background:#1b1f3b;color:#f0f0f5}.tt{padding:16px 24px;font-size:22px;font-weight:700}.pal{max-width:760px;margin:0 auto}.sl{display:grid;grid-template-columns:70px 1fr 120px;gap:10px;padding:12px 16px;border-bottom:1px solid #2e3360}.sl.p{color:#8f93b8;font-size:13px}.gen{font-size:12px;color:#ffb703;text-align:right}`,
      `<div class="tt">Canale 7 · Stasera in TV</div><div class="pal">${sched.map((s) => `<div class="sl${s[2] === 'pausa' ? ' p' : ''}" id="${id()}"><b>${s[0]}</b><span>${s[1]}</span><span class="gen">${s[2] === 'pausa' ? '' : s[2]}</span></div>`).join('')}</div>`);
  }
}
