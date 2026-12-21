// Testa o app em largura de celular (390 px) com dados inventados; a API do GitHub é simulada aqui dentro.
// Rodar da raiz do repositório:  NODE_PATH=$(npm root -g) node testes/teste-compartilhar.js
const { chromium } = require('playwright');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const PORTA = 8765, BASE = `http://localhost:${PORTA}/`;
const SITE = path.resolve(__dirname, '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fatura-teste-'));   // arquivos do teste e prints ficam aqui
const CIFRA = path.join(__dirname, 'cifra.py');
const SENHA = 'SenhaDeTesteInventada123';
fs.copyFileSync(path.join(__dirname, 'dados-inventados.json'), DIR + '/backup-inventado.json');
fs.copyFileSync(path.join(__dirname, 'dados-inventados-2.json'), DIR + '/backup-inventado-2.json');
fs.writeFileSync(DIR + '/Nubank_2027-01-11.csv', 'date,title,amount\n2026-12-20,Uber *Trip,15.40\n2026-12-19,Padaria Sol,22.00\n2026-12-18,Mercado Faz de Conta,87.35\n2026-12-15,Pagamento recebido,-200.00\n2026-12-12,Loja Ficticia - Parcela 3/5,60.00\n');
execFileSync('python3', [CIFRA, 'trancar-gzip', SENHA, DIR + '/backup-inventado.json', DIR + '/semente-teste.json']);
const TOK_BOM = 'github_pat_TESTE_BOM_' + 'x'.repeat(30);
const TOK_RUIM = 'github_pat_TESTE_RUIM_' + 'y'.repeat(30);
const TOK_LEITURA = 'github_pat_TESTE_LEITURA_' + 'z'.repeat(30);
const K_PEND = 'fatura-a-dois:compartilhado:pendentes';

const novoSha = () => crypto.randomBytes(20).toString('hex');
const R = { existe: true, sha: novoSha(), texto: fs.readFileSync(DIR + '/semente-teste.json', 'utf8'), ramo: true, limite: false, offline: false,
  conflitoUmaVez: null, puts: 0, gets: 0, rawGets: 0, chaveNoRaw: false, log: [] };
function abrirRemoto(senha) { fs.writeFileSync(DIR + '/remoto.json', R.texto); return JSON.parse(execFileSync('python3', [CIFRA, 'abrir', senha || SENHA, DIR + '/remoto.json'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString()); }
function trancarParaRemoto(dados) {
  fs.writeFileSync(DIR + '/dados-in.json', JSON.stringify(dados));
  execFileSync('python3', [CIFRA, 'trancar', SENHA, DIR + '/dados-in.json', DIR + '/dados-out.json']);
  R.texto = fs.readFileSync(DIR + '/dados-out.json', 'utf8'); R.sha = novoSha(); R.existe = true;
}
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, If-None-Match', 'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS' };
const json = (route, status, obj) => route.fulfill({ status, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify(obj) });
const b64linhas = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/(.{60})/g, '$1\n');

async function api(route) {
  const req = route.request(), url = new URL(req.url()), m = req.method(), p = url.pathname;
  if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  if (R.offline) return route.abort('internetdisconnected');
  const tok = (req.headers()['authorization'] || '').replace(/^Bearer /, '');
  R.log.push(m + ' ' + p + (tok ? ' [chave]' : ''));
  if (tok && tok !== TOK_BOM && tok !== TOK_LEITURA) return json(route, 401, { message: 'Bad credentials' });
  if (p === '/repos/francwrlanh19-ai/fatura-a-dois/contents/dados.json' && m === 'GET') {
    R.gets++;
    if (url.searchParams.get('ref') !== 'dados') return json(route, 400, { message: 'ref errado' });
    if (!tok && R.limite) return json(route, 403, { message: 'API rate limit exceeded for 203.0.113.9.' });
    if (!R.ramo) return json(route, 404, { message: 'No commit found for the ref dados' });
    if (!R.existe) return json(route, 404, { message: 'Not Found' });
    if ((req.headers()['accept'] || '').includes('raw')) return route.fulfill({ status: 200, headers: CORS, body: R.texto });
    return json(route, 200, { name: 'dados.json', path: 'dados.json', sha: R.sha, size: R.texto.length, encoding: 'base64', content: b64linhas(R.texto) });
  }
  if (p === '/repos/francwrlanh19-ai/fatura-a-dois/contents/dados.json' && m === 'PUT') {
    if (!tok) return json(route, 401, { message: 'Requires authentication' });
    if (tok === TOK_LEITURA) return json(route, 403, { message: 'Resource not accessible by personal access token' });
    const body = JSON.parse(req.postData());
    if (body.branch !== 'dados') return json(route, 422, { message: 'branch errada' });
    if (!R.ramo) return json(route, 404, { message: 'Branch dados not found' });
    if (R.conflitoUmaVez) { const f = R.conflitoUmaVez; R.conflitoUmaVez = null; f(); return json(route, 409, { message: `dados.json does not match ${body.sha}` }); }
    if (R.existe && !body.sha) return json(route, 422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
    if (R.existe && body.sha !== R.sha) return json(route, 409, { message: `dados.json does not match ${body.sha}` });
    const criou = !R.existe;
    R.texto = Buffer.from(body.content, 'base64').toString('utf8'); R.sha = novoSha(); R.existe = true; R.puts++;
    return json(route, criou ? 201 : 200, { content: { name: 'dados.json', sha: R.sha }, commit: { sha: novoSha(), message: body.message } });
  }
  if (p.endsWith('/git/ref/heads/main') && m === 'GET') return json(route, 200, { ref: 'refs/heads/main', object: { sha: novoSha(), type: 'commit' } });
  if (p.endsWith('/git/refs') && m === 'POST') { if (tok !== TOK_BOM) return json(route, 403, { message: 'nope' }); R.ramo = true; return json(route, 201, { ref: 'refs/heads/dados' }); }
  return json(route, 404, { message: 'Not Found (simulação): ' + m + ' ' + p });
}
async function raw(route) {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  if (req.headers()['authorization']) R.chaveNoRaw = true;
  R.rawGets++;
  if (R.offline) return route.abort('internetdisconnected');
  if (!R.existe) return route.fulfill({ status: 404, headers: CORS, body: '404: Not Found' });
  return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'text/plain' }, body: R.texto });
}

