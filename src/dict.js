// Consulta a dicionários de português.
// `api(source, word)` busca o JSON bruto: 'wiki' (Wikcionário),
// 'da' (Dicionário Aberto) ou 'near' (palavras parecidas no Dicionário Aberto).

const WIKI_SKIP = /^(Tradu|Ver também|Ligaç|Anagrama|Pronúncia|Referências|No Wikcionário|Na Wikipédia|Galeria|Cognatos|Descendentes|Notas)/i;
const LEMMA_RE = /\b(?:de|verbo)\s+(\p{L}[\p{L}-]*)\s*\.?$/u;

/** Limpa o texto selecionado no PDF: junta hifenização de fim de linha e tira pontuação das pontas. */
export function cleanSelection(text) {
  return text
    .replace(/­/g, '')
    .replace(/-\s*\n\s*/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .trim();
}

export function parseWiki(json) {
  const page = Object.values(json?.query?.pages ?? {})[0];
  if (!page || !page.extract) return null;

  const langs = page.extract.split(/^= (.+?) =$/m);
  const idx = langs.findIndex((s, i) => i % 2 === 1 && s.trim() === 'Português');
  if (idx === -1) return null;

  const parts = langs[idx + 1].split(/^(={2,5}) (.+?) \1$/m);
  const sections = [];
  const lemmas = [];
  let skipLevel = Infinity;
  for (let i = 1; i < parts.length; i += 3) {
    const level = parts[i].length;
    const title = parts[i + 1].trim();
    if (level > skipLevel) continue;
    if (WIKI_SKIP.test(title)) { skipLevel = level; continue; }
    skipLevel = Infinity;
    const lines = parts[i + 2].split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    sections.push({ title, lines });
    if (/^Forma/i.test(title)) {
      for (const line of lines) {
        const m = line.match(LEMMA_RE);
        if (m) lemmas.push(m[1].toLowerCase());
      }
    }
  }
  if (!sections.length) return null;
  return {
    source: 'Wikcionário',
    word: page.title,
    url: 'https://pt.wiktionary.org/wiki/' + encodeURIComponent(page.title),
    sections,
    lemmas: [...new Set(lemmas)],
  };
}

const decodeXml = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
  return m ? decodeXml(m[1].replace(/<[^>]+>/g, '')).trim() : '';
};

export function parseDA(json, word) {
  if (!Array.isArray(json) || !json.length) return null;
  const sections = [];
  for (const item of json) {
    const xml = item.xml ?? '';
    const orth = tag(xml, 'orth') || item.word || word;
    const lines = [];
    let gram = '';
    for (const m of xml.matchAll(/<sense[^>]*>([\s\S]*?)<\/sense>/g)) {
      const g = tag(m[1], 'gramGrp');
      if (g && !gram) gram = g;
      lines.push(...tag(m[1], 'def').split('\n').map((l) => l.trim()).filter(Boolean));
    }
    const etym = tag(xml, 'etym');
    if (etym) lines.push('Etimologia: ' + etym);
    if (lines.length) sections.push({ title: gram ? `${orth} — ${gram}` : orth, lines });
  }
  if (!sections.length) return null;
  return {
    source: 'Dicionário Aberto',
    word,
    url: 'https://dicionario-aberto.net/search/' + encodeURIComponent(word),
    sections,
    lemmas: [],
  };
}

