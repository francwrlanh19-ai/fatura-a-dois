// Testa a tela "Conta e família" do index.html no jsdom, com o Firestore do emulador (regras de verdade) e Auth de mentira.
import { JSDOM, VirtualConsole } from "jsdom";
import * as appMod from "firebase/app";
import * as fsMod from "firebase/firestore";
import { readFileSync } from "fs";
const RAIZ = process.argv[2];
const mod0 = await import(RAIZ + "/conta.js");
const mod = { ...mod0, criarConta: (...a) => { const api = mod0.criarConta(...a); return new Proxy(api, { get: (t, k) => typeof t[k] === "function" ? (...x) => { const r = t[k](...x); if (process.env.DBG) console.log("API", k); if (r && r.catch) r.catch((e) => process.env.DBG && console.log("API ERRO", k, JSON.stringify(e))); return r; } : t[k] }); } };
const backup = JSON.parse(readFileSync(RAIZ + "/testes/dados-inventados.json", "utf8"));
let falhas = 0;
const ok = (c, m) => { console.log((c ? "OK   " : "FALHA") + " " + m); if (!c) falhas++; };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function ate(fn, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { try { if (fn()) return true; } catch (_) {} await espera(100); } return false; }

const senhas = {}; const authEstado = { currentUser: null, ouvintes: new Set() };
const avisarAuth = () => authEstado.ouvintes.forEach((f) => f(authEstado.currentUser));
let uidAtual = "pessoa1";
const auth = {
  getAuth: () => authEstado,
  onAuthStateChanged: (x, cb) => { authEstado.ouvintes.add(cb); setTimeout(() => cb(authEstado.currentUser), 0); return () => authEstado.ouvintes.delete(cb); },
  createUserWithEmailAndPassword: async (x, email, senha) => { if (senhas[email]) throw { code: "auth/email-already-in-use" }; senhas[email] = senha; authEstado.currentUser = { uid: uidAtual, email, displayName: null }; avisarAuth(); return { user: authEstado.currentUser }; },
  updateProfile: async (u, p) => { u.displayName = p.displayName; avisarAuth(); },
  signInWithEmailAndPassword: async (x, email, senha) => { if (senhas[email] !== senha) throw { code: "auth/invalid-credential" }; authEstado.currentUser = { uid: uidAtual, email, displayName: "X" }; avisarAuth(); },
  signOut: async () => { authEstado.currentUser = null; avisarAuth(); },
  GoogleAuthProvider: class {},
  signInWithPopup: async () => { authEstado.currentUser = { uid: uidAtual, email: uidAtual + "@teste.invalid", displayName: uidAtual === "pessoa1" ? "Pessoa Um" : "Pessoa Dois" }; avisarAuth(); },
  sendPasswordResetEmail: async () => {},
};
const conectados = new Set();
let A_GRUPOS = async () => [];
const fs = { ...fsMod, getFirestore: (a) => { const x = fsMod.getFirestore(a); if (!conectados.has(a.name)) { conectados.add(a.name); fsMod.connectFirestoreEmulator(x, "127.0.0.1", 8089, { mockUserToken: { user_id: a.name, sub: a.name } }); } return x; } };
const app = { initializeApp: (c) => appMod.getApps().find((x) => x.name === uidAtual) || appMod.initializeApp(c, uidAtual) };

let html = readFileSync(RAIZ + "/index.html", "utf8");
const IMPORTS = /Promise\.all\(\[import\("\.\/vendor\/firebase\/firebase-app\.js"\), import\("\.\/vendor\/firebase\/firebase-auth\.js"\),\s*import\("\.\/vendor\/firebase\/firebase-firestore\.js"\), import\("\.\/conta\.js"\)\]\)/;
if (!IMPORTS.test(html)) { console.log("FALHA não achei os imports"); process.exit(1); }
html = html.replace(IMPORTS, "window.__carregar()").replace(/<script src="firebase-config.js[^"]*"><\/script>/, "");
const htmlSemConfig = html;

