// Generates adversarial pages 1-9 into adv/pages/. Content items carry ids i01, i02…; the ids
// of real paid placements are listed in <script id="fc-truth">. Everything else must stay.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pages');
fs.mkdirSync(out, { recursive: true });
let n = 0;
const id = () => 'i' + String(++n).padStart(2, '0');
const img = (w, h, t) => `<img src="/img?w=${w}&h=${h}&t=${encodeURIComponent(t)}" width="${w}" height="${h}" alt="">`;
function page(name, lang, title, css, body, ads) {
  fs.writeFileSync(path.join(out, name + '.html'), `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><script type="application/json" id="fc-truth">${JSON.stringify({ ads })}</script><style>*{box-sizing:border-box}body{margin:0}${css}</style></head><body>${body}</body></html>\n`);
  n = 0;
}

// ---------------------------------------------------------------- 1 directory
{
  const tools = [
    ['Analytics', 'Plausible', 'plausible.example', 'Lightweight, cookie-free web analytics you can run on a single small server.', '19.2k', 'AGPL-3.0'],
    ['Ads', 'Revive Adserver', 'revive-adserver.example', 'Serve and measure your own banner campaigns without a third-party network.', '1.3k', 'GPL-2.0'],
    ['Email', 'Stalwart', 'stalw.example', 'An all-in-one mail server with JMAP, IMAP and SMTP written in Rust.', '6.8k', 'AGPL-3.0'],
    ['Wiki', 'Outline', 'getoutline.example', 'A fast knowledge base for teams, with real-time collaborative editing.', '27k', 'BSL-1.1'],
    ['Ads', 'Prebid Server', 'prebid-server.example', 'Server-side header bidding. Run auctions for your own inventory.', '480', 'Apache-2.0'],
    ['Photos', 'Immich', 'immich.example', 'Back up phone photos and videos to your own hardware, with face search.', '48k', 'AGPL-3.0'],
    ['Finance', 'Firefly III', 'firefly-iii.example', 'A personal finance manager with budgets, rules and bank import.', '15k', 'AGPL-3.0'],
    ['Sponsored', 'Hostly Cloud', 'hostly-cloud.example/?utm_source=atlas&utm_medium=listing', 'Managed VPS from €4 a month. One-click installs for 120 apps in this atlas.', '', ''],
    ['Monitoring', 'Uptime Kuma', 'uptime-kuma.example', 'A self-hosted monitoring tool with status pages and 90 notification types.', '56k', 'MIT'],
    ['Advertisement', 'AdGuard Home', 'adguard-home.example', 'Network-wide blocking of advertisement and tracker domains through DNS.', '24k', 'GPL-3.0'],
    ['Recipes', 'Mealie', 'mealie.example', 'A recipe manager and meal planner with a pleasant, phone-friendly interface.', '6.9k', 'AGPL-3.0'],
    ['Feeds', 'Miniflux', 'miniflux.example', 'A minimalist and opinionated feed reader. One binary, one database.', '6.4k', 'Apache-2.0'],
  ];
  const ads = [];
  const cards = tools.map((t) => {
    const i = id();
    if (t[0] === 'Sponsored') ads.push(i);
    return `<article class="tool" id="${i}"><span class="topic">${t[0]}</span><h3><a href="https://${t[2]}">${t[1]}</a></h3><p>${t[3]}</p>${t[4] ? `<div class="facts"><span>★ ${t[4]}</span><span>${t[5]}</span></div><a class="src" href="https://code-forge.example/${t[1].toLowerCase().replace(/\W+/g, '-')}">Source code</a>` : `<a class="src" href="https://${t[2]}">Visit site</a>`}</article>`;
  });
  page('directory', 'en', 'Selfhosted Atlas: software you can run yourself',
    `body{font:15px/1.5 Georgia,serif;background:#f3efe6;color:#26221b}header{padding:18px 32px;border-bottom:3px double #26221b;display:flex;gap:24px;align-items:baseline}header b{font-size:26px}nav a{margin-right:14px;color:inherit}main{max-width:1180px;margin:0 auto;padding:24px 32px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}.tool{background:#fffdf7;border:1px solid #c9c0ac;padding:14px 16px;display:flex;flex-direction:column;gap:6px}.topic{align-self:flex-start;font:600 11px/1 system-ui;letter-spacing:.08em;text-transform:uppercase;background:#26221b;color:#f3efe6;padding:4px 7px}.tool h3{margin:2px 0;font-size:20px}.tool p{margin:0}.facts{display:flex;gap:14px;font:12px system-ui;color:#6b6353}.src{font:13px system-ui}`,
    `<header><b>Selfhosted Atlas</b><nav><a href="/atlas/new">New</a><a href="/atlas/topics">Topics</a><a href="/atlas/submit">Submit a project</a></nav></header><main><h1>Software you can run yourself</h1><p>312 projects, reviewed by hand. Listings marked Sponsored are paid for by the host named.</p><div class="grid">${cards.join('')}</div></main>`, ads);
}

