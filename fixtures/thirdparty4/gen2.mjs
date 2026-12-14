// Generates adversarial pages 10-18 into adv/pages/ (see gen1.mjs for the conventions).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pages');
fs.mkdirSync(out, { recursive: true });
let n = 0;
const id = () => 'i' + String(++n).padStart(2, '0');
const img = (w, h, t, extra = '') => `<img src="/img?w=${w}&h=${h}&t=${encodeURIComponent(t)}" width="${w}" height="${h}" alt="" ${extra}>`;
function page(name, lang, title, css, body, ads) {
  fs.writeFileSync(path.join(out, name + '.html'), `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><script type="application/json" id="fc-truth">${JSON.stringify({ ads })}</script><style>*{box-sizing:border-box}body{margin:0}${css}</style></head><body>${body}</body></html>\n`);
  n = 0;
}

// ---------------------------------------------------------------- 10 jobs aggregator
{
  const jobs = [
    ['Ad Operations Manager', 'Tidewater Media', 'Leeds', ['Ads', 'Trafficking', 'GAM'], 'tidewater-media.example/careers/4411'],
    ['Senior Data Engineer', 'Kelp Analytics', 'Remote (UK)', ['Python', 'Airflow'], 'jobs.hiretrack.example/kelp/881'],
    ['Paid Social Executive', 'Brightside Agency', 'Manchester', ['Ads', 'Meta', 'TikTok'], 'brightside-agency.example/join/paid-social'],
    ['Research Software Engineer', 'University of Strathmore', 'Glasgow', ['Sponsored'], 'strathmore-university.example/vacancies/RSE-2291'],
    ['Staff Backend Engineer', 'Parcelwise', 'London', ['Go', 'Postgres'], 'parcelwise.example/careers?gh_jid=77120'],
    ['Product Designer', 'Fold Bank', 'London', ['Figma'], 'jobs.hiretrack.example/fold/312'],
    ['Site Reliability Engineer', 'Quayside Cloud', 'Bristol', ['Kubernetes', 'Terraform'], 'quayside-cloud.example/jobs/sre'],
    ['Copywriter, Advertisement Features', 'The Courier Group', 'Dundee', ['Advertisement', 'Print'], 'courier-group.example/work-with-us/copywriter'],
  ];
  const ads = [];
  const promoted = id();
  ads.push(promoted);
  page('jobs', 'en', 'ad operations jobs · Gantry Jobs',
    `body{font:15px/1.45 Verdana,sans-serif;background:#eef1ee;color:#18261d}.hd{background:#18261d;color:#fff;padding:14px 26px;font-size:20px}.list{max-width:860px;margin:22px auto;display:grid;gap:12px;padding:0 16px}.job{background:#fff;border-radius:10px;padding:14px 18px;display:grid;grid-template-columns:56px 1fr auto;gap:4px 14px;align-items:start}.job img{grid-row:1/span 3;border-radius:8px}.skills{display:flex;gap:6px;grid-column:2}.sk{font-size:11px;background:#dfe9e1;border-radius:3px;padding:2px 7px}.job h3{margin:0;font-size:17px;grid-column:2}.co{grid-column:2;color:#4c6152;font-size:13px}.apply{grid-column:3;grid-row:1/span 3;align-self:center;background:#1f7a3f;color:#fff;text-decoration:none;padding:8px 14px;border-radius:6px;font-size:13px}.pr{font-size:11px;color:#6b5600;background:#ffe9a8;border-radius:3px;padding:2px 7px;justify-self:start;grid-column:2}`,
    `<div class="hd">Gantry Jobs</div><div class="list"><h1>312 jobs for “ad operations”</h1><div class="job" id="${promoted}">${img(56, 56, 'Z')}<span class="pr">Promoted</span><h3>Programmatic Trader</h3><span class="co">Zephyr Exchange · London · £55k to £70k</span><a class="apply" href="https://zephyr-exchange.example/careers/trader?utm_source=gantry&utm_campaign=boost">Apply on company site</a></div>${jobs.map((j) => `<div class="job" id="${id()}">${img(56, 56, j[1][0])}<div class="skills">${j[3].map((s) => `<span class="sk">${s}</span>`).join('')}</div><h3>${j[0]}</h3><span class="co">${j[1]} · ${j[2]}</span><a class="apply" href="https://${j[4]}">Apply on company site</a></div>`).join('')}</div>`, ads);
}