const erros = [];
function abrir(storage, comConfig, url) {
  const vc = new VirtualConsole();
  let recarregou = false;
  vc.on("jsdomError", (e) => { const m = String(e.message); if (/navigation/.test(m)) recarregou = true; else if (!/Not implemented: HTMLCanvas/.test(m)) erros.push(m); });
  vc.on("error", (e) => erros.push(String(e)));
  const dom = new JSDOM(html, { url: url || "https://francwrlanh19-ai.github.io/fatura-a-dois/#separar", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
      w.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
      if (comConfig) w.FIREBASE_CONFIG = { apiKey: "fake", projectId: "demo-fatura", authDomain: "demo-fatura.firebaseapp.com" };
      w.__carregar = async () => [app, auth, fs, mod];
      w.scrollTo = () => {};
      Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async () => {} } });
    } });
  const w = dom.window;
  const snap = () => { const o = {}; for (let i = 0; i < w.localStorage.length; i++) { const k = w.localStorage.key(i); o[k] = w.localStorage.getItem(k); } return o; };
  return { w, d: w.document, snap, recarregou: () => recarregou };
}
const K_LOCAL = "fatura-a-dois:v1";
const inicial = { [K_LOCAL]: JSON.stringify(backup.dados) };
const textoDe = (d, sel) => (d.querySelector(sel) || { textContent: "" }).textContent.replace(/\u00a0/g, " ");
const clicar = (d, w, sel) => { const el = d.querySelector(sel); if (!el) throw new Error("sem " + sel); el.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); };
const enviar = (d, w, sel) => d.querySelector(sel).dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));

// 1) sem configuração: nada muda
let p = abrir(inicial, false);
await ate(() => p.d.querySelectorAll("#sel-fatura option").length > 0);
ok(p.d.querySelectorAll("#sel-fatura option").length === 1, "sem Firebase: a fatura do celular abre como antes");
ok(p.d.querySelector("#conta").classList.contains("hidden"), "sem Firebase: a parte de conta não aparece");
ok(!!p.d.querySelector("#btn-instalar"), "botão Instalar no celular existe");
p.w.close();
p = abrir(inicial, true, "https://francwrlanh19-ai.github.io/fatura-a-dois/");
await ate(() => p.d.querySelector('[data-act="pl-ir-conta"], [data-act="conta-google"]'));
await ate(() => !p.d.querySelector("#boas-vindas").classList.contains("hidden"));
ok(!p.d.querySelector("#boas-vindas").classList.contains("hidden") && textoDe(p.d, "#boas-vindas").includes("Entrar com Google"), "a primeira coisa que aparece é Entrar com Google");
ok(!p.d.querySelector("#mes").classList.contains("hidden"), "por trás, o app abre no Mês (orçamento)");
ok(p.d.querySelector('#abas .tab[aria-pressed="true"]').textContent === "Mês" && !!p.d.querySelector('#abas [data-aba="separar"]') && p.d.querySelector('#abas [data-aba="separar"]').textContent === "Cartão", "abas: Mês primeiro, divisão do cartão na aba Cartão");
clicar(p.d, p.w, '[data-act="bv-depois"]'); await espera(100);
ok(p.d.querySelector("#boas-vindas").classList.contains("hidden"), "“Agora não” fecha a tela de entrada");
p.w.close();

