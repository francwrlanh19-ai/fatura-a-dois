# Wealth (Fatura a dois)

App de celular para dividir a fatura do cartão Nubank entre as pessoas que usam o cartão.

**Abrir o app:** https://francwrlanh19-ai.github.io/fatura-a-dois/

- Sobe o CSV da fatura (no app do Nubank: fatura → exportar).
- O app separa sozinho o que já conhece e pergunta só as compras novas.
- Cada pessoa tem o total dela, quanto falta devolver e um resumo pra copiar e mandar.
- Aba **Gráficos**: parcelas que ainda vão cair, histórico das faturas, gastos por tipo e Uber por semana.

Sem o link de compartilhamento, os dados ficam só no celular de quem usa, dentro do navegador. Use **Backup** pra guardar um arquivo com tudo e restaurar em outro celular.

## Ver a mesma fatura em mais de um celular

Com o link de compartilhamento (ele termina em `#k=` e uma senha), qualquer celular mostra a mesma fatura. Os dados ficam no arquivo `dados.json` da branch `dados`, trancados com a senha do link: sem o link, ninguém consegue ler.

- Para criar o link: no celular que tem a fatura, abra **Compartilhar esta fatura** (lá embaixo), cole a chave do GitHub e toque em **Criar link**.
- Quem só tem o link, só vê. A fatura se atualiza sozinha.
- Para editar em outro celular, abra o link e cole a mesma chave em **Compartilhamento → Chave de edição**. A chave fica só no celular de quem edita.
- Para criar a chave, use github.com/settings/personal-access-tokens/new. Dê acesso só a este repositório, com **Contents: Read and write**.

## Instalar no celular

Abra o site no Chrome (Android) e toque em **Instalar** no aviso, ou em **Instalar no celular**, lá embaixo. No iPhone, no Safari: Compartilhar → Adicionar à Tela de Início. É de graça, sem loja de apps, e abre mesmo sem internet.

## Conta e família (Firebase)

Quando o projeto do Firebase estiver ligado, aparece **Conta e família**: cada pessoa entra com a conta Google dela, cada casa tem o seu grupo, e só quem foi convidado vê os dados do grupo. O convite é um link que vale 7 dias.

## Mês

A aba **Mês** mostra quanto entrou, quanto saiu e quanto sobrou, os gastos por tipo, as contas do mês e as metas. Cada item é “Só meu” (só você vê) ou “Da casa” (todo mundo do grupo vê). A sua parte na fatura do cartão entra sozinha.
