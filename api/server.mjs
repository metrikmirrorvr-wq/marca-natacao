// Marca Natação: API das inscrições (Railway)
// Node 20+, sem framework. Postgres para os dados, bucket S3 do Railway para os documentos.
import http from 'node:http';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import pg from 'pg';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

const env = process.env;
const PORT = +(env.PORT || 3000);
const ORIGENS = (env.ORIGENS || 'https://metrikmirrorvr-wq.github.io,http://localhost:8080')
  .split(',').map(s => s.trim()).filter(Boolean);
const SESSAO_DIAS = 30;
const MAX_DOC = 10 * 1024 * 1024;
const TIPOS_DOC = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' };

const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: 5,
  ssl: env.PGSSL === '1' ? { rejectUnauthorized: false } : undefined,
});

const s3 = env.BUCKET ? new S3Client({
  region: env.REGION || 'auto',
  endpoint: env.ENDPOINT,
  forcePathStyle: env.S3_PATH_STYLE === '1',
  credentials: { accessKeyId: env.ACCESS_KEY_ID, secretAccessKey: env.SECRET_ACCESS_KEY },
}) : null;

const scrypt = promisify(crypto.scrypt);
async function hashSenha(senha) {
  const sal = crypto.randomBytes(16);
  const h = await scrypt(senha, sal, 64);
  return `scrypt$${sal.toString('base64')}$${h.toString('base64')}`;
}
async function confereSenha(senha, guardada) {
  const [, sal, h] = String(guardada).split('$');
  if (!sal || !h) return false;
  const calc = await scrypt(senha, Buffer.from(sal, 'base64'), 64);
  const ref = Buffer.from(h, 'base64');
  return ref.length === calc.length && crypto.timingSafeEqual(ref, calc);
}
function senhaSiteOk(v) {
  const ref = String(env.SITE_SENHA || '');
  if (!ref) return true;
  const a = crypto.createHash('sha256').update(String(v || '')).digest();
  const b = crypto.createHash('sha256').update(ref).digest();
  return crypto.timingSafeEqual(a, b);
}
const hashToken = t => crypto.createHash('sha256').update(t).digest('hex');

// ------------------------------------------------------------------ utilitários HTTP
class Erro extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function cors(req, res) {
  const o = req.headers.origin;
  if (o && ORIGENS.includes(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Nome-Ficheiro');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}
function json(res, status, dados) {
  const corpo = JSON.stringify(dados);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(corpo);
}
async function lerCorpo(req, limite) {
  const partes = []; let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > limite) throw new Erro(413, 'Ficheiro demasiado grande (máximo 10 MB).');
    partes.push(c);
  }
  return Buffer.concat(partes);
}
async function lerJson(req) {
  const b = await lerCorpo(req, 64 * 1024);
  if (!b.length) return {};
  try { const v = JSON.parse(b.toString('utf8')); if (v && typeof v === 'object') return v; } catch {}
  throw new Erro(400, 'Pedido inválido.');
}

// ------------------------------------------------------------------ base de dados
// Corre fn numa transação com o papel "authenticated" (ou "anon") e o utilizador definido,
// para que as regras de acesso (RLS) da base de dados se apliquem.
async function comoUtilizador(uid, fn) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query("select set_config('app.user_id', $1, true)", [uid || '']);
    await c.query(uid ? 'set local role authenticated' : 'set local role anon');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally { c.release(); }
}
function erroBd(e) {
  if (e instanceof Erro) return e;
  if (e.code === 'P0001') return new Erro(400, e.message);
  if (e.code === '23505') return new Erro(409, 'Já existe uma inscrição com estes dados.');
  if (e.code === '23514' || e.code === '22P02' || e.code === '22007' || e.code === '22001' || e.code === '23502') return new Erro(400, 'Há campos em falta ou com um formato inválido.');
  if (e.code === '42501') return new Erro(403, 'Sem permissão.');
  console.error(e);
  return new Erro(500, 'Erro interno. Tente outra vez daqui a pouco.');
}