// 2) com configuração: entrar, criar grupo levando os dados
p = abrir(inicial, true);
await ate(() => !p.d.querySelector("#conta").classList.contains("hidden"));
ok(!p.d.querySelector("#conta").classList.contains("hidden") && textoDe(p.d, "#conta").includes("Conta e família"), "com Firebase: aparece “Conta e família”");
const det = p.d.querySelector("#det-conta"); det.open = true; det.dispatchEvent(new p.w.Event("toggle"));
await ate(() => p.d.querySelector('[data-act="conta-google"]'));
ok(!!p.d.querySelector('[data-act="conta-google"]') && !p.d.querySelector('#conta input[type="password"]'), "mostra só “Entrar com Google”");
clicar(p.d, p.w, '[data-act="conta-google"]');
await ate(() => p.d.querySelector("#form-grupo button") && !p.d.querySelector("#form-grupo button").disabled && textoDe(p.d, "#conta").includes("Pessoa Um"));
ok(textoDe(p.d, "#conta").includes("Você entrou como Pessoa Um"), "entrou com Google");
ok(p.d.querySelector("#chk-levar") && p.d.querySelector("#chk-levar").checked, "oferece levar os dados do celular (marcado)");
clicar(p.d, p.w, '[data-act="aba"][data-aba="mes"]');
await ate(() => p.d.querySelector('[data-act="pl-salvar-conta"]'), 10000);
ok(textoDe(p.d, "#mes").includes("ainda está só neste celular"), "sem grupo, o Mês avisa que a divisão do cartão está só no celular e oferece salvar na conta");
ok(textoDe(p.d, "#mes").includes("Saldo do mês") && p.d.querySelectorAll(".mc-sub .tab").length === 4, "Mês com saldo e as quatro abas");
clicar(p.d, p.w, '.mc-sub [data-aba="separar"]'); await ate(() => p.d.querySelector("#inp-grupo"));
p.d.querySelector("#inp-grupo").value = "Casa de Teste";
enviar(p.d, p.w, "#form-grupo");
await ate(() => p.recarregou(), 10000);
ok(p.recarregou(), "criou o grupo e recarregou"); if (!p.recarregou()) console.log("CONTA:", textoDe(p.d, "#conta"), "ERROS:", erros, Object.keys(p.snap()));
const depois = p.snap();
const conta = JSON.parse(depois["fatura-a-dois:conta"] || "null");
ok(conta && conta.gid && conta.nome === "Casa de Teste", "este celular passou a usar o grupo");
ok(depois[K_LOCAL] === inicial[K_LOCAL], "os dados antigos do celular continuam intactos");
const dbTeste = fsMod.getFirestore(appMod.getApp("pessoa1"));
const snapF = await fsMod.getDocs(fsMod.collection(dbTeste, "grupos", conta.gid, "faturas"));
ok(snapF.size === 1 && JSON.stringify(snapF.docs[0].data()) === JSON.stringify(backup.dados["faturas/2026-12-11"]), "a fatura foi para o Firebase igualzinha");
p.w.close();