// ---------------------------------------------------------------- 11 catalogue: titles that are the words
{
  const tracks = [['Intro (Static)', '1:12'], ['Billboard Hearts', '3:44'], ['Sponsored', '3:02'], ['Glass Elevator', '4:15'], ['Promoted', '2:58'], ['Advertisement', '3:31'], ['Nine to Nowhere', '3:50'], ['Outro (Signal)', '1:40']];
  const films = [['Promoted', 'A night-shift nurse is made ward manager on the worst week of the year.', '2024 · 1h 48m'], ['The Salt Road', 'Two sisters drive their late father’s lorry from Cádiz to Tallinn.', '2025 · 2h 05m'], ['Anzeige', 'Ein Dorfpolizist findet eine Kleinanzeige, die niemand aufgegeben haben will.', '2023 · 1h 36m'], ['Low Tide', 'A harbour pilot’s last season.', '2026 · 1h 29m']];
  page('catalogue', 'en', 'The Understudies: Paid Media (album) · Looseleaf',
    `body{font:15px/1.5 "Gill Sans","Gill Sans MT",Calibri,sans-serif;background:#16141a;color:#eee9f5}.w{max-width:940px;margin:0 auto;padding:26px 20px}.album{display:grid;grid-template-columns:220px 1fr;gap:24px;align-items:end;margin-bottom:22px}h1{font-size:34px;margin:0}ol{list-style:none;margin:0;padding:0}.tr{display:grid;grid-template-columns:34px 1fr 60px 150px;gap:10px;align-items:center;padding:10px 12px;border-radius:6px;min-height:48px}.tr:nth-child(odd){background:#211e27}.tt{font-weight:600}.du{color:#a79fb8}.tr a{color:#c8b6ff;font-size:13px}h2{margin:34px 0 12px}.films{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}.film{background:#211e27;border-radius:8px;padding:10px;display:flex;flex-direction:column;gap:5px}.film h3{margin:4px 0 0;font-size:17px}.film p{margin:0;font-size:13px;color:#c9c2d6}.film small{color:#a79fb8}.film a{color:#16141a;background:#c8b6ff;text-decoration:none;text-align:center;border-radius:5px;padding:5px;font-size:13px;margin-top:auto}`,
    `<div class="w"><div class="album">${img(220, 220, 'Paid Media')}<div><div>Album · 2026</div><h1>Paid Media</h1><div>The Understudies · 8 tracks · 24 min</div></div></div><ol>${tracks.map((t, k) => `<li class="tr" id="${id()}"><span class="no">${k + 1}</span><span class="tt">${t[0]}</span><span class="du">${t[1]}</span><a href="https://streamwell.example/track/${9100 + k}">Play on Streamwell</a></li>`).join('')}</ol><h2>Showing this week at the Looseleaf cinema</h2><div class="films">${films.map((f, k) => `<div class="film" id="${id()}">${img(190, 250, f[0])}<h3>${f[0]}</h3><p>${f[1]}</p><small>${f[2]}</small><a href="https://tickets.boxofficely.example/looseleaf/show/${300 + k}">Book tickets</a></div>`).join('')}</div></div>`, []);
}