let falhas = 0;
const ok = (c, msg) => { console.log((c ? 'OK    ' : 'FALHA ') + msg); if (!c) falhas++; };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function celular(browser, nome) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://localhost:${PORTA}` });
  await ctx.route('https://api.github.com/**', api);
  await ctx.route('https://raw.githubusercontent.com/**', raw);
  await ctx.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ status: 200, headers: { 'Content-Type': 'text/css' }, body: '' }));
  await ctx.route('https://fonts.gstatic.com/**', (r) => r.abort());
  const page = await ctx.newPage();
  page.erros = [];
  page.on('pageerror', (e) => page.erros.push(nome + ' pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.erros.push(nome + ' console: ' + m.text()); });
  return page;
}
const status = (pg) => pg.$eval('#nuvem-status', (e) => (e.classList.contains('hidden') ? '(escondido)' : e.innerText.replace(/\s+/g, ' ').trim()));
const semDono = (pg) => pg.$eval('#semdono h2', (e) => e.textContent).catch(() => '(sem lista)');
const tiles = (pg) => pg.$$eval('#resumo .pl-item', (els) => els.map((e) => e.querySelector('.pl-nome').textContent + '=' + e.querySelector('.pl-val').textContent));
const ls = (pg, k) => pg.evaluate((k) => localStorage.getItem(k), k);
const esperarTexto = (pg, sel, re, ms = 10000) => pg.waitForFunction(([s, r]) => { const el = document.querySelector(s); return !!el && new RegExp(r).test(el.innerText); }, [sel, re.source], { timeout: ms });
async function esperarSubir(pg, putsAntes, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (R.puts > putsAntes && !(await ls(pg, K_PEND))) return true; await esperar(200); }
  return false;
}
async function abrirNuvem(pg) { if (!(await pg.$eval('#det-nuvem', (d) => d.open))) await pg.click('#det-nuvem summary'); }
async function chave(pg, tok, re) {
  await abrirNuvem(pg);
  await pg.fill('#inp-chave', tok); await pg.click('#form-chave button[type=submit]');
  await esperarTexto(pg, '#nuvem', re);
}