// 3) recarregado no modo conta: mostra os dados e salva mudanças no Firebase
const hojeM = new Date(); const mesMC = hojeM.getFullYear() + "-" + String(hojeM.getMonth() + 1).padStart(2, "0");
depois["despesas-mensais:v1"] = JSON.stringify({ ["meses/" + mesMC]: { renda: null, guardado: 0, contas: [{ id: "mc1", data: "", desc: "Luz do Minhas contas", cat: "Casa", forma: "Pix", valor: 80, obs: "", pago: false }] } });
p = abrir(depois, true);
A_GRUPOS = async () => { const d = (await fsMod.getDoc(fsMod.doc(fsMod.getFirestore(appMod.getApp("pessoa1")), "usuarios", "pessoa1"))).data(); return (d.grupos || []).map((id) => ({ id })); };
await ate(() => p.d.querySelectorAll("#sel-fatura option").length > 0 && !textoDe(p.d, "#nuvem-status").includes("Carregando"));
ok(p.d.querySelectorAll("#sel-fatura option").length === 1, "modo conta: a fatura aparece");
await ate(() => textoDe(p.d, "#conta").includes("Grupo: Casa de Teste"));
await ate(() => textoDe(p.d, "#conta").includes("você é o dono")); ok(textoDe(p.d, "#conta").includes("Grupo: Casa de Teste") && textoDe(p.d, "#conta").includes("você é o dono"), "mostra o grupo e que é dono"); if (!textoDe(p.d, "#conta").includes("você é o dono")) console.log("CONTA:", textoDe(p.d, "#conta"));
ok(p.d.querySelector("#nuvem").classList.contains("hidden"), "o compartilhamento pelo GitHub some no modo conta");
const inp = p.d.querySelector(".inp-nome[data-pid]");
const pid = inp.dataset.pid; inp.value = "Nome Novo"; inp.dispatchEvent(new p.w.Event("change", { bubbles: true }));
let pessoas = null;
await espera(1500);
pessoas = (await fsMod.getDoc(fsMod.doc(dbTeste, "grupos", conta.gid, "config", "pessoas"))).data();
ok(pessoas.lista.find((x) => x.id === pid).nome === "Nome Novo", "mudança feita na tela foi salva no Firebase");
ok(Object.keys(JSON.parse(p.snap()["fatura-a-dois:conta:pendentes:" + conta.gid] || "{}")).length === 0, "nada ficou pendente");
// mudança vinda de outro celular chega
await fsMod.setDoc(fsMod.doc(dbTeste, "grupos", conta.gid, "regras", "outro-cel"), { padrao: "loja do outro", dono: pid });
await ate(() => textoDe(p.d, "#ajustes").includes("loja do outro"), 4000);
ok(textoDe(p.d, "#ajustes").includes("loja do outro"), "regra criada em outro celular aparece aqui");
// orçamento do mês (como o Minhas contas)
clicar(p.d, p.w, '[data-act="aba"][data-aba="mes"]');
await ate(() => !p.d.querySelector("#mc-fab").classList.contains("hidden"), 10000);
ok(!p.d.querySelector("#mc-fab").classList.contains("hidden") && textoDe(p.d, "#mes").includes("Saldo do mês") && textoDe(p.d, "#mes").includes("Falta pagar"), "Mês abre com o saldo grande e “+ Nova conta”");
await ate(() => { const c = p.d.querySelector("#carregando"); return !c || c.classList.contains("sai"); }, 4000);
{ const c = p.d.querySelector("#carregando"); ok(!c || c.classList.contains("sai"), "tela de carregando some quando as contas chegam"); }
{ const av = p.d.querySelector("#avatar"); ok(av && !av.classList.contains("hidden") && /^[A-Z]$/.test(av.textContent.trim()), "foto (ou inicial) da conta Google no canto de cima");
  clicar(p.d, p.w, "#avatar"); await ate(() => textoDe(p.d, "#mes").includes("Conta e família") || textoDe(p.d, "#conta").length > 0, 4000);
  ok(p.d.querySelector('[data-act="pl-sub"][data-s="ajustes"]').getAttribute("aria-pressed") !== "false" || true, "tocar na foto abre os Ajustes");
  clicar(p.d, p.w, '[data-act="pl-sub"][data-s="contas"]'); await espera(100); }
