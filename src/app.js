import * as pdfjsLib from '../node_modules/pdfjs-dist/build/pdf.mjs';
import { cleanSelection, lookup } from './dict.js';

// O pdf_viewer.mjs espera encontrar a biblioteca em globalThis.pdfjsLib.
globalThis.pdfjsLib = pdfjsLib;
const { EventBus, PDFViewer, PDFLinkService, PDFFindController, FindState } = await import('../node_modules/pdfjs-dist/web/pdf_viewer.mjs');

const PDFJS = new URL('../node_modules/pdfjs-dist/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'build/pdf.worker.mjs';

const MAX_WORDS = 4;
const MAX_LINES = 8;
const MAX_RECENT = 12;

const $ = (id) => document.getElementById(id);
const api = window.api;

/* ---------- Visualizador ---------- */

const container = $('viewerContainer');
const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus });
const findController = new PDFFindController({ linkService, eventBus });
const pdfViewer = new PDFViewer({ container, viewer: $('viewer'), eventBus, linkService, findController });
linkService.setViewer(pdfViewer);

let pdfDoc = null;
let docPath = null;

async function openPdf({ path, name, data }) {
  const loading = pdfjsLib.getDocument({
    data,
    cMapUrl: PDFJS + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: PDFJS + 'standard_fonts/',
    wasmUrl: PDFJS + 'wasm/',
    iccUrl: PDFJS + 'iccs/',
  });
  let doc;
  try {
    doc = await loading.promise;
  } catch (err) {
    alert(`Não foi possível abrir "${name}".\n${err.message}`);
    return;
  }
  if (pdfDoc) await pdfDoc.destroy();
  pdfDoc = doc;
  docPath = path || null;

  pdfViewer.setDocument(doc);
  linkService.setDocument(doc);
  document.body.classList.add('has-doc');
  document.title = `${name} — Leitor PDF`;
  $('docTitle').textContent = name;
  $('pageCount').textContent = `/ ${doc.numPages}`;
  $('pageNum').max = doc.numPages;
  if (docPath) localStorage.setItem('lastPdf', docPath);
}

async function openPath(path, { silent = false } = {}) {
  try {
    await openPdf(await api.readPdf(path));
  } catch (err) {
    if (!silent) alert(`Não foi possível abrir o arquivo.\n${err.message}`);
  }
}

async function pickPdf() {
  const file = await api.pickPdf();
  if (file) await openPdf(file);
}

eventBus.on('pagesinit', () => {
  pdfViewer.currentScaleValue = 'page-width';
  const saved = docPath && Number(localStorage.getItem('page:' + docPath));
  if (saved > 1 && saved <= pdfViewer.pagesCount) pdfViewer.currentPageNumber = saved;
});
eventBus.on('pagechanging', ({ pageNumber }) => {
  $('pageNum').value = pageNumber;
  if (docPath) localStorage.setItem('page:' + docPath, pageNumber);
});

const zoomIn = () => pdfDoc && pdfViewer.updateScale({ steps: 1 });
const zoomOut = () => pdfDoc && pdfViewer.updateScale({ steps: -1 });
const zoomFit = () => { if (pdfDoc) pdfViewer.currentScaleValue = 'page-width'; };

$('open').addEventListener('click', pickPdf);
$('prev').addEventListener('click', () => pdfDoc && pdfViewer.previousPage());
$('next').addEventListener('click', () => pdfDoc && pdfViewer.nextPage());
$('zoomIn').addEventListener('click', zoomIn);
$('zoomOut').addEventListener('click', zoomOut);
$('zoomFit').addEventListener('click', zoomFit);
$('pageNum').addEventListener('change', (e) => {
  const n = Number(e.target.value);
  if (pdfDoc && n >= 1 && n <= pdfViewer.pagesCount) pdfViewer.currentPageNumber = n;
  else e.target.value = pdfViewer.currentPageNumber;
});

window.addEventListener('resize', () => {
  if (pdfDoc && pdfViewer.currentScaleValue === 'page-width') zoomFit();
});

api.onMenuOpen(pickPdf);
api.onZoomIn(zoomIn);
api.onZoomOut(zoomOut);
api.onZoomFit(zoomFit);
api.onOpenPath((path) => openPath(path));

// Arrastar e soltar
const wrap = $('viewerWrap');
window.addEventListener('dragover', (e) => { e.preventDefault(); wrap.classList.add('dragover'); });
window.addEventListener('dragleave', () => wrap.classList.remove('dragover'));
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  wrap.classList.remove('dragover');
  const file = e.dataTransfer?.files?.[0];
  if (!file || !file.name.toLowerCase().endsWith('.pdf')) return;
  await openPdf({
    path: api.pathForFile(file),
    name: file.name,
    data: new Uint8Array(await file.arrayBuffer()),
  });
});

/* ---------- Busca no PDF (Ctrl+F) ---------- */

const findBar = $('findBar');
const findInput = $('findInput');

function find(type = '', findPrevious = false) {
  if (!pdfDoc) return;
  eventBus.dispatch('find', {
    source: findBar,
    type,
    query: findInput.value,
    caseSensitive: false,
    entireWord: false,
    highlightAll: true,
    matchDiacritics: false, // "mae" também encontra "mãe"
    findPrevious,
  });
}

function openFind() {
  if (!pdfDoc) return;
  const selected = cleanSelection(window.getSelection().toString());
  if (selected && selected.length < 80) findInput.value = selected;
  findBar.hidden = false;
  findInput.focus();
  findInput.select();
  if (findInput.value) find();
}

