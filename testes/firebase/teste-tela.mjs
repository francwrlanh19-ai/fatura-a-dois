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
  GoogleAuthProvider: class {}, signInWithPopup: async () => { throw { code: "auth/popup-closed-by-user" }; },
  sendPasswordResetEmail: async () => {},
};
const conectados = new Set();
const fs = { ...fsMod, getFirestore: (a) => { const x = fsMod.getFirestore(a); if (!conectados.has(a.name)) { conectados.add(a.name); fsMod.connectFirestoreEmulator(x, "127.0.0.1", 8089, { mockUserToken: { user_id: a.name, sub: a.name } }); } return x; } };
const app = { initializeApp: (c) => appMod.getApps().find((x) => x.name === uidAtual) || appMod.initializeApp(c, uidAtual) };

let html = readFileSync(RAIZ + "/index.html", "utf8");
const IMPORTS = /Promise\.all\(\[import\("\.\/vendor\/firebase\/firebase-app\.js"\), import\("\.\/vendor\/firebase\/firebase-auth\.js"\),\s*import\("\.\/vendor\/firebase\/firebase-firestore\.js"\), import\("\.\/conta\.js"\)\]\)/;
if (!IMPORTS.test(html)) { console.log("FALHA não achei os imports"); process.exit(1); }
html = html.replace(IMPORTS, "window.__carregar()").replace('<script src="firebase-config.js"></script>', "");
const htmlSemConfig = html;

const erros = [];
function abrir(storage, comConfig) {
  const vc = new VirtualConsole();
  let recarregou = false;
  vc.on("jsdomError", (e) => { const m = String(e.message); if (/navigation/.test(m)) recarregou = true; else if (!/Not implemented: HTMLCanvas/.test(m)) erros.push(m); });
  vc.on("error", (e) => erros.push(String(e)));
  const dom = new JSDOM(html, { url: "https://francwrlanh19-ai.github.io/fatura-a-dois/", runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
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
const textoDe = (d, sel) => (d.querySelector(sel) || { textContent: "" }).textContent;
const clicar = (d, w, sel) => { const el = d.querySelector(sel); if (!el) throw new Error("sem " + sel); el.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); };
const enviar = (d, w, sel) => d.querySelector(sel).dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));

// 1) sem configuração: nada muda
let p = abrir(inicial, false);
await ate(() => p.d.querySelectorAll("#sel-fatura option").length > 0);
ok(p.d.querySelectorAll("#sel-fatura option").length === 1, "sem Firebase: a fatura do celular abre como antes");
ok(p.d.querySelector("#conta").classList.contains("hidden"), "sem Firebase: a parte de conta não aparece");
ok(!!p.d.querySelector("#btn-instalar"), "botão Instalar no celular existe");
p.w.close();

// 2) com configuração: entrar, criar grupo levando os dados
p = abrir(inicial, true);
await ate(() => !p.d.querySelector("#conta").classList.contains("hidden"));
ok(!p.d.querySelector("#conta").classList.contains("hidden") && textoDe(p.d, "#conta").includes("Conta e família"), "com Firebase: aparece “Conta e família”");
const det = p.d.querySelector("#det-conta"); det.open = true; det.dispatchEvent(new p.w.Event("toggle"));
await ate(() => p.d.querySelector("#form-conta"));
ok(!!p.d.querySelector("#form-conta"), "abre o formulário de entrar");
clicar(p.d, p.w, '[data-act="conta-form"]');
await ate(() => p.d.querySelector("#inp-conta-nome"));
p.d.querySelector("#inp-conta-nome").value = "Pessoa Um"; p.d.querySelector("#inp-conta-email").value = "um@teste.invalid"; p.d.querySelector("#inp-conta-senha").value = "senha123";
enviar(p.d, p.w, "#form-conta");
await ate(() => p.d.querySelector("#form-grupo button") && !p.d.querySelector("#form-grupo button").disabled && textoDe(p.d, "#conta").includes("Pessoa Um"));
ok(textoDe(p.d, "#conta").includes("Você entrou como Pessoa Um"), "conta criada e entrou");
ok(p.d.querySelector("#chk-levar") && p.d.querySelector("#chk-levar").checked, "oferece levar os dados do celular (marcado)");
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
p = abrir(depois, true);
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
await ate(() => p.d.querySelector("#form-conta"));
ok(!!p.d.querySelector("#form-conta"), "com convite, o celular novo já pede para entrar");
clicar(p.d, p.w, '[data-act="conta-form"]');
await ate(() => p.d.querySelector("#inp-conta-nome"));
p.d.querySelector("#inp-conta-nome").value = "Pessoa Dois"; p.d.querySelector("#inp-conta-email").value = "dois@teste.invalid"; p.d.querySelector("#inp-conta-senha").value = "senha123";
enviar(p.d, p.w, "#form-conta");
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
p.w.close();
ok(erros.length === 0, "sem erros no console" + (erros.length ? ": " + erros.slice(0, 3).join(" | ") : ""));
console.log(falhas ? `${falhas} FALHA(S)` : "TUDO CERTO");
process.exit(falhas ? 1 : 0);