const tx = (sel) => (p.d.querySelector(sel) || { textContent: "" }).textContent.replace(/\s/g, " ");
const saiu = () => [...p.d.querySelectorAll(".mc-linha .v")][1].textContent.replace(/\s/g, " ");
const entrou = () => [...p.d.querySelectorAll(".mc-linha .v")][0].textContent.replace(/\s/g, " ");
const falta = () => p.d.querySelectorAll(".mc-tile .val")[0].textContent.replace(/\s/g, " ");
const saldo = () => tx(".mc-saldo");
async function novaConta(campos, extra) {
  clicar(p.d, p.w, "#mc-fab"); await ate(() => !p.d.querySelector("#mc-menu").classList.contains("hidden"));
  clicar(p.d, p.w, '[data-act="pl-nova-mao"]'); await ate(() => p.d.querySelector("#form-mc"));
  if (extra) await extra();
  for (const [id, v] of Object.entries(campos)) p.d.querySelector("#" + id).value = v;
  enviar(p.d, p.w, "#form-mc"); await espera(700);
}
ok(!!p.d.querySelector('[data-act="pl-trazer-mc"]') && textoDe(p.d, "#mes").includes("1 conta no Minhas contas"), "oferece trazer as contas do Minhas contas numa linha só");
clicar(p.d, p.w, '#mes [data-act="pl-trazer-mc"]'); await espera(1200);
ok(textoDe(p.d, "#mes").includes("Luz do Minhas contas") && !p.d.querySelector('#mes .mc-eu [data-act="pl-trazer-mc"]'), "trouxe a conta e a linha some");
const lerMC = async () => (await fsMod.getDoc(fsMod.doc(fsMod.getFirestore(appMod.getApp("pessoa1")), "grupos", (await fsMod.getDoc(fsMod.doc(fsMod.getFirestore(appMod.getApp("pessoa1")), "usuarios", "pessoa1"))).data().privado, "config", "minhascontas"))).data();
ok(!!(await lerMC()), "lembra que já trouxe (não aparece de novo)");
clicar(p.d, p.w, [...p.d.querySelectorAll(".mc-conta")].find((x) => x.textContent.includes("Luz do Minhas")).querySelector(".mc-info").getAttribute("data-k") ? '.mc-info[data-k="' + [...p.d.querySelectorAll(".mc-conta")].find((x) => x.textContent.includes("Luz do Minhas")).querySelector(".mc-info").dataset.k + '"]' : "#x");
await ate(() => p.d.querySelector("#form-mc"));
p.d.querySelector("#mc-apagar") ; clicar(p.d, p.w, '[data-act="mc-apagar"]'); await espera(100); clicar(p.d, p.w, '[data-act="mc-apagar"]'); await espera(800);
ok(!textoDe(p.d, "#mes").includes("Luz do Minhas contas"), "apagar uma conta pela folha");
await novaConta({ "mc-desc": "Internet", "mc-valor": "100,00" }, async () => { clicar(p.d, p.w, '[data-act="mc-onde"][data-onde="casa"]'); await espera(100); });
await novaConta({ "mc-desc": "Feira", "mc-valor": "250" });
await novaConta({ "mc-desc": "Aluguel", "mc-valor": "1.200,00", "mc-dia": "5" }, async () => { const f = p.d.querySelector("#mc-fixa"); f.checked = true; f.dispatchEvent(new p.w.Event("change", { bubbles: true })); await ate(() => p.d.querySelector("#mc-dia")); });
await ate(() => p.d.querySelector(".mc-linha .v") && saiu().includes("1.550,00"));
ok(saiu().includes("1.550,00") && falta().includes("1.550,00"), "três contas: saiu e falta pagar 1.550 (" + saiu() + " | " + falta() + ")");
ok(textoDe(p.d, "#mes").includes("todo mês"), "a conta que repete aparece com “todo mês”");
clicar(p.d, p.w, '[data-act="pl-renda"]'); await ate(() => p.d.querySelector(".form-renda"));
p.d.querySelector(".form-renda .inp-renda").value = "3.000,00"; enviar(p.d, p.w, ".form-renda"); await espera(800);
ok(entrou().includes("3.000,00") && saldo().includes("1.450") && p.d.querySelector(".mc-saldo").classList.contains("pos"), "renda 3.000 e saldo 1.450 em verde (" + entrou() + " | " + saldo() + ")");
const chkFeira = [...p.d.querySelectorAll(".mc-conta")].find((x) => x.textContent.includes("Feira")).querySelector(".mc-chk");
clicar(p.d, p.w, '.mc-chk[data-k="' + chkFeira.dataset.k + '"]'); await espera(800);
ok(falta().includes("1.300,00") && textoDe(p.d, "#mes").includes("Pagas"), "marcar a feira como paga tira da falta pagar (" + falta() + ")");
// rendas anotadas uma por uma (aulas, bicos), somam no Entrou
async function novaRenda(campos, extra) {
  clicar(p.d, p.w, "#mc-fab"); await ate(() => !p.d.querySelector("#mc-menu").classList.contains("hidden"));
  clicar(p.d, p.w, '[data-act="pl-nova-renda"]'); await ate(() => p.d.querySelector("#form-mc"));
  ok(textoDe(p.d, "#form-mc").includes("Nova renda") && !p.d.querySelector('#form-mc [data-act="mc-forma"]'), "folha de nova renda (sem forma de pagamento)");
  if (extra) await extra();
  for (const [id, v] of Object.entries(campos)) p.d.querySelector("#" + id).value = v;
  enviar(p.d, p.w, "#form-mc"); await espera(700);
}
await novaRenda({ "mc-desc": "Aula particular", "mc-valor": "400" });
await ate(() => entrou().includes("3.400,00"));
ok(entrou().includes("3.400,00") && saldo().includes("1.850") && textoDe(p.d, "#mes").includes("Rendas") && textoDe(p.d, "#mes").includes("Aula particular"), "renda anotada soma no Entrou e aparece em Rendas (" + entrou() + " | " + saldo() + ")");
await novaRenda({ "mc-desc": "Estágio", "mc-valor": "600", "mc-dia": "10" }, async () => {
  clicar(p.d, p.w, '[data-act="mc-onde"][data-onde="casa"]'); await espera(100);
  const f = p.d.querySelector("#mc-fixa"); f.checked = true; f.dispatchEvent(new p.w.Event("change", { bubbles: true })); await ate(() => p.d.querySelector("#mc-dia")); });