// ---------------------------------------------------------------- 12 glossary as div cards
{
  const off = [['Advertorial', 'An advertisement written and laid out to look like the publication’s own articles.', 'Advertorial'], ['Sponsored content', 'Material a brand pays a publisher to produce and carry, labelled as paid.', 'Sponsored_content'], ['Above the fold', 'The part of a page seen without scrolling.', 'Above_the_fold'], ['Ad', 'Short for advertisement: a paid notice.', 'Advertising'], ['Frequency cap', 'A limit on how often one person is shown the same creative.', 'Frequency_capping'], ['Paid content', 'Any content a third party has paid to place.', 'Paid_content'], ['Viewability', 'Whether an impression had the chance to be seen.', 'Viewable_impression'], ['Promoted', 'Of a post or listing: given extra reach for a fee.', 'Promoted_post']];
  const on = [['Makegood', 'A free re-run given when a booking was not delivered as sold.'], ['Advertisement', 'A public notice, usually paid for, that promotes a product, service or cause.'], ['Rate card', 'A publisher’s list of prices for its placements.'], ['Roadblock', 'Buying every placement on a page for one advertiser.'], ['Sponsored', 'Paid for by a named organisation.'], ['Tearsheet', 'A page torn from a publication as proof that a notice ran.']];
  page('glossary', 'en', 'Glossary of media buying terms · Fieldnotes',
    `body{font:16px/1.55 "Iowan Old Style",Palatino,serif;background:#fbf7ef;color:#2b2118}.w{max-width:1040px;margin:0 auto;padding:30px 22px}.terms{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}.term{background:#fff;border:1px solid #e3d9c6;border-radius:4px;padding:14px;display:flex;flex-direction:column;gap:6px;min-height:150px}.name{font:700 18px/1.2 system-ui;color:#8a3b12}.def{flex:1}.term a{font:13px system-ui;color:#2b2118}h2{margin-top:36px}.rows{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.entry{border-top:3px solid #8a3b12;background:#fff;padding:12px 14px}.entry .name{display:block;margin-bottom:4px}.entry a{font:13px system-ui}`,
    `<div class="w"><h1>Glossary of media buying terms</h1><p>Plain definitions for people new to the trade. Each card links to a longer treatment elsewhere.</p><div class="terms">${off.map((t) => `<div class="term" id="${id()}"><div class="name">${t[0]}</div><div class="def">${t[1]}</div><a href="https://encyclopaedia-libre.example/wiki/${t[2]}">Read more on Encyclopaedia Libre</a></div>`).join('')}</div><h2>House terms</h2><div class="rows">${on.map((t) => `<div class="entry" id="${id()}"><span class="name">${t[0]}</span><span class="def">${t[1]}</span> <a href="/fieldnotes/terms/${t[0].toLowerCase().replace(/\W+/g, '-')}">Examples</a>${img(60, 40, t[0][0])}</div>`).join('')}</div></div>`, []);
}

// ---------------------------------------------------------------- 13 comment thread
{
  const c = [
    ['marta_k', '', 'The towpath north of the lock is closed until spring; the diversion adds about 4 km.', ''],
    ['gravelgrinder', 'Sponsored', 'Tubeless at 2.4 bar was fine on that surface for me. Setup notes are on my blog.', 'https://gravelgrinder-notes.example/tubeless-setup'],
    ['old_harrier', '', 'Seconded. Take lights, the tunnel section is longer than it looks on the map.', ''],
    ['ines.v', 'Promoted', 'Mod note: merged the two route threads. The GPX everyone asks for is here.', 'https://routeshare.example/r/88412'],
    ['tomasz', '', 'Is the café at the marina open on weekdays in winter?', ''],
    ['Ad', '', 'It is, 9 to 3. Cash only last time I was there.', ''],
    ['quietwheel', 'Ads team', 'Speaking for the site: we do not sell placements in this section.', 'https://quietwheel-press.example/statement'],
  ];
  page('thread', 'en', 'Canal loop, winter conditions · Chainline forum',
    `body{font:15px/1.5 Tahoma,Geneva,sans-serif;background:#f2f2ee;color:#222}.w{max-width:820px;margin:0 auto;padding:22px 16px}h1{font-size:24px}.c{background:#fff;border:1px solid #d9d9d2;border-radius:6px;padding:10px 14px;margin-bottom:10px;display:grid;grid-template-columns:44px 1fr;gap:2px 12px}.c img{grid-row:1/span 3;border-radius:6px}.by{display:flex;gap:8px;align-items:center}.by b{font-size:14px}.fl{font-size:11px;border:1px solid #9a9a8c;border-radius:3px;padding:0 5px;color:#55554a}.by time{font-size:12px;color:#77776a;margin-left:auto}.c p{margin:2px 0}.c .ext{font-size:13px}`,
    `<div class="w"><h1>Canal loop, winter conditions</h1>${c.map((x, k) => `<div class="c" id="${id()}">${img(44, 44, x[0][0].toUpperCase())}<div class="by"><b>${x[0]}</b>${x[1] ? `<span class="fl">${x[1]}</span>` : ''}<time>${2 + k}h</time></div><p>${x[2]}</p>${x[3] ? `<a class="ext" href="${x[3]}">${x[3].replace('https://', '')}</a>` : ''}</div>`).join('')}</div>`, []);
}

