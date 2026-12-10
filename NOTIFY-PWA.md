# Notificador PWA por Barbeiro (sem QR, 24/7, grátis)

Este módulo envia uma notificação push para o celular de **cada barbeiro separadamente** (Lucas Dantas e Victor Emanuel) a cada novo agendamento (nome, data e horário), sem precisar manter terminal ligado nem escanear QR code. Ele usa:
- Netlify Functions (serverless, sempre online)
- Web Push API (VAPID)
- Supabase Webhooks (dispara no `INSERT` da tabela `bookings`)

Arquivos do módulo:
```
notify-pwa/                     # Páginas para ativar notificações
  index.html                    # Seletor geral de barbeiro (/notify/)
  main.js                       # Lógica compartilhada de inscrição push
  sw.js                         # Service Worker geral
  manifest.webmanifest
  lucas/                        # PWA dedicada para Lucas Dantas (/notify/lucas/)
    index.html
    manifest.webmanifest
    sw.js
  victor/                       # PWA dedicada para Victor Emanuel (/notify/victor/)
    index.html
    manifest.webmanifest
    sw.js
netlify/
  lib/barberPush.js             # Resolução e roteamento por barbeiro
  functions/
    push-vapid-public.js        # Expõe a VAPID public key (/api/push-vapid-public)
    push-barbers.js             # Lista barbeiros ativos (/api/push-barbers)
    push-register.js            # Salva inscrições push vinculadas ao barbeiro (/api/push-register)
    booking-notify-push.js      # Recebe webhook e envia push somente para o barbeiro do agendamento (/api/booking-notify-push)
scripts/
  copy-notify-pwa.cjs           # Copia notify-pwa para dist/notify no postbuild
  add-barber-id-to-push-subscriptions.sql # Migração opcional para coluna barber_id
```

Durante o build, a pasta `notify-pwa` é copiada recursivamente para `dist/notify`, ficando acessível em:
- Geral (com seletor): `https://SEU-SITE.netlify.app/notify/`
- Dedicado para **Victor Emanuel**: `https://SEU-SITE.netlify.app/notify/victor/`
- Dedicado para **Lucas Dantas**: `https://SEU-SITE.netlify.app/notify/lucas/`

---

## Como funciona a separação entre Lucas e Victor
- Cada agendamento em `public.bookings` contém `barber_id`.
- Quando o webhook do Supabase chama `/api/booking-notify-push`, a função identifica o barbeiro dono do agendamento (`barber_id`) e envia a notificação **apenas** para os dispositivos inscritos daquele barbeiro.
- **Compatibilidade com Lucas:** inscrições antigas já cadastradas com `label = 'barbeiro'` continuam sendo roteadas automaticamente para **Lucas Dantas**, sem precisar reconfigurar o iPhone dele e sem que ele receba notificações do Victor.
- (Opcional) Você pode rodar [add-barber-id-to-push-subscriptions.sql](scripts/add-barber-id-to-push-subscriptions.sql) no SQL Editor do Supabase para adicionar a coluna `barber_id` à tabela `push_subscriptions`. Mesmo sem rodar o SQL, a separação já funciona pela coluna `label` (`barber:<slug>:<barber_id>`).

---

## Como ativar no iPhone do Victor (passo a passo)
> Requisito: iPhone com **iOS 16.4 ou superior** usando o navegador **Safari** (Chrome no iPhone não instala PWA com push).

1. **Abra o Safari** no iPhone do Victor e acesse o link dedicado dele:
   `https://SEU-SITE.netlify.app/notify/victor/`
2. Toque no ícone de **Compartilhar** na barra inferior do Safari (o quadrado com uma seta apontando para cima).
3. Role as opções para baixo e toque em **Adicionar à Tela de Início**.
4. Confirme o nome (**Notif. Victor**) e toque em **Adicionar** no canto superior direito.
5. **Feche o Safari** e volte para a Tela de Início do iPhone.
6. Toque no novo ícone **Notif. Victor** que foi criado na Tela de Início (ele abrirá em tela cheia como um aplicativo).
7. Toque no botão azul **Ativar notificações (Victor)**.
8. Quando o iPhone exibir o pop-up perguntando se deseja permitir notificações, toque em **Permitir**.
9. Aguarde aparecer a mensagem **"Notificações ativadas para Victor Emanuel!"**.
10. Pronto! Pode fechar o aplicativo. Para testar, faça um agendamento no site escolhendo **Victor Emanuel** e verifique a notificação chegando na tela do iPhone dele (e confirmando que o Lucas não recebe esse aviso).

---

## Configuração inicial (caso precise revisar Netlify/Supabase)

### 1) Variáveis na Netlify
No painel do site → Site configuration → Environment variables:
- `SUPABASE_URL` = URL do projeto Supabase
- `SUPABASE_SERVICE_KEY` = `service_role` (somente nas functions; não exposta ao cliente)
- `VAPID_PUBLIC_KEY` = chave pública VAPID
- `VAPID_PRIVATE_KEY` = chave privada VAPID
- `VAPID_SUBJECT` = `mailto:seuemail@dominio.com` (ou URL do site)
- (Opcional) `SHARED_WEBHOOK_SECRET` = segredo para validar o header `x-webhook-secret`

### 2) Webhook do Supabase
- Supabase Dashboard → Database → Webhooks (ou Realtime → Webhooks)
  - Event: `INSERT`
  - Schema: `public`
  - Table: `bookings`
  - URL: `https://SEU-SITE.netlify.app/api/booking-notify-push`
  - Headers (se usar segredo): `x-webhook-secret: <SHARED_WEBHOOK_SECRET>`

### 3) Dicas úteis no iPhone
- Se a notificação não aparecer com som/banner, verifique no iPhone em **Ajustes → Notificações → Notif. Victor** se **Permitir Notificações**, **Tela Bloqueada**, **Central de Notificações**, **Banners** e **Sons** estão ligados.
- Se o Victor trocar de iPhone no futuro, basta repetir os passos no aparelho novo.
- Para revogar um aparelho antigo, apague a linha correspondente na tabela `push_subscriptions` do Supabase ou mude `enabled` para `false`.