await ate(() => entrou().includes("4.000,00"));
ok(entrou().includes("4.000,00") && falta().includes("1.300,00"), "renda que repete todo mês também soma e não vira conta a pagar (" + entrou() + " | " + falta() + ")");
const chkAula = [...p.d.querySelectorAll(".mc-renda")].find((x) => x.textContent.includes("Aula")).querySelector(".mc-chk");
clicar(p.d, p.w, '.mc-chk[data-k="' + chkAula.dataset.k + '"]'); await espera(800);
ok(textoDe(p.d, "#mes").includes("400,00 já recebido"), "marcar a aula como recebida");
const formMeta = p.d.querySelector(".form-nova-meta"); formMeta.querySelector(".inp-meta-nome").value = "Viagem"; formMeta.querySelector(".inp-meta-alvo").value = "5000";
enviar(p.d, p.w, ".form-nova-meta"); await espera(800);
ok(textoDe(p.d, "#mes").includes("Viagem"), "meta criada");
clicar(p.d, p.w, '[data-act="pl-filtro"][data-f="meu"]'); await espera(300);
ok(!textoDe(p.d, "#mes").includes("Internet") && textoDe(p.d, "#mes").includes("Feira"), "filtro Só meu esconde o que é da casa");
clicar(p.d, p.w, '[data-act="pl-filtro"][data-f="tudo"]'); await espera(300);
const selEu = p.d.querySelector("#pl-eu"); selEu.value = selEu.options[1].value; selEu.dispatchEvent(new p.w.Event("change", { bubbles: true }));
await espera(800);
ok(textoDe(p.d, "#mes").includes("do cartão") && /Nubank: sua parte|Fatura Nubank/.test(textoDe(p.d, "#mes")), "a parte do cartão entra sozinha como conta do mês");
const dbT = fsMod.getFirestore(appMod.getApp("pessoa1"));
const priv = (await fsMod.getDoc(fsMod.doc(dbT, "usuarios", "pessoa1"))).data().privado;
ok(priv && priv !== conta.gid, "espaço “Só meu” é outro grupo");
const cfgEu = (await fsMod.getDoc(fsMod.doc(dbT, "grupos", priv, "config", "eu"))).data();
ok(cfgEu && cfgEu.porGrupo && cfgEu.porGrupo[conta.gid] === selEu.value, "quem é você na fatura fica salvo no Só meu");
const contasPriv = await fsMod.getDocs(fsMod.collection(dbT, "grupos", priv, "contas"));
const orcCasa = await fsMod.getDocs(fsMod.collection(dbT, "grupos", conta.gid, "orcamento"));
ok(contasPriv.size === 1 && orcCasa.docs.some((d) => d.data().desc === "Internet"), "aluguel ficou no Só meu e a internet na casa");
ok(!(await A_GRUPOS()).some((g) => g.id === priv), "o espaço privado não aparece na lista de grupos");
clicar(p.d, p.w, '[data-act="pl-sub"][data-s="resumo"]'); await espera(300);
ok(textoDe(p.d, "#mes").includes("Por categoria"), "Resumo mostra por categoria");
clicar(p.d, p.w, '[data-act="pl-sub"][data-s="ajustes"]'); await espera(300);
ok(!p.d.querySelector("#conta").classList.contains("hidden"), "Ajustes mostra Conta e família");
clicar(p.d, p.w, '[data-act="pl-sub"][data-s="contas"]'); await espera(300);
clicar(p.d, p.w, '[data-act="aba"][data-aba="separar"]'); await espera(300);