(async () => {
  const srv = spawn('python3', ['-m', 'http.server', String(PORTA), '--bind', '127.0.0.1', '--directory', SITE], { stdio: 'ignore' });
  await esperar(800);
  const browser = await chromium.launch();
  const paginas = [];
  try {
    // 1) Ele abre o link: só vê
    const ele = await celular(browser, 'ele'); paginas.push(ele);
    await ele.goto(BASE + '#k=' + SENHA);
    await esperarTexto(ele, '#nuvem-status', /só vendo/);
    ok(!ele.url().includes('#k='), 'a senha sai da barra de endereço (' + ele.url() + ')');
    const tEle = await tiles(ele);
    ok(tEle.some((t) => t.includes('Beto')) && tEle.some((t) => t.includes('Carla')), 'ele vê as pessoas e os valores: ' + tEle.join(' · '));
    ok(await ele.$eval('#lbl-upload', (e) => e.classList.contains('hidden')), 'quem só vê não tem "Subir CSV"');
    ok(await ele.$$eval('#semdono .pbtn', (els) => els.length > 0 && els.every((b) => b.disabled)), 'quem só vê não consegue separar compras');
    ok(await ele.$eval('#ajustes', (e) => e.classList.contains('hidden')), 'quem só vê não vê os ajustes');
    ok(await ele.$eval('#aviso', (e) => e.classList.contains('hidden')), 'sem aviso vermelho para quem só vê');
    ok(/só vê/.test(await ele.$eval('#nuvem', (e) => e.innerText)), 'cartão "Compartilhamento" diz que este celular só vê');
    ok(/GitHub, trancada/.test(await ele.$eval('#rodape-dados', (e) => e.textContent)), 'rodapé explica a cópia trancada');
    const cfgEle = JSON.parse(await ls(ele, 'fatura-a-dois:compartilhar'));
    ok(cfgEle.k === SENHA && !cfgEle.t, 'senha guardada no celular dele, sem chave de edição');
    ok(!(await ls(ele, 'fatura-a-dois:v1')), 'nada foi gravado nos dados "só deste celular"');
    console.log('       status:', await status(ele), '|', await semDono(ele));
    await ele.screenshot({ path: DIR + '/tela-so-ver.png' });
    await ele.click('[data-act="aba"][data-aba="graficos"]');
    await ele.waitForSelector('#graficos:not(.hidden)');
    ok((await ele.$eval('#nuvem', (e) => e.classList.contains('hidden'))) && (await ele.$$eval('#graficos .card', (c) => c.length)) >= 2, 'gráficos abrem para quem só vê');
    // aba Compras: lista das mais novas, com o dono de cada uma
    await ele.click('[data-act="aba"][data-aba="compras"]');
    await ele.waitForSelector('#compras:not(.hidden) .compra');
    const datas = await ele.$$eval('#compras .compra .ln-meta', (els) => els.map((e) => e.textContent.slice(0, 5)));
    const ord = datas.map((d) => d.split('/').reverse().join(''));
    ok(ord.length > 1 && ord.every((d, j) => !j || ord[j - 1] >= d), 'Compras: as mais novas primeiro (' + datas.slice(0, 4).join(', ') + '…)');
    const nCompras = await ele.$$eval('#compras .compra', (e) => e.length);
    ok(await ele.$$eval('#compras .compra', (els) => els.every((li) => li.querySelector('.dest .chip'))), 'Compras: cada compra mostra de quem é (ou "Sem dono")');
    ok(await ele.$eval('#semdono', (e) => e.classList.contains('hidden')) && await ele.$eval('#nuvem', (e) => e.classList.contains('hidden')), 'Compras: só a lista aparece');
    ok(/pela regra “uber”/.test(await ele.$eval('#compras .compra:has-text("Uber")', (e) => e.textContent)), 'Compras: mostra que a compra foi separada pela regra');
    ok(/escolhida à mão/.test(await ele.$eval('#compras .compra:has-text("Parcela 2/5")', (e) => e.textContent)), 'Compras: mostra que a compra foi escolhida à mão');
    await ele.click('#compras .fchip[data-f="sem"]');
    const nSem = await ele.$$eval('#compras .compra', (e) => e.length);
    ok(nSem < nCompras && await ele.$$eval('#compras .compra .chip', (els) => els.every((c) => c.textContent === 'Sem dono')), `Compras: filtro "Sem dono" (${nSem} de ${nCompras})`);
    await ele.click('#compras .fchip[data-f="todas"]');
    const umaDesc = await ele.$eval('#compras .compra:last-child .ln-desc', (e) => e.textContent);
    await ele.fill('#busca-compras', umaDesc.slice(0, 5).toLowerCase());
    ok(await ele.$$eval('#compras .compra .ln-desc', (els, q) => els.length >= 1 && els.every((e) => e.textContent.toLowerCase().includes(q)), umaDesc.slice(0, 5).toLowerCase()), 'Compras: procurar pelo nome');
    ok(await ele.evaluate(() => document.activeElement && document.activeElement.id === 'busca-compras'), 'Compras: o campo de busca não perde o foco ao digitar');
    ok(await ele.$$eval('#compras .cp-linha', (els) => els.every((b) => b.disabled)), 'Compras: quem só vê não troca o dono');
    await ele.fill('#busca-compras', '');
    await ele.screenshot({ path: DIR + '/tela-compras.png', fullPage: true });
    await ele.goBack();
    await ele.waitForSelector('#graficos:not(.hidden)');
    ok(true, 'Compras: botão voltar volta para a aba anterior');
    await ele.click('[data-act="aba"][data-aba="separar"]');
    await ele.waitForSelector('#semdono:not(.hidden)');

    // 2) Ela abre o link e coloca a chave
    const ela = await celular(browser, 'ela'); paginas.push(ela);
    await ela.goto(BASE + '#k=' + SENHA);
    await esperarTexto(ela, '#nuvem-status', /só vendo/);
    const putsAntes = R.puts;
    await chave(ela, 'abc123', /não parece uma chave/); ok(true, 'chave com formato errado é recusada');
    await chave(ela, TOK_RUIM, /não aceitou essa chave/); ok(true, 'chave inválida é recusada');
    await chave(ela, TOK_LEITURA, /não tem permissão para salvar/); ok(true, 'chave sem "Read and write" é recusada');
    ok(R.puts === putsAntes, 'nenhuma chave ruim gravou nada');
    await chave(ela, TOK_BOM, /agora pode editar/);
    ok(R.puts === putsAntes + 1, 'chave boa: conferiu gravando uma vez');
    ok(JSON.parse(R.texto).compactado === 'nenhum', 'o app grava sem gzip (abre em celular antigo); leu a semente com gzip');
    ok(!(await ela.$eval('#lbl-upload', (e) => e.classList.contains('hidden'))), 'agora ela tem "Subir CSV"');
    ok(JSON.parse(await ls(ela, 'fatura-a-dois:compartilhar')).t === TOK_BOM, 'chave guardada só no celular dela');
    ok(!(await ela.content()).includes(TOK_BOM), 'a chave não fica escrita na tela');
    await abrirNuvem(ela);
    await ela.screenshot({ path: DIR + '/tela-edita.png', fullPage: true });

    // Compras: quem edita troca o dono tocando na compra
    await ela.click('[data-act="aba"][data-aba="compras"]');
    await ela.waitForSelector('#compras .compra');
    await ela.click('#compras .fchip[data-f="sem"]');
    const nSemAntes = await ela.$$eval('#compras .compra', (e) => e.length);
    await ela.click('#compras .compra:first-child .cp-linha');
    await ela.waitForSelector('#compras .compra.aberta .pbtn');
    let antesC = R.puts;
    await ela.click('#compras .compra.aberta .pbtn[data-dono="ele"]');
    ok(await esperarSubir(ela, antesC), 'Compras: trocar o dono por ali sobe para o GitHub');
    ok((await ela.$$eval('#compras .compra', (e) => e.length)) === nSemAntes - 1, 'Compras: a compra sai do filtro "Sem dono"');
    await ela.screenshot({ path: DIR + '/tela-compras-edita.png', fullPage: true });
    antesC = R.puts;
    await ela.click('[data-act="desfazer"], #desfazer .dz-btn');
    ok(await esperarSubir(ela, antesC), 'Compras: desfazer volta a compra para "Sem dono"');
    await ela.click('[data-act="aba"][data-aba="separar"]');
    await ela.waitForSelector('#semdono:not(.hidden)');

    // 3) Ela separa uma compra: sobe para o GitHub
    let antes = R.puts;
    await ela.click('#semdono .linha:first-child .pbtn[data-dono="p-carla"]');
    ok(await esperarSubir(ela, antes), 'a mudança dela subiu sozinha');
    let rem = abrirRemoto();
    ok(rem['faturas/2026-12-11'].linhas.filter((l) => l.dono === 'p-carla').length === 1, 'no GitHub, a compra está com Carla');
    ok(Object.keys(rem).some((k) => k.startsWith('regras/') && rem[k].dono === 'p-carla'), 'a regra aprendida também subiu');
    await esperarTexto(ela, '#nuvem-status', /Tudo salvo/);
    ok(!R.texto.includes('github_pat_') && !JSON.stringify(rem).includes('github_pat_'), 'a chave não vai junto com os dados');
    ok(!/Livraria|Carla|Beto/.test(R.texto), 'no GitHub o arquivo fica ilegível sem a senha');

    // 4) Ele atualiza e vê o mesmo
    await ele.click('[data-act="nuvem-atualizar"]');
    await esperar(1200);
    ok((await semDono(ele)) === (await semDono(ela)), `ele vê o mesmo que ela (${await semDono(ele)})`);

    // 5) Ela recarrega: continua tudo lá
    await ela.reload();
    await esperarTexto(ela, '#nuvem-status', /Tudo salvo/);
    ok((await status(ela)) === '(escondido)', 'com tudo salvo, a faixa de salvamento some');
    ok(!(await ela.$eval('#lbl-upload', (e) => e.classList.contains('hidden'))), 'depois de recarregar ela continua editando');
    ok((await semDono(ela)) === (await semDono(ele)), 'depois de recarregar nada se perdeu');

    // 5b) Desfazer no compartilhado: o GitHub volta junto
    const sdAntes = await semDono(ela);
    antes = R.puts;
    await ela.click('#semdono .linha:first-child .pbtn[data-dono="ela"]');
    await ela.waitForSelector('#desfazer:not(.hidden)');
    await ela.click('#desfazer [data-act="desfazer"]');
    ok(await esperarSubir(ela, antes), 'desfazer no compartilhado: subiu');
    rem = abrirRemoto();
    const semDonoRemoto = rem['faturas/2026-12-11'].linhas.filter((l) => l.tipo === 'compra' && !l.dono).length;
    ok((await semDono(ela)) === sdAntes && sdAntes === `Sem dono (${semDonoRemoto})`, `desfazer no compartilhado: celular e GitHub voltaram (${sdAntes})`);

    // 6) Dois celulares mudando ao mesmo tempo
    R.conflitoUmaVez = () => { const d = abrirRemoto(); d['regras/teste-conflito'] = { padrao: 'teste conflito', dono: 'ela', criadoEm: '2026-12-01T00:00:00.000Z' }; trancarParaRemoto(d); };
    antes = R.puts;
    await ela.click('#semdono .linha:first-child .pbtn[data-dono="ele"]');
    ok(await esperarSubir(ela, antes), 'depois de um conflito, a mudança dela subiu');
    rem = abrirRemoto();
    ok(!!rem['regras/teste-conflito'], 'conflito: a mudança do outro celular continua lá');
    ok(rem['faturas/2026-12-11'].linhas.filter((l) => l.dono === 'ele').length === 2, 'conflito: a mudança dela também');
    await esperar(400);
    ok(/teste conflito/.test(await ls(ela, 'fatura-a-dois:compartilhado')), 'conflito: o celular dela recebeu a mudança do outro');

    // 7) Sem internet
    R.offline = true;
    await ela.click('#semdono .linha:first-child .pbtn[data-dono="ela"]');
    await esperarTexto(ela, '#nuvem-status', /Sem internet/);
    ok(!!(await ls(ela, K_PEND)), 'sem internet: a mudança fica guardada no celular');
    await ela.reload();
    await esperarTexto(ela, '#nuvem-status', /Sem internet/);
    ok(!!(await ls(ela, K_PEND)) && /Tudo separado|Sem dono$/.test(await semDono(ela)), 'sem internet + recarregar: a mudança continua (' + await semDono(ela) + ')');
    R.offline = false;
    antes = R.puts;
    await ela.click('[data-act="nuvem-atualizar"]');
    ok(await esperarSubir(ela, antes), 'internet voltou: a mudança subiu');
    ok(abrirRemoto()['faturas/2026-12-11'].linhas.filter((l) => l.tipo === 'compra' && !l.dono).length === 0, 'no GitHub, nenhuma compra sem dono');

    // 8) Limite da API para quem só vê: lê pelo raw
    R.limite = true; const rawAntes = R.rawGets;
    await ele.click('[data-act="nuvem-atualizar"]'); await esperar(1500);
    ok(R.rawGets > rawAntes && !/pausa|não respondeu/.test(await status(ele)), 'limite da API: leu pelo raw sem erro (' + await status(ele) + ')');
    ok((await semDono(ele)) === (await semDono(ela)), 'ele continua vendo o mesmo que ela');
    R.limite = false;
    ok(!R.chaveNoRaw, 'a chave nunca vai para o raw');

    // 8b) Ela sobe a fatura do mês seguinte: aparece para ela e para ele
    antes = R.puts;
    await ela.setInputFiles('#inp-file', DIR + '/Nubank_2027-01-11.csv');
    await esperarTexto(ela, '#upload', /Fatura nova/);
    await ela.click('[data-act="confirmar-upload"]');
    ok(await esperarSubir(ela, antes), 'fatura nova no compartilhado: subiu');
    ok(!!abrirRemoto()['faturas/2027-01-11'] && !!abrirRemoto()['faturas/2026-12-11'], 'no GitHub ficam as duas faturas');
    const faturaVista = (pg) => pg.$eval('#sel-fatura', (s) => s.options[s.selectedIndex].text);
    ok((await faturaVista(ela)).includes('11/01/2027'), 'ela vê a fatura nova');
    await ele.click('[data-act="nuvem-atualizar"]'); await esperar(1500);
    ok((await faturaVista(ele)).includes('11/01/2027'), 'ele passa a ver a fatura nova sozinho: ' + await faturaVista(ele));
    await ela.reload(); await esperarTexto(ela, '#nuvem-status', /Tudo salvo/);
    ok((await faturaVista(ela)).includes('11/01/2027'), 'ela recarrega e continua na fatura nova');
    await ele.selectOption('#sel-fatura', '2026-12-11');
    await ele.click('[data-act="nuvem-atualizar"]'); await esperar(1200);
    ok((await faturaVista(ele)).includes('11/12/2026'), 'se ele escolhe a anterior, ela continua escolhida');
    await ele.selectOption('#sel-fatura', '2027-01-11');

    // 9) Senha errada
    const outro = await celular(browser, 'outro'); paginas.push(outro);
    await outro.goto(BASE + '#k=SenhaErradaInventada9999');
    await esperarTexto(outro, '#nuvem-status', /não abre a fatura/);
    ok(true, 'link com senha errada avisa');

    // 10) Modo só neste celular (roteiro do CLAUDE.md)
    const local = await celular(browser, 'local'); paginas.push(local);
    const getsAntes = R.gets;
    await local.goto(BASE);
    await local.waitForSelector('#vazio:not(.hidden)');
    await local.setInputFiles('#inp-backup', DIR + '/backup-inventado-2.json');
    await local.click('[data-act="confirmar-restaurar"]'); await esperar(400);
    await local.setInputFiles('#inp-file', DIR + '/Nubank_2027-01-11.csv');
    await local.click('[data-act="confirmar-upload"]'); await esperar(500);
    const sd1 = await semDono(local);
    await local.click('#semdono .linha:first-child .pbtn[data-dono="ela"]'); await esperar(1200);
    await local.reload(); await esperar(700);
    const nFat = await local.$$eval('#sel-fatura option', (o) => o.length);
    ok(nFat === 2 && (await semDono(local)) !== sd1, `modo local: backup + CSV + separar + recarregar ok (${sd1} → ${await semDono(local)}, ${nFat} faturas)`);
    ok(R.gets === getsAntes, 'modo local não fala com o GitHub');
    ok((await status(local)) === '(escondido)', 'modo local não mostra a barra do compartilhamento');
    ok(/Nada vai pra internet/.test(await local.$eval('#rodape-dados', (e) => e.textContent)), 'modo local mantém o rodapé antigo');

    // 10b) Cartão sem CSV: anotar à mão, com cartão novo, dona nova, parcelas e divisão com valores
    {
      const fatAntes = await local.$$eval('#sel-fatura option', (o) => o.length);
      ok(await local.$eval('#add-menu', (e) => e.classList.contains('hidden')), 'o menu do "+ Adicionar" começa fechado');
      await local.click('#btn-add');
      ok(!(await local.$eval('#add-menu', (e) => e.classList.contains('hidden'))) && /Subir CSV do Nubank/.test(await local.$eval('#add-menu', (e) => e.innerText)), '"+ Adicionar" abre o menu com "Subir CSV" e "Anotar compra"');
      await local.click('#btn-anotar');
      await local.waitForSelector('#an-c-nome');
      ok(await local.$eval('#add-menu', (e) => e.classList.contains('hidden')), 'escolher uma opção fecha o menu');
      await local.fill('#an-c-nome', 'Cartão da mãe');
      await local.selectOption('#an-c-dona', '__nova');
      await local.fill('#an-c-nova', 'Vera');
      await local.fill('#an-mes', '2026-12');
      await local.fill('#an-data', '2026-12-05');
      await local.fill('#an-desc', 'Camisa Inventada');
      await local.fill('#an-valor', '100');
      await local.check('#an-parc'); await local.fill('#an-n', '2'); await local.fill('#an-tot', '4');
      await local.click('[data-act="an-dono"][data-d="dividir"]');
      await local.uncheck('.an-chk-div[value="ele"]'); await local.check('.an-chk-div[value="p-carla"]');
      await local.fill('.an-parte[data-pid="ela"]', '60'); await local.fill('.an-parte[data-pid="p-carla"]', '30');
      await local.click('[data-act="salvar-anotar"]');
      ok(/precisa dar o valor da parcela/.test(await local.textContent('#an-erro')), 'anotar: soma errada da divisão não deixa salvar');
      await local.fill('.an-parte[data-pid="p-carla"]', '40');
      await local.screenshot({ path: DIR + '/tela-anotar.png', fullPage: true });
      await local.click('[data-act="salvar-anotar"]');
      await local.waitForSelector('#anotar', { state: 'hidden' });
      await local.waitForTimeout(900);
      const ops = await local.$$eval('#sel-fatura option', (o) => o.map((x) => x.textContent));
      ok(ops.length === fatAntes + 3 && ops.filter((t) => t.startsWith('Cartão da mãe')).length === 3, 'anotar: parcela 2 de 4 cria as faturas de dez, jan e fev (' + ops.length + ')');
      ok(await local.$$eval('#sel-fatura optgroup', (g) => g.map((x) => x.label).join('|')) === 'Nubank|Cartão da mãe', 'anotar: faturas agrupadas por cartão');
      const dados = JSON.parse(await ls(local, 'fatura-a-dois:v1'));
      const fev = dados['faturas/cartao-da-mae~2027-02'];
      ok(fev && fev.linhas[0].desc === 'Camisa Inventada - Parcela 4/4' && fev.linhas[0].partes.ela === 60 && fev.linhas[0].partes['p-carla'] === 40, 'anotar: a última parcela leva a mesma divisão com valores');
      const vera = dados['config/pessoas'].lista.find((x) => x.nome === 'Vera');
      ok(!!vera && dados['config/cartoes'].lista[0].dona === vera.id, 'anotar: a pessoa nova vira a dona do cartão e não se perde');
      const tiles = await local.$$eval('#resumo .pl-item', (e) => e.map((x) => x.innerText.replace(/\n/g, ' ')));
      ok(tiles.some((t) => /Vera.*Dona do cartão/.test(t)) && tiles.some((t) => /Ana.*Falta devolver R\$\s?60,00/.test(t)), 'anotar: no cartão da mãe, quem deve é a Ana e a dona é a Vera');
      // a parcela não herda dono de compra do Nubank com o mesmo nome
      ok(!Object.keys(dados).some((k) => k.startsWith('faturas/2') && dados[k].linhas.some((l) => /Camisa Inventada/.test(l.desc))), 'anotar: nada vai parar no Nubank');
      // editar e apagar
      await local.click('#separadas details:has(.chip:text("Divididas")) summary');
      await local.click('#separadas [data-act="editar-manual"]');
      await local.waitForSelector('#an-valor');
      await local.fill('#an-valor', '120'); await local.fill('.an-parte[data-pid="ela"]', ''); await local.fill('.an-parte[data-pid="p-carla"]', '');
      await local.click('[data-act="salvar-anotar"]');
      await local.waitForSelector('#anotar', { state: 'hidden' });
      ok(/Ana.*R\$\s?60,00/.test((await local.$$eval('#resumo .pl-item', (e) => e.map((x) => x.innerText.replace(/\n/g, ' ')))).join('|')), 'editar: valores vazios dividem igual (120 → 60 cada)');
      await local.click('[data-act="anotar"]');
      await local.click('[data-act="an-tipo"][data-t="pagamento"]');
      await local.fill('#an-valor', '50'); await local.selectOption('#an-pagou', 'ela');
      await local.click('[data-act="salvar-anotar"]');
      await local.waitForSelector('#anotar', { state: 'hidden' });
      ok(/Ana.*Pagou R\$\s?50,00.*falta R\$\s?10,00/.test((await local.$$eval('#resumo .pl-item', (e) => e.map((x) => x.innerText.replace(/\n/g, ' ')))).join('|')), 'anotar pagamento: abate da parte dela');
      await local.click('#pagamentos summary');
      await local.click('#pagamentos [data-act="apagar-manual"]');
      await local.click('#pagamentos [data-act="apagar-manual"]');
      await local.waitForTimeout(300);
      ok((await local.$$eval('#pagamentos li.linha', (e) => e.length)) === 0, 'apagar: pede confirmação e apaga o pagamento');
      // aba Casa
      await local.click('[data-act="aba"][data-aba="casa"]');
      await local.waitForSelector('#casa-frame', { state: 'visible' });
      const srcCasa = await local.getAttribute('#casa-frame', 'src');
      ok(srcCasa === '/Despesas-Mensais---Vanesca/' && await local.isHidden('#resumo'), 'aba Contas abre o app Minhas contas aqui dentro (' + srcCasa + ')');
      await local.screenshot({ path: DIR + '/tela-casa.png' });
      await local.click('[data-act="aba"][data-aba="separar"]');
      await local.selectOption('#sel-fatura', (await local.$$eval('#sel-fatura option', (o) => o.map((x) => x.value))).find((v) => !v.includes('~')));
    }

    // 11) Colar o link no modo local, virar editora e levar os dados deste celular
    await abrirNuvem(local);
    await local.fill('#inp-link', 'https://francwrlanh19-ai.github.io/fatura-a-dois/#k=' + SENHA);
    await Promise.all([local.waitForNavigation(), local.click('#form-link button')]);
    await esperarTexto(local, '#nuvem-status', /só vendo/);
    ok((await semDono(local)) === (await semDono(ela)), 'colar o link: passa a ver a fatura compartilhada');
    await chave(local, TOK_BOM, /agora pode editar/);
    await esperarTexto(local, '#nuvem', /dados de antes do compartilhamento/);
    antes = R.puts;
    await local.click('[data-act="nuvem-usar-locais"]');
    await local.click('[data-act="nuvem-confirmar"]');
    ok(await esperarSubir(local, antes), 'usar os dados deste celular: subiu');
    rem = abrirRemoto();
    ok(rem['config/pessoas'].lista.some((p) => p.nome === 'Davi') && !!rem['faturas/2027-01-11'], 'o compartilhado virou os dados deste celular');
    await ela.click('[data-act="nuvem-atualizar"]').catch(() => {});
    await esperar(300);
    await ela.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

    // 12) Sair do compartilhamento: volta para os dados só deste celular
    await abrirNuvem(local);
    await local.click('[data-act="nuvem-sair"]');
    await Promise.all([local.waitForNavigation(), local.click('[data-act="nuvem-confirmar"]')]);
    await esperar(700);
    ok((await status(local)) === '(escondido)' && (await local.$$eval('#sel-fatura option', (o) => o.filter((x) => !x.value.includes('~')).length)) === 2 && (await local.$$eval('#sel-fatura option', (o) => o.length)) === 5, 'saiu: voltou para os dados deste celular, inteiros (2 do Nubank + 3 do cartão da mãe)');
    ok(!(await ls(local, 'fatura-a-dois:compartilhar')) && !(await ls(local, 'fatura-a-dois:compartilhado')), 'saiu: senha e cópia compartilhada apagadas deste celular');

    // 13) Link novo sem nada no GitHub (sem a branch dados)
    R.ramo = false; R.existe = false;
    const novo = await celular(browser, 'novo'); paginas.push(novo);
    await novo.goto(BASE + '#k=' + SENHA);
    await esperarTexto(novo, '#nuvem-status', /Ainda não tem nada/);
    await chave(novo, TOK_BOM, /agora pode editar/);
    ok(R.ramo && R.existe, 'criou a branch "dados" e o arquivo');
    await novo.waitForSelector('#vazio:not(.hidden)');
    antes = R.puts;
    await novo.setInputFiles('#inp-file', DIR + '/Nubank_2027-01-11.csv');
    await novo.click('[data-act="confirmar-upload"]');
    ok(await esperarSubir(novo, antes), 'CSV novo subiu');
    ok(!!abrirRemoto()['faturas/2027-01-11'], 'a fatura do CSV está no GitHub');

    // 14) Copiar o link
    await abrirNuvem(ela);
    await ela.click('[data-act="nuvem-copiar"]');
    await esperar(300);
    const copiado = await ela.evaluate(() => navigator.clipboard.readText());
    ok(copiado === BASE + '#k=' + SENHA, 'copiar o link: ' + copiado);

    // 15) Criar o link a partir dos dados deste celular (primeira vez: sem a branch "dados")
    R.ramo = false; R.existe = false;
    const cria = await celular(browser, 'cria'); paginas.push(cria);
    await cria.goto(BASE);
    await cria.waitForSelector('#vazio:not(.hidden)');
    ok(!(await cria.$('#det-criar')), 'sem fatura no celular, não aparece "Compartilhar esta fatura"');
    await cria.setInputFiles('#inp-backup', DIR + '/backup-inventado.json');
    await cria.click('[data-act="confirmar-restaurar"]');
    await cria.waitForSelector('#det-criar');
    await cria.click('#det-criar summary');
    await cria.screenshot({ path: DIR + '/tela-criar.png', fullPage: true });
    await cria.fill('#inp-chave-criar', TOK_RUIM); await cria.click('#form-criar button[type=submit]');
    await esperarTexto(cria, '#nuvem', /não aceitou essa chave/);
    ok(!R.existe && !(await ls(cria, 'fatura-a-dois:compartilhar')), 'criar com chave inválida: nada muda');
    await cria.fill('#inp-chave-criar', TOK_BOM);
    await Promise.all([cria.waitForNavigation(), cria.click('#form-criar button[type=submit]')]);
    await esperarTexto(cria, '#nuvem-status', /Tudo salvo/);
    ok(/Link criado/.test(await cria.$eval('#nuvem', (e) => e.innerText)), 'criar link: avisa que o link foi criado e mostra como mandar');
    const cfgCria = JSON.parse(await ls(cria, 'fatura-a-dois:compartilhar'));
    ok(cfgCria.t === TOK_BOM && /^[A-Za-z0-9_-]{22}$/.test(cfgCria.k), 'criar link: senha nova e chave guardadas neste celular');
    ok(R.ramo && R.existe, 'criar link: criou a branch e o arquivo');
    const remCria = abrirRemoto(cfgCria.k);
    ok(remCria['config/pessoas'].lista.some((p) => p.nome === 'Beto') && !!remCria['faturas/2026-12-11'], 'criar link: os dados deste celular foram, trancados com a senha nova');
    let senhaVelhaAbre = true; try { abrirRemoto(SENHA); } catch (_) { senhaVelhaAbre = false; }
    ok(!senhaVelhaAbre, 'a senha antiga não abre o arquivo novo');
    await abrirNuvem(cria);
    await cria.click('[data-act="nuvem-copiar"]'); await esperar(300);
    const linkNovo = await cria.evaluate(() => navigator.clipboard.readText());
    ok(linkNovo === BASE + '#k=' + cfgCria.k, 'criar link: "Copiar o link" traz o link novo');
    const viu = await celular(browser, 'viu'); paginas.push(viu);
    await viu.goto(linkNovo);
    await esperarTexto(viu, '#nuvem-status', /só vendo/);
    ok((await tiles(viu)).some((t) => t.includes('Beto')), 'o link novo abre em outro celular');
    await cria.click('#semdono .linha:first-child .pbtn[data-dono="ele"]');
    const antes15 = R.puts;
    ok(await esperarSubir(cria, antes15 - 1 < 0 ? 0 : antes15), 'quem criou o link já edita e sobe');
    await viu.click('[data-act="nuvem-atualizar"]'); await esperar(1000);
    ok((await semDono(viu)) === (await semDono(cria)), 'e o outro celular vê a mudança');
    // já existe: pede confirmação antes de trocar a senha
    const cria2 = await celular(browser, 'cria2'); paginas.push(cria2);
    await cria2.goto(BASE);
    await cria2.setInputFiles('#inp-backup', DIR + '/backup-inventado-2.json');
    await cria2.click('[data-act="confirmar-restaurar"]');
    await cria2.waitForSelector('#det-criar');
    await cria2.click('#det-criar summary');
    await cria2.fill('#inp-chave-criar', TOK_BOM); await cria2.click('#form-criar button[type=submit]');
    await esperarTexto(cria2, '#nuvem', /Já existe uma fatura compartilhada/);
    const putsAntesC = R.puts;
    await cria2.click('[data-act="nuvem-criar-cancelar"]');
    await esperar(300);
    ok(R.puts === putsAntesC && !(await ls(cria2, 'fatura-a-dois:compartilhar')), 'já existe: cancelar não troca nada');

    // 16) Trocar e desfazer escolhas (modo local)
    const dz = await celular(browser, 'desfaz'); paginas.push(dz);
    await dz.goto(BASE);
    await dz.waitForSelector('#vazio:not(.hidden)');
    await dz.setInputFiles('#inp-backup', DIR + '/backup-inventado.json');
    await dz.click('[data-act="confirmar-restaurar"]');
    await dz.waitForSelector('#semdono:not(.hidden)');
    const n0 = await semDono(dz);
    const nRegras = () => dz.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('fatura-a-dois:v1') || '{}')).filter((k) => k.startsWith('regras/')).length);
    const r0 = await nRegras();
    await dz.click('#semdono .linha:first-child .pbtn[data-dono="ele"]');
    await dz.waitForSelector('#desfazer:not(.hidden)');
    const txtBarra = await dz.$eval('#desfazer .dz-txt', (e) => e.textContent);
    ok(/→ Beto/.test(txtBarra), 'a barra mostra o que foi feito: ' + txtBarra);
    await esperar(300);
    ok((await nRegras()) === r0 + 1, 'a escolha ensinou uma regra');
    await dz.click('#desfazer [data-act="desfazer"]');
    await esperar(1200);
    ok((await semDono(dz)) === n0 && (await nRegras()) === r0, `desfazer pela barra: a compra voltou e a regra saiu (${await semDono(dz)})`);
    ok(await dz.$eval('#desfazer', (e) => e.classList.contains('hidden')), 'sem nada para desfazer, a barra some');
    await dz.click('#semdono .linha:first-child .pbtn[data-dono="ela"]');
    await dz.click('#semdono .linha:first-child .pbtn[data-dono="p-carla"]');
    const n2 = await semDono(dz);
    await dz.click('#semdono [data-act="desfazer"]');
    await dz.click('#semdono [data-act="desfazer"]');
    ok((await semDono(dz)) === n0, `dois "Desfazer" seguidos voltam as duas (${n2} → ${await semDono(dz)})`);
    const linhasDe = (id) => dz.$$eval(`#separadas details[data-abre="sep-${id}"] .linha`, (ls) => ls.length);
    const beto0 = await linhasDe('ele'), ana0 = await linhasDe('ela');
    await dz.click('#separadas details[data-abre="sep-ele"] summary');
    await dz.click('#separadas details[data-abre="sep-ele"] .linha:first-child .pbtn[data-dono="ela"]');
    ok((await linhasDe('ele')) === beto0 - 1 && (await linhasDe('ela')) === ana0 + 1, 'trocar uma compra já separada: saiu de Beto e foi para Ana');
    ok(await dz.$eval('#separadas details[data-abre="sep-ele"]', (d) => d.open), 'o grupo continua aberto depois de trocar');
    const sdAntesTirar = await semDono(dz);
    await dz.click('#separadas details[data-abre="sep-ela"] summary');
    await dz.click('#separadas details[data-abre="sep-ela"] .linha:first-child .pbtn[aria-pressed="true"]');
    ok((await semDono(dz)) !== sdAntesTirar && (await linhasDe('ela')) === ana0, `tocar de novo no nome marcado devolve para Sem dono (${sdAntesTirar} → ${await semDono(dz)})`);
    const sdAntesDiv = await semDono(dz);
    await dz.click('#separadas details[data-abre="sep-dividir"] summary');
    await dz.click('#separadas details[data-abre="sep-dividir"] .linha:first-child [data-act="abrir-div"]');
    await dz.click('[data-act="tirar-div"]');
    ok((await semDono(dz)) !== sdAntesDiv && (await linhasDe('dividir')) === 0, 'compra dividida: "Voltar para Sem dono" funciona');
    await dz.click('[data-abre="pag"] summary');
    await dz.selectOption('.sel-pagador', 'ele');
    ok(/Pagamento de R\$\s?100,00 → Beto/.test(await dz.$eval('#desfazer .dz-txt', (e) => e.textContent)), 'pagamento também pode ser desfeito');
    await dz.click('#desfazer [data-act="desfazer"]');
    ok((await dz.$eval('.sel-pagador', (s) => s.value)) === '' && (await dz.$eval('[data-abre="pag"]', (d) => d.open)), 'desfazer o pagamento: voltou para "Não marcado"');
    await dz.screenshot({ path: DIR + '/tela-desfazer.png', fullPage: true });
    const sdFinal = await semDono(dz);
    await esperar(1200);
    await dz.reload(); await dz.waitForSelector('#semdono:not(.hidden)');
    ok((await semDono(dz)) === sdFinal, 'depois de recarregar, as trocas continuam (' + sdFinal + ')');

    // 17) Separar uma por vez (celular)
    const um = await celular(browser, 'umporvez'); paginas.push(um);
    await um.goto(BASE); await um.waitForSelector('#vazio:not(.hidden)');
    await um.setInputFiles('#inp-backup', DIR + '/backup-inventado.json');
    await um.click('[data-act="confirmar-restaurar"]'); await um.waitForSelector('#semdono:not(.hidden)');
    await um.screenshot({ path: DIR + '/tela-resumo-celular.png' });
    const alturaResumo = await um.$eval('#resumo', (e) => e.getBoundingClientRect().height);
    ok(alturaResumo < 480, `resumo compacto no celular (${Math.round(alturaResumo)} px de altura)`);
    const alvos = await um.$$eval('#semdono .pbtn', (bs) => bs.map((b) => b.getBoundingClientRect().height));
    ok(alvos.length && alvos.every((a) => a >= 44), 'botões de quem é com pelo menos 44 px de altura');
    ok(await um.$eval('#inp-backup', () => parseFloat(getComputedStyle(document.querySelector('#sel-fatura')).fontSize) >= 16), 'campos com letra 16 px (sem zoom no iPhone)');
    await um.click('.pl-item.sem [data-act="foco-entrar"]');
    await um.waitForSelector('.foco-card');
    await um.screenshot({ path: DIR + '/tela-uma-por-vez.png' });
    const titulo = () => um.$eval('#semdono h2', (e) => e.textContent);
    const atual = () => um.$eval('.foco-desc', (e) => e.textContent);
    const prim = await atual();
    ok((await titulo()) === 'Faltam 3', 'uma por vez: mostra quantas faltam');
    await um.click('.foco-botoes .pbtn[data-dono="ele"]');
    const seg = await atual();
    ok(seg !== prim && (await titulo()) === 'Faltam 2', `uma por vez: escolheu e já veio a próxima (${prim} → ${seg})`);
    await um.click('[data-act="foco-pular"]');
    const ter = await atual();
    ok(ter !== seg && /1 pulada/.test(await um.$eval('#semdono', (e) => e.innerText)), `pular mostra a próxima (${ter})`);
    await um.click('.foco-botoes [data-act="abrir-div"]');
    await um.click('[data-act="confirmar-div"]');
    ok((await atual()) === seg, 'dividir passa para a próxima, e a pulada volta no fim');
    await um.click('#semdono [data-act="desfazer"]');
    ok((await atual()) === ter && (await titulo()) === 'Faltam 2', 'desfazer dentro do modo traz a compra de volta');
    await um.click('.foco-botoes .pbtn[data-dono="ela"]');
    ok((await atual()) === seg, 'depois dela, volta a pulada');
    await um.click('.foco-botoes .pbtn[data-dono="p-carla"]');
    await esperarTexto(um, '#semdono', /Tudo separado!/);
    ok(true, 'uma por vez: termina em "Tudo separado!"');
    await um.click('[data-act="foco-sair"]');
    ok(!(await um.$('.foco-card')) && /Tudo separado nesta fatura/.test(await um.$eval('#semdono', (e) => e.innerText)), 'volta para a lista');
    await esperar(1200);
    await um.reload(); await um.waitForSelector('#semdono:not(.hidden)');
    ok(/Tudo separado nesta fatura/.test(await um.$eval('#semdono', (e) => e.innerText)), 'depois de recarregar continua tudo separado');
    await um.click('[data-act="aba"][data-aba="graficos"]'); await um.waitForSelector('#graficos:not(.hidden)');
    await um.screenshot({ path: DIR + '/tela-graficos-celular.png', fullPage: true });
    const larguraPagina = await um.evaluate(() => document.documentElement.scrollWidth);
    ok(larguraPagina <= 390, `nada passa da largura do celular (${larguraPagina} px)`);

    // 19) Subir de novo a mesma fatura, trocar a data, arquivo com uma compra a mais
    const linhasInv = JSON.parse(fs.readFileSync(DIR + '/backup-inventado.json', 'utf8')).dados['faturas/2026-12-11'].linhas;
    const csvIgual = 'date,title,amount\n' + linhasInv.map((l) => `${l.data},${l.desc},${l.valor.toFixed(2)}`).join('\n') + '\n';
    fs.writeFileSync(DIR + '/Nubank_2026-12-11.csv', csvIgual);
    fs.mkdirSync(DIR + '/mais', { recursive: true });
    fs.writeFileSync(DIR + '/mais/Nubank_2026-12-11.csv', csvIgual + '2026-11-29,Sorveteria Inventada,9.90\n');
    const up = await celular(browser, 'subir'); paginas.push(up);
    await up.goto(BASE); await up.waitForSelector('#vazio:not(.hidden)');
    await up.setInputFiles('#inp-backup', DIR + '/backup-inventado.json');
    await up.click('[data-act="confirmar-restaurar"]'); await up.waitForSelector('#semdono:not(.hidden)');
    await up.setInputFiles('#inp-file', DIR + '/Nubank_2026-12-11.csv');
    await esperarTexto(up, '#upload', /já está no app/);
    ok(!(await up.$('#upload [data-act="confirmar-upload"]')) && /nada novo/.test(await up.$eval('#upload', (e) => e.innerText)), 'mesma fatura de novo: o app avisa que não tem nada novo');
    ok(/Compras de 19\/11 a 28\/11/.test(await up.$eval('#upload', (e) => e.innerText)), 'mostra o período das compras do arquivo');
    await up.screenshot({ path: DIR + '/tela-mesma-fatura.png' });
    await up.fill('#inp-venc', '2027-02-11');
    await esperarTexto(up, '#upload', /Fatura nova: Vencimento 11\/02\/2027/);
    await up.click('[data-act="confirmar-upload"]'); await esperar(300);
    ok((await faturaVista(up)).includes('11/02/2027') && (await up.$$eval('#sel-fatura option', (o) => o.length)) === 2, 'trocar a data salva como fatura nova e mostra ela');
    await up.setInputFiles('#inp-file', DIR + '/mais/Nubank_2026-12-11.csv');
    await esperarTexto(up, '#upload', /Atualizar a fatura/);
    ok(/entram 1 linha nova/.test(await up.$eval('#upload', (e) => e.innerText)), 'arquivo com uma compra a mais: avisa que entra 1 linha nova');
    await up.click('[data-act="confirmar-upload"]'); await esperar(300);
    ok((await faturaVista(up)).includes('11/12/2026') && /Sorveteria/.test(await up.$eval('#semdono', (e) => e.innerText)), 'depois de atualizar, mostra a fatura com a compra nova');

    // 20) Dividir com valores diferentes
    const dv = await celular(browser, 'valores'); paginas.push(dv);
    await dv.goto(BASE); await dv.waitForSelector('#vazio:not(.hidden)');
    await dv.setInputFiles('#inp-backup', DIR + '/backup-inventado.json');
    await dv.click('[data-act="confirmar-restaurar"]'); await dv.waitForSelector('#semdono:not(.hidden)');
    const parteDe = (n) => dv.$$eval('#resumo .pl-item', (els, n) => { const t = els.find((e) => e.querySelector('.pl-nome').textContent === n); return t ? t.querySelector('.pl-val').textContent : null; }, n);
    const regrasDv = () => dv.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('fatura-a-dois:v1') || '{}')).filter((k) => k.startsWith('regras/')).length);
    const rDv0 = await regrasDv();
    await dv.locator('#semdono .linha', { hasText: 'Livraria Imaginaria' }).locator('[data-act="abrir-div"]').click();
    await dv.click('.divpick [data-act="div-modo"][data-modo="valores"]');
    await dv.fill('.divpick .inp-parte[data-pid="ele"]', '30');
    await dv.fill('.divpick .inp-parte[data-pid="ela"]', '20');
    ok(/passou R\$\s?4,10/.test(await dv.$eval('.div-soma', (e) => e.textContent)) && await dv.$eval('.divpick [data-act="confirmar-div"]', (b) => b.disabled), 'soma errada: mostra quanto passou e não deixa salvar');
    await dv.fill('.divpick .inp-parte[data-pid="ela"]', '');
    await dv.click('.divpick [data-act="div-resto"][data-pid="ela"]');
    ok((await dv.$eval('.divpick .inp-parte[data-pid="ela"]', (i) => i.value)) === '15,90' && /fecha certinho/.test(await dv.$eval('.div-soma', (e) => e.textContent)), '"o resto" completa o que falta (15,90)');
    await dv.screenshot({ path: DIR + '/tela-dividir-valores.png' });
    await dv.click('.divpick [data-act="confirmar-div"]');
    ok(/Livraria Imaginaria[\s\S]*Beto R\$\s?30,00 · Ana R\$\s?15,90/.test(await dv.$eval('#separadas details[data-abre="sep-dividir"]', (d) => d.textContent)), 'a compra mostra quanto ficou com cada um');
    ok(/R\$\s?51,50/.test(await parteDe('Beto')) && /R\$\s?84,90/.test(await parteDe('Ana')), `os totais usam os valores digitados (Beto ${await parteDe('Beto')}, Ana ${await parteDe('Ana')})`);
    await esperar(300);
    ok((await regrasDv()) === rDv0, 'valores digitados não viram regra para as próximas faturas');
    ok((await dv.$$eval('#resumo [data-act="copiar"]', (e) => e.length)) === 0, 'resumo: "Copiar resumo" fica escondido até tocar no nome');
    await dv.locator('#resumo .pl-item', { hasText: 'Beto' }).locator('.pl-row').click();
    ok((await dv.$$eval('#resumo [data-act="copiar"]', (e) => e.length)) === 1, 'resumo: tocar no nome mostra "Copiar resumo" só dessa pessoa');
    await dv.locator('#resumo .pl-item', { hasText: 'Beto' }).locator('[data-act="copiar"]').click(); await esperar(300);
    const resumoBeto = await dv.evaluate(() => navigator.clipboard.readText());
    ok(/Livraria Imaginaria\s+R\$\s?30,00 \(sua parte de R\$\s?45,90\)/.test(resumoBeto), 'o resumo do Beto mostra a parte dele na compra dividida');
    await dv.click('#semdono [data-act="desfazer"]');
    ok(/R\$\s?21,50/.test(await parteDe('Beto')) && /Livraria Imaginaria/.test(await dv.$eval('#semdono', (e) => e.textContent)), 'desfazer volta a compra para Sem dono');
    // parcela dividida com valores: a próxima parcela já vem dividida igual
    await dv.click('#separadas details[data-abre="sep-ela"] summary');
    await dv.locator('#separadas details[data-abre="sep-ela"] .linha', { hasText: 'Loja Ficticia' }).locator('[data-act="abrir-div"]').click();
    await dv.click('.divpick [data-act="div-modo"][data-modo="valores"]');
    await dv.fill('.divpick .inp-parte[data-pid="ele"]', '40');
    await dv.fill('.divpick .inp-parte[data-pid="ela"]', '');
    await dv.click('.divpick [data-act="div-resto"][data-pid="ela"]');
    await dv.click('.divpick [data-act="confirmar-div"]');
    await dv.setInputFiles('#inp-file', DIR + '/Nubank_2027-01-11.csv');
    await esperarTexto(dv, '#upload', /Fatura nova/);
    await dv.click('[data-act="confirmar-upload"]'); await esperar(400);
    ok(/Loja Ficticia - Parcela 3\/5[\s\S]*Beto R\$\s?40,00 · Ana R\$\s?20,00/.test(await dv.$eval('#separadas details[data-abre="sep-dividir"]', (d) => d.textContent)), 'a parcela seguinte já vem dividida com os mesmos valores');
    // abrir de novo mostra os valores salvos
    await dv.click('#separadas details[data-abre="sep-dividir"] summary');
    await dv.locator('#separadas details[data-abre="sep-dividir"] .linha', { hasText: 'Loja Ficticia' }).locator('[data-act="abrir-div"]').click();
    ok((await dv.$eval('.divpick', (b) => b.dataset.modo)) === 'valores' && (await dv.$eval('.divpick .inp-parte[data-pid="ele"]', (i) => i.value)) === '40,00', 'abrir de novo mostra os valores que estavam');
    await dv.click('.divpick [data-act="fechar-div"]');
    await esperar(1200); await dv.reload(); await dv.waitForSelector('#semdono:not(.hidden)');
    ok(/Beto R\$\s?40,00 · Ana R\$\s?20,00/.test(await dv.$eval('#separadas', (e) => e.textContent)), 'depois de recarregar, os valores continuam');

    const erros = paginas.flatMap((p) => p.erros);
    ok(!erros.length, 'console sem erros' + (erros.length ? ': ' + erros.join(' | ') : ''));
  } catch (e) {
    falhas++; console.log('ERRO NO TESTE:', e.message.split('\n').slice(0, 6).join('\n'));
    console.log('últimas chamadas:', R.log.slice(-12).join(' | '));
    for (const p of paginas) { try { console.log('  status', await status(p)); } catch (_) { /* fechada */ } }
  } finally { await browser.close(); srv.kill(); }
  console.log(falhas ? `\n${falhas} FALHA(S)` : '\nTUDO CERTO');
  console.log('prints em ' + DIR);
  process.exit(falhas ? 1 : 0);
})();
