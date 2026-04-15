const express = require('express');
const path    = require('path');
const fs      = require('fs');
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const nodemailer = require('nodemailer');

const app  = express();
const PORT = process.env.PORT || 3000;
const DIR  = path.join(__dirname, '..');

const JWT_SECRET  = process.env.JWT_SECRET  || 'buscador-saas-secret-MUDE-ISSO-2024';
const BASE_URL    = process.env.BASE_URL    || `http://localhost:${PORT}`;
const MP_TOKEN    = process.env.MP_TOKEN    || '';   // MercadoPago Access Token
const SMTP_HOST   = process.env.SMTP_HOST   || '';
const SMTP_PORT   = process.env.SMTP_PORT   || 587;
const SMTP_USER   = process.env.SMTP_USER   || '';
const SMTP_PASS   = process.env.SMTP_PASS   || '';
const SMTP_FROM   = process.env.SMTP_FROM   || 'noreply@buscadordeclientes.com.br';

// ─── FILES ───────────────────────────────────────────────────────────────────
const FILES = {
  config:   path.join(DIR, 'config.json'),
  users:    path.join(DIR, 'users.json'),
  clientes: path.join(DIR, 'clientes_data.json'),
  pagamentos: path.join(DIR, 'pagamentos.json'),
};

function rj(f, d={}) { try { return JSON.parse(fs.readFileSync(f,'utf-8')); } catch(_){ return d; } }
function wj(f, d)     { fs.writeFileSync(f, JSON.stringify(d, null, 2)); }
function loadConfig()    { return rj(FILES.config, {}); }
function loadUsers()     { return rj(FILES.users, {}); }
function saveUsers(u)    { wj(FILES.users, u); }
function loadClientes()  { return rj(FILES.clientes, {}); }
function saveClientes(d) { wj(FILES.clientes, d); }
function loadPagamentos(){ return rj(FILES.pagamentos, []); }
function savePagamentos(d){ wj(FILES.pagamentos, d); }
function getKey(k)       { return process.env[k] || loadConfig()[k] || ''; }
function sleep(ms)       { return new Promise(r => setTimeout(r, ms)); }

// ─── PLANOS ──────────────────────────────────────────────────────────────────
const PLANOS = {
  basico:    { nome:'Básico',    preco:4900,  buscas:50,   turbo:false, dias:30, label:'R$49/mês' },
  pro:       { nome:'Pro',       preco:9700,  buscas:200,  turbo:true,  dias:30, label:'R$97/mês' },
  ilimitado: { nome:'Ilimitado', preco:19700, buscas:9999, turbo:true,  dias:30, label:'R$197/mês'},
  admin:     { nome:'Admin',     preco:0,     buscas:9999, turbo:true,  dias:0,  label:'Admin' },
};

// ─── EMAIL ────────────────────────────────────────────────────────────────────
async function enviarEmail(para, assunto, html) {
  if (!SMTP_HOST || !SMTP_USER) { console.log('📧 Email (sem SMTP):', assunto, '->', para); return; }
  try {
    const t = nodemailer.createTransport({ host:SMTP_HOST, port:+SMTP_PORT, secure:+SMTP_PORT===465, auth:{user:SMTP_USER,pass:SMTP_PASS} });
    await t.sendMail({ from:`Buscador de Clientes <${SMTP_FROM}>`, to:para, subject:assunto, html });
    console.log('📧 Email enviado:', assunto, '->', para);
  } catch(e) { console.error('Erro email:', e.message); }
}

function emailBoasVindas(user, plano) {
  return `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
    <h2 style="color:#2563eb">Bem-vindo ao Buscador de Clientes Pro! 🗺️</h2>
    <p>Olá <strong>${user.nome}</strong>, sua conta foi criada com sucesso!</p>
    <div style="background:#eff6ff;border-radius:8px;padding:16px;margin:20px 0">
      <p style="margin:0"><strong>Seu plano:</strong> ${plano.nome} — ${plano.label}</p>
      <p style="margin:8px 0 0"><strong>Buscas disponíveis:</strong> ${plano.buscas>=9999?'Ilimitadas':plano.buscas+'/mês'}</p>
    </div>
    <a href="${BASE_URL}" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">Acessar o sistema →</a>
    <p style="color:#6b7280;font-size:13px;margin-top:24px">Dúvidas? Responda este email.</p>
  </div>`;
}