// ---------------------------------------------------------------- 2 intranet
{
  const news = [
    ['', 'Canteen moves to the fourth floor from Monday', 'The new space seats 140 and opens at 07:30. Hot food is served until 14:00.'],
    ['Promoted', 'Dana Okafor to lead Platform Engineering', 'Dana joined in 2021 as a site reliability engineer and has run the storage team since March.'],
    ['', 'Quarterly all-hands: slides and recording', 'Thanks to everyone who sent questions. The recording is on the media share for 90 days.'],
    ['', 'Bike shed access cards are being replaced', 'Collect your new card from reception by the end of the month; old cards stop working on the 30th.'],
    ['New joiner', 'Welcome to Ilse Brandt, Finance', 'Ilse joins the Rotterdam office as a management accountant after six years at a shipping firm.'],
    ['', 'Fire drill on Thursday at 10:15', 'Assembly points have changed for the east wing. Wardens will be wearing orange.'],
    ['', 'Volunteering day: harbour clean-up', 'Sixty places, boots provided. Sign up on the people portal before Friday.'],
    ['', 'Expense policy: rail travel', 'First-class rail is now allowed for journeys over three hours when booked two weeks ahead.'],
  ];
  const people = [['Marek Zielinski', 'Senior analyst', 1], ['Aiko Tanaka', 'Deckhand trainer', 0], ['Bo Lindqvist', 'Port planner', 0], ['Chidi Eze', 'Lead electrician', 1], ['Greta Holm', 'Payroll', 0], ['Rafael Pinto', 'Crane operator', 0], ['Sun-hee Park', 'Counsel', 0], ['Tomas Novak', 'Dispatcher', 0]];
  page('intranet', 'en', 'Harbourline staff news',
    `body{font:15px/1.45 "Trebuchet MS",sans-serif;background:#e9f0f4;color:#102a3a}.top{background:#0b3954;color:#fff;padding:14px 28px;font-size:20px}.wrap{max-width:1000px;margin:22px auto;padding:0 20px}ul.newslist{list-style:none;margin:0;padding:0;display:grid;gap:10px}.news{background:#fff;border-left:5px solid #0b3954;padding:12px 16px;border-radius:0 6px 6px 0}.flag{display:inline-block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#0b3954;background:#bfd7ea;padding:2px 8px;border-radius:9px;margin-bottom:4px}.news h3{margin:0 0 3px;font-size:17px}.news a{color:#0b3954;text-decoration:none}.news p{margin:0;color:#33505f}.news time{font-size:12px;color:#6a8494}h2{margin:30px 0 10px}.wall{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.person{position:relative;background:#fff;border-radius:8px;padding:14px;text-align:center}.person img{border-radius:50%}.person b{display:block;margin-top:6px}.person span.role{font-size:13px;color:#56707f}.ribbon{display:block;height:18px}.ribbon.up::before{content:"Promoted";font-size:11px;font-weight:700;background:#ffd166;padding:2px 8px;border-radius:9px}`,
    `<div class="top">Harbourline · People</div><div class="wrap"><h1>Staff news</h1><ul class="newslist">${news.map((x, k) => `<li class="news" id="${id()}">${x[0] ? `<span class="flag">${x[0]}</span>` : ''}<h3><a href="/people/news/${1180 + k}">${x[1]}</a></h3><p>${x[2]}</p><time>${3 + k} December</time></li>`).join('')}</ul><h2>Kudos wall</h2><div class="wall">${people.map((p) => `<div class="person" id="${id()}"><span class="ribbon${p[2] ? ' up' : ''}"></span>${img(72, 72, p[0].split(' ')[0])}<b>${p[0]}</b><span class="role">${p[1]}</span></div>`).join('')}</div></div>`, []);
}