// ---------------------------------------------------------------- 14 museum collection
{
  const objs = [['Advertisement', 'Pears’ Soap, chromolithograph, 1887', 'E.224-1947'], ['Poster', 'London Underground, Kew Gardens, 1925', 'E.418-1926'], ['Advertisement', 'Bovril, enamel sign, about 1900', 'M.12-1988'], ['Trade card', 'Thomas Chippendale, cabinet-maker, 1754', 'E.3020-1938'], ['Advertisement', 'Guinness, “Lovely day for a Guinness”, 1954', 'E.136-1973'], ['Handbill', 'Astley’s Amphitheatre, 1823', 'S.2-1983'], ['Label', 'Huntley & Palmers biscuits, 1880s', 'E.77-1995'], ['Advertisement', 'Shell, “You can be sure of Shell”, 1934', 'E.911-1935']];
  page('museum', 'en', 'Search the collections: printed ephemera · Wharf Museum',
    `body{font:15px/1.5 "Franklin Gothic Medium",Arial,sans-serif;background:#fff;color:#111}.hd{padding:18px 30px;border-bottom:4px solid #111;font-size:24px}.w{max-width:1120px;margin:0 auto;padding:22px 30px}.g{display:grid;grid-template-columns:repeat(4,1fr);gap:20px}.tile{display:flex;flex-direction:column;gap:4px}.tile a{color:#111}.ty{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#555}.no{font-size:12px;color:#777}.detail{margin-top:40px;display:grid;grid-template-columns:420px 1fr;gap:30px}.facts{display:grid;gap:0}.frow{display:grid;grid-template-columns:150px 1fr;padding:9px 0;border-bottom:1px solid #ddd;min-height:44px}.frow span:first-child{color:#555}`,
    `<div class="hd">Wharf Museum</div><div class="w"><h1>Printed ephemera</h1><p>1,204 objects. Showing 8.</p><div class="g">${objs.map((o, k) => `<div class="tile" id="${id()}"><a href="/collections/item/O${71200 + k}">${img(240, 300, o[1].split(',')[0], `alt="${o[0]}" title="${o[0]}"`).replace('alt="" ', '')}</a><span class="ty">${o[0]}</span><a href="/collections/item/O${71200 + k}">${o[1]}</a><span class="no">${o[2]}</span></div>`).join('')}</div><div class="detail"><div id="${id()}">${img(420, 520, 'Pears’ Soap 1887', 'alt="Advertisement" title="Advertisement"').replace('alt="" ', '')}</div><div><h2>Pears’ Soap</h2><div class="facts" id="${id()}"><div class="frow"><span>Object type</span><span>Advertisement</span></div><div class="frow"><span>Place of origin</span><span>London</span></div><div class="frow"><span>Date</span><span>1887</span></div><div class="frow"><span>Materials</span><span>Chromolithograph on paper</span></div><div class="frow"><span>Credit line</span><span>Given by Miss E. M. Wood</span></div></div><p><a href="https://iiif-hub.example/manifest/O71200">IIIF manifest</a> · <a href="https://europeana-like.example/item/O71200">View at partner archive</a></p></div></div></div>`, []);
}