function emailPagamentoConfirmado(user, plano) {
  return `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
    <h2 style="color:#166534">✅ Pagamento confirmado!</h2>
    <p>Olá <strong>${user.nome}</strong>, recebemos seu pagamento.</p>
    <div style="background:#f0fdf4;border-radius:8px;padding:16px;margin:20px 0">
      <p style="margin:0"><strong>Plano:</strong> ${plano.nome}</p>
      <p style="margin:8px 0 0"><strong>Válido por:</strong> 30 dias</p>
    </div>
    <a href="${BASE_URL}" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">Acessar agora →</a>
  </div>`;
}

function emailPlanoExpirando(user, diasRestantes) {
  return `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
    <h2 style="color:#b45309">⚠️ Seu plano expira em ${diasRestantes} dias</h2>
    <p>Olá <strong>${user.nome}</strong>, renove agora para não perder o acesso.</p>
    <a href="${BASE_URL}/renovar" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">Renovar plano →</a>
  </div>`;
}

function emailPlanoExpirado(user) {
  return `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px 24px">
    <h2 style="color:#991b1b">❌ Seu plano expirou</h2>
    <p>Olá <strong>${user.nome}</strong>, seu acesso foi suspenso.</p>
    <a href="${BASE_URL}/renovar" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">Reativar agora →</a>
  </div>`;
}

// ─── VERIFICAR EXPIRAÇÃO (roda a cada hora) ───────────────────────────────────
function verificarExpiracoes() {
  const users = loadUsers();
  const agora = new Date();
  let changed = false;
  Object.values(users).forEach(u => {
    if (u.plano === 'admin') return;
    if (!u.expiraEm) return;
    const expira = new Date(u.expiraEm);
    const dias = Math.ceil((expira - agora) / (1000*60*60*24));
    if (dias === 3 && !u.avisado3dias) {
      enviarEmail(u.email, 'Seu plano expira em 3 dias!', emailPlanoExpirando(u, 3));
      users[u.id].avisado3dias = true; changed = true;
    }
    if (dias <= 0 && u.ativo) {
      users[u.id].ativo = false; changed = true;
      enviarEmail(u.email, 'Seu plano expirou', emailPlanoExpirado(u));
      console.log(`⏰ Plano expirado: ${u.email}`);
    }
  });
  if (changed) saveUsers(users);
}
setInterval(verificarExpiracoes, 60 * 60 * 1000);
setTimeout(verificarExpiracoes, 5000);

// ─── INIT ADMIN ───────────────────────────────────────────────────────────────
function initAdmin() {
  const users = loadUsers();
  const hasAdmin = Object.values(users).some(u => u.plano === 'admin');
  if (!hasAdmin) {
    const id = uuidv4();
    users[id] = { id, nome:'Administrador', email:'admin@admin.com', senha:bcrypt.hashSync('admin123',10), plano:'admin', buscasUsadas:0, ativo:true, criadoEm:new Date().toISOString() };
    saveUsers(users);
    console.log('\n👤 Admin: admin@admin.com / admin123\n');
  }
}

// ─── MIDDLEWARE ───────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.static(path.join(DIR, 'public')));