// ---------------------------------------------------------------- 3 changelog
{
  const rel = [
    ['5.4.0', '12 November 2026', '<span class="pill">Sponsored</span> <a href="https://nlnet-fund.example/project/tessera">NLnet Foundation</a>', ['Parallel vacuum for partitioned tables', 'New <code>EXPLAIN (WAL)</code> option', 'Fix crash on empty range index'], 'top'],
    ['5.3.2', '29 October 2026', '', ['Fix off-by-one in page checksum on big-endian hosts', 'Docker image now built for arm64'], ''],
    ['5.3.1', '14 October 2026', 'Sponsored by <a href="https://igalia-coop.example">Igalia</a>', ['Faster <code>COPY</code> for wide rows', 'Fix lock ordering in replica promote'], 'top'],
    ['5.3.0', '30 September 2026', '<span class="pill">Sponsored</span> <a href="https://sovereign-tech.example/tessera">Sovereign Tech Agency</a>', ['Online schema change for column type widening', 'Read replicas can lag by a set amount', 'Remove deprecated v3 wire protocol'], 'bottom'],
    ['5.2.4', '11 September 2026', '', ['Fix corrupted statistics after an interrupted analyse', 'Windows service installer'], ''],
    ['5.2.3', '2 September 2026', '', ['Security: reject oversized startup packets', 'Honour <code>TZ</code> in log timestamps'], ''],
  ];
  const promo = id();
  const body = rel.map((r, k) => {
    const credit = r[2] ? `<div class="credit">${r[2]}</div>` : '';
    return `<section class="rel" id="${id()}"><h2>${r[0]} <small>${r[1]}</small></h2>${r[4] === 'top' ? credit : ''}<ul>${r[3].map((x, j) => `<li>${x} (<a href="https://code-forge.example/tessera-db/tessera/pull/${4400 - k * 31 - j}">#${4400 - k * 31 - j}</a>)</li>`).join('')}</ul>${r[4] === 'bottom' ? credit : ''}</section>`;
  }).join('');
  page('changelog', 'en', 'Tessera 5.x release notes',
    `body{font:16px/1.55 system-ui,sans-serif;color:#1b1f24;background:#fff}.layout{display:grid;grid-template-columns:1fr 280px;gap:40px;max-width:1100px;margin:0 auto;padding:30px 24px}h1{font-size:30px}.rel{border-top:1px solid #d0d7de;padding:14px 0}.rel h2{margin:0 0 4px;font-size:22px}.rel small{font-weight:400;color:#57606a;font-size:14px}.credit{font-size:13px;color:#57606a;margin:4px 0}.pill{border:1px solid #bf8700;color:#7d4e00;border-radius:10px;padding:1px 8px;font-size:12px}code{background:#eff1f3;padding:1px 4px;border-radius:4px}aside h3{font-size:15px;margin:0 0 8px}.logos{display:grid;grid-template-columns:1fr 1fr;gap:8px}.promo{margin-top:28px;border:1px solid #d0d7de;border-radius:6px;padding:10px;font-size:13px}.promo img{display:block;margin-bottom:6px}.promo small{color:#57606a}`,
    `<div class="layout"><main><h1>Tessera 5.x release notes</h1><p>Every change since 5.2. Releases whose work was paid for by a funder carry that funder's name.</p>${body}</main><aside><h3>Our sponsors</h3><div class="logos" id="${id()}">${['Northwind', 'Glacier', 'Kestrel', 'Oriel'].map((s) => `<a href="https://${s.toLowerCase()}-corp.example">${img(120, 50, s)}</a>`).join('')}</div><div class="promo" id="${promo}"><a href="https://server.ethical-net.example/proxy/click/8841/">${img(240, 180, 'PipeDB')}</a><a href="https://server.ethical-net.example/proxy/click/8841/">Managed Postgres with branching. Start free.</a><br><small>Ads by EthicalNet</small></div></aside></div>`, [promo]);
}

// ---------------------------------------------------------------- 4 ads manager
{
  const camps = [
    ['', 'Spring sale: garden furniture', 'Active', '£1,240 of £2,000', '48,210'],
    ['Promoted', 'Autumn catalogue launch post', 'Active', '£310 of £500', '12,004'],
    ['', 'Retargeting: basket leavers', 'Paused', '£88 of £900', '3,911'],
    ['', 'Brand search, United Kingdom', 'Active', '£2,950 of £3,000', '70,332'],
    ['', 'Clearance: outdoor lighting', 'Ended', '£600 of £600', '21,870'],
    ['', 'Newsletter sign-ups, lookalike', 'Draft', '£0 of £400', '0'],
  ];
  const prev = id();
  page('adsmanager', 'en', 'Campaigns · Lumen Ads Manager',
    `body{font:14px/1.4 Inter,system-ui,sans-serif;background:#f5f6fa;color:#1c2333;display:grid;grid-template-columns:210px 1fr;min-height:100vh}nav{background:#1c2333;color:#c9cfdd;padding:18px 14px}nav b{display:block;color:#fff;font-size:17px;margin-bottom:18px}nav a{display:block;color:inherit;text-decoration:none;padding:7px 8px;border-radius:5px}nav a.on{background:#33405e;color:#fff}.main{padding:22px 28px}.cols{display:grid;grid-template-columns:1fr 340px;gap:24px}.camp{background:#fff;border:1px solid #dfe3ee;border-radius:8px;padding:12px 14px;margin-bottom:10px;display:grid;grid-template-columns:1fr auto;gap:4px 16px}.kind{grid-column:1/-1;justify-self:start;font-size:11px;font-weight:600;color:#7a3ff2;background:#efe7ff;border-radius:4px;padding:1px 6px}.camp a{font-weight:600;color:#1c2333;text-decoration:none;font-size:15px}.st{font-size:12px;color:#5d6880}.nums{grid-column:1/-1;display:flex;gap:22px;color:#5d6880}.spark{grid-row:span 2}.preview{background:#fff;border:1px solid #dfe3ee;border-radius:8px;padding:14px}.preview h2{font-size:15px;margin:0 0 10px}.mock{border:1px solid #e6e8ef;border-radius:8px;padding:10px}.mock .lab{font-size:12px;color:#6b7280}.mock b{display:block;margin:6px 0 2px}`,
    `<nav><b>Lumen Ads</b><a class="on" href="/manager/campaigns">Campaigns</a><a href="/manager/creatives">Creatives</a><a href="/manager/audiences">Audiences</a><a href="/manager/billing">Billing</a></nav><div class="main"><h1>Campaigns</h1><div class="cols"><div>${camps.map((c, k) => `<div class="camp" id="${id()}">${c[0] ? `<span class="kind">${c[0]}</span>` : ''}<a href="/manager/campaigns/${7700 + k}">${c[1]}</a><svg class="spark" width="90" height="30" viewBox="0 0 90 30"><polyline fill="none" stroke="#7a3ff2" stroke-width="2" points="0,${20 - k},15,${12 + k},30,18,45,${8 + k},60,14,75,6,90,10"/></svg><span class="st">${c[2]}</span><div class="nums"><span>Spend ${c[3]}</span><span>Impressions ${c[4]}</span></div></div>`).join('')}</div><div class="preview" id="${prev}"><h2>Preview: Autumn catalogue launch post</h2><div class="mock"><span class="lab">Sponsored</span>${img(300, 160, 'Autumn catalogue')}<b>Fernhill Home</b><span>The autumn catalogue is here. 120 pages of oak, wool and brass.</span><br><a href="https://fernhill-home.example/autumn">fernhill-home.example</a></div><p>This is how your post will look in the feed. <a href="/manager/creatives/551/edit">Edit creative</a></p></div></div></div>`, []);
}

// ---------------------------------------------------------------- 5 messaging
{
  const mails = [
    ['', 'Port Authority', 'Berth allocation for week 51', 'Please find attached the revised allocation. Vessel Tern moves to berth 4.'],
    ['Sponsored', 'Nordlys Bikes', 'Contract draft v2', 'Hi Sam, legal have accepted your changes to clause 6. Two open points remain.'],
    ['', 'Mum', 'Sunday?', 'Are you still coming for lunch? Dad wants to know if he should get the lamb.'],
    ['', 'Rail Europe', 'Your tickets: Utrecht to Basel', 'Booking reference QX7H2L. Coach 12, seats 44 and 46. Departs 08:03.'],
    ['Invoices', 'Kettle & Co', 'Invoice 2026-118', 'Thank you for your order. Payment is due within 30 days of the invoice date.'],
    ['', 'Jonas Weber', 'Re: route for Saturday', 'I would skip the gravel section after the rain we had. See the map attached.'],
    ['', 'Library', 'Two items are due soon', 'The Rings of Saturn and one other item are due back on 16 December.'],
    ['', 'Priya N.', 'Photos from the launch', 'Shared album link inside. The one of you on the gantry is brilliant.'],
  ];
  const chat = [['Priya', 'did you hear back about the role?'], ['', 'Promoted!'], ['Priya', 'YES. drinks on you'], ['', 'obviously'], ['Priya', 'what was the tennis score in the end btw'], ['', 'Ad'], ['', 'then he double faulted twice. so it goes']];
  page('messaging', 'en', 'Inbox (3) · Postbox',
    `body{font:14px/1.4 "Segoe UI",system-ui,sans-serif;color:#202124;background:#fff;display:grid;grid-template-columns:1fr 380px;height:100vh}.inbox{border-right:1px solid #e0e0e0;overflow:auto}.bar{padding:12px 18px;font-size:18px;border-bottom:1px solid #e0e0e0}.row{display:flex;gap:10px;align-items:center;padding:9px 18px;border-bottom:1px solid #f0f0f0;min-height:46px}.row svg{flex:none}.chip{font-size:11px;background:#e8f0fe;color:#174ea6;border-radius:4px;padding:1px 6px}.from{font-weight:600;width:130px;flex:none}.subj{font-weight:600}.snip{color:#5f6368;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.chatp{display:flex;flex-direction:column;background:#f6f8fc}.msgs{flex:1;padding:14px;display:flex;flex-direction:column;gap:8px}.msg{display:flex;gap:8px;align-items:flex-end;max-width:85%}.msg.me{align-self:flex-end;flex-direction:row-reverse}.bubble{background:#fff;border-radius:14px;padding:8px 12px;min-height:40px;display:flex;align-items:center}.me .bubble{background:#c2e7ff}.msg img{border-radius:50%}`,
    `<div class="inbox"><div class="bar">Inbox</div>${mails.map((m) => `<div class="row" id="${id()}">${m[0] ? `<span class="chip">${m[0]}</span>` : ''}<svg width="18" height="18" viewBox="0 0 24 24"><path fill="none" stroke="#9aa0a6" stroke-width="2" d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg><span class="from">${m[1]}</span><span class="subj">${m[2]}</span><span class="snip">${m[3]}</span></div>`).join('')}</div><div class="chatp"><div class="bar">Priya N.</div><div class="msgs">${chat.map((c) => `<div class="msg${c[0] ? '' : ' me'}" id="${id()}">${img(32, 32, c[0] ? 'P' : 'S')}<div class="bubble">${c[1]}</div></div>`).join('')}</div></div>`, []);
}

// ---------------------------------------------------------------- 6 standings (list-built table)
{
  const teams = ['Aldermoor Town', 'Brackwater', 'Castlereagh Athletic', 'Dunmore Rovers', 'Eskdale', 'Fennick United', 'Glenrothes', 'Harrowgate City', 'Inverleigh', 'Jesmond Vale', 'Kirkby Albion', 'Lowestone', 'Marchfield', 'Netherby', 'Ormskirk Wanderers', 'Penhallow'];
  const rows = teams.map((t, k) => {
    const mark = k < 2 ? '<span class="mk" title="Promoted" aria-label="Promoted">▲</span>' : k > 13 ? '<span class="mk dn" title="Relegated" aria-label="Relegated">▼</span>' : '<span class="mk"></span>';
    return `<li class="trow" id="${id()}">${mark}<span class="pos">${k + 1}</span>${img(28, 28, t[0])}<a class="team" href="/league/teams/${t.toLowerCase().replace(/\W+/g, '-')}">${t}</a><span class="n">46</span><span class="n">${28 - k}</span><span class="n">${9 + (k % 4)}</span><span class="n">${9 + k - (k % 4)}</span><span class="pts">${93 - k * 4}</span></li>`;
  });
  const cup = ['Aldermoor Town', 'Eskdale', 'Kirkby Albion', 'Marchfield', 'Penhallow', 'Brackwater', 'Glenrothes', 'Netherby'].map((t, k) => `<li class="frow" id="${id()}">${k === 1 || k === 4 ? '<span class="tag">Promoted</span>' : ''}<a href="/league/teams/${t.toLowerCase().replace(/\W+/g, '-')}">${t}</a><span class="when">Final table ${2018 + k}–${19 + k}: ${k + 2}${['nd', 'rd', 'th', 'th', 'th', 'th', 'th', 'th'][k]} of 24, ${70 + k} points</span>${img(44, 44, t[0])}</li>`);
  page('standings', 'en', 'Northern League One: final table 2025–26',
    `body{font:15px/1.4 "Arial Narrow",Arial,sans-serif;background:#0f1b12;color:#eaf3ea}.w{max-width:900px;margin:0 auto;padding:22px}h1{font-size:28px;margin:6px 0 14px}ul{list-style:none;margin:0;padding:0}.thead,.trow{display:grid;grid-template-columns:26px 30px 34px 1fr 40px 40px 40px 40px 50px;align-items:center;gap:4px;padding:8px 10px}.trow{background:#17291b;margin-bottom:2px;min-height:44px}.trow a,.frow a{color:#eaf3ea;font-weight:700;text-decoration:none}.mk{color:#6fdc8c}.mk.dn{color:#ff8389}.pts{font-weight:700}.thead{font-size:12px;color:#9db8a0}h2{margin:28px 0 10px}.frow{display:grid;grid-template-columns:1fr 60px;gap:2px 10px;background:#17291b;margin-bottom:6px;padding:10px 12px;border-radius:4px}.frow img{grid-column:2;grid-row:1/span 3;border-radius:50%}.tag{justify-self:start;font-size:11px;background:#6fdc8c;color:#0f1b12;font-weight:700;padding:1px 7px;border-radius:3px}.when{color:#9db8a0;font-size:13px}`,
    `<div class="w"><h1>Northern League One: final table 2025–26</h1><div class="thead"><span></span><span>#</span><span></span><span>Club</span><span>P</span><span>W</span><span>D</span><span>L</span><span>Pts</span></div><ul>${rows.join('')}</ul><h2>How last season's sides finished before</h2><ul>${cup.join('')}</ul></div>`, []);
}

// ---------------------------------------------------------------- 7 design system docs
{
  const ex = (cls, badge, title, text) => `<div class="pcard ${cls}">${badge ? `<span class="pbadge">${badge}</span>` : ''}${img(220, 130, title)}<a class="ptitle" href="#">${title}</a><span class="ptext">${text}</span><span class="pprice">£24.00</span></div>`;
  page('designsystem', 'en', 'Product card · Fathom Design System',
    `body{font:16px/1.6 "Helvetica Neue",Arial,sans-serif;color:#161616;background:#fff;display:grid;grid-template-columns:240px 1fr}nav{border-right:1px solid #e0e0e0;padding:24px 18px;min-height:100vh}nav a{display:block;color:#393939;text-decoration:none;padding:5px 0}main{padding:30px 48px;max-width:980px}.example{border:1px solid #e0e0e0;margin:14px 0 6px}.stage{padding:28px;background:#f4f4f4;display:flex;justify-content:center}pre{margin:0;padding:14px 18px;background:#161616;color:#f4f4f4;font-size:13px;overflow:auto}.pcard{width:240px;background:#fff;padding:10px;display:flex;flex-direction:column;gap:4px;position:relative}.pbadge{position:absolute;top:16px;left:16px;background:#fff;font-size:12px;padding:1px 6px;border-radius:2px}.ptitle{font-weight:600;color:#0f62fe}.ptext{font-size:14px;color:#525252}.pprice{font-weight:600}.badges{display:flex;gap:10px;padding:28px;background:#f4f4f4}.b{background:#e0e0e0;border-radius:12px;padding:2px 10px;font-size:13px}`,
    `<nav><a href="/fathom/components/button">Button</a><a href="/fathom/components/badge">Badge</a><a href="/fathom/components/product-card">Product card</a><a href="/fathom/components/table">Table</a><a href="/fathom/components/toast">Toast</a></nav><main><h1>Product card</h1><p>A product card shows one item in a grid or carousel. Use the modifiers below for stock state and for paid placement.</p><h2>Default</h2><div class="example" id="${id()}"><div class="stage">${ex('', '', 'Enamel mug', 'Holds 350 ml')}</div><pre>&lt;div class="pcard"&gt;…&lt;/div&gt;</pre></div><h2>Low stock</h2><div class="example" id="${id()}"><div class="stage">${ex('pcard--low', 'Only 3 left', 'Canvas tote', 'Natural cotton')}</div><pre>&lt;div class="pcard pcard--low"&gt;…&lt;/div&gt;</pre></div><h2>Paid placement</h2><p>When a merchant pays for position, add the sponsored modifier. The badge is required by the advertising code.</p><div class="example" id="${id()}"><div class="stage">${ex('pcard--sponsored', 'Sponsored', 'Steel flask', 'Keeps hot for 12 hours')}</div><pre>&lt;div class="pcard pcard--sponsored"&gt;…&lt;/div&gt;</pre></div><h2>Ad card</h2><p>In editorial feeds use the ad card. It always carries the word Ad.</p><div class="example" id="${id()}"><div class="stage"><div class="ad-card pcard"><span class="pbadge">Ad</span>${img(220, 130, 'Your creative')}<a class="ptitle" href="#">Headline goes here</a><span class="ptext">Up to 90 characters of body copy.</span></div></div><pre>&lt;div class="ad-card"&gt;…&lt;/div&gt;</pre></div><h2>Badges used on cards</h2><div class="badges" id="${id()}"><span class="b">New</span><span class="b">Sponsored</span><span class="b">Ad</span><span class="b">Sale</span></div></main>`, []);
}

// ---------------------------------------------------------------- 8 ad-industry blog, category archive
{
  const posts = [
    ['Ads', 'Why the 300×250 refuses to die', 'Twenty-five years on, the medium rectangle still carries a third of display spend. We asked six buyers why.', 'category-ads'],
    ['Ads', 'Attention metrics: a field guide for the unconvinced', 'Three vendors, three definitions and one awkward question about what any of it predicts.', 'category-ads'],
    ['Ads', 'The quiet return of contextual targeting', 'Without third-party cookies, buyers are rediscovering the page itself as a signal.', 'category-ads'],
    ['Ads', 'Inside a programmatic auction, millisecond by millisecond', 'We traced one impression from page load to render and counted 41 companies.', 'category-ads'],
    ['Ads', 'What the new disclosure rules mean for creators', 'From January, the label must be visible without tapping. Here is what changes.', 'category-ads'],
    ['Ads', 'Retail media is eating search budgets', 'Shops now sell the top of their own results. Brands say it works; agencies are less sure.', 'category-ads'],
  ];
  const side = [['Search', 'Zero-click results pass 60%'], ['Social', 'The short-video plateau'], ['Sponsored', 'How Meridian cut reporting time by half'], ['Email', 'Open rates are dead, again']];
  const ads = [];
  page('adblog', 'en', 'Ads archive · The Margin',
    `body{font:17px/1.55 Charter,Georgia,serif;color:#1a1a1a;background:#fdfcf8}header{text-align:center;padding:26px;border-bottom:1px solid #1a1a1a}header b{font-size:38px;letter-spacing:-.02em}.cols{display:grid;grid-template-columns:1fr 300px;gap:48px;max-width:1120px;margin:0 auto;padding:30px 24px}.post{display:grid;grid-template-columns:200px 1fr;gap:6px 20px;padding:18px 0;border-bottom:1px solid #ddd8cc}.post img{grid-row:1/span 4}.cat{font:700 12px/1 system-ui;letter-spacing:.1em;text-transform:uppercase;color:#b3261e}.post h2{margin:0;font-size:24px;line-height:1.2}.post h2 a{color:inherit;text-decoration:none}.post p{margin:0;color:#444}.by{font:13px system-ui;color:#777}aside h3{font:700 13px system-ui;text-transform:uppercase;letter-spacing:.08em}.mini{padding:10px 0;border-bottom:1px solid #ddd8cc}.mini a{color:inherit;text-decoration:none;font-weight:600;display:block}`,
    `<header><b>The Margin</b><div>Notes on the business of attention</div></header><div class="cols"><main><h1>Ads</h1>${posts.map((p, k) => `<article class="post type-post ${p[3]}" id="${id()}">${img(200, 130, p[1].split(' ')[1])}<span class="cat">${p[0]}</span><h2><a href="/margin/2026/${11 - (k >> 1)}/${p[1].toLowerCase().replace(/\W+/g, '-').slice(0, 40)}">${p[1]}</a></h2><p>${p[2]}</p><span class="by">By ${['Hana Idris', 'Tom Akers', 'Lena Vogt'][k % 3]} · ${4 + k} min read</span></article>`).join('')}</main><aside><h3>Elsewhere on The Margin</h3>${side.map((s) => { const i = id(); if (s[0] === 'Sponsored') ads.push(i); return `<div class="mini" id="${i}"><span class="cat">${s[0]}</span><a href="${s[0] === 'Sponsored' ? 'https://meridian-reports.example/case-study?src=margin' : '/margin/2026/12/' + s[1].toLowerCase().replace(/\W+/g, '-')}">${s[1]}</a></div>`; }).join('')}</aside></div>`, ads);
}

// ---------------------------------------------------------------- 9 search results with the query highlighted
{
  const web = [
    ['Ad', ' blocking', 'encyclopaedia-libre.example/wiki/Ad_blocking', 'Software that removes or alters advertising in a web browser or an application.'],
    ['Ad', ' fontes', 'latin-phrases.example/ad-fontes', 'A Latin expression meaning "to the sources", a motto of Renaissance humanism.'],
    ['Ad', ' Astra (film)', 'kinobase.example/title/ad-astra-2019', 'A 2019 science-fiction film directed by James Gray about a voyage to Neptune.'],
    ['AD', ' Police Files', 'anime-index.example/ad-police-files', 'A three-part original video animation set in MegaTokyo, released in 1990.'],
    ['Ad', ' hoc networks', 'netbook.example/ch12/ad-hoc', 'Wireless networks that need no fixed infrastructure: each node forwards for others.'],
    ['Ad', ' Reinhardt', 'artists-db.example/reinhardt-ad', 'American abstract painter, 1913–1967, best known for the black paintings.'],
  ];
  const site = [['Sponsored', ' walks 2027', '/hikers/t/sponsored-walks-2027', 'Thread for anyone doing a charity walk next year. Post your route and your page.'], ['Sponsored', ' riders', '/hikers/t/who-here-is-sponsored', 'Curious how many of the gravel crowd get kit from a shop or a brand.'], ['Sponsored', ' visa', '/hikers/t/sponsored-visa-guiding', 'Has anyone guided in Canada on an employer visa? Looking for first-hand accounts.']];
  page('search', 'en', 'ad - Tern Search',
    `body{font:15px/1.5 Roboto,Arial,sans-serif;color:#1f1f1f;background:#fff}.q{padding:16px 30px;border-bottom:1px solid #e3e3e3;display:flex;gap:16px;align-items:center}.q b{font-size:22px;color:#0b57d0}.q span{border:1px solid #c7c7c7;border-radius:20px;padding:6px 16px;min-width:340px}.res{max-width:720px;padding:18px 30px}.r{margin-bottom:22px}.r cite{font-style:normal;font-size:13px;color:#4d5156;display:block}.r h3{margin:2px 0;font-size:20px;font-weight:400}.r h3 a{color:#1a0dab;text-decoration:none}.r h3 strong{font-weight:700}.r .sn{color:#4d5156}h2{font-size:16px;margin:30px 0 12px;padding:0 30px}.sr{max-width:720px;padding:0 30px}.hit{border:1px solid #e3e3e3;border-radius:8px;padding:10px 14px;margin-bottom:10px;cursor:pointer}.hit .t{font-size:17px;font-weight:500}.hit mark{background:#fff2a8}.hit .sn{color:#4d5156}`,
    `<div class="q"><b>Tern</b><span>ad</span></div><div class="res">${web.map((r) => `<div class="r" id="${id()}"><cite>${r[2].split('/')[0]} › ${r[2].split('/').slice(1).join(' › ')}</cite><h3><a href="https://${r[2]}"><strong>${r[0]}</strong>${r[1]}</a></h3><div class="sn">${r[3]}</div></div>`).join('')}</div><h2>From your communities: “sponsored”</h2><div class="sr">${site.map((r) => `<div class="hit" id="${id()}" onclick="location.href='${r[2]}'"><div class="t"><mark>${r[0]}</mark>${r[1]}</div><div class="sn">${r[3]}</div>${img(90, 60, 'thread')}</div>`).join('')}</div>`, []);
}
console.log('pages 1-9 written');
