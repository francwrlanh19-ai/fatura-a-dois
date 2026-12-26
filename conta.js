// Contas (entrar com Google) e grupos no Firebase. Só é carregado quando firebase-config.js tem a configuração do projeto.
// Firestore:
//   usuarios/{uid}                 { grupos: [gid] }                       só o próprio usuário lê e grava
//   grupos/{gid}                   { nome, criadoPor, criadoEm }
//   grupos/{gid}/membros/{uid}     { nome, email, papel: "dono"|"membro", convite?, entrouEm }
//   grupos/{gid}/<coleção>/<doc>   os mesmos documentos do app (faturas, regras, config) e, depois, o planner (orcamento, metas, contas)
//   convites/{código}              { gid, nomeGrupo, criadoPor, criadoEm, expiraEm }
// As regras de segurança estão em firestore.rules.

export const COLECOES = ["faturas", "regras", "config", "orcamento", "metas", "contas"];
const DIAS_CONVITE = 7;

export function criarConta(fb, config) {
  const { initializeApp } = fb.app;
  const A = fb.auth, F = fb.fs;
  const app = initializeApp(config);
  const auth = A.getAuth(app);
  try { auth.languageCode = "pt"; } catch (_) { /* ignora */ }
  const db = F.getFirestore(app);

  const ref = (gid, caminho) => F.doc(db, "grupos", gid, ...caminho.split("/"));
  const limpo = (x) => JSON.parse(JSON.stringify(x));
  const codigoNovo = () => {
    const b = crypto.getRandomValues(new Uint8Array(18));
    return Array.from(b, (n) => "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"[n % 57]).join("");
  };
  function erro(e) {
    const c = String((e && e.code) || "");
    if (/network|unavailable/.test(c)) return { code: "rede" };
    if (/permission|unauthenticated/.test(c)) return { code: "permissao" };
    if (/popup-closed|cancelled-popup|user-cancelled/.test(c)) return { code: "cancelou" };
    if (/popup-blocked/.test(c)) return { code: "popup" };
    if (/too-many-requests/.test(c)) return { code: "muitas" };
    if (/unauthorized-domain/.test(c)) return { code: "dominio" };
    if (/operation-not-allowed/.test(c)) return { code: "desligado" };
    return { code: "erro", detalhe: c };
  }
  const PROPRIOS = new Set(["deslogado", "convite"]);
  const tentar = async (fn) => { try { return await fn(); } catch (e) { throw (e && PROPRIOS.has(e.code) ? e : erro(e)); } };

  return {
    // ---- entrar e sair ----
    aoMudarUsuario(cb) { return A.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid, nome: u.displayName || "", email: u.email || "", foto: u.photoURL || "" } : null)); },
    entrarGoogle: () => tentar(() => A.signInWithPopup(auth, new A.GoogleAuthProvider())),
    sair: () => tentar(() => A.signOut(auth)),
    usuario() { const u = auth.currentUser; return u ? { uid: u.uid, nome: u.displayName || "", email: u.email || "", foto: u.photoURL || "" } : null; },

    // ---- grupos ----
    async meusGrupos() {
      return tentar(async () => {
        const u = auth.currentUser; if (!u) return [];
        const d = await F.getDoc(F.doc(db, "usuarios", u.uid));
        const privado = d.exists() ? d.data().privado : null;
        const ids = (d.exists() && Array.isArray(d.data().grupos)) ? d.data().grupos.filter((x) => typeof x === "string" && x !== privado) : [];
        const lista = [];
        for (const gid of ids) {
          try {
            const g = await F.getDoc(F.doc(db, "grupos", gid));
            const m = await F.getDoc(F.doc(db, "grupos", gid, "membros", u.uid));
            if (g.exists() && m.exists()) lista.push({ id: gid, nome: String(g.data().nome || "Grupo"), papel: m.data().papel });
          } catch (_) { /* saiu ou foi tirado do grupo */ }
        }
        return lista;
      });
    },
    async criarGrupo(nome) {
      return tentar(async () => {
        const u = auth.currentUser; if (!u) throw { code: "deslogado" };
        const g = F.doc(F.collection(db, "grupos"));
        await F.setDoc(g, { nome: String(nome || "Minha casa").trim().slice(0, 40) || "Minha casa", criadoPor: u.uid, criadoEm: F.serverTimestamp() });
        await F.setDoc(F.doc(db, "grupos", g.id, "membros", u.uid), { nome: (u.displayName || u.email || "").slice(0, 40), email: u.email || "", papel: "dono", entrouEm: F.serverTimestamp() });
        await F.setDoc(F.doc(db, "usuarios", u.uid), { grupos: F.arrayUnion(g.id) }, { merge: true });
        return g.id;
      });
    },
    // Espaço só da pessoa: um grupo em que só ela está, guardado em usuarios/{uid}.privado (não aparece na lista de grupos).
    async espacoPrivado() {
      return tentar(async () => {
        const u = auth.currentUser; if (!u) throw { code: "deslogado" };
        const ru = F.doc(db, "usuarios", u.uid);
        const d = await F.getDoc(ru);
        const atual = d.exists() ? d.data().privado : null;
        if (typeof atual === "string" && atual) {
          try { const m = await F.getDoc(F.doc(db, "grupos", atual, "membros", u.uid)); if (m.exists()) return atual; } catch (_) { /* cria outro */ }
        }
        const g = F.doc(F.collection(db, "grupos"));
        await F.setDoc(g, { nome: "Só eu", criadoPor: u.uid, criadoEm: F.serverTimestamp() });
        await F.setDoc(F.doc(db, "grupos", g.id, "membros", u.uid), { nome: (u.displayName || u.email || "").slice(0, 40), email: u.email || "", papel: "dono", entrouEm: F.serverTimestamp() });
        await F.setDoc(ru, { privado: g.id }, { merge: true });
        return g.id;
      });
    },
    async membros(gid) {
      return tentar(async () => {
        const s = await F.getDocs(F.collection(db, "grupos", gid, "membros"));
        return s.docs.map((d) => ({ uid: d.id, nome: String(d.data().nome || ""), email: String(d.data().email || ""), papel: d.data().papel }));
      });
    },
    async tirarMembro(gid, uid) { return tentar(() => F.deleteDoc(F.doc(db, "grupos", gid, "membros", uid))); },
    async sairDoGrupo(gid) {
      return tentar(async () => {
        const u = auth.currentUser; if (!u) return;
        await F.deleteDoc(F.doc(db, "grupos", gid, "membros", u.uid));
        await F.setDoc(F.doc(db, "usuarios", u.uid), { grupos: F.arrayRemove(gid) }, { merge: true });
      });
    },

    // ---- convites ----
    async criarConvite(gid, nomeGrupo) {
      return tentar(async () => {
        const u = auth.currentUser; if (!u) throw { code: "deslogado" };
        const codigo = codigoNovo();
        const expira = new Date(Date.now() + DIAS_CONVITE * 864e5);
        await F.setDoc(F.doc(db, "convites", codigo), { gid, nomeGrupo: String(nomeGrupo || "").slice(0, 40), criadoPor: u.uid, criadoEm: F.serverTimestamp(), expiraEm: F.Timestamp.fromDate(expira) });
        return codigo;
      });
    },
    async lerConvite(codigo) {
      return tentar(async () => {
        const d = await F.getDoc(F.doc(db, "convites", codigo));
        if (!d.exists()) return null;
        const x = d.data();
        const expira = x.expiraEm && x.expiraEm.toDate ? x.expiraEm.toDate() : null;
        return { gid: String(x.gid), nomeGrupo: String(x.nomeGrupo || "Grupo"), vencido: !!expira && expira.getTime() < Date.now() };
      });
    },
    async entrarNoGrupo(codigo) {
      return tentar(async () => {
        const u = auth.currentUser; if (!u) throw { code: "deslogado" };
        const c = await F.getDoc(F.doc(db, "convites", codigo));
        if (!c.exists()) throw { code: "convite" };
        const gid = String(c.data().gid);
        await F.setDoc(F.doc(db, "grupos", gid, "membros", u.uid), { nome: (u.displayName || u.email || "").slice(0, 40), email: u.email || "", papel: "membro", convite: codigo, entrouEm: F.serverTimestamp() });
        await F.setDoc(F.doc(db, "usuarios", u.uid), { grupos: F.arrayUnion(gid) }, { merge: true });
        return gid;
      });
    },

    // ---- dados do grupo ----
    // aoMudar(colecao, { caminho: documento }, completo) a cada mudança; completo = já veio do servidor.
    ouvirGrupo(gid, aoMudar, aoErro) {
      const fins = COLECOES.map((col) => F.onSnapshot(F.collection(db, "grupos", gid, col), { includeMetadataChanges: true }, (s) => {
        const docs = {};
        for (const d of s.docs) docs[col + "/" + d.id] = d.data();
        aoMudar(col, docs, !s.metadata.fromCache);
      }, (e) => aoErro && aoErro(erro(e))));
      return () => fins.forEach((f) => f());
    },
    gravar: (gid, caminho, dados) => tentar(() => (dados === undefined || dados === null ? F.deleteDoc(ref(gid, caminho)) : F.setDoc(ref(gid, caminho), limpo(dados)))),
    // Copia vários documentos de uma vez (levar os dados do celular para o grupo). Não apaga nada que já esteja lá.
    async importar(gid, dados, soNovos) {
      return tentar(async () => {
        let existentes = new Set();
        if (soNovos) for (const col of COLECOES) { const s = await F.getDocs(F.collection(db, "grupos", gid, col)); s.docs.forEach((d) => existentes.add(col + "/" + d.id)); }
        const caminhos = Object.keys(dados).filter((k) => COLECOES.includes(k.split("/")[0]) && !existentes.has(k));
        // um documento por vez, de 20 em 20 (as regras de segurança limitam as consultas de cada gravação em lote)
        for (let i = 0; i < caminhos.length; i += 20) await Promise.all(caminhos.slice(i, i + 20).map((k) => F.setDoc(ref(gid, k), limpo(dados[k]))));
        return caminhos.length;
      });
    },
  };
}
