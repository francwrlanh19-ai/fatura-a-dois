// Testa conta.js e firestore.rules nos emuladores do Firebase (Auth + Firestore), com dados inventados.
import * as appMod from "firebase/app";
import * as authMod from "firebase/auth";
import * as fsMod from "firebase/firestore";
import { readFileSync } from "fs";
const { criarConta } = await import(process.argv[2] + "/conta.js");
const dados = JSON.parse(readFileSync(process.argv[2] + "/testes/dados-inventados.json", "utf8")).dados;
let falhas = 0;
const ok = (c, m) => { console.log((c ? "OK   " : "FALHA") + " " + m); if (!c) falhas++; };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function nega(p) { try { await p; return false; } catch (e) { return e && ["permissao", "convite", "permission-denied"].includes(e.code); } }

// Auth de mentira (o emulador de Auth precisa de Java 25); o Firestore é o emulador de verdade, com as regras, e recebe o uid pelo mockUserToken.
const senhas = {};
function authFalso(nome) {
  const a = { currentUser: null, ouvintes: [] };
  const avisar = () => a.ouvintes.forEach((f) => f(a.currentUser));
  return {
    getAuth: () => a,
    onAuthStateChanged: (x, cb) => { a.ouvintes.push(cb); setTimeout(() => cb(a.currentUser), 0); return () => {}; },
    createUserWithEmailAndPassword: async (x, email, senha) => { if (senhas[email]) throw { code: "auth/email-already-in-use" }; senhas[email] = senha; a.currentUser = { uid: nome, email, displayName: null }; avisar(); return { user: a.currentUser }; },
    updateProfile: async (u, p) => { u.displayName = p.displayName; },
    signInWithEmailAndPassword: async (x, email, senha) => { if (senhas[email] !== senha) throw { code: "auth/invalid-credential" }; a.currentUser = { uid: nome, email, displayName: nome }; avisar(); },
    signOut: async () => { a.currentUser = null; avisar(); },
    GoogleAuthProvider: class {}, signInWithPopup: async () => { throw { code: "auth/popup-closed-by-user" }; },
    sendPasswordResetEmail: async () => {},
  };
}
function pessoa(nome) {
  const fb = {
    app: { initializeApp: (c) => appMod.initializeApp(c, nome) },
    auth: authFalso(nome),
    fs: { ...fsMod, getFirestore: (a) => { const x = fsMod.getFirestore(a); fsMod.connectFirestoreEmulator(x, "127.0.0.1", 8089, { mockUserToken: { user_id: nome, sub: nome } }); return x; } },
  };
  const api = criarConta(fb, { apiKey: "fake", projectId: "demo-fatura", authDomain: "demo-fatura.firebaseapp.com" });
  return { api, db: () => fsMod.getFirestore(appMod.getApp(nome)), auth: () => fb.auth.getAuth() };
}
function ouvir(api, gid) {
  const st = { docs: {}, cols: new Set(), erro: null };
  st.parar = api.ouvirGrupo(gid, (col, d, completo) => { for (const k of Object.keys(st.docs)) if (k.startsWith(col + "/")) delete st.docs[k]; Object.assign(st.docs, d); if (completo) st.cols.add(col); }, (e) => { st.erro = e; });
  return st;
}

const A = pessoa("a"), B = pessoa("b"), C = pessoa("c");
await A.api.criarContaEmail("Francisco Teste", "a@teste.invalid", "senha123");
await B.api.criarContaEmail("Beatriz Teste", "b@teste.invalid", "senha123");
await C.api.criarContaEmail("Carlos Teste", "c@teste.invalid", "senha123");
ok(A.api.usuario().nome === "Francisco Teste", "conta com e-mail e nome");
try { await B.api.entrarEmail("b@teste.invalid", "errada"); ok(false, "senha errada"); } catch (e) { ok(e.code === "senha-errada", "senha errada vira 'senha-errada' (" + e.code + ")"); }
await B.api.entrarEmail("b@teste.invalid", "senha123");

const gid = await A.api.criarGrupo("Casa A");
ok(/^[A-Za-z0-9]{10,40}$/.test(gid), "grupo criado: " + gid);
const n = await A.api.importar(gid, dados, false);
ok(n === Object.keys(dados).length, `importou ${n} de ${Object.keys(dados).length} documentos`);
const n2 = await A.api.importar(gid, dados, true);
ok(n2 === 0, "importar de novo (só novos) não duplica nada");
const gA = await A.api.meusGrupos(); console.log("gA", JSON.stringify(gA));
ok(gA.some((g) => g.id === gid && g.nome === "Casa A" && g.papel === "dono"), "A vê o grupo como dono");

const oA = ouvir(A.api, gid);
await espera(1500);
ok(oA.cols.size === 6 && !oA.erro, "A ouve as 6 coleções do grupo");
ok(JSON.stringify(oA.docs["faturas/2026-12-11"]) === JSON.stringify(dados["faturas/2026-12-11"]), "fatura chegou igual à original");