async function utilizador(req) {
  const m = /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(req.headers.authorization || '');
  if (!m) return null;
  const r = await pool.query(
    `select u.id, u.email, u.papel from auth.sessoes s join auth.users u on u.id = s.user_id
     where s.token_hash = $1 and s.expira_em > now()`, [hashToken(m[1])]);
  return r.rows[0] || null;
}
async function exigeUtilizador(req) {
  const u = await utilizador(req);
  if (!u) throw new Erro(401, 'A sessão terminou. Entre outra vez.');
  return u;
}
async function novaSessao(uid) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(`insert into auth.sessoes (token_hash, user_id, expira_em) values ($1, $2, now() + interval '${SESSAO_DIAS} days')`,
    [hashToken(token), uid]);
  return token;
}

// limite simples de tentativas de entrada
const tentativas = new Map();
function limitar(chave, max = 10, janelaMs = 15 * 60 * 1000) {
  const agora = Date.now();
  const t = (tentativas.get(chave) || []).filter(x => agora - x < janelaMs);
  if (t.length >= max) throw new Erro(429, 'Demasiadas tentativas. Tente outra vez daqui a 15 minutos.');
  t.push(agora); tentativas.set(chave, t);
}
setInterval(() => { const agora = Date.now(); for (const [k, t] of tentativas) if (!t.some(x => agora - x < 15 * 60 * 1000)) tentativas.delete(k); }, 60 * 1000).unref();

// ------------------------------------------------------------------ campos aceites
const str = (v, max = 200) => (v == null || v === '') ? null : String(v).trim().slice(0, max);
const CAMPOS = {
  atletas: { nome: 120, genero: 1, ano: 'int', email: 200, tel: 30, clube: 120, licenca: 40, doc_path: 200, doc_nome: 200,
    prova: 5, piscina: 'int', tempo: 12, competicao: 120, data_resultado: 10, pontos: 'int', provas: 'arr',
    comunicacao: 'bool', ee_nome: 120, ee_consentimento: 'bool' },
  treinadores: { nome: 120, email: 200, tel: 30, clube: 120, grau: 10, experiencia: 500 },
  empresas: { nome: 120, nif: 9, setor: 80, nome_equipa: 60, contacto: 120, email: 200, tel: 30, compromissos: 600 },
};
const ADMIN_CAMPOS = {
  atletas: ['estado', 'nota_org', 'pontos_validados', 'equipa'],
  treinadores: ['estado', 'nota_org', 'equipa'],
  empresas: ['estado', 'nota_org', 'pago'],
  convites: ['estado'],
};
function limpar(tabela, corpo) {
  const out = {};
  for (const [k, t] of Object.entries(CAMPOS[tabela])) {
    if (!(k in corpo)) continue;
    const v = corpo[k];
    if (t === 'int') out[k] = v === '' || v == null ? null : Math.round(+v);
    else if (t === 'bool') out[k] = !!v;
    else if (t === 'arr') out[k] = Array.isArray(v) ? v.map(x => String(x).slice(0, 5)).slice(0, 10) : [];
    else out[k] = str(v, t);
  }
  if (tabela === 'atletas' && out.ano != null && !Number.isFinite(out.ano)) out.ano = null;
  return out;
}
function insertSql(tabela, dados) {
  const k = Object.keys(dados);
  return { text: `insert into public.${tabela} (${k.join(',')}) values (${k.map((_, i) => '$' + (i + 1)).join(',')}) returning *`, values: Object.values(dados) };
}
function updateSql(tabela, dados, onde, valorOnde) {
  const k = Object.keys(dados);
  if (!k.length) throw new Erro(400, 'Nada para alterar.');
  return { text: `update public.${tabela} set ${k.map((c, i) => `${c} = $${i + 1}`).join(', ')} where ${onde} = $${k.length + 1} returning *`, values: [...Object.values(dados), valorOnde] };
}