function auth(req, res, next) {
  const token = (req.headers['authorization']||'').replace('Bearer ','');
  if (!token) return res.status(401).json({ error:'Não autenticado.' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    const u = loadUsers()[req.user.id];
    if (!u || !u.ativo) return res.status(401).json({ error:'Conta inativa.' });
    req.userFull = u; next();
  } catch(_) { res.status(401).json({ error:'Token inválido.' }); }
}

function adminOnly(req, res, next) {
  if (req.userFull.plano !== 'admin') return res.status(403).json({ error:'Acesso negado.' });
  next();
}

// ─── AUTH ─────────────────────────────────────────────────────────────────────
app.post('/api/auth/login', async (req, res) => {
  const { email, senha } = req.body;
  const users = loadUsers();
  const u = Object.values(users).find(x => x.email.toLowerCase() === (email||'').toLowerCase());
  if (!u || !bcrypt.compareSync(senha||'', u.senha)) return res.status(401).json({ error:'Email ou senha incorretos.' });
  if (!u.ativo) return res.status(403).json({ error:'Conta suspensa. Contate o suporte.' });
  const token = jwt.sign({ id:u.id, email:u.email, plano:u.plano }, JWT_SECRET, { expiresIn:'7d' });
  const p = PLANOS[u.plano]||PLANOS.basico;
  res.json({ token, user:{ id:u.id, nome:u.nome, email:u.email, plano:u.plano, planoNome:p.nome, buscasUsadas:u.buscasUsadas, buscasLimit:p.buscas, turbo:p.turbo, expiraEm:u.expiraEm||null } });
});

app.post('/api/auth/registro', async (req, res) => {
  const { nome, email, senha } = req.body;
  if (!nome||!email||!senha) return res.status(400).json({ error:'Preencha todos os campos.' });
  const users = loadUsers();
  if (Object.values(users).some(x => x.email.toLowerCase()===email.toLowerCase())) return res.status(400).json({ error:'Email já cadastrado.' });
  const id = uuidv4();
  users[id] = { id, nome, email, senha:bcrypt.hashSync(senha,10), plano:'pendente', buscasUsadas:0, ativo:false, criadoEm:new Date().toISOString() };
  saveUsers(users);
  res.json({ ok:true, message:'Conta criada. Escolha um plano para ativar.' });
});

app.get('/api/auth/me', auth, (req, res) => {
  const u = req.userFull;
  const p = PLANOS[u.plano]||PLANOS.basico;
  res.json({ id:u.id, nome:u.nome, email:u.email, plano:u.plano, planoNome:p.nome, buscasUsadas:u.buscasUsadas, buscasLimit:p.buscas, turbo:p.turbo, expiraEm:u.expiraEm||null });
});

app.post('/api/auth/trocar-senha', auth, (req, res) => {
  const { senhaAtual, novaSenha } = req.body;
  const users = loadUsers();
  if (!bcrypt.compareSync(senhaAtual, users[req.user.id].senha)) return res.status(400).json({ error:'Senha atual incorreta.' });
  users[req.user.id].senha = bcrypt.hashSync(novaSenha, 10);
  saveUsers(users); res.json({ ok:true });
});

// ─── MERCADOPAGO ──────────────────────────────────────────────────────────────
app.post('/api/pagamento/criar', async (req, res) => {
  const { plano, email, nome, userId } = req.body;
  const p = PLANOS[plano];
  if (!p || plano === 'admin') return res.status(400).json({ error:'Plano inválido.' });

  if (!MP_TOKEN) {
    // Modo demo: simular pagamento aprovado
    const users = loadUsers();
    if (userId && users[userId]) {
      const expira = new Date(); expira.setDate(expira.getDate() + 30);
      users[userId] = { ...users[userId], plano, ativo:true, buscasUsadas:0, expiraEm:expira.toISOString(), avisado3dias:false };
      saveUsers(users);
      await enviarEmail(users[userId].email, '✅ Plano ativado!', emailPagamentoConfirmado(users[userId], p));
    }
    return res.json({ modo:'demo', mensagem:'Modo demo: plano ativado sem pagamento real.', plano, expira: new Date(Date.now()+30*86400000).toISOString() });
  }

  try {
    const body = {
      items: [{ id:plano, title:`Buscador de Clientes Pro — ${p.nome}`, quantity:1, unit_price:p.preco/100, currency_id:'BRL' }],
      payer: { email, name:nome },
      back_urls: { success:`${BASE_URL}/sucesso`, failure:`${BASE_URL}/falha`, pending:`${BASE_URL}/pendente` },
      auto_return: 'approved',
      notification_url: `${BASE_URL}/api/pagamento/webhook`,
      metadata: { userId, plano },
      statement_descriptor: 'BUSCADORDECLIENTES',
    };

    const r = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', 'Authorization':`Bearer ${MP_TOKEN}` },
      body: JSON.stringify(body)
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.message || 'Erro MercadoPago');
    res.json({ checkout_url: d.init_point, preference_id: d.id });
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/pagamento/webhook', async (req, res) => {
  res.sendStatus(200);
  const { type, data } = req.body;
  if (type !== 'payment' || !data?.id) return;
  try {
    const r = await fetch(`https://api.mercadopago.com/v1/payments/${data.id}`, {
      headers:{ 'Authorization':`Bearer ${MP_TOKEN}` }
    });
    const pag = await r.json();
    if (pag.status !== 'approved') return;

    const { userId, plano } = pag.metadata || {};
    if (!userId || !plano) return;
    const users = loadUsers();
    if (!users[userId]) return;
    const p = PLANOS[plano];
    const expira = new Date(); expira.setDate(expira.getDate() + (p?.dias||30));
    users[userId] = { ...users[userId], plano, ativo:true, buscasUsadas:0, expiraEm:expira.toISOString(), avisado3dias:false };
    saveUsers(users);

    const pags = loadPagamentos();
    pags.push({ id:data.id, userId, plano, valor:pag.transaction_amount, status:'approved', data:new Date().toISOString() });
    savePagamentos(pags);

    await enviarEmail(users[userId].email, '✅ Pagamento confirmado!', emailPagamentoConfirmado(users[userId], p));
    console.log(`💰 Pagamento aprovado: ${users[userId].email} → ${plano}`);
  } catch(e) { console.error('Webhook erro:', e.message); }
});

app.post('/api/pagamento/ativar-demo', async (req, res) => {
  // Ativar plano em modo demo (sem pagamento real) — útil para testes
  const { userId, plano } = req.body;
  const p = PLANOS[plano];
  if (!p || plano==='admin') return res.status(400).json({ error:'Plano inválido.' });
  const users = loadUsers();
  if (!users[userId]) return res.status(404).json({ error:'Usuário não encontrado.' });
  const expira = new Date(); expira.setDate(expira.getDate() + 30);
  users[userId] = { ...users[userId], plano, ativo:true, buscasUsadas:0, expiraEm:expira.toISOString(), avisado3dias:false };
  saveUsers(users);
  await enviarEmail(users[userId].email, '✅ Plano ativado!', emailPagamentoConfirmado(users[userId], p));
  const token = jwt.sign({ id:userId, email:users[userId].email, plano }, JWT_SECRET, { expiresIn:'7d' });
  res.json({ ok:true, token, user:{ id:userId, nome:users[userId].nome, email:users[userId].email, plano, planoNome:p.nome, buscasUsadas:0, buscasLimit:p.buscas, turbo:p.turbo, expiraEm:expira.toISOString() } });
});

// ─── ADMIN ────────────────────────────────────────────────────────────────────
app.get('/api/admin/usuarios', auth, adminOnly, (req, res) => {
  const users = loadUsers();
  const lista = Object.values(users).map(u => ({ id:u.id, nome:u.nome, email:u.email, plano:u.plano, planoNome:(PLANOS[u.plano]||PLANOS.basico).nome, buscasUsadas:u.buscasUsadas, buscasLimit:(PLANOS[u.plano]||PLANOS.basico).buscas, ativo:u.ativo, criadoEm:u.criadoEm, expiraEm:u.expiraEm||null }));
  res.json({ usuarios:lista, total:lista.length });
});

app.post('/api/admin/usuario', auth, adminOnly, async (req, res) => {
  const { nome, email, senha, plano } = req.body;
  if (!nome||!email||!senha) return res.status(400).json({ error:'Preencha tudo.' });
  const users = loadUsers();
  if (Object.values(users).some(u => u.email.toLowerCase()===email.toLowerCase())) return res.status(400).json({ error:'Email já existe.' });
  const id = uuidv4(); const pv = Object.keys(PLANOS).includes(plano)?plano:'basico';
  const expira = new Date(); expira.setDate(expira.getDate() + (PLANOS[pv].dias||30));
  users[id] = { id, nome, email, senha:bcrypt.hashSync(senha,10), plano:pv, buscasUsadas:0, ativo:true, criadoEm:new Date().toISOString(), expiraEm:pv!=='admin'?expira.toISOString():null };
  saveUsers(users);
  await enviarEmail(email, '🎉 Sua conta foi criada!', emailBoasVindas(users[id], PLANOS[pv]));
  res.json({ ok:true });
});

app.put('/api/admin/usuario/:id', auth, adminOnly, async (req, res) => {
  const { nome, email, plano, ativo, resetBuscas, novaSenha, extenderDias } = req.body;
  const users = loadUsers(); const u = users[req.params.id];
  if (!u) return res.status(404).json({ error:'Não encontrado.' });
  if (nome) u.nome=nome; if (email) u.email=email;
  if (plano && Object.keys(PLANOS).includes(plano)) { u.plano=plano; const exp=new Date(); exp.setDate(exp.getDate()+30); u.expiraEm=exp.toISOString(); }
  if (ativo!==undefined) u.ativo=ativo;
  if (resetBuscas) u.buscasUsadas=0;
  if (novaSenha) u.senha=bcrypt.hashSync(novaSenha,10);
  if (extenderDias) { const exp=new Date(u.expiraEm||Date.now()); exp.setDate(exp.getDate()+extenderDias); u.expiraEm=exp.toISOString(); }
  saveUsers(users); res.json({ ok:true });
});

app.delete('/api/admin/usuario/:id', auth, adminOnly, (req, res) => {
  const users = loadUsers();
  if (!users[req.params.id]) return res.status(404).json({ error:'Não encontrado.' });
  delete users[req.params.id]; saveUsers(users); res.json({ ok:true });
});

app.get('/api/admin/stats', auth, adminOnly, (req, res) => {
  const users = Object.values(loadUsers());
  const pags = loadPagamentos();
  const receitaTotal = pags.filter(p=>p.status==='approved').reduce((s,p)=>s+p.valor,0);
  res.json({
    total:users.length, ativos:users.filter(u=>u.ativo).length,
    porPlano:{ basico:users.filter(u=>u.plano==='basico').length, pro:users.filter(u=>u.plano==='pro').length, ilimitado:users.filter(u=>u.plano==='ilimitado').length },
    receitaTotal, pagamentos:pags.length
  });
});

app.get('/api/admin/pagamentos', auth, adminOnly, (req, res) => {
  res.json({ pagamentos: loadPagamentos().slice().reverse() });
});

app.post('/api/config', auth, adminOnly, (req, res) => {
  const c = loadConfig();
  wj(FILES.config, { ...c, google_key:req.body.google_key });
  res.json({ ok:true });
});

// ─── BAIRROS ──────────────────────────────────────────────────────────────────
const BAIRROS_DB = {
  'duque de caxias':['Centro','Jardim Gramacho','Imbariê','Xerém','Campos Elíseos','Jardim Primavera','25 de Agosto','Figueira','Saracuruna','Taquara','Periquitos','Parque Fluminense','Cangulo','Doutor Laureano','Parada Angélica'],
  'rio de janeiro':['Centro','Copacabana','Ipanema','Leblon','Barra da Tijuca','Tijuca','Botafogo','Flamengo','Santa Teresa','Méier','Madureira','Bangu','Campo Grande','Realengo','Jacarepaguá','Recreio','Penha','São Cristóvão','Vila Isabel','Andaraí'],
  'são paulo':['Centro','Moema','Pinheiros','Vila Madalena','Jardins','Itaim Bibi','Brooklin','Santana','Lapa','Perdizes','Vila Mariana','Tatuapé','Penha','Santo Amaro','Morumbi','Butantã','Sé','Consolação','Bela Vista','Liberdade'],
  'belo horizonte':['Centro','Savassi','Lourdes','Funcionários','Cidade Nova','Pampulha','Barreiro','Venda Nova','Santa Efigênia','Floresta','Buritis','Sion','Belvedere','Ouro Preto','Castelo'],
  'salvador':['Centro','Barra','Ondina','Rio Vermelho','Pituba','Itaigara','Brotas','Liberdade','Cajazeiras','Itapuã','Stella Maris','Costa Azul','Caminho das Árvores','Tancredo Neves','Pau da Lima'],
  'fortaleza':['Centro','Meireles','Aldeota','Cocó','Dionísio Torres','Fátima','Benfica','Mondubim','Messejana','Maraponga','Parangaba','Barra do Ceará','Cambeba','Sapiranga','Lagoa Redonda'],
  'curitiba':['Centro','Batel','Água Verde','Bigorrilho','Portão','Boa Vista','Bacacheri','Cajuru','Hauer','Novo Mundo','Fazendinha','Capão Raso','Santa Felicidade','Uberaba','Sítio Cercado'],
  'manaus':['Centro','Adrianópolis','Chapada','Aleixo','Parque 10','Flores','São Geraldo','Compensa','Santo Agostinho','Japiim','Coroado','Petrópolis','Nossa Senhora das Graças','Cachoeirinha','Planalto'],
  'recife':['Centro','Boa Viagem','Casa Forte','Graças','Espinheiro','Aflitos','Tamarineira','Madalena','Torre','Várzea','Cordeiro','Imbiribeira','Pina','Dois Irmãos','Apipucos'],
  'porto alegre':['Centro','Moinhos de Vento','Miramar','Bela Vista','Petrópolis','Boa Vista','Santana','Navegantes','Partenon','Glória','Sarandi','Rubem Berta','Menino Deus','Auxiliadora','Montserrat'],
  'goiânia':['Centro','Setor Bueno','Setor Marista','Jardim Goiás','Setor Oeste','Setor Sul','Setor Norte','Parque Amazônia','Setor Aeroporto','Jardim América','Setor Pedro Ludovico','Vila Nova'],
  'belém':['Centro','Batista Campos','Nazaré','Umarizal','Marco','Pedreira','Sacramenta','Guamá','Condor','Cremação','Telégráfo','Castanheira','Souza','Coqueiro','Entroncamento'],
  'guarulhos':['Centro','Macedo','Jardim Tranquilidade','Gopouva','Vila Galvão','Jardim São João','Pimentas','Cumbica','Bonsucesso','Ponte Grande','Vila Augusta','São João'],
  'campinas':['Centro','Cambuí','Taquaral','Nova Campinas','Jardim Guanabara','Jardim Chapadão','Anhumas','Barão Geraldo','Sousas','Joaquim Egídio','Swift','Botafogo'],
  'nova iguaçu':['Centro','Austin','Cabuçu','Comendador Soares','Jardim Iguaçu','Moquetá','Posse','Rancho Novo','Rio da Prata','Vila de Cava','Km 32','Palhada'],
  'são gonçalo':['Centro','Alcântara','Arsenal','Brasilândia','Coelho','Gradim','Laranjal','Neves','Porto Velho','Tribobó','Monjolos','Patronato','Santa Catarina'],
  'niterói':['Centro','Icaraí','São Francisco','Ingá','Fonseca','Barreto','Jurujuba','Santa Rosa','Vital Brazil','Charitas','Itaipu','Piratininga','Maravista','Cafubá'],
  'santos':['Centro','Gonzaga','Boqueirão','Embaré','Aparecida','José Menino','Ponta da Praia','Marapé','Vila Belmiro','Pompéia','Areia Branca','Chico de Paula'],
  'são bernardo do campo':['Centro','Rudge Ramos','Baeta Neves','Assunção','Nova Petrópolis','Jardim do Mar','Alvarenga','Ferrazópolis','Independência','Paulicéia'],
  'mauá':['Centro','Jardim Miranda','Vila Noêmia','Parque São Vicente','Jardim Zaíra','Capuava','Matriz','Jardim Cerávolo'],
};
app.get('/api/bairros', auth, (req, res) => {
  const c = (req.query.cidade||'').toLowerCase().trim();
  let b = [];
  for (const k of Object.keys(BAIRROS_DB)) { if (c.includes(k)||k.includes(c)) { b=BAIRROS_DB[k]; break; } }
  if (!b.length) b=['Centro','Norte','Sul','Leste','Oeste','Centro-Norte','Centro-Sul','Zona Industrial'];
  res.json({ bairros:b });
});

// ─── PLACES ───────────────────────────────────────────────────────────────────
const TM = { dentist:'Dentista',doctor:'Médico',hospital:'Hospital',pharmacy:'Farmácia',restaurant:'Restaurante',cafe:'Café',bakery:'Padaria',store:'Loja',gym:'Academia',beauty_salon:'Salão de Beleza',hair_care:'Cabeleireiro',lawyer:'Advogado',accounting:'Contabilidade',car_repair:'Oficina Mecânica',supermarket:'Supermercado',school:'Escola',real_estate_agency:'Imobiliária',clothing_store:'Loja de Roupas',shoe_store:'Sapataria',food:'Alimentação',health:'Saúde',finance:'Financeiro' };

async function buscarPlaces(query, key) {
  async function pg(token) { let u=`https://maps.googleapis.com/maps/api/place/textsearch/json?language=pt-BR&region=br&key=${key}`; u+=token?`&pagetoken=${encodeURIComponent(token)}`:`&query=${encodeURIComponent(query)}`; return (await fetch(u)).json(); }
  let places=[],pt=null;
  for (let p=0;p<3;p++) { if(p>0&&pt) await sleep(2000); const d=await pg(pt); if(p===0&&d.status==='REQUEST_DENIED') throw new Error('API Key inválida.'); places=places.concat(d.results||[]); pt=d.next_page_token||null; if(!pt) break; }
  return places;
}

async function getDetails(place, key, prof) {
  try {
    const u=`https://maps.googleapis.com/maps/api/place/details/json?place_id=${place.place_id}&fields=name,formatted_address,formatted_phone_number,rating,user_ratings_total,opening_hours,website,url,types&language=pt-BR&key=${key}`;
    const d=((await (await fetch(u)).json()).result)||{};
    const tipo=(d.types||place.types||[]).map(t=>TM[t]).filter(Boolean)[0]||prof;
    let hours=null,open=undefined;
    if(d.opening_hours){ open=d.opening_hours.open_now; const wt=d.opening_hours.weekday_text; if(wt?.length){ const idx=new Date().getDay()===0?6:new Date().getDay()-1; const t=(wt[idx]||'').replace(/^[^:]+:\s*/,'').trim(); hours=(t==='Fechado'||t==='Closed')?'Hoje: Fechado':t?'Hoje: '+t:null; } }
    return { name:d.name||place.name,type:tipo,address:d.formatted_address||place.formatted_address||'',phone:d.formatted_phone_number||null,rating:d.rating||place.rating||null,reviews:d.user_ratings_total||place.user_ratings_total||0,open,hours,website:d.website||null,maps_url:d.url||`https://maps.google.com/?place_id=${place.place_id}`,place_id:place.place_id,status:'novo',nota:'',favorito:false };
  } catch(_){ return { name:place.name,type:prof,address:place.formatted_address||'',rating:place.rating||null,reviews:place.user_ratings_total||0,maps_url:`https://maps.google.com/?place_id=${place.place_id}`,place_id:place.place_id,status:'novo',nota:'',favorito:false }; }
}

async function buscarEDetalhar(query, key, prof) {
  const places=await buscarPlaces(query,key); const results=[];
  for(let i=0;i<places.length;i+=10){ const b=await Promise.all(places.slice(i,i+10).map(p=>getDetails(p,key,prof))); results.push(...b); }
  return results;
}

function checkBuscas(req,res,next){ const u=req.userFull; const p=PLANOS[u.plano]||PLANOS.basico; if(u.plano!=='admin'&&u.buscasUsadas>=p.buscas) return res.status(403).json({ error:`Limite de ${p.buscas} buscas atingido. Faça upgrade para continuar.` }); next(); }
function incBuscas(id){ const u=loadUsers(); if(u[id]&&u[id].plano!=='admin'){ u[id].buscasUsadas=(u[id].buscasUsadas||0)+1; saveUsers(u); } }

app.get('/api/buscar', auth, checkBuscas, async (req,res) => {
  const {prof,cidade,bairro}=req.query; const KEY=getKey('google_key');
  if(!prof||!cidade) return res.status(400).json({ error:'Profissão e cidade obrigatórios.' });
  if(!KEY) return res.status(400).json({ error:'Google API Key não configurada.' });
  try { const results=await buscarEDetalhar([prof,bairro,cidade,'Brasil'].filter(Boolean).join(' '),KEY,prof); const saved=loadClientes(); results.forEach(r=>{ if(saved[r.place_id]){r.status=saved[r.place_id].status||'novo';r.nota=saved[r.place_id].nota||'';r.favorito=saved[r.place_id].favorito||false;} }); incBuscas(req.user.id); res.json({ results,total:results.length }); }
  catch(e){ res.status(500).json({ error:e.message }); }
});

app.get('/api/buscar-bairro', auth, checkBuscas, async (req,res) => {
  const {prof,cidade,bairro}=req.query; const KEY=getKey('google_key');
  if(!prof||!cidade||!bairro) return res.status(400).json({ error:'Parâmetros incompletos.' });
  if(!KEY) return res.status(400).json({ error:'Google API Key não configurada.' });
  const u=req.userFull; const p=PLANOS[u.plano]||PLANOS.basico;
  if(!p.turbo) return res.status(403).json({ error:'Modo Turbo disponível nos planos Pro e Ilimitado.' });
  try { const results=await buscarEDetalhar(`${prof} ${bairro} ${cidade} Brasil`,KEY,prof); const saved=loadClientes(); results.forEach(r=>{ r._bairro=bairro; if(saved[r.place_id]){r.status=saved[r.place_id].status||'novo';r.nota=saved[r.place_id].nota||'';r.favorito=saved[r.place_id].favorito||false;} }); incBuscas(req.user.id); res.json({ results,bairro,total:results.length }); }
  catch(e){ res.status(500).json({ error:e.message,bairro }); }
});

app.post('/api/cliente/salvar', auth, (req,res) => {
  const {place_id,status,nota,favorito}=req.body;
  if(!place_id) return res.status(400).json({ error:'place_id obrigatório' });
  const d=loadClientes(); d[place_id]={...d[place_id],status,nota,favorito,userId:req.user.id,updated:new Date().toISOString()}; saveClientes(d); res.json({ ok:true });
});

app.post('/api/exportar', auth, (req,res) => {
  const {results}=req.body; if(!results?.length) return res.status(400).json({ error:'Sem dados' });
  const h=['Nome','Tipo','Endereço','Telefone','Avaliação','Nº Avaliações','Aberto','Horário','Website','Status','Notas','Favorito','Bairro','Maps URL'];
  const rows=results.map(r=>[r.name,r.type,r.address,r.phone||'',r.rating||'',r.reviews||'',r.open===true?'Sim':r.open===false?'Não':'',r.hours||'',r.website||'',r.status||'novo',r.nota||'',r.favorito?'Sim':'Não',r._bairro||'',r.maps_url||''].map(v=>`"${String(v).replace(/"/g,'""')}"`).join(','));
  const csv='\uFEFF'+[h.join(','),...rows].join('\r\n');
  res.setHeader('Content-Type','text/csv; charset=utf-8'); res.setHeader('Content-Disposition',`attachment; filename="clientes_${Date.now()}.csv"`); res.send(csv);
});

app.get('*', (req,res) => res.sendFile(path.join(DIR,'public','index.html')));

initAdmin();
app.listen(PORT, () => {
  console.log(`\n✅ Buscador SaaS v3 rodando em http://localhost:${PORT}`);
  console.log(`👤 Admin: admin@admin.com / admin123`);
  console.log(`\n🔑 Variáveis de ambiente:`);
  console.log(`   MP_TOKEN=seu_token_mercadopago`);
  console.log(`   SMTP_HOST=smtp.gmail.com`);
  console.log(`   SMTP_USER=seu@gmail.com`);
  console.log(`   SMTP_PASS=sua_senha_app`);
  console.log(`   BASE_URL=https://seudominio.com.br\n`);
});
