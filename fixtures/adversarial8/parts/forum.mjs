// Kind "forum": community threads where users' own posts carry chips like Promoted, Boosted,
// Sponsored (a flair), Ad (a username or tag), PR (pull request, personal record). At most 3
// pages also hold one real paid promoted post.
export default function forum({ page, id, img, slug }) {
  // ---------------------------------------------------------------- f1 en, link aggregator, flairs + one paid
  {
    const posts = [
      ['Sponsored rider', 'velo_kat', 'Finally signed with a local shop team: they cover tyres and entry fees. AMA about what “sponsored” means at amateur level', 412, 88],
      ['Promoted', 'mod_bridgetown', 'Weekly no-stupid-questions thread: ask anything about fit, gearing or maintenance', 96, 211],
      ['', 'gravelgran', 'Rode my first 200 km at 61. Slow, wet, happy.', 2304, 143],
      ['Discussion', 'Ad', 'Is it worth replacing 105 mechanical with electronic on a 2019 frame?', 57, 74],
      ['Boosted', 'trackstand_tom', 'Club ride route for Saturday, now with the bridge closure detour (mods boosted for visibility)', 38, 12],
    ];
    const units = posts.map((p) => `<div class="pst" id="${id()}"><div class="vt">▲<b>${p[3]}</b>▼</div><div>${p[0] ? `<span class="fl">${p[0]}</span>` : ''}<a class="ttl" href="/r/cyclingcafe/comments/${slug(p[2]).slice(0, 30)}">${p[2]}</a><div class="meta">u/${p[1]} · ${p[4]} comments · share</div></div></div>`);
    units.splice(3, 0, `<div class="pst prm" id="${id(true)}"><div class="vt">▲<b>·</b>▼</div><div><div class="meta">u/Corvan_Cycling · <span class="prl">Promoted</span></div><a class="ttl" href="https://corvan-cycling.example/winter?utm_source=feed&amp;utm_campaign=promo">Winter kit that actually keeps you dry. 25% off thermal jackets this week.</a>${img(420, 220, 'Corvan winter')}<a class="cta" href="https://corvan-cycling.example/winter?utm_source=feed&amp;utm_campaign=promo">Shop now</a></div></div>`);
    page('forum', 'fo-cyclingcafe-flairs-en', 'en', 'r/cyclingcafe · hot',
      `body{font:14px/1.4 "Noto Sans",Arial,sans-serif;background:#dae0e6;color:#1c1c1c}.bar{background:#fff;padding:10px 20px;border-bottom:1px solid #ccc}.feed{max-width:740px;margin:16px auto}.pst{display:flex;gap:10px;background:#fff;border:1px solid #ccc;border-radius:4px;margin-bottom:10px;padding:8px}.vt{display:flex;flex-direction:column;align-items:center;width:40px;color:#878a8c}.fl{background:#0079d3;color:#fff;border-radius:10px;padding:1px 8px;font-size:12px;margin-right:6px}.ttl{font-size:18px;color:#222;text-decoration:none;font-weight:500}.meta{font-size:12px;color:#787c7e;margin-top:4px}.prl{color:#0079d3}.cta{display:inline-block;border:1px solid #0079d3;border-radius:16px;padding:3px 14px;margin-top:6px}`,
      `<div class="bar">r/cyclingcafe · 412k members</div><div class="feed">${units.join('')}</div>`);
  }

  // ---------------------------------------------------------------- f2 en, Q&A about detecting labels (no ads)
  {
    const ans = [
      ['Accepted', 'heuristic_hen', 'Don’t match the text “Sponsored” alone. Plenty of pages contain it as content: glossaries, a flair, a changelog line. Check what the label is attached to and whether the link leaves the site.', 41],
      ['', 'dom_walker', 'Some networks render the label as <code>::before</code> content or split it into spans like <code>S</code><code>pon</code><code>sored</code>. Use <code>innerText</code> after layout, not <code>textContent</code>.', 17],
      ['', 'Ad_Kowalski', 'Note that “Ad” is also an ordinary username prefix (hi). We had a filter that hid my profile card on three forums.', 9],
    ];
    page('forum', 'fo-qa-detect-label-en', 'en', 'How do I reliably detect a “Sponsored” label in a feed card? · DevAnswers',
      `body{font:14px/1.5 Arial,sans-serif;background:#fff;color:#232629}.tb{background:#f8f9f9;border-top:3px solid #f48225;padding:10px 24px;border-bottom:1px solid #d6d9dc}.q{max-width:860px;margin:18px auto;padding:0 20px}.q h1{font-size:24px;font-weight:400}.tags a{background:#e1ecf4;color:#39739d;padding:2px 6px;border-radius:3px;font-size:12px;margin-right:4px;text-decoration:none}.ans{display:flex;gap:16px;border-top:1px solid #e3e6e8;padding:16px 0}.sc{width:50px;text-align:center;font-size:20px;color:#6a737c}.acc{color:#2f6f44;font-size:12px;display:block}code{background:#e3e6e8;padding:1px 4px;border-radius:3px}.by{font-size:12px;color:#6a737c;text-align:right}`,
      `<div class="tb">DevAnswers</div><div class="q"><h1>How do I reliably detect a “Sponsored” label in a feed card?</h1><div id="${id()}"><p>I’m writing a userscript that hides promoted posts. Matching the word “Sponsored” hides half the timeline including posts that just talk about sponsorship. What’s a better signal?</p><div class="tags"><a href="/tags/ads">ads</a><a href="/tags/sponsored">sponsored</a><a href="/tags/dom">dom</a><a href="/tags/userscript">userscript</a></div><p class="by">asked 3 days ago by quiet_feed</p></div><h2>${ans.length} Answers</h2>${ans.map((a) => `<div class="ans" id="${id()}"><div class="sc">${a[3]}${a[0] ? `<span class="acc">✓ ${a[0]}</span>` : ''}</div><div><p>${a[2]}</p><p class="by">answered by ${a[1]}</p></div></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- f3 de, "Anzeige" = police report (no ads)
  {
    const msgs = [
      ['Werbung_Micha', 'Mitglied', 'Hallo zusammen, mir wurde am Bahnhof das Fahrrad geklaut. Lohnt sich eine Anzeige bei der Polizei überhaupt, oder ist das sinnlos?'],
      ['RadelRita', 'Moderatorin', 'Unbedingt Anzeige erstatten! Ohne Aktenzeichen zahlt die Hausratversicherung nicht. Rahmennummer mitbringen.'],
      ['kettenblatt', 'Mitglied', 'Ich habe die Anzeige online gemacht, ging in 10 Minuten. Bei mir kam das Rad nach 5 Wochen sogar zurück.'],
      ['Werbung_Micha', 'Mitglied', 'Danke! Anzeige ist raus, Aktenzeichen habe ich. Die Versicherung sagt, sie braucht noch den Kaufbeleg.'],
    ];
    page('forum', 'fo-anzeige-erstattet-de', 'de', 'Fahrrad geklaut – Anzeige erstatten? · Radforum Rhein-Main',
      `body{font:13px/1.5 Verdana,Geneva,sans-serif;background:#e9ecef;color:#222}.fh{background:#105289;color:#fff;padding:14px 20px;font-size:18px}.crumb{padding:8px 20px;font-size:12px}.th{max-width:960px;margin:0 auto}.beitrag{display:grid;grid-template-columns:160px 1fr;background:#fff;border:1px solid #c7d0d8;margin-bottom:6px}.autor{background:#ecf1f3;padding:10px;font-size:12px}.autor b{display:block;color:#105289}.txt{padding:10px 14px}.rang{color:#777}`,
      `<div class="fh">Radforum Rhein-Main</div><div class="crumb">Forum › Recht &amp; Versicherung › Fahrrad geklaut – Anzeige erstatten?</div><div class="th">${msgs.map((m) => `<div class="beitrag" id="${id()}"><div class="autor"><b>${m[0]}</b><span class="rang">${m[1]}</span></div><div class="txt">${m[2]}</div></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- f4 en, code forum discussions with PR chips (no ads)
  {
    const items = [
      ['PR', 'Add Polish translations for the settings screen', 'by mkowal · #2231 · 4 reviews'],
      ['Promoted', 'RFC: move the filter compiler to WebAssembly', 'by maintainers · promoted to Announcements'],
      ['PR', 'Fix race when two tabs reload the ruleset at once', 'by lindqvist · #2229 · needs rebase'],
      ['Boosted', 'Call for testers: 4.0 beta on Firefox Android', 'boosted by 38 members'],
      ['Q&A', 'Why does the “Ad” column show zero on some sites?', 'answered by staff'],
      ['Sponsored', 'Sponsored work: accessibility audit funded by the Open Access Fund', 'by foundation · grant report'],
    ];
    page('forum', 'fo-discussions-pr-chips-en', 'en', 'Discussions · lantern-filter/lantern',
      `body{font:14px/1.5 system-ui,sans-serif;background:#0d1117;color:#e6edf3}.hd{padding:16px 32px;border-bottom:1px solid #30363d}.lst{max-width:960px;margin:20px auto;border:1px solid #30363d;border-radius:6px}.it{display:flex;gap:12px;padding:12px 16px;border-top:1px solid #21262d;align-items:center}.it:first-child{border-top:0}.lb{font-size:12px;border:1px solid #3d444d;border-radius:2em;padding:0 8px;color:#9198a1;white-space:nowrap}.it a{color:#e6edf3;font-weight:600;text-decoration:none}.sub{color:#9198a1;font-size:12px}`,
      `<div class="hd">lantern-filter / lantern · Discussions</div><div class="lst">${items.map((x) => `<div class="it" id="${id()}"><span class="lb">${x[0]}</span><div><a href="/lantern-filter/lantern/discussions/${slug(x[1]).slice(0, 24)}">${x[1]}</a><div class="sub">${x[2]}</div></div></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- f5 en, running club feed with PR and Boosted (no ads)
  {
    const acts = [
      ['Hannah O.', 'Morning 10K', '41:52', 'PR', 'New 10K PR by 38 seconds!'],
      ['Club Admin', 'Parkrun results', '—', 'Promoted', 'Pinned to the club page: this week’s volunteer rota.'],
      ['Dev P.', 'Long run, canal loop', '1:48:10', '', 'Legs heavy, head clear.'],
      ['Marta S.', 'Track session 6×800', '2:51 avg', 'PR', '800 m PR on rep five, no idea how.'],
      ['Joe K.', 'Recovery jog', '32:05', 'Boosted', '14 kudos boosted this to the weekly highlights.'],
    ];
    page('forum', 'fo-runclub-prs-en', 'en', 'Riverside Harriers · Club activity',
      `body{font:15px/1.45 "Helvetica Neue",Arial,sans-serif;background:#f7f7fa;color:#242428}.top{background:#fc5200;color:#fff;padding:12px 22px;font-weight:700}.col{max-width:620px;margin:18px auto}.act{background:#fff;border-radius:6px;padding:14px 16px;margin-bottom:12px;box-shadow:0 1px 2px #0002}.who{display:flex;gap:10px;align-items:center}.who img{border-radius:50%}.badge{margin-left:auto;background:#ffe9dd;color:#b03a00;font-size:12px;font-weight:700;padding:2px 8px;border-radius:4px}.stat{font-size:22px;font-weight:300}`,
      `<div class="top">Riverside Harriers</div><div class="col">${acts.map((a) => `<div class="act" id="${id()}"><div class="who">${img(36, 36, a[0][0])}<b>${a[0]}</b>${a[3] ? `<span class="badge">${a[3]}</span>` : ''}</div><h3>${a[1]}</h3><div class="stat">${a[2]}</div><p>${a[4]}</p></div>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- f6 es, climbing forum + one paid
  {
    const hilos = [
      ['Ad', 'Patrocinado', '¿Alguien ha probado los pies de gato nuevos? Mi marca me los ha mandado para probar y quiero opiniones sinceras de otros.', 23],
      ['escaladora_vk', '', 'Vías de 6a en Siurana para el puente de diciembre, ¿recomendaciones?', 41],
      ['moderación', 'Destacado', 'Normas del foro: cómo indicar si un material te lo ha regalado una marca.', 5],
      ['Ad', '', 'Respondo a lo de ayer: Ad es por Adrián, no soy un bot de publicidad 😂', 12],
    ];
    const u = hilos.map((t) => `<li class="hilo" id="${id()}"><span class="usr">${t[0]}</span>${t[1] ? `<span class="etq">${t[1]}</span>` : ''}<p>${t[2]}</p><span class="rsp">${t[3]} respuestas</span></li>`);
    u.splice(2, 0, `<li class="hilo pag" id="${id(true)}"><span class="usr">Vertix Climbing</span><span class="etq ps">Patrocinado</span><p><a href="https://vertix-climbing.example/es/arneses?utm_source=foro&amp;utm_medium=hilo_patrocinado">Arnés Vertix Aero: 290 g y cuatro portamateriales. Envío gratis hasta el domingo.</a></p>${img(360, 160, 'Vertix Aero')}</li>`);
    page('forum', 'fo-escalada-patrocinado-es', 'es', 'Foro Escalada Libre · Material',
      `body{font:15px/1.5 Tahoma,sans-serif;background:#f2efe9;color:#2d2a26}.cb{background:#5b3a29;color:#fff;padding:12px 20px}.lst{list-style:none;max-width:800px;margin:16px auto;padding:0}.hilo{background:#fff;padding:12px 16px;margin-bottom:8px;border-left:4px solid #c08552}.usr{font-weight:700;margin-right:8px}.etq{background:#f3d9c0;font-size:11px;padding:1px 7px;border-radius:3px}.ps{background:#dcecff}.rsp{font-size:12px;color:#888}`,
      `<div class="cb">Escalada Libre · Foro · Material</div><ul class="lst">${u.join('')}</ul>`);
  }

  // ---------------------------------------------------------------- f7 fr, Q&A about declaring sponsored content (no ads)
  {
    const r = [
      ['Mis en avant par la modération', 'Lea_Photo', 'Comment déclarer un contenu sponsorisé sur mon blog photo ? La marque m’a prêté un objectif deux semaines.'],
      ['', 'Juriste_Bénévole', 'Un prêt est une contrepartie. Ajoutez « Partenariat rémunéré » ou « Collaboration commerciale » en haut de l’article, pas seulement en bas.'],
      ['', 'Pub', 'Je m’appelle vraiment Pub (diminutif de Publius, merci mes parents). Mon avis : la mention « Sponsorisé » seule suffit sur Instagram.'],
      ['Meilleure réponse', 'Lea_Photo', 'Merci à tous, j’ai mis la mention en tête et j’ai précisé que la marque n’a pas relu l’article.'],
    ];
    page('forum', 'fo-question-sponsorise-fr', 'fr', 'Comment déclarer un contenu sponsorisé ? · Entraide Blogueurs',
      `body{font:15px/1.6 "Segoe UI",sans-serif;background:#fdfdfd;color:#262626}.ent{padding:14px 24px;background:#6a4c93;color:#fff}.fil{max-width:780px;margin:18px auto}.rep{border:1px solid #e1dbe8;border-radius:8px;padding:12px 16px;margin-bottom:10px}.rep header{display:flex;gap:10px;align-items:center;font-size:13px}.pastille{background:#efe7f7;color:#6a4c93;border-radius:12px;padding:1px 9px}`,
      `<div class="ent">Entraide Blogueurs</div><div class="fil">${r.map((x) => `<article class="rep" id="${id()}"><header><b>${x[1]}</b>${x[0] ? `<span class="pastille">${x[0]}</span>` : ''}</header><p>${x[2]}</p></article>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- f8 ja, job-hunting board, 自己PR (no ads)
  {
    const res = [
      ['名無しの就活生', '自己PRって何文字くらいが普通？ESだと400字指定が多い気がする'],
      ['広告志望', '広告代理店志望だけど、自己PRで「広告が好き」だけだと弱いって言われた'],
      ['PR担当OB', '広報（PR）の仕事は広告とは違うよ。メディアに記事として取り上げてもらうのが仕事'],
      ['名無しの就活生', '自己PRに部活の話ばっかり書いてる。アルバイトの話も入れたほうがいい？'],
      ['スポンサー営業', 'スポーツチームのスポンサー営業してます。質問あればどうぞ'],
    ];
    page('forum', 'fo-shukatsu-jikopr-ja', 'ja', '【就活】自己PRの書き方スレ Part12',
      `body{font:14px/1.6 "MS PGothic","Hiragino Kaku Gothic ProN",sans-serif;background:#efefef;color:#000}.ttl{color:#c00;font-size:18px;padding:10px 16px}.res{padding:6px 16px}.res dt{font-size:13px}.res dt b{color:#228b22}.res dd{margin:2px 0 12px 24px}`,
      `<div class="ttl">【就活】自己PRの書き方スレ Part12</div><dl class="res">${res.map((r, k) => `<div id="${id()}"><dt>${k + 1} ：<b>${r[0]}</b>：2026/12/0${k + 1}(水) 2${k}:1${k}:0${k}</dt><dd>${r[1]}</dd></div>`).join('')}</dl>`);
  }

  // ---------------------------------------------------------------- f9 en, federated social timeline, boosts + one paid
  {
    const toots = [
      ['@nadia@harbour.example', 'Boosted by @ferns', 'Ad astra per aspera. Got my first image of the Orion nebula from the balcony tonight.'],
      ['@oak@typeset.example', '', 'Reminder: our letterpress open day is Saturday. Not sponsored by anyone, just us and too much ink.'],
      ['@ad@lowtide.example', '', 'Yes my handle is @ad. I registered it in 2017 and I regret it every time someone’s filter hides me.'],
      ['@kim@harbour.example', 'Boosted by @nadia', 'Year 1 AD did not have a year 0 before it, which is why the millennium argument will never die.'],
    ];
    const u = toots.map((t) => `<article class="toot" id="${id()}">${t[1] ? `<div class="bst">↻ ${t[1]}</div>` : ''}<b>${t[0]}</b><p>${t[2]}</p></article>`);
    u.splice(2, 0, `<article class="toot spn" id="${id(true)}"><b>Larkspur Bank</b> <span class="sl">Sponsored</span><p>Open a savings pot in two minutes and get 4.1% AER. <a href="https://larkspur-bank.example/save?src=timeline">Learn more</a></p>${img(400, 200, 'Larkspur savings')}</article>`);
    page('forum', 'fo-timeline-boosts-en', 'en', 'Home · harbour.example',
      `body{font:15px/1.5 system-ui,sans-serif;background:#191b22;color:#fff}.col{max-width:600px;margin:0 auto;border-left:1px solid #393f4f;border-right:1px solid #393f4f}.toot{padding:14px 16px;border-bottom:1px solid #393f4f}.bst{font-size:13px;color:#9baec8;margin-bottom:4px}.toot b{color:#d9e1e8}.sl{font-size:12px;color:#9baec8;border:1px solid #606984;border-radius:4px;padding:0 5px}.toot a{color:#8c8dff}`,
      `<div class="col">${u.join('')}</div>`);
  }

  // ---------------------------------------------------------------- f10 pl, forum about TV ads (no ads)
  {
    const p = [
      ['Promowany przez moderację', 'Reklama_TV_fan', 'Najgorsza reklama tego roku? Dla mnie ta z gadającym czajnikiem.'],
      ['', 'Kasia_W', 'Zgadzam się. Ale reklama z babcią i pierogami była naprawdę urocza.'],
      ['', 'Sponsor', 'Nick mam od drużyny, w której grałem. Z reklamami nie mam nic wspólnego :)'],
      ['', 'Tomek88', 'Najbardziej irytują mnie przerwy reklamowe w środku filmu, co 12 minut.'],
    ];
    page('forum', 'fo-reklamy-tv-pl', 'pl', 'Najgorsza reklama 2026? · Forum Telewizja',
      `body{font:14px/1.55 Arial,sans-serif;background:#fff;color:#222}.nag{background:#c4161c;color:#fff;padding:12px 20px;font-weight:bold}.wpisy{max-width:820px;margin:14px auto}.wpis{border-bottom:1px solid #ddd;padding:12px 0}.znak{display:inline-block;background:#c4161c;color:#fff;font-size:11px;padding:1px 6px;margin-left:6px}`,
      `<div class="nag">Forum Telewizja</div><div class="wpisy"><h1>Najgorsza reklama 2026?</h1>${p.map((x) => `<div class="wpis" id="${id()}"><b>${x[1]}</b>${x[0] ? `<span class="znak">${x[0]}</span>` : ''}<p>${x[2]}</p></div>`).join('')}</div>`);
  }
}