// ---------------------------------------------------------------- 15 ordinary words in other languages
{
  page('words', 'tr', 'Profil ve hizmetler',
    `body{font:15px/1.5 "Noto Sans",system-ui,sans-serif;background:#f7f7fb;color:#1d1d29}.w{max-width:1000px;margin:0 auto;padding:24px 18px}h2{margin:30px 0 10px;font-size:19px}.profile{background:#fff;border-radius:10px;padding:16px;display:grid;grid-template-columns:120px 1fr;gap:16px;max-width:560px}.fld{display:grid;grid-template-columns:110px 1fr;padding:4px 0}.k{color:#6b6b80}.soc a{margin-right:12px}.svc{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.card{background:#fff;border-radius:10px;padding:14px;display:flex;flex-direction:column;gap:6px;min-height:150px}.card .t{font-weight:700;font-size:17px}.card a{margin-top:auto}.ntc{background:#fff;border-right:4px solid #0a6;padding:10px 14px;margin-bottom:8px;display:grid;gap:2px}.kk{font-size:12px;font-weight:700;color:#0a6}.bid{background:#fff;border:1px solid #cfd3e0;padding:12px 14px;margin-bottom:8px}.bid .bt{font-weight:700;letter-spacing:.03em}.pr{display:grid;grid-template-columns:70px 1fr;gap:10px;background:#fff;padding:10px 14px;margin-bottom:6px;align-items:center;min-height:48px}.pk{font-size:12px;border:1px solid #888;text-align:center;border-radius:3px}`,
    `<div class="w"><h1>Karışık sayfa</h1>
<h2>Üye profili</h2><div class="profile" id="${id()}">${img(120, 120, 'MK')}<div><div class="fld"><span class="k">Ad</span><span>Mehmet</span></div><div class="fld"><span class="k">Soyad</span><span>Kaya</span></div><div class="fld"><span class="k">Şehir</span><span>İzmir</span></div><div class="soc"><a href="https://photoloop.example/mkaya">Photoloop</a><a href="https://codeberg-like.example/mkaya">Kod</a></div></div></div>
<h2 lang="de">Bürgerservice online</h2><div class="svc" lang="de">${[['Anzeige erstatten', 'Diebstahl, Betrug oder Sachbeschädigung online bei der Polizei melden.', 'https://onlinewache-land.example/anzeige'], ['Wohnsitz ummelden', 'Nach dem Umzug die neue Adresse innerhalb von zwei Wochen mitteilen.', 'https://buergerportal-land.example/ummelden'], ['Führungszeugnis', 'Ein einfaches oder erweitertes Führungszeugnis beantragen.', 'https://bundesamt-justiz.example/fz'], ['Anzeige', 'Ordnungswidrigkeit im ruhenden Verkehr anzeigen (Falschparker).', 'https://ordnungsamt-portal.example/owi'], ['Sperrmüll anmelden', 'Termin für die Abholung von Sperrmüll buchen.', 'https://stadtreinigung.example/sperrmuell'], ['Hund anmelden', 'Hundesteuer: An- und Abmeldung.', 'https://steueramt-portal.example/hund']].map((s) => `<div class="card" id="${id()}">${img(48, 48, s[0][0])}<div class="t">${s[0]}</div><div>${s[1]}</div><a href="${s[2]}">Zum Online-Dienst</a></div>`).join('')}</div>
<h2 lang="ar" dir="rtl">لوحة الإعلانات — كلية الهندسة</h2><div lang="ar" dir="rtl">${[['إعلان', 'موعد امتحانات الفصل الأول للعام الجامعي', 'https://files-cdn.example/eng/exams-2026.pdf'], ['إعلان', 'فتح باب التسجيل في مسابقة الروبوت', 'https://files-cdn.example/eng/robot.pdf'], ['خبر', 'زيارة وفد من جامعة بولونيا', '/ar/news/bologna'], ['إعلان', 'قائمة المقبولين في برنامج الماجستير', 'https://files-cdn.example/eng/msc-list.pdf']].map((x) => `<div class="ntc" id="${id()}"><span class="kk">${x[0]}</span><a href="${x[2]}">${x[1]}</a>${img(40, 40, 'pdf')}</div>`).join('')}</div>
<h2 lang="en">Public works: open tenders</h2><div lang="en">${[['Advertisement for Bids', 'Resurfacing of Mill Lane, contract PW-26-014. Sealed bids are due 14 January at 2 pm.', 'https://bidnet-portal.example/open/PW-26-014'], ['Advertisement for Bids', 'Replacement of the Harbor Street culvert, contract PW-26-015.', 'https://bidnet-portal.example/open/PW-26-015'], ['Request for Proposals', 'Design services, Eastside library roof.', 'https://bidnet-portal.example/open/RFP-26-03']].map((x) => `<div class="bid" id="${id()}"><div class="bt">${x[0]}</div><div>${x[1]}</div><a href="${x[2]}">Bid documents</a> ${img(60, 40, 'PDF')}</div>`).join('')}</div>
<h2 lang="ja">ニュースリリース</h2><div lang="ja">${[['PR', '新型フェリー「うみねこ」就航のお知らせ', 'https://prwire-jp.example/r/55120'], ['IR', '2026年度第2四半期決算短信', '/ja/ir/2026q2'], ['PR', '港湾見学ツアー参加者募集', 'https://prwire-jp.example/r/55188'], ['採用', '2027年度新卒採用を開始しました', '/ja/recruit/2027']].map((x) => `<div class="pr" id="${id()}"><span class="pk">${x[0]}</span><a href="${x[2]}">${x[1]}</a></div>`).join('')}</div></div>`, []);
}

