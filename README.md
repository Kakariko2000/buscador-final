# 🗺️ Buscador de Clientes Pro — SaaS Completo

Sistema SaaS completo para prospecção de clientes via Google Maps.

---

## 🚀 Rodar localmente

```bash
npm install
npm start
# Acesse: http://localhost:3000
```

**Login admin padrão:** `admin@admin.com` / `admin123`

---

## ☁️ Deploy no Railway (grátis)

1. Acesse [railway.app](https://railway.app) e crie uma conta
2. Clique em **New Project → Deploy from GitHub**
3. Faça upload desta pasta ou conecte ao GitHub
4. Configure as variáveis de ambiente (abaixo)
5. Railway gera um link público automaticamente

---

## 🔑 Variáveis de ambiente

Configure no Railway em **Settings → Variables**:

| Variável | Descrição | Obrigatório |
|----------|-----------|-------------|
| `JWT_SECRET` | Senha secreta para tokens (use algo longo e aleatório) | ✅ |
| `BASE_URL` | URL do seu sistema (ex: https://meusite.up.railway.app) | ✅ |
| `MP_TOKEN` | Token do MercadoPago (Access Token de produção) | Para cobrar |
| `SMTP_HOST` | Servidor SMTP (ex: smtp.gmail.com) | Para email |
| `SMTP_PORT` | Porta SMTP (587 para Gmail) | Para email |
| `SMTP_USER` | Email remetente | Para email |
| `SMTP_PASS` | Senha de app do Gmail | Para email |

---

## 💳 Configurar MercadoPago

1. Acesse [mercadopago.com.br/developers](https://www.mercadopago.com.br/developers)
2. Vá em **Suas integrações → Criar aplicação**
3. Copie o **Access Token de produção**
4. Cole na variável `MP_TOKEN`

---

## 📧 Configurar Email (Gmail)

1. Ative verificação em 2 etapas na conta Google
2. Acesse [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords)
3. Gere uma senha de app para "Email"
4. Use essa senha na variável `SMTP_PASS`

---

## 🌐 Domínio próprio

No Railway: **Settings → Domains → Custom Domain**
Digite seu domínio (ex: buscadordeclientes.com.br) e configure o DNS.

---

## 💰 Planos do sistema

| Plano | Preço | Buscas | Turbo |
|-------|-------|--------|-------|
| Básico | R$49/mês | 50 | ❌ |
| Pro | R$97/mês | 200 | ✅ |
| Ilimitado | R$197/mês | ∞ | ✅ |

---

## 📁 Arquivos de dados

| Arquivo | Conteúdo |
|---------|----------|
| `config.json` | API Key do Google |
| `users.json` | Usuários cadastrados |
| `clientes_data.json` | Notas e status dos clientes |
| `pagamentos.json` | Histórico de pagamentos |

**Importante:** Faça backup desses arquivos regularmente!

---

## 🔄 WhatsApp automático (próximo passo)

A integração com Evolution API para disparos automáticos será adicionada em breve.