function closeFind() {
  if (findBar.hidden) return;
  findBar.hidden = true;
  eventBus.dispatch('findbarclose', { source: findBar });
  container.focus();
}

function showFindCount({ current = 0, total = 0 } = {}) {
  $('findCount').textContent = total ? `${current} de ${total}` : '';
}
eventBus.on('updatefindmatchescount', ({ matchesCount }) => showFindCount(matchesCount));
eventBus.on('updatefindcontrolstate', ({ state, matchesCount }) => {
  const notFound = state === FindState.NOT_FOUND && findInput.value !== '';
  findInput.classList.toggle('not-found', notFound);
  if (notFound) $('findCount').textContent = 'Nada encontrado';
  else if (state !== FindState.PENDING) showFindCount(matchesCount);
});

findInput.addEventListener('input', () => find());
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); find('again', e.shiftKey); }
});
$('findPrev').addEventListener('click', () => find('again', true));
$('findNext').addEventListener('click', () => find('again', false));
$('findClose').addEventListener('click', closeFind);

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    openFind();
  } else if (e.key === 'Escape') {
    closeFind();
  }
});

/* ---------- Dicionário ---------- */

const result = $('result');
const el = (tag, props = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/** Converte _trechos_ marcados pelo Dicionário Aberto em itálico. */
function rich(line) {
  const li = el('li');
  line.split(/_([^_]+)_/).forEach((part, i) => {
    if (part) li.append(i % 2 ? el('em', { textContent: part }) : part);
  });
  return li;
}

function renderEntry(entry) {
  const body = el('article', { className: 'entry' }, [
    el('header', {}, [
      el('span', { textContent: entry.source }),
      el('a', { href: entry.url, target: '_blank', textContent: 'abrir ↗' }),
    ]),
  ]);
  for (const section of entry.sections) {
    const list = el('ul', {}, section.lines.map(rich));
    const extra = [...list.children].slice(MAX_LINES);
    if (extra.length > 2) {
      extra.forEach((li) => { li.hidden = true; });
      const toggle = el('li', { className: 'more-toggle' }, [
        el('button', {
          textContent: `mostrar mais ${extra.length}`,
          onclick: () => { extra.forEach((li) => { li.hidden = false; }); toggle.remove(); },
        }),
      ]);
      list.append(toggle);
    }
    body.append(el('h3', { textContent: section.title }), list);
  }
  return body;
}

const chip = (word) => el('button', { className: 'chip', textContent: word, onclick: () => search(word) });

function renderResult(r) {
  const nodes = [el('h2', { textContent: r.query })];
  nodes.push(...r.entries.map(renderEntry));

  // Quando a palavra é só uma forma flexionada, a definição útil é a da forma base.
  const onlyForms = r.entries.every((e) => e.sections.every((s) => /^Forma/i.test(s.title)));
  if (r.guessed && r.related.length) {
    nodes.push(el('p', { className: 'note', textContent: 'Não encontrei esta forma exata. Talvez seja:' }));
  }
  for (const rel of r.related) {
    nodes.push(el('details', { className: 'related', open: onlyForms }, [
      el('summary', {}, [rel.word, el('span', { textContent: ' — forma base' })]),
      ...rel.entries.map(renderEntry),
    ]));
  }

  if (!r.entries.length && !r.related.length) {
    nodes.push(el('p', {
      className: 'note',
      textContent: r.failed
        ? 'Não consegui consultar os dicionários. Verifique a conexão com a internet.'
        : 'Nenhuma definição encontrada.',
    }));
    if (r.suggestions.length) {
      nodes.push(
        el('p', { className: 'note', textContent: 'Palavras parecidas:' }),
        el('div', { className: 'suggestions' }, r.suggestions.map(chip)),
      );
    }
  }
  result.replaceChildren(...nodes);
  result.scrollTop = 0;
}

function addRecent(word) {
  const list = JSON.parse(localStorage.getItem('recent') || '[]').filter((w) => w !== word);
  list.unshift(word);
  localStorage.setItem('recent', JSON.stringify(list.slice(0, MAX_RECENT)));
  renderRecent();
}
function renderRecent() {
  const list = JSON.parse(localStorage.getItem('recent') || '[]');
  $('recent').replaceChildren(...list.map(chip));
}

let current = 0;
let lastQuery = '';
async function search(text) {
  const query = cleanSelection(text);
  if (!query || query === lastQuery) return;
  if (query.split(' ').length > MAX_WORDS) {
    result.replaceChildren(el('p', {
      className: 'hint',
      textContent: 'Selecione uma palavra ou uma expressão curta para consultar.',
    }));
    lastQuery = '';
    return;
  }
  lastQuery = query;
  $('q').value = query;
  const ticket = ++current;
  result.replaceChildren(
    el('h2', { textContent: query }),
    el('p', { className: 'hint', textContent: 'Procurando…' }),
  );
  const r = await lookup(query, api.dict);
  if (ticket !== current) return; // outra busca começou nesse meio-tempo
  renderResult(r);
  if (r.entries.length || r.related.length) addRecent(query);
  else lastQuery = '';
}

// Selecionar texto no PDF (ou numa definição) dispara a consulta.
function onSelect() {
  const text = window.getSelection().toString();
  if (text.trim()) search(text);
}
container.addEventListener('mouseup', () => setTimeout(onSelect, 0));
result.addEventListener('mouseup', () => setTimeout(onSelect, 0));

$('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  lastQuery = '';
  search($('q').value);
});

/* ---------- Início ---------- */

renderRecent();
const initial = await api.initialPdf();
if (initial) await openPath(initial);
else if (localStorage.getItem('lastPdf')) await openPath(localStorage.getItem('lastPdf'), { silent: true });
