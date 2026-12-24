// Service worker: guarda o app no celular para abrir mesmo sem internet e deixa instalar na tela inicial.
// Sempre tenta a internet primeiro (assim a versão nova chega sozinha) e usa a cópia guardada quando está sem sinal.
// Só cuida dos arquivos do próprio app: GitHub, Firebase e Google passam direto.
const CACHE = "fatura-a-dois-v6";
const ARQUIVOS = ["./", "./index.html", "./manifest.webmanifest?v=2", "./wealth-192.png", "./wealth-512.png", "./wealth-180.png", "./firebase-config.js?v=3"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  const chave = req.mode === "navigate" ? "./index.html" : req;
  // "no-cache": confere sempre com o site, para não ficar preso numa versão velha guardada pelo navegador
  e.respondWith(fetch(new Request(req.url, { cache: "no-cache", credentials: "same-origin" })).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(chave, copia)); }
    return r;
  }).catch(() => caches.match(chave).then((hit) => hit || (req.mode === "navigate" ? caches.match("./") : Response.error()))));
});
