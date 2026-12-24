# Testes da parte de conta (Firebase)

Rodam no emulador do Firestore, com as regras de `firestore.rules` e dados inventados. O login é de mentira (o emulador de Auth pede Java 25).

```
mkdir /tmp/fb && cd /tmp/fb && npm init -y && npm install firebase jsdom --legacy-peer-deps
cp <repo>/testes/firebase/*.mjs .
curl -o emu.jar https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.19.7.jar
java -jar emu.jar --host 127.0.0.1 --port 8089 --rules <repo>/firestore.rules --project_id demo-fatura &
node teste-conta.mjs <repo>     # conta.js e regras: quem vê, quem grava, convites
node teste-tela.mjs <repo>      # a tela "Conta e família" no jsdom: criar conta, criar grupo levando os dados, convite
```

Limpe o emulador entre rodadas: `curl -X DELETE "http://127.0.0.1:8089/emulator/v1/projects/demo-fatura/databases/(default)/documents"`.
Os dois têm que terminar em "TUDO CERTO".