// ---------------------------------------------------------------- 16 conference schedule
{
  const talks = [
    ['09:30', 'Main hall', '', 'Opening keynote: the next ten years of packaging', 'Lin Ortega', 'https://fediverse-social.example/@linortega'],
    ['10:30', 'Main hall', 'Sponsored', 'Shipping faster with remote build caches', 'Arjun Mehta (Cachewell)', 'https://cachewell.example/talks/remote-cache'],
    ['10:30', 'Room B', '', 'Reproducible builds for the rest of us', 'Sofia Lindgren', 'https://sofia-lindgren.example/talks'],
    ['11:30', 'Main hall', '', 'What we learned deleting a million lines', 'Kwame Asante', 'https://fediverse-social.example/@kwame'],
    ['11:30', 'Room B', '', 'Lightning talks', 'Various', ''],
    ['13:30', 'Main hall', '', 'Typing the untypable', 'Noor Haddad', 'https://noor-haddad.example'],
  ];
  const ads = [];
  page('schedule', 'en', 'Schedule · Buildcon 2027',
    `body{font:16px/1.5 "Avenir Next",Avenir,sans-serif;background:#111827;color:#f3f4f6}.w{max-width:900px;margin:0 auto;padding:28px 18px}.slot{display:grid;grid-template-columns:1fr 64px;gap:4px 14px;background:#1f2937;border-radius:10px;padding:14px 16px;margin-bottom:10px}.slot img{grid-column:2;grid-row:1/span 3;border-radius:50%}.kick{font-size:12px;color:#fbbf24;font-weight:700;letter-spacing:.05em;text-transform:uppercase;justify-self:start}.meta{font-size:13px;color:#9ca3af}.slot h3{margin:0;font-size:18px}.slot a{color:#93c5fd;font-size:14px}h2{margin-top:34px}.thanks{display:flex;gap:14px;flex-wrap:wrap}`,
    `<div class="w"><h1>Thursday 11 March</h1>${talks.map((t) => `<div class="slot" id="${id()}">${t[2] ? `<span class="kick">${t[2]}</span>` : ''}<span class="meta">${t[0]} · ${t[1]}</span><h3>${t[3]}</h3>${img(64, 64, t[4][0])}${t[5] ? `<a href="${t[5]}">${t[4]}</a>` : `<span class="meta">${t[4]}</span>`}</div>`).join('')}<h2>Thank you to our sponsors</h2><div class="thanks" id="${id()}">${['Cachewell', 'Northwind', 'Glacier', 'Kestrel'].map((s) => `<a href="https://${s.toLowerCase()}.example">${img(150, 60, s)}</a>`).join('')}</div></div>`, ads);
}