// B, de fora, não vê nem grava
const oB0 = ouvir(B.api, gid); await espera(1000);
ok(oB0.erro && oB0.erro.code === "permissao", "B (de fora) não lê o grupo");
oB0.parar();
ok(await nega(B.api.gravar(gid, "faturas/2026-12-11", { x: 1 })), "B (de fora) não grava no grupo");
ok(await nega(B.api.membros(gid)), "B (de fora) não lista membros");
ok(await nega(fsMod.setDoc(fsMod.doc(B.db(), "grupos", gid, "membros", B.auth().currentUser.uid), { nome: "B", email: "", papel: "dono" })), "B não entra como dono no grupo de A");
ok(await nega(fsMod.setDoc(fsMod.doc(B.db(), "grupos", gid, "membros", B.auth().currentUser.uid), { nome: "B", email: "", papel: "membro", convite: "naoexisteessecodigo12" })), "B não entra com convite que não existe");
ok(await nega(B.api.criarConvite(gid, "Casa A")), "B (de fora) não cria convite");
ok(await nega(fsMod.getDocs(fsMod.collection(B.db(), "convites"))), "ninguém lista os convites");
ok(await nega(fsMod.getDoc(fsMod.doc(B.db(), "usuarios", A.auth().currentUser.uid))), "B não lê a lista de grupos de A");

// convite
const cod = await A.api.criarConvite(gid, "Casa A");
const info = await B.api.lerConvite(cod);
ok(info && info.gid === gid && info.nomeGrupo === "Casa A" && !info.vencido, "B lê o convite");
const gB = await B.api.entrarNoGrupo(cod);
ok(gB === gid, "B entra no grupo com o convite");
const oB = ouvir(B.api, gid); await espera(1500);
ok(!oB.erro && oB.docs["config/pessoas"], "B (membro) vê os dados");
await B.api.gravar(gid, "regras/teste-b", { padrao: "loja b", dono: "ele" });
await espera(800);
ok(oA.docs["regras/teste-b"] && oA.docs["regras/teste-b"].padrao === "loja b", "o que B grava aparece para A");
await A.api.gravar(gid, "regras/teste-b", null);
await espera(800);
ok(!oB.docs["regras/teste-b"], "A apaga e some para B");
ok(await nega(fsMod.setDoc(fsMod.doc(B.db(), "grupos", gid, "membros", B.auth().currentUser.uid), { nome: "B", email: "b@teste.invalid", papel: "dono", convite: cod }, { merge: true })), "B não vira dono");
ok(await nega(fsMod.setDoc(fsMod.doc(B.db(), "grupos", gid), { nome: "Outro nome", criadoPor: A.auth().currentUser.uid })), "B (membro) não renomeia o grupo");
ok(await nega(B.api.tirarMembro(gid, A.auth().currentUser.uid)), "B (membro) não tira o dono");
ok((await B.api.meusGrupos()).some((g) => g.id === gid && g.papel === "membro"), "B vê o grupo como membro");

// planner e coleção desconhecida
await A.api.gravar(gid, "orcamento/2027-01", { mercado: 800 });
await A.api.gravar(gid, "metas/viagem", { nome: "Noruega", alvo: 10000 });
await A.api.gravar(gid, "contas/luz", { nome: "Luz", dia: 10 });
ok(true, "planner: orçamento, metas e contas gravam");
ok(await nega(fsMod.setDoc(fsMod.doc(A.db(), "grupos", gid, "outra", "x"), { a: 1 })), "coleção fora da lista é barrada");

// convite vencido e grupo de outra casa
const vencido = "VencidoTesteXXXXXXXXXX";
await fsMod.setDoc(fsMod.doc(A.db(), "convites", vencido), { gid, nomeGrupo: "Casa A", criadoPor: A.auth().currentUser.uid, criadoEm: fsMod.serverTimestamp(), expiraEm: fsMod.Timestamp.fromDate(new Date(Date.now() - 1000)) });
ok((await C.api.lerConvite(vencido)).vencido === true, "convite vencido aparece como vencido");
ok(await nega(C.api.entrarNoGrupo(vencido)), "C não entra com convite vencido");
const gidC = await C.api.criarGrupo("Casa C");
const codC = await C.api.criarConvite(gidC, "Casa C");
ok(await nega(fsMod.setDoc(fsMod.doc(C.db(), "grupos", gid, "membros", C.auth().currentUser.uid), { nome: "C", email: "", papel: "membro", convite: codC })), "convite de outro grupo não abre este");
const oC = ouvir(C.api, gid); await espera(1000);
ok(oC.erro && oC.erro.code === "permissao", "C não lê o grupo de A"); oC.parar();

// tirar e sair
await A.api.tirarMembro(gid, B.auth().currentUser.uid);
oB.parar(); const oB2 = ouvir(B.api, gid); await espera(1000);
ok(oB2.erro && oB2.erro.code === "permissao", "B tirado deixa de ver (" + (oB2.erro && oB2.erro.code) + ")"); oB2.parar();
ok(await nega(B.api.gravar(gid, "faturas/x", { a: 1 })), "B tirado não grava");
const gB2 = await B.api.meusGrupos();
ok(!gB2.some((g) => g.id === gid), "B tirado não vê mais o grupo na lista");
const cod2 = await A.api.criarConvite(gid, "Casa A");
await C.api.entrarNoGrupo(cod2);
await C.api.sairDoGrupo(gid);
ok(!(await C.api.meusGrupos()).some((g) => g.id === gid), "C entra e sai do grupo");
oA.parar(); oB.parar();
console.log(falhas ? `${falhas} FALHA(S)` : "TUDO CERTO");
process.exit(falhas ? 1 : 0);