const RPC = {
  atletas_disponiveis: [], treinadores_disponiveis: [], equipa_empresa: [], meus_convites: [],
  definir_sem_treinador: ['bool'], convidar_treinador: ['uuid'], convidar_atleta: ['uuid'],
  anular_convite: ['uuid'], responder_convite: ['uuid', 'bool'],
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ------------------------------------------------------------------ rotas
async function rota(req, res, url) {
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const M = req.method;

  if (p === '/' || p === '/saude') return json(res, 200, { ok: true, servico: 'marca-natacao-api' });

  // Senha de entrada no site (fase privada). Definida na variável SITE_SENHA do Railway.
  if (M === 'POST' && p === '/acesso') {
    const b = await lerJson(req);
    limitar('acesso:' + (req.headers['x-forwarded-for'] || req.socket.remoteAddress), 20);
    if (!senhaSiteOk(b.senha)) throw new Erro(403, 'Senha errada.');
    return json(res, 200, { ok: true });
  }

  if (M === 'GET' && p === '/publico/equipas') {
    const r = await comoUtilizador(null, c => c.query('select * from public.equipas_publicas()'));
    return json(res, 200, r.rows);
  }

  // ---- contas
  if (M === 'POST' && p === '/conta/registar') {
    const b = await lerJson(req);
    const email = String(b.email || '').trim().toLowerCase();
    const senha = String(b.senha || '');
    const papel = String(b.papel || '');
    if (!senhaSiteOk(b.acesso)) throw new Erro(403, 'Falta a senha de acesso ao site.');
    limitar('reg:' + (req.headers['x-forwarded-for'] || req.socket.remoteAddress), 20, 60 * 60 * 1000);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new Erro(400, 'Email inválido.');
    if (senha.length < 8 || senha.length > 200) throw new Erro(400, 'A palavra-passe tem de ter pelo menos 8 caracteres.');
    if (!['atleta', 'treinador', 'empresa', 'organizacao'].includes(papel)) throw new Erro(400, 'Tipo de conta inválido.');
    const h = await hashSenha(senha);
    let id;
    try {
      id = (await pool.query('insert into auth.users (email, senha, papel) values ($1, $2, $3) returning id', [email, h, papel])).rows[0].id;
    } catch (e) {
      if (e.code === '23505') throw new Erro(409, 'Já existe uma conta com este email. Use "Entrar".');
      throw e;
    }
    return json(res, 201, { token: await novaSessao(id), papel });
  }
  if (M === 'POST' && p === '/conta/entrar') {
    const b = await lerJson(req);
    const email = String(b.email || '').trim().toLowerCase();
    if (!senhaSiteOk(b.acesso)) throw new Erro(403, 'Falta a senha de acesso ao site.');
    limitar('login:' + email);
    const r = await pool.query('select id, senha, papel from auth.users where email = $1', [email]);
    const u = r.rows[0];
    const ok = u ? await confereSenha(String(b.senha || ''), u.senha) : (await hashSenha('x'), false);
    if (!ok) throw new Erro(401, 'Email ou palavra-passe errados.');
    return json(res, 200, { token: await novaSessao(u.id), papel: u.papel });
  }
  if (M === 'POST' && p === '/conta/sair') {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (m) await pool.query('delete from auth.sessoes where token_hash = $1', [hashToken(m[1])]);
    return json(res, 200, { ok: true });
  }
  if (M === 'POST' && p === '/conta/senha') {
    const u = await exigeUtilizador(req);
    const b = await lerJson(req);
    const r = await pool.query('select senha from auth.users where id = $1', [u.id]);
    if (!(await confereSenha(String(b.atual || ''), r.rows[0].senha))) throw new Erro(400, 'A palavra-passe atual não está certa.');
    if (String(b.nova || '').length < 8) throw new Erro(400, 'A nova palavra-passe tem de ter pelo menos 8 caracteres.');
    await pool.query('update auth.users set senha = $1 where id = $2', [await hashSenha(String(b.nova)), u.id]);
    return json(res, 200, { ok: true });
  }
  // Torna-se organização quem souber o código definido na variável ADMIN_CODIGO do Railway.
  if (M === 'POST' && p === '/conta/organizacao') {
    const u = await exigeUtilizador(req);
    const b = await lerJson(req);
    limitar('org:' + u.id, 5);
    const cod = String(b.codigo || '');
    const ref = String(env.ADMIN_CODIGO || '');
    if (ref.length < 16 || cod.length !== ref.length || !crypto.timingSafeEqual(Buffer.from(cod), Buffer.from(ref))) {
      throw new Erro(403, 'Código da organização errado.');
    }
    await pool.query('insert into public.admins (user_id) values ($1) on conflict do nothing', [u.id]);
    return json(res, 200, { ok: true });
  }

  if (M === 'GET' && p === '/eu') {
    const u = await exigeUtilizador(req);
    const dados = await comoUtilizador(u.id, async c => {
      const q = async t => (await c.query(`select * from public.${t} where user_id = $1`, [u.id])).rows[0] || null;
      return {
        admin: (await c.query('select public.is_admin() a')).rows[0].a,
        atleta: await q('atletas'), treinador: await q('treinadores'), empresa: await q('empresas'),
      };
    });
    return json(res, 200, { email: u.email, papel: u.papel, ...dados });
  }

  // ---- documento de autorização do clube (o corpo do pedido é o próprio ficheiro)
  if (M === 'POST' && p === '/documento') {
    const u = await exigeUtilizador(req);
    if (!s3) throw new Erro(503, 'O armazenamento de documentos ainda não está configurado.');
    const tipo = String(req.headers['content-type'] || '').split(';')[0].trim();
    const ext = TIPOS_DOC[tipo];
    if (!ext) throw new Erro(400, 'O documento tem de ser PDF, PNG ou JPEG.');
    const corpo = await lerCorpo(req, MAX_DOC);
    if (corpo.length < 100) throw new Erro(400, 'O ficheiro está vazio.');
    const chave = `${u.id}/${crypto.randomUUID()}.${ext}`;
    await s3.send(new PutObjectCommand({ Bucket: env.BUCKET, Key: chave, Body: corpo, ContentType: tipo }));
    const nome = decodeURIComponent(String(req.headers['x-nome-ficheiro'] || '')).slice(0, 200) || `autorizacao.${ext}`;
    return json(res, 201, { doc_path: chave, doc_nome: nome });
  }

  // ---- inscrições (cada conta só cria e edita a sua)
  const mInsc = /^\/(atletas|treinadores|empresas)$/.exec(p);
  if (mInsc && (M === 'POST' || M === 'PUT')) {
    const u = await exigeUtilizador(req);
    const tabela = mInsc[1];
    const papelDe = { atletas: 'atleta', treinadores: 'treinador', empresas: 'empresa' }[tabela];
    if (u.papel !== papelDe) throw new Erro(403, 'Esta conta não é deste tipo de inscrição.');
    const dados = limpar(tabela, await lerJson(req));
    const r = await comoUtilizador(u.id, c => c.query(M === 'POST' ? insertSql(tabela, dados) : updateSql(tabela, dados, 'user_id', u.id)));
    if (!r.rows[0]) throw new Erro(403, 'A inscrição já foi validada e não pode ser alterada. Fale com a organização.');
    return json(res, M === 'POST' ? 201 : 200, r.rows[0]);
  }

  // ---- funções (convites e regras da equipa)
  const mRpc = /^\/rpc\/([a-z_]+)$/.exec(p);
  if (mRpc && M === 'POST') {
    const u = await exigeUtilizador(req);
    const nome = mRpc[1];
    const tipos = RPC[nome];
    if (!tipos) throw new Erro(404, 'Função desconhecida.');
    const b = await lerJson(req);
    const args = (Array.isArray(b.args) ? b.args : []).slice(0, tipos.length);
    if (args.length !== tipos.length) throw new Erro(400, 'Faltam dados.');
    tipos.forEach((t, i) => {
      if (t === 'uuid' && !UUID.test(String(args[i]))) throw new Erro(400, 'Identificador inválido.');
      if (t === 'bool') args[i] = !!args[i];
    });
    const r = await comoUtilizador(u.id, c => c.query(`select * from public.${nome}(${tipos.map((t, i) => `$${i + 1}::${t === 'bool' ? 'boolean' : 'uuid'}`).join(',')})`, args));
    return json(res, 200, r.rows);
  }

  // ---- organização
  if (p.startsWith('/admin/')) {
    const u = await exigeUtilizador(req);
    const admin = await comoUtilizador(u.id, async c => (await c.query('select public.is_admin() a')).rows[0].a);
    if (!admin) throw new Erro(403, 'Só a organização tem acesso.');

    if (M === 'GET' && p === '/admin/dados') {
      const r = await comoUtilizador(u.id, async c => ({
        atletas: (await c.query('select * from public.atletas order by criado_em desc')).rows,
        treinadores: (await c.query('select * from public.treinadores order by criado_em desc')).rows,
        empresas: (await c.query('select * from public.empresas order by criado_em desc')).rows,
        convites: (await c.query('select * from public.convites order by criado_em desc')).rows,
      }));
      return json(res, 200, r);
    }
    const mDoc = /^\/admin\/documento\/([0-9a-f-]{36})$/.exec(p);
    if (M === 'GET' && mDoc) {
      const a = await comoUtilizador(u.id, async c => (await c.query('select doc_path, doc_nome from public.atletas where id = $1', [mDoc[1]])).rows[0]);
      if (!a?.doc_path || !s3) throw new Erro(404, 'Documento não encontrado.');
      const o = await s3.send(new GetObjectCommand({ Bucket: env.BUCKET, Key: a.doc_path }));
      res.writeHead(200, { 'Content-Type': o.ContentType || 'application/octet-stream', 'Cache-Control': 'no-store',
        'Content-Disposition': `inline; filename="${encodeURIComponent(a.doc_nome || 'autorizacao')}"` });
      o.Body.pipe(res);
      return;
    }
    const mEd = /^\/admin\/(atletas|treinadores|empresas|convites)\/([0-9a-f-]{36})$/.exec(p);
    if (mEd && M === 'PATCH') {
      const b = await lerJson(req);
      const dados = {};
      for (const k of ADMIN_CAMPOS[mEd[1]]) if (k in b) dados[k] = b[k] === '' ? null : b[k];
      const r = await comoUtilizador(u.id, c => c.query(updateSql(mEd[1], dados, 'id', mEd[2])));
      if (!r.rows[0]) throw new Erro(404, 'Registo não encontrado.');
      return json(res, 200, r.rows[0]);
    }
    if (mEd && M === 'DELETE' && mEd[1] !== 'convites') {
      const r = await comoUtilizador(u.id, c => c.query(`delete from public.${mEd[1]} where id = $1 returning *`, [mEd[2]]));
      const row = r.rows[0];
      if (row?.doc_path && s3) await s3.send(new DeleteObjectCommand({ Bucket: env.BUCKET, Key: row.doc_path })).catch(() => {});
      return json(res, 200, { ok: !!row });
    }
  }

  throw new Erro(404, 'Não encontrado.');
}

const servidor = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://x');
  try {
    await rota(req, res, url);
  } catch (e) {
    const err = erroBd(e);
    if (!res.headersSent) json(res, err.status || 500, { erro: err.message });
    else res.destroy();
  }
});

async function arrancar() {
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  for (let i = 1; ; i++) {
    try { await pool.query(sql); break; }
    catch (e) {
      if (i >= 10) throw e;
      console.log('Base de dados ainda indisponível, nova tentativa…', e.message);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
  await pool.query("delete from auth.sessoes where expira_em < now()");
  servidor.listen(PORT, () => console.log(`API a ouvir na porta ${PORT}; documentos: ${s3 ? 'bucket ' + env.BUCKET : 'SEM bucket'}`));
}
arrancar().catch(e => { console.error(e); process.exit(1); });