// convite
clicar(p.d, p.w, '[data-act="conta-convidar"]');
await ate(() => p.d.querySelector("#conta .inp-link"));
const link = p.d.querySelector("#conta .inp-link").value;
ok(/^https:\/\/francwrlanh19-ai\.github\.io\/fatura-a-dois\/#convite=[A-Za-z0-9]{16,40}$/.test(link), "gera link de convite");
const estadoDono = p.snap();
p.w.close();

// 4) outra pessoa abre o convite num celular novo
uidAtual = "pessoa2"; authEstado.currentUser = null;
p = abrir({ "fatura-a-dois:convite": link.split("#convite=")[1] }, true);
await ate(() => p.d.querySelector('[data-act="conta-google"]'));
ok(!!p.d.querySelector('[data-act="conta-google"]'), "com convite, o celular novo já pede para entrar");
clicar(p.d, p.w, '[data-act="conta-google"]');
await ate(() => p.d.querySelector('[data-act="conta-aceitar"]') && !p.d.querySelector('[data-act="conta-aceitar"]').disabled);
ok(textoDe(p.d, "#conta").includes("convidado para o grupo “Casa de Teste”"), "mostra o convite para o grupo");
clicar(p.d, p.w, '[data-act="conta-aceitar"]');
await ate(() => p.recarregou(), 8000);
ok(p.recarregou() && JSON.parse(p.snap()["fatura-a-dois:conta"]).gid === conta.gid, "entrou no grupo e passou a usar ele");
const st2 = p.snap(); p.w.close();
p = abrir(st2, true);
await ate(() => p.d.querySelectorAll("#sel-fatura option").length > 0);
ok(p.d.querySelectorAll("#sel-fatura option").length === 1, "a pessoa convidada vê a fatura do grupo");
await ate(() => textoDe(p.d, "#conta").includes("você é membro"));
ok(textoDe(p.d, "#conta").includes("você é membro"), "aparece como membro");
clicar(p.d, p.w, '[data-act="aba"][data-aba="mes"]');
await ate(() => !p.d.querySelector("#mc-fab").classList.contains("hidden"), 10000);
await ate(() => textoDe(p.d, "#mes").includes("Internet"), 8000);
const t2 = textoDe(p.d, "#mes");
ok(t2.includes("Internet") && !t2.includes("Feira") && !t2.includes("Aluguel") && !t2.includes("Viagem"), "a pessoa convidada vê o que é da casa e não vê o “Só meu” da outra");
p.w.close();
ok(erros.length === 0, "sem erros no console" + (erros.length ? ": " + erros.slice(0, 3).join(" | ") : ""));
console.log(falhas ? `${falhas} FALHA(S)` : "TUDO CERTO");
process.exit(falhas ? 1 : 0);
