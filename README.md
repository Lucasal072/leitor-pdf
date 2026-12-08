# Leitor PDF

Leitor de PDF para Linux com consulta a dicionários de português: selecione uma
palavra no texto e a definição aparece no painel ao lado.

- Definições do [Wikcionário](https://pt.wiktionary.org) e do [Dicionário Aberto](https://dicionario-aberto.net)
- Palavras flexionadas mostram também a forma base ("casas" → "casa", "eram" → "ser")
- Busca no PDF com Ctrl+F (ignora maiúsculas e acentos)
- Lembra o último PDF aberto e a página em que você parou

Os dicionários são consultados online, então é preciso estar conectado.

## Instalar (Pop!_OS / Ubuntu / Debian)

Baixe o `.deb` da [última release](https://github.com/Lucasal072/leitor-pdf/releases/latest) e instale:

```bash
sudo apt install ./leitor-pdf_*_amd64.deb
```

## Desenvolver

```bash
npm install
npm start                # abre o app
npm start -- arquivo.pdf # abre já com um PDF
npm run dist             # gera o .deb em dist/
```

Feito com [Electron](https://www.electronjs.org) e [pdf.js](https://mozilla.github.io/pdf.js/).