// ---------------------------------------------------------------- 17 league ladder in a language app
{
  const rows = [['Yuki', 2140, 'Promoted'], ['Amara', 2010, 'Promoted'], ['Leon', 1985, 'Promoted'], ['you', 1700, ''], ['Petra', 1655, ''], ['Samir', 1490, ''], ['Olu', 1320, ''], ['Jia', 1100, ''], ['Mateo', 640, 'Demoted'], ['Freya', 410, 'Demoted']];
  const chart = [['Billboard Hearts', 'The Understudies'], ['Ad Astra', 'Low Orbit'], ['Salt Road', 'Vera Lund'], ['Promoted', 'Night Shift'], ['Quiet Wheel', 'Canal Loop']];
  page('ladder', 'en', 'Sapphire League · Lingotide',
    `body{font:16px/1.4 "Nunito","Segoe UI",sans-serif;background:#f0f9ff;color:#0c2a3e}.w{max-width:620px;margin:0 auto;padding:22px 16px}h1{text-align:center}.leaderboard{list-style:none;margin:0;padding:0}.leaderboard-row{display:grid;grid-template-columns:90px 30px 44px 1fr auto;gap:10px;align-items:center;background:#fff;border-radius:14px;padding:10px 14px;margin-bottom:8px;min-height:60px}.zone{font-size:11px;font-weight:800;text-transform:uppercase}.zone.up{color:#0a8f4d}.zone.dn{color:#c2410c}.leaderboard-row img{border-radius:50%}.xp{font-weight:800}h2{margin-top:34px}.billboard-chart{list-style:none;margin:0;padding:0}.billboard-item{display:grid;grid-template-columns:50px 1fr 90px;gap:12px;align-items:center;background:#fff;border-radius:8px;padding:8px 12px;margin-bottom:6px}.billboard-item b{display:block}.billboard-item a{font-size:13px}`,
    `<div class="w"><h1>Sapphire League</h1><p>Top 3 advance to the Ruby League on Sunday. Bottom 2 drop to Emerald.</p><ol class="leaderboard">${rows.map((r, k) => `<li class="leaderboard-row" id="${id()}"><span class="zone ${r[2] === 'Promoted' ? 'up' : 'dn'}">${r[2]}</span><span>${k + 1}</span>${img(44, 44, r[0][0].toUpperCase())}<b>${r[0]}</b><span class="xp">${r[1]} XP</span></li>`).join('')}</ol><h2>Songs learners are translating this week</h2><ol class="billboard-chart">${chart.map((c, k) => `<li class="billboard-item" id="${id()}">${img(50, 50, String(k + 1))}<div><b>${c[0]}</b><span>${c[1]}</span></div><a href="/lingotide/songs/${k + 1}">Practise</a></li>`).join('')}</ol></div>`, []);
}

// ---------------------------------------------------------------- 18 newsletter archive issue (items with sponsor credit and a real sponsor item)
{
  const items = [
    ['', 'A visual guide to container queries', 'A patient walk through the new sizing units with thirty live examples.', 'https://ishadeed-like.example/container-queries', 'Ahmad S.'],
    ['Sponsor', 'Trace every request across your stack', 'Northwind APM shows the slow span in one click. Free for teams of five.', 'https://northwind-apm.example/?utm_source=sidebarweekly', 'Northwind'],
    ['', 'The case against infinite scroll, again', 'Eight years of usability data, summarised.', 'https://uxnotes-archive.example/infinite-scroll', 'M. Okoye'],
    ['', 'A font made of ads', 'A type designer cut 26 letters out of old newspaper advertisement columns.', 'https://typefolio.example/ad-font', 'Risa T.'],
    ['Ad', 'Hiring: design engineer at Parcelwise', 'Remote in Europe. Ship the tracking page 40 million people see each month.', 'https://parcelwise.example/careers/design-engineer?ref=sw', 'Parcelwise'],
    ['', 'Why your focus ring is invisible', 'Contrast rules for outlines that most kits get wrong.', 'https://a11y-fieldguide.example/focus-ring', 'Dana P.'],
  ];
  const ads = [];
  page('newsletter', 'en', 'Issue 412 · Sidebar Weekly',
    `body{font:17px/1.6 Georgia,serif;background:#fffdf5;color:#222}.w{max-width:640px;margin:0 auto;padding:30px 18px}.it{padding:16px 0;border-bottom:1px dashed #c9c2aa}.it h3{margin:0;font-size:20px}.it h3 a{color:#0b4f6c}.it p{margin:4px 0}.src{font:13px system-ui;color:#777}.tagx{font:700 11px system-ui;color:#fff;background:#b45309;border-radius:3px;padding:1px 6px;margin-right:6px;vertical-align:middle}.it img{float:right;margin-left:12px}`,
    `<div class="w"><h1>Sidebar Weekly, issue 412</h1><p>Six links for people who build interfaces. Two of them are paid for and say so.</p>${items.map((x) => { const i = id(); if (x[0]) ads.push(i); return `<div class="it" id="${i}">${img(90, 60, x[4])}<h3>${x[0] ? `<span class="tagx">${x[0]}</span>` : ''}<a href="${x[3]}">${x[1]}</a></h3><p>${x[2]}</p><span class="src">${x[4]} · ${new URL(x[3]).host}</span></div>`; }).join('')}</div>`, ads);
}
console.log('pages 10-18 written');