// Sufixo → terminações possíveis do lema. Só serve para gerar palpites,
// que são conferidos nos dicionários antes de aparecerem.
const SUFFIX_RULES = [
  ['íssimo', ['o']], ['íssima', ['o']], ['mente', ['', 'o']],
  ['zinho', ['']], ['zinha', ['']], ['inho', ['o']], ['inha', ['a']],
  ['ações', ['ação']], ['ões', ['ão']], ['ães', ['ão']], ['ãos', ['ão']],
  ['ando', ['ar']], ['endo', ['er']], ['indo', ['ir']],
  ['ados', ['ar', 'ado']], ['adas', ['ar', 'ado']], ['ado', ['ar']], ['ada', ['ar', 'ado']],
  ['idos', ['er', 'ir', 'ido']], ['idas', ['er', 'ir', 'ido']], ['ido', ['er', 'ir']], ['ida', ['er', 'ir', 'ido']],
  ['aram', ['ar']], ['eram', ['er']], ['iram', ['ir']],
  ['avam', ['ar']], ['ava', ['ar']], ['iam', ['er', 'ir']], ['ia', ['er', 'ir']],
  ['asse', ['ar']], ['esse', ['er']], ['isse', ['ir']],
  ['amos', ['ar']], ['emos', ['er', 'ar']], ['imos', ['ir']],
  ['arão', ['ar']], ['erão', ['er']], ['irão', ['ir']],
  ['aria', ['ar']], ['eria', ['er']], ['iria', ['ir']],
  ['ará', ['ar']], ['erá', ['er']], ['irá', ['ir']],
  ['ou', ['ar']], ['eu', ['er']], ['iu', ['ir']], ['ei', ['ar']],
  ['ais', ['al']], ['éis', ['el']], ['eis', ['el', 'il']], ['óis', ['ol']],
  ['res', ['r']], ['zes', ['z']], ['ns', ['m']],
  ['am', ['ar']], ['em', ['er', 'ir', 'ar']],
  ['as', ['a', 'o', 'ar']], ['os', ['o']], ['es', ['e', '', 'er']], ['s', ['']],
  ['a', ['o', 'ar']], ['e', ['er', 'ir', 'ar']], ['o', ['ar', 'er', 'ir']], ['i', ['er', 'ir']],
];

export function lemmaCandidates(word) {
  const out = [];
  for (const [suffix, endings] of SUFFIX_RULES) {
    if (!word.endsWith(suffix) || word.length - suffix.length < 2) continue;
    const stem = word.slice(0, -suffix.length);
    for (const e of endings) out.push(stem + e);
  }
  return [...new Set(out)].filter((c) => c !== word);
}

async function direct(word, api, errors, { wiki = true } = {}) {
  const get = async (source, parse) => {
    try {
      return parse(await api(source, word), word);
    } catch (err) {
      errors.push(err);
      return null;
    }
  };
  const found = await Promise.all([wiki ? get('wiki', parseWiki) : null, get('da', parseDA)]);
  return found.filter(Boolean);
}

/**
 * Procura `query` nos dicionários. Devolve:
 *  - entries: verbetes da própria palavra
 *  - related: verbetes da forma base (ex.: "casas" → "casa"), quando a palavra é flexionada
 *  - suggestions: palavras parecidas, quando nada foi encontrado
 */
export async function lookup(query, api) {
  const errors = [];
  const word = query.toLowerCase();

  let entries = await direct(word, api, errors);
  if (!entries.length && query !== word) entries = await direct(query, api, errors);

  const guessing = !entries.length;
  const lemmas = guessing
    ? lemmaCandidates(word).slice(0, 8)
    : [...new Set(entries.flatMap((e) => e.lemmas))].filter((l) => l !== word).slice(0, 3);

  const related = (await Promise.all(
    // Palpites só vão ao Dicionário Aberto, para não estourar o limite do Wikcionário.
    lemmas.map(async (l) => ({ word: l, entries: await direct(l, api, errors, { wiki: !guessing }) })),
  )).filter((r) => r.entries.length).slice(0, 3);

  let suggestions = [];
  if (guessing && !related.length) {
    try {
      const near = await api('near', word);
      if (Array.isArray(near)) suggestions = near.filter((s) => s !== word).slice(0, 10);
    } catch (err) {
      errors.push(err);
    }
  }

  const found = entries.length || related.length || suggestions.length;
  return { query, entries, related, suggestions, guessed: guessing, failed: !found && errors.length > 0 };
}
