// Kind "positive-hard": real paid units disclosed with weak or unusual wording or placement
// (label at the bottom, tiny badge, aria-label only, "Partner", "In association with",
// "Anzeige" on an editorial-looking teaser), mixed with editorial units that must stay.
export default function positive({ page, id, img, slug }) {
  // ---------------------------------------------------------------- p1 en, "Partner content" at the bottom of a teaser
  {
    const t = (ad, kick, title, dek, foot, href) => `<article class="tz" id="${id(ad)}">${img(360, 200, title.split(' ').slice(0, 2).join(' '))}<span class="kk">${kick}</span><h3><a href="${href}">${title}</a></h3><p>${dek}</p>${foot ? `<span class="ft">${foot}</span>` : ''}</article>`;
    const body = [
      t(false, 'Politics', 'Council votes to keep the night buses running', 'A late amendment found £1.2m in the parking budget.', '', '/news/2026/12/night-buses'),
      t(false, 'Business', 'Shipyard reopens with 300 jobs', 'The yard closed in 2019. Its new owner builds ferries.', '', '/news/2026/12/shipyard'),
      t(true, 'Money', 'Five things to check before you fix your mortgage', 'Rates are moving again. Here is what brokers say to look at first.', 'Partner content from Hearthstone Building Society', 'https://hearthstone-bs.example/guides/fixing?utm_source=gazette&amp;utm_medium=native&amp;utm_campaign=q4'),
      t(false, 'Sport', 'Harriers’ youth squad wins county title', 'Twelve-year-old Imani Brooks scored twice.', '', '/sport/2026/12/harriers-youth'),
      t(false, 'Culture', 'A new opera house, built by volunteers', 'Eight years, 4,000 people and one very patient architect.', '', '/culture/2026/12/opera-house'),
      t(true, 'Travel', 'Winter breaks under £200 within two hours of the city', 'Cosy cottages, coastal walks and a surprising number of hot tubs.', 'Partner content', 'https://cottagehop.example/winter?utm_source=gazette&amp;utm_medium=native'),
    ];
    page('positive-hard', 'ph-partner-content-bottom-en', 'en', 'Northshire Gazette: local news',
      `body{font:16px/1.45 "Libre Franklin",Arial,sans-serif;background:#fff;color:#121212}.ms{font:900 40px Georgia;text-align:center;padding:16px;border-bottom:3px solid #121212}.gr{max-width:1140px;margin:20px auto;display:grid;grid-template-columns:repeat(3,1fr);gap:24px;padding:0 20px}.tz img{width:100%;height:auto}.kk{font-size:12px;font-weight:700;color:#c8102e;text-transform:uppercase}.tz h3{margin:4px 0;font:700 21px/1.2 Georgia}.tz h3 a{color:inherit;text-decoration:none}.tz p{margin:0;color:#444}.ft{display:block;margin-top:6px;font-size:11px;color:#999}`,
      `<div class="ms">Northshire Gazette</div><div class="gr">${body.join('')}</div>`);
  }

  // ---------------------------------------------------------------- p2 de, "Anzeige" on an editorial-looking teaser
  {
    const items = [
      [false, '', 'Neue Radbrücke über die Ilm: Bauarbeiten beginnen im März', 'Die Stadt rechnet mit 18 Monaten Bauzeit. Für Fußgänger gibt es eine Umleitung.', '/lokales/radbruecke-ilm'],
      [true, 'Anzeige', 'Warum immer mehr Weimarer ihre Heizung jetzt tauschen', 'Förderung bis 70 Prozent: Ein Energieberater erklärt, worauf es ankommt.', 'https://thermowerk-heizung.example/weimar?utm_source=tageblatt&amp;utm_medium=teaser'],
      [false, '', 'Weihnachtsmarkt: Diese Stände sind neu', 'Vom veganen Glühwein bis zur Holzwerkstatt für Kinder.', '/lokales/weihnachtsmarkt-2026'],
      [false, 'Kommentar', 'Die Stadt braucht mehr Mut beim Nahverkehr', 'Ein Kommentar von Petra Lindau.', '/meinung/nahverkehr-mut'],
    ];
    page('positive-hard', 'ph-anzeige-teaser-de', 'de', 'Tageblatt Weimar – Lokales',
      `body{font:16px/1.5 "Noto Serif",Georgia,serif;background:#f7f7f5;color:#1b1b1b}.kpf{background:#fff;padding:14px 24px;font:800 28px Arial;border-bottom:1px solid #ccc}.sp{max-width:820px;margin:20px auto;padding:0 16px}.tsr{display:flex;gap:16px;background:#fff;padding:14px;margin-bottom:12px;position:relative}.tsr h2{margin:0 0 4px;font-size:20px}.tsr h2 a{color:inherit;text-decoration:none}.dach{position:absolute;top:6px;right:8px;font:9px Arial;color:#aaa}.rub{font:700 12px Arial;color:#0b5394}`,
      `<div class="kpf">Tageblatt Weimar</div><div class="sp">${items.map((x) => `<div class="tsr" id="${id(x[0])}">${img(160, 110, x[2].split(' ')[0])}<div>${x[1] === 'Anzeige' ? `<span class="dach">${x[1]}</span>` : x[1] ? `<span class="rub">${x[1]}</span>` : ''}<h2><a href="${x[4]}">${x[2]}</a></h2><p>${x[3]}</p></div></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- p3 en, recipe roundup with "In association with" at the end
  {
    const recs = [
      [false, 'Brown butter sage gnocchi', '25 min · Vegetarian', ''],
      [true, 'Crispy roast potatoes with Glenmoor salted butter', '1 hr 10 min · Vegetarian', 'In association with Glenmoor Dairy'],
      [false, 'Charred leeks with romesco', '30 min · Vegan', ''],
      [false, 'Slow-cooked beef shin ragù', '4 hr', ''],
    ];
    page('positive-hard', 'ph-in-association-recipe-en', 'en', 'Sunday dinner ideas · Hob & Hearth',
      `body{font:16px/1.55 "Karla",Arial,sans-serif;background:#fffaf3;color:#3b2f2a}.bar{padding:16px 26px;font:italic 700 26px Georgia;color:#8c3b1e}.cards{max-width:1060px;margin:10px auto;display:grid;grid-template-columns:repeat(2,1fr);gap:22px;padding:0 20px}.rc{background:#fff;border-radius:4px;overflow:hidden}.rc .in{padding:12px 16px}.rc h3{margin:0;font:700 22px Georgia}.rc h3 a{color:#3b2f2a;text-decoration:none}.tm{font-size:13px;color:#8a7a70}.assoc{display:block;margin-top:10px;font-size:12px;color:#a59a92;font-style:italic}`,
      `<div class="bar">Hob &amp; Hearth</div><div class="cards">${recs.map((r) => `<div class="rc" id="${id(r[0])}">${img(500, 280, r[1].split(' ').slice(0, 2).join(' '))}<div class="in"><h3><a href="${r[0] ? 'https://glenmoor-dairy.example/recipes/roasties?utm_source=hobandhearth&amp;utm_medium=sponsored_recipe' : '/recipes/' + slug(r[1])}">${r[1]}</a></h3><span class="tm">${r[2]}</span>${r[3] ? `<span class="assoc">${r[3]}</span>` : ''}</div></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- p4 fr, product grid with aria-label-only disclosure
  {
    const prods = [
      [false, 'Bouilloire inox 1,7 L', '39,90 €'],
      [true, 'Cafetière italienne Mokasta 6 tasses', '24,90 €'],
      [false, 'Théière fonte 0,9 L', '45,00 €'],
      [false, 'Moulin à café manuel', '32,50 €'],
      [true, 'Machine expresso Brevia Compact', '149,00 €'],
      [false, 'Tasses en grès, lot de 4', '28,00 €'],
    ];
    page('positive-hard', 'ph-aria-sponsorise-fr', 'fr', 'Cafetières et théières · Maison Cuivre',
      `body{font:14px/1.45 "Poppins",Arial,sans-serif;background:#fff;color:#222}.hd{padding:14px 24px;border-bottom:1px solid #eee;font-weight:600;font-size:18px}.ls{max-width:1100px;margin:18px auto;display:grid;grid-template-columns:repeat(3,1fr);gap:18px;padding:0 18px}.pd{border:1px solid #eee;padding:12px;position:relative}.pd .px{font-weight:700;font-size:16px}.pd a{color:#222;text-decoration:none}.ii{position:absolute;top:8px;right:8px;width:14px;height:14px;border-radius:50%;border:1px solid #bbb;font:9px/12px Arial;color:#bbb;text-align:center}`,
      `<div class="hd">Maison Cuivre · Cuisine › Café &amp; thé</div><div class="ls">${prods.map((p) => `<div class="pd" id="${id(p[0])}">${p[0] ? '<span class="ii" role="img" aria-label="Sponsorisé" title="Sponsorisé">i</span>' : ''}<a href="${p[0] ? 'https://maisoncuivre.example/sp/click?pid=' + slug(p[1]) + '&amp;adv=7781' : '/p/' + slug(p[1])}">${img(300, 240, p[1].split(' ')[0])}<br>${p[1]}</a><div class="px">${p[2]}</div></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- p5 ja, headline list with trailing [PR]
  {
    const hl = [
      [false, '市内のPR会社、地元商店街のブランド戦略を受託', '/news/local/2026120801'],
      [false, '県立高校の吹奏楽部、全国大会で金賞', '/news/local/2026120802'],
      [true, '冬のボーナスで始める積立投資、まず確認したい3つのこと', 'https://kizuna-shoken.example/lp/bonus?utm_source=chiiki&amp;utm_medium=textlink'],
      [false, '広告規制強化へ　ステマ対策の指針を改定', '/news/national/2026120804'],
      [false, '週末は冷え込み、山沿いで雪の予報', '/news/weather/2026120805'],
      [true, '話題の高濃度ビタミンC美容液、初回980円', 'https://hadaya-cosme.example/c/vc?utm_source=chiiki&amp;utm_medium=textlink'],
    ];
    page('positive-hard', 'ph-pr-suffix-list-ja', 'ja', '地域ニュース | みなと新報',
      `body{font:15px/1.7 "Hiragino Mincho ProN","Noto Serif JP",serif;background:#fff;color:#111}.dai{font:700 26px serif;padding:14px 20px;border-bottom:2px solid #111}.box{max-width:700px;margin:16px auto;padding:0 16px}.box h2{font-size:16px;border-left:5px solid #0a3d62;padding-left:8px}ul.hl{list-style:none;padding:0}ul.hl li{padding:8px 0;border-bottom:1px dotted #bbb}ul.hl a{color:#0a3d62;text-decoration:none}.prm{font:10px sans-serif;color:#999;margin-left:4px}`,
      `<div class="dai">みなと新報</div><div class="box"><h2>新着ニュース</h2><ul class="hl">${hl.map((x) => `<li id="${id(x[0])}"><a href="${x[2]}">${x[1]}</a>${x[0] ? '<span class="prm">[PR]</span>' : ''}</li>`).join('')}</ul></div>`);
  }

  // ---------------------------------------------------------------- p6 es, "Publicidad" inside the link text at the end
  {
    const ns = [
      [false, 'El Gobierno aprueba la nueva ley de publicidad infantil', 'Prohíbe anuncios de comida ultraprocesada en franjas infantiles.', '/sociedad/ley-publicidad-infantil'],
      [false, 'El Betis remonta en Vigo con un gol en el 93', 'Tercera victoria seguida fuera de casa.', '/deportes/betis-vigo'],
      [true, 'Así puedes ahorrar hasta 300 € al año en tu factura de la luz', 'Compara tarifas en dos minutos.', 'https://lumina-energia.example/ahorro?utm_source=elfaro&amp;utm_medium=nativo'],
      [false, 'Las agencias de publicidad andaluzas facturan un 9% más', 'El sector creativo se consolida en Sevilla y Málaga.', '/economia/agencias-publicidad'],
    ];
    page('positive-hard', 'ph-publicidad-in-link-es', 'es', 'El Faro del Sur · Portada',
      `body{font:17px/1.5 "PT Serif",Georgia,serif;background:#fff;color:#1a1a1a}.cab{font:700 32px Georgia;padding:14px 22px;border-bottom:1px solid #000}.col{max-width:760px;margin:16px auto;padding:0 16px}.nt{padding:14px 0;border-bottom:1px solid #e3e3e3}.nt h2{margin:0;font-size:22px}.nt a{color:inherit;text-decoration:none}.nt p{margin:4px 0 0;color:#555}.pub{font:11px Arial;color:#9a9a9a}`,
      `<div class="cab">El Faro del Sur</div><div class="col">${ns.map((n) => `<div class="nt" id="${id(n[0])}"><a href="${n[3]}"><h2>${n[1]}</h2><p>${n[2]}${n[0] ? ' <span class="pub">· Publicidad</span>' : ''}</p></a></div>`).join('')}</div>`);
  }
}
