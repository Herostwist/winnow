// Kind "glossary": term cards and rows that define advertising words. All negative.
export default function glossary({ page, id, img, slug }) {
  // ---------------------------------------------------------------- g1 en, <dl>
  {
    const terms = [
      ['Advertorial', 'A paid advertisement written and laid out to resemble an editorial article. Most press codes require it to carry a clear label such as “Advertisement” or “Sponsored”.'],
      ['Ad unit', 'A defined space on a page or in an app where an ad can be served, described by its size, position and the formats it accepts.'],
      ['Native ad', 'An ad that matches the look and feel of the surrounding content. In a news feed it looks like a story card; in search results it looks like a result.'],
      ['Promoted tweet', 'The former name for a post an advertiser paid to show to people who do not follow the account. The label read “Promoted” under the post.'],
      ['Sponsored content', 'Content paid for by a brand but produced by, or with, the publisher. Unlike an advertorial, the publisher usually keeps some editorial control.'],
      ['House ad', 'A publisher advertising its own products, such as a subscription offer, in its own ad slots. No money changes hands.'],
      ['Viewability', 'The share of served impressions that were actually on screen: for display, at least half the pixels for at least one continuous second.'],
      ['CPM', 'Cost per mille: the price an advertiser pays for one thousand impressions.'],
      ['Make-good', 'Free extra inventory a publisher gives when a campaign under-delivers on what was promised.'],
    ];
    page('glossary', 'gl-adops-dl-en', 'en', 'Ad operations glossary · Margin Notes',
      `body{font:17px/1.6 Charter,Georgia,serif;background:#fbfaf7;color:#222}.wrap{max-width:760px;margin:0 auto;padding:40px 24px}h1{font-size:36px;margin:0 0 4px}.lede{color:#555;margin:0 0 28px}dl{margin:0}dl>div{padding:14px 0;border-top:1px solid #e2ddd2}dt{font:700 19px/1.3 system-ui,sans-serif}dt a{color:#8a3b12;text-decoration:none}dd{margin:4px 0 0}.see{font-size:14px;color:#777}`,
      `<div class="wrap"><h1>Ad operations glossary</h1><p class="lede">Plain definitions for the words our readers ask about most. Updated November 2026.</p><dl>${terms.map((t) => `<div id="${id()}"><dt><a href="#${slug(t[0])}" name="${slug(t[0])}">${t[0]}</a></dt><dd>${t[1]}</dd></div>`).join('')}</dl><p class="see">Missing a term? Write to the desk at glossary@marginnotes.example.</p></div>`);
  }

  // ---------------------------------------------------------------- g2 de, table
  {
    const rows = [
      ['Anzeige', 'Bezahlte Veröffentlichung in einem Medium. Muss nach Landespressegesetz mit dem Wort „Anzeige“ gekennzeichnet sein, wenn sie nicht schon durch Anordnung und Gestaltung als Werbung erkennbar ist.', '§ 10 LPG'],
      ['Werbung', 'Jede Äußerung bei der Ausübung eines Gewerbes mit dem Ziel, den Absatz von Waren oder Dienstleistungen zu fördern.', 'Art. 2 RL 2006/114/EG'],
      ['Gesponsert', 'Hinweis, dass ein Dritter einen Beitrag finanziell unterstützt hat. Im Rundfunk gilt dafür die Pflicht zum Sponsorhinweis am Anfang oder Ende.', '§ 10 MStV'],
      ['Schleichwerbung', 'Die nicht gekennzeichnete Erwähnung oder Darstellung von Waren oder Marken in redaktionellen Inhalten, wenn sie zu Werbezwecken erfolgt. Unzulässig.', '§ 8 Abs. 7 MStV'],
      ['Produktplatzierung', 'Gekennzeichnete Darstellung von Produkten gegen Entgelt. Hinweis „Unterstützt durch Produktplatzierung“ zu Beginn und Ende der Sendung.', '§ 8 Abs. 7 MStV'],
      ['Advertorial', 'Werbetext in redaktioneller Aufmachung. Im deutschen Presserecht als „Anzeige“ zu kennzeichnen; „Sponsored Post“ reicht nach überwiegender Ansicht nicht.', 'Ziffer 7 Pressekodex'],
      ['Trennungsgebot', 'Grundsatz, dass redaktionelle Inhalte und Werbung klar voneinander getrennt sein müssen.', 'Ziffer 7 Pressekodex'],
    ];
    page('glossary', 'gl-medienrecht-table-de', 'de', 'Medienrecht-Lexikon: Kennzeichnung von Werbung',
      `body{font:15px/1.55 "Source Sans 3",Arial,sans-serif;color:#1d1d1b;background:#fff}header{background:#003a5d;color:#fff;padding:16px 28px;font-size:20px}main{max-width:1000px;margin:0 auto;padding:26px}table{width:100%;border-collapse:collapse}th{text-align:left;background:#e8eef2;padding:8px 10px;font-size:13px;text-transform:uppercase;letter-spacing:.04em}td{padding:10px;border-bottom:1px solid #d5dde2;vertical-align:top}td.b{font-weight:700;width:180px}td.q{font-size:13px;color:#56656f;white-space:nowrap}.hint{background:#fff7d6;border:1px solid #e8d48a;padding:10px 14px;margin-top:20px;font-size:14px}`,
      `<header>Institut für Medienrecht · Lexikon</header><main><h1>Kennzeichnung von Werbung: Begriffe</h1><p>Kurzdefinitionen für Studierende des Moduls Medienrecht II. Keine Rechtsberatung.</p><table><thead><tr><th>Begriff</th><th>Bedeutung</th><th>Quelle</th></tr></thead><tbody>${rows.map((r) => `<tr id="${id()}"><td class="b">${r[0]}</td><td>${r[1]}</td><td class="q">${r[2]}</td></tr>`).join('')}</tbody></table><p class="hint" id="${id()}">Klausurtipp: Die Kennzeichnung „Anzeige“ ist im Print der sichere Standard. Englische Begriffe wie „Sponsored“ oder „Promoted“ sind umstritten.</p></main>`);
  }

  // ---------------------------------------------------------------- g3 fr, div cards
  {
    const cards = [
      ['Publicité', 'nom féminin', 'Ensemble des moyens employés pour faire connaître une entreprise ou un produit. Par extension, un message publicitaire précis.', 'Une publicité pleine page dans le quotidien.'],
      ['Sponsorisé', 'adjectif', 'Se dit d’un contenu financé par un annonceur. Sur les réseaux sociaux, la mention « Sponsorisé » signale une publication payante.', 'Un post sponsorisé apparaît dans le fil d’actualité.'],
      ['Publi-reportage', 'nom masculin', 'Publicité rédigée sous la forme d’un article de presse. Doit porter la mention « Publireportage » ou « Communiqué ».', 'Le magazine a publié un publi-reportage sur les vins du Jura.'],
      ['Contenu de marque', 'nom masculin', 'Contenu produit à l’initiative d’une marque qui cherche à informer ou divertir plutôt qu’à vendre directement.', 'Le podcast est un contenu de marque d’une banque.'],
      ['Partenariat rémunéré', 'locution', 'Mention imposée depuis 2023 aux influenceurs lorsqu’ils reçoivent une contrepartie, financière ou en nature.', '« Collaboration commerciale » est une variante acceptée.'],
      ['Annonceur', 'nom masculin', 'Entreprise ou organisme qui paie pour diffuser un message publicitaire.', 'L’annonceur valide la maquette avant diffusion.'],
    ];
    page('glossary', 'gl-lexique-cards-fr', 'fr', 'Lexique du marketing digital · Le Petit Média',
      `body{font:16px/1.5 "Helvetica Neue",Helvetica,sans-serif;background:#eef1f5;color:#1a1f2b}.top{display:flex;justify-content:space-between;padding:14px 30px;background:#fff;border-bottom:1px solid #d9dde4}.top b{color:#d1495b}.lx{max-width:1100px;margin:30px auto;padding:0 20px}.lx h1{font-weight:300;font-size:34px}.mots{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:16px}.mot{background:#fff;border-radius:12px;padding:18px;box-shadow:0 1px 3px #0001}.mot h2{margin:0;font-size:22px;color:#d1495b}.mot i{color:#6d7685;font-size:13px}.mot p{margin:8px 0}.ex{font-style:italic;color:#4a5262;border-left:3px solid #d1495b;padding-left:10px}`,
      `<div class="top"><b>Le Petit Média</b><span>Lexique · Formation · Newsletter</span></div><div class="lx"><h1>Lexique du marketing digital</h1><p>Les mots de la pub, expliqués simplement. Classés par ordre d’usage.</p><div class="mots">${cards.map((c) => `<section class="mot" id="${id()}"><h2>${c[0]}</h2><i>${c[1]}</i><p>${c[2]}</p><p class="ex">${c[3]}</p></section>`).join('')}</div></div>`);
  }

  // ---------------------------------------------------------------- g4 es, accordion
  {
    const qs = [
      ['¿Qué significa «Publicidad» encima de una noticia?', 'Que el espacio ha sido pagado por un anunciante. La Ley General de Publicidad obliga a que el público pueda distinguirlo del contenido informativo.'],
      ['¿Qué es un contenido «Patrocinado»?', 'Un contenido que una marca financia total o parcialmente. Puede estar redactado por el propio medio, pero la marca suele aprobar el enfoque.'],
      ['¿Y un publirreportaje?', 'Un anuncio con apariencia de reportaje periodístico. Debe llevar la palabra «Publirreportaje» o «Publicidad» de forma visible.'],
      ['¿Qué es un anuncio nativo?', 'Un anuncio integrado en el diseño de la página, por ejemplo una tarjeta en el listado de noticias con la etiqueta «Patrocinado».'],
      ['¿Qué es el «Branded content»?', 'Contenido de marca: historias, vídeos o pódcasts que una empresa produce para conectar con su público sin hablar directamente del producto.'],
      ['¿Qué significa «Promocionado» en las redes sociales?', 'Que una publicación ha recibido un impulso de pago para llegar a más personas que las que siguen a la cuenta.'],
    ];
    page('glossary', 'gl-preguntas-accordion-es', 'es', 'Glosario de publicidad: preguntas frecuentes · Defensa del Lector',
      `body{font:16px/1.6 Lora,Georgia,serif;background:#fff;color:#2b2b2b}.cab{border-bottom:4px solid #0a7c6e;padding:20px 26px;font:700 22px system-ui}.cuerpo{max-width:720px;margin:0 auto;padding:24px}details{border:1px solid #cfe3df;border-radius:6px;margin:10px 0;padding:0 14px;background:#f6fbfa}summary{cursor:pointer;font:600 17px/1.4 system-ui;padding:12px 0;color:#0a5249}details p{margin:0 0 14px}.firma{color:#777;font-size:14px;margin-top:30px}`,
      `<div class="cab">Defensa del Lector</div><div class="cuerpo"><h1>Glosario: cómo leer las etiquetas de publicidad</h1><p>Muchos lectores nos preguntan qué significan las etiquetas que ven en la web. Aquí las explicamos.</p>${qs.map((q, k) => `<details id="${id()}"${k < 2 ? ' open' : ''}><summary>${q[0]}</summary><p>${q[1]}</p></details>`).join('')}<p class="firma">Defensora del Lector · 4 de diciembre de 2026</p></div>`);
  }

  // ---------------------------------------------------------------- g5 ja, kana index
  {
    const sec = [
      ['か行', [['記事広告（きじこうこく）', '編集記事の体裁をとった広告。媒体には「PR」「広告」「Sponsored」などの表記が求められる。'], ['広告（こうこく）', '商品やサービスを知らせるために、費用を払って媒体に掲載する告知。']]],
      ['さ行', [['ステマ（ステルスマーケティング）', '広告であることを隠して宣伝すること。2023年10月から景品表示法の不当表示として規制対象。'], ['スポンサー', '番組やイベントに資金を提供する企業。番組冒頭の「提供」表示が代表例。']]],
      ['た行', [['タイアップ', '媒体と広告主が共同で企画する広告。記事の末尾に「提供：〇〇」と表示されることが多い。']]],
      ['は行', [['PR表記（ぴーあーるひょうき）', '記事や投稿が広告であることを示す表記。「PR」「広告」「プロモーション」など。'], ['プロモーション', '販売促進活動全般。SNSでは有料で表示回数を増やす機能を指すこともある。']]],
    ];
    page('glossary', 'gl-yougo-kana-ja', 'ja', '広告用語集 | メディア研究ノート',
      `body{font:15px/1.8 "Hiragino Sans","Noto Sans JP",sans-serif;background:#fafafa;color:#333}.hd{background:#333;color:#fff;padding:12px 24px}.idx{display:flex;gap:6px;padding:14px 24px;background:#fff;border-bottom:1px solid #ddd}.idx a{border:1px solid #bbb;padding:2px 10px;border-radius:3px;color:#333;text-decoration:none;font-size:13px}.bd{max-width:820px;margin:0 auto;padding:20px}h2{border-left:6px solid #c0392b;padding-left:10px;font-size:18px;margin-top:28px}.yg{background:#fff;border:1px solid #e3e3e3;padding:12px 16px;margin:8px 0}.yg b{display:block;color:#c0392b}`,
      `<div class="hd">メディア研究ノート</div><nav class="idx">${['あ', 'か', 'さ', 'た', 'な', 'は', 'ま', 'や', 'ら', 'わ'].map((k) => `<a href="#g-${k}">${k}</a>`).join('')}</nav><div class="bd"><h1>広告用語集</h1><p>ゼミで扱う広告関連の用語をまとめました。</p>${sec.map((s) => `<h2>${s[0]}</h2>${s[1].map((t) => `<div class="yg" id="${id()}"><b>${t[0]}</b>${t[1]}</div>`).join('')}`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- g6 it, two tables with captions
  {
    const a = [
      ['Pubblicità', 'Comunicazione a pagamento per promuovere beni o servizi.'],
      ['Annuncio', 'Singolo messaggio pubblicitario; anche inserzione su un giornale.'],
      ['Sponsorizzato', 'Finanziato da uno sponsor. Sui social indica un post a pagamento.'],
    ];
    const b = [
      ['Publiredazionale', 'Articolo pubblicitario impaginato come un pezzo giornalistico. Va segnalato come «Informazione pubblicitaria».'],
      ['Contenuto sponsorizzato', 'Contenuto prodotto dalla testata e pagato da un marchio.'],
      ['Inserzionista', 'Chi acquista lo spazio pubblicitario.'],
      ['Concessionaria', 'Società che vende gli spazi pubblicitari per conto dell’editore.'],
    ];
    const tbl = (cap, rows) => `<table><caption>${cap}</caption>${rows.map((r) => `<tr id="${id()}"><th scope="row">${r[0]}</th><td>${r[1]}</td></tr>`).join('')}</table>`;
    page('glossary', 'gl-glossario-tables-it', 'it', 'Glossario della pubblicità · Scuola di giornalismo',
      `body{font:16px/1.5 "Palatino Linotype",Palatino,serif;background:#fffef9;color:#2e2a24}.testa{text-align:center;padding:26px 0 8px;border-bottom:1px solid #2e2a24;letter-spacing:.2em;text-transform:uppercase}.pg{max-width:780px;margin:0 auto;padding:20px}table{width:100%;border-collapse:collapse;margin:22px 0}caption{text-align:left;font:italic 20px Palatino,serif;padding-bottom:6px}th{text-align:left;width:220px;padding:8px;border-top:1px solid #cbbfa6;color:#7a2e1d}td{padding:8px;border-top:1px solid #cbbfa6}`,
      `<div class="testa">Scuola di giornalismo · Materiali</div><div class="pg"><h1>Glossario della pubblicità</h1><p>Termini per la lezione 6, «Pubblicità e deontologia». Da studiare prima dell’esercitazione.</p>${tbl('Termini di base', a)}${tbl('Formati ibridi', b)}</div>`);
  }

  // ---------------------------------------------------------------- g7 nl, A–Z with lists
  {
    const letters = {
      A: [['Advertentie', 'Betaalde boodschap in een krant, tijdschrift of op een website.'], ['Advertorial', 'Advertentie in de vorm van een redactioneel artikel.']],
      G: [['Gesponsord', 'Betaald door een derde partij. Volgens de Reclamecode moet dat duidelijk zichtbaar zijn.']],
      N: [['Native advertising', 'Reclame die qua vorm opgaat in de omringende inhoud.']],
      P: [['Promoted', 'Engelse term van sociale netwerken voor een bericht waarvoor is betaald om het meer bereik te geven.']],
      R: [['Reclame', 'Openbare aanprijzing van goederen, diensten of denkbeelden.'], ['Reclamecode Commissie', 'Zelfregulerend orgaan dat klachten over reclame behandelt.']],
    };
    page('glossary', 'gl-begrippen-az-nl', 'nl', 'Begrippenlijst reclame A–Z · Mediawijs',
      `body{font:16px/1.55 Verdana,sans-serif;background:#fff;color:#222}.balk{background:#ff7a00;color:#fff;padding:12px 22px;font-weight:700}.az{display:flex;flex-wrap:wrap;gap:4px;padding:12px 22px}.az span,.az a{width:28px;text-align:center;padding:4px 0;font-size:13px;background:#f2f2f2;color:#aaa}.az a{background:#ffe2c7;color:#222;text-decoration:none}.inh{max-width:760px;padding:10px 22px}.letter{font-size:40px;color:#ff7a00;margin:20px 0 0}ul.lijst{list-style:none;padding:0;margin:0}ul.lijst li{padding:8px 0;border-bottom:1px dotted #ccc}ul.lijst strong{margin-right:6px}`,
      `<div class="balk">Mediawijs · voor docenten</div><div class="az">${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => (letters[l] ? `<a href="#l${l}">${l}</a>` : `<span>${l}</span>`)).join('')}</div><div class="inh"><h1>Begrippenlijst reclame</h1>${Object.entries(letters).map(([l, ts]) => `<p class="letter" id="l${l}">${l}</p><ul class="lijst">${ts.map((t) => `<li id="${id()}"><strong>${t[0]}</strong>${t[1]}</li>`).join('')}</ul>`).join('')}</div>`);
  }

  // ---------------------------------------------------------------- g8 pt, bilingual dictionary rows
  {
    const pairs = [
      ['Anúncio', 'Ad, advertisement', 's.m.', 'O anúncio saiu na página três.'],
      ['Patrocinado', 'Sponsored', 'adj.', 'Conteúdo patrocinado por uma operadora.'],
      ['Publicidade', 'Advertising', 's.f.', 'Trabalho em publicidade há dez anos.'],
      ['Publieditorial', 'Advertorial', 's.m.', 'A revista identifica cada publieditorial no topo.'],
      ['Impulsionar', 'To boost (a post)', 'v.t.', 'Ela impulsionou a publicação por R$ 50.'],
      ['Anunciante', 'Advertiser', 's.2g.', 'O anunciante pediu nova arte.'],
      ['Merchandising', 'Product placement', 's.m.', 'A novela tem merchandising em quase todo capítulo.'],
    ];
    page('glossary', 'gl-dicionario-bilingue-pt', 'pt', 'Dicionário bilíngue de marketing: português–inglês',
      `body{font:15px/1.5 "Trebuchet MS",sans-serif;background:#f4f7f2;color:#253025}.top{padding:16px 24px;background:#2f6b3a;color:#fff;font-size:19px}.dic{max-width:900px;margin:20px auto;background:#fff;border:1px solid #cfdccb}.ln{display:grid;grid-template-columns:200px 200px 60px 1fr;gap:12px;padding:10px 16px;border-bottom:1px solid #e5ece3;align-items:baseline}.ln:nth-child(odd){background:#fafcf9}.pt{font-weight:700}.en{color:#2f6b3a}.cl{font-size:12px;color:#7d8a7b}.ex{font-style:italic;color:#4c5a4b}.head{font-size:12px;text-transform:uppercase;color:#7d8a7b;background:#eef3ec}`,
      `<div class="top">Dicionário bilíngue de marketing</div><div class="dic"><div class="ln head"><span>Português</span><span>English</span><span>Classe</span><span>Exemplo</span></div>${pairs.map((p) => `<div class="ln" id="${id()}"><span class="pt">${p[0]}</span><span class="en">${p[1]}</span><span class="cl">${p[2]}</span><span class="ex">${p[3]}</span></div>`).join('')}</div>`);
  }
}
