/** The label gate's feature list (src/content/gate.ts computes them; training/gate reads this file). */
export const GATE_NAMES = [
  'g_src', 'g_strong', 'g_word', 'g_wordLang', 'g_pageLang', 'g_langMatch', 'g_labelLen', 'g_labelUpper', 'g_attr', 'g_elTextRatio', 'g_blockExtra',
  'g_inLink', 'g_linkLeaves', 'g_linkExtra', 'g_linkTrack', 'g_inHeading', 'g_headingExtra', 'g_highlight', 'g_inQuery', 'g_inTitle', 'g_inPath',
  'g_font', 'g_fontWeight', 'g_badgeBg', 'g_badgeBox', 'g_upperCss', 'g_labelArea', 'g_relX', 'g_relY', 'g_vetoed', 'g_sameWordOnPage', 'g_inNav',
  'u_tag', 'u_inTable', 'u_inDl', 'u_inLi', 'u_inAside', 'u_inFooter', 'u_inHeader', 'u_inMain', 'u_w', 'u_h', 'u_area', 'u_adSize', 'u_textLen', 'u_links',
  'u_offHosts', 'u_sitePages', 'u_trackShare', 'u_images', 'u_frameShare', 'u_frameOff', 'u_frameTitled', 'u_media', 'u_headings', 'u_paras', 'u_avatar',
  'u_version', 'u_date', 'u_buttons', 'u_inputs', 'u_repeated', 'u_ownerShare',
  'pl_iframe', 'pl_adName', 'pl_emptySlot', 'pl_declared', 'pl_offsiteShare', 'pl_peers', 'pl_peersWithWord', 'pl_fieldChecked', 'pl_fieldWords', 'pl_fieldSame',
  'pl_textBefore', 'pl_longParagraph', 'pl_plainText', 'pl_stories', 'pl_runsOn', 'pl_endsPhrase', 'pl_userCard', 'pl_overMedia', 'pl_initials', 'pl_sponsorWall',
  'p_iframes', 'p_offsiteFrames', 'p_elements', 'p_search',
];
export const GATE_VERSION = 'g1';
