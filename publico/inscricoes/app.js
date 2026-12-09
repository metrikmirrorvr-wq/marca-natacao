// Marca Natação: inscrições e backoffice (liga à API no Railway)
const API = 'https://api-production-70f63de6.up.railway.app';

const EV = [['50L','50 m livres'],['100L','100 m livres'],['200L','200 m livres'],['50C','50 m costas'],['100C','100 m costas'],['50B','50 m bruços'],['100B','100 m bruços'],['50M','50 m mariposa'],['100M','100 m mariposa'],['200E','200 m estilos']];
const EVN = Object.fromEntries(EV);
// Tempos-base aproximados (recordes do mundo). A organização confirma os pontos antes de validar.
const BASE = {'50':{F:{'50L':23.61,'100L':51.71,'200L':112.23,'50C':26.86,'100C':57.13,'50B':29.16,'100B':64.13,'50M':24.43,'100M':55.48,'200E':126.12},M:{'50L':20.91,'100L':46.40,'200L':102.00,'50C':23.55,'100C':51.60,'50B':25.95,'100B':56.88,'50M':22.27,'100M':49.45,'200E':114.00}},
'25':{F:{'50L':22.83,'100L':50.25,'200L':110.31,'50C':25.23,'100C':54.02,'50B':28.37,'100B':62.36,'50M':24.38,'100M':54.05,'200E':121.63},M:{'50L':19.90,'100L':44.84,'200L':99.37,'50C':22.11,'100C':48.33,'50B':24.95,'100B':55.28,'50M':21.32,'100M':47.71,'200E':108.88}}};
const MAXAVG = 800, NF = 5, NM = 5;
const PAPEIS = { atleta: 'atleta', treinador: 'treinador', empresa: 'empresa', organizacao: 'organização' };

const $ = s => document.querySelector(s);
const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const parseT = s => { s = String(s || '').trim().replace(',', '.'); const m = s.match(/^(?:(\d+):)?(\d{1,2}(?:\.\d{1,2})?)$/); if (!m) return null; const t = (+(m[1] || 0)) * 60 + +m[2]; return t > 0 ? t : null; };
const calcPts = (g, pool, ev, t) => { const b = BASE[pool]?.[g]?.[ev]; return b && t ? Math.round(1000 * Math.pow(b / t, 3)) : null; };
const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
const fmtData = d => { try { return new Date(d).toLocaleDateString('pt-PT', { day: 'numeric', month: 'short', year: 'numeric' }); } catch { return ''; } };

const TAG = { pendente: ['warn', 'Pendente'], aprovado: ['ok', 'Validado'], aprovada: ['ok', 'Confirmada'], rejeitado: ['bad', 'Não validado'], rejeitada: ['bad', 'Não confirmada'],
  aceite: ['ok', 'Aceite'], recusado: ['bad', 'Recusado'], anulado: ['', 'Anulado'], expirado: ['', 'Expirado'] };
const tag = e => { const [c, t] = TAG[e] || ['', e]; return `<span class="tag ${c}">${h(t)}</span>`; };
const gtag = g => g ? `<span class="tag ${g}">${g === 'F' ? 'Feminino' : 'Masculino'}</span>` : '';

// ------------------------------------------------------------ API
let token = ls.get('mn_token');
async function api(caminho, { metodo = 'GET', corpo, bruto, tipo, cabecalhos = {} } = {}) {
  const opts = { method: metodo, headers: { ...cabecalhos } };
  if (token) opts.headers.Authorization = 'Bearer ' + token;
  if (bruto) { opts.body = bruto; opts.headers['Content-Type'] = tipo; }
  else if (corpo !== undefined) { opts.body = JSON.stringify(corpo); opts.headers['Content-Type'] = 'application/json'; }
  let r;
  try { r = await fetch(API + caminho, opts); }
  catch { throw new Error('Sem ligação ao servidor. Verifique a internet e tente outra vez.'); }
  if (r.status === 401 && token && !caminho.startsWith('/conta/')) { sair(true); }
  const ct = r.headers.get('content-type') || '';
  if (!ct.includes('json')) { if (!r.ok) throw new Error('Erro ' + r.status); return r; }
  const d = await r.json();
  if (!r.ok) throw new Error(d.erro || 'Erro ' + r.status);
  return d;
}
const rpc = (nome, ...args) => api('/rpc/' + nome, { metodo: 'POST', corpo: { args } });

// ------------------------------------------------------------ estado
let EU = null;           // resposta de /eu
let carregado = false;
let tabEmp = 'equipa', tabOrg = ls.get('mn_orgtab') || 'atletas';
let filt = { g: '', ev: '', q: '', max: '' };
let EQ = null;           // dados do backoffice da empresa
let ORG = null;          // dados do painel da organização

async function carregarEu() {
  if (!token) { EU = null; return; }
  try { EU = await api('/eu'); } catch (e) { EU = null; if (!token) return; throw e; }
}
function sair(expirou) {
  if (token && !expirou) api('/conta/sair', { metodo: 'POST' }).catch(() => {});
  token = null; ls.set('mn_token', null); EU = null; EQ = null; ORG = null;
  if (expirou) aviso('A sessão terminou. Entre outra vez.');
  render();
}

// ------------------------------------------------------------ diálogos (sem alert/prompt)
const dlg = $('#dlg');
function aviso(texto) {
  $('#dlgb').innerHTML = `<p>${h(texto)}</p><div class="btns"><button class="btn" id="dok" type="button">OK</button></div>`;
  dlg.showModal(); $('#dok').onclick = () => dlg.close();
}
function pergunta(html, aoConfirmar, rotulo = 'Confirmar') {
  $('#dlgb').innerHTML = `<form method="dialog" id="dform">${html}<p class="msg bad" id="derr" hidden></p><div class="btns" style="margin-top:16px"><button class="btn" id="dok" type="submit">${h(rotulo)}</button><button class="btn ghost" id="dno" type="button">Cancelar</button></div></form>`;
  dlg.showModal();
  $('#dno').onclick = () => dlg.close();
  $('#dform').onsubmit = async ev => {
    ev.preventDefault();
    const b = $('#dok'); b.disabled = true;
    try { await aoConfirmar(new FormData($('#dform'))); dlg.close(); }
    catch (e) { const m = $('#derr'); m.hidden = false; m.textContent = e.message; b.disabled = false; }
  };
}

// ------------------------------------------------------------ páginas
const ROTAS = { '': inicio, atletas: () => paginaPapel('atleta'), treinadores: () => paginaPapel('treinador'), empresas: () => paginaPapel('empresa'), organizacao: organizacao };
function rotaAtual() { const r = location.hash.replace(/^#\/?/, ''); return r in ROTAS ? r : ''; }

async function render() {
  const r = rotaAtual();
  document.querySelectorAll('#subnav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + r));
  if (!carregado) {
    $('#app').innerHTML = '<p class="hint">A carregar…</p>';
    try { await carregarEu(); } catch (e) { $('#app').innerHTML = `<p class="msg bad">${h(e.message)}</p>`; return; }
    carregado = true;
  }
  $('#conta').innerHTML = EU ? `<span class="hint">${h(EU.email)} · conta de ${h(PAPEIS[EU.papel] || EU.papel)}</span> <button class="btn sm ghost" id="bsair" type="button">Sair</button>` : '';
  if ($('#bsair')) $('#bsair').onclick = () => sair();
  $('#app').innerHTML = await ROTAS[r]();
  ligar();
}

function inicio() {
  const minha = EU ? { atleta: '#atletas', treinador: '#treinadores', empresa: '#empresas', organizacao: '#organizacao' }[EU.papel] : '';
  return `<h1>Inscrições</h1>
  <p class="lead">Atletas, treinadores e empresas inscrevem-se aqui. Cada um tem a sua área para acompanhar a inscrição e os convites.</p>
  ${minha ? `<p class="msg">Já tem sessão iniciada. <a href="${minha}">Ir para a minha área</a>.</p>` : ''}
  <div class="insc">
   <div class="ic" style="--c:#e8553d"><h3>Atletas</h3><p class="hint">Nadadores federados, femininos e masculinos.</p><ul><li>Melhor resultado homologado dos últimos 12 meses</li><li>Autorização assinada pelo clube (PDF ou imagem)</li><li>Para menores, consentimento do encarregado de educação</li></ul><a class="btn" href="#atletas">Inscrever atleta</a></div>
   <div class="ic" style="--c:#0b45cf"><h3>Treinadores</h3><p class="hint">Cada equipa pode indicar um treinador.</p><ul><li>Clube e grau de treinador</li><li>Um parágrafo sobre a sua experiência</li></ul><a class="btn" href="#treinadores">Inscrever treinador</a></div>
   <div class="ic" style="--c:#08a9a5"><h3>Empresas</h3><p class="hint">Uma equipa com o nome da sua empresa.</p><ul><li>Inscrição de 1.800 € por equipa</li><li>Backoffice para escolher treinador e atletas</li></ul><a class="btn" href="#empresas">Inscrever empresa</a></div>
  </div>
  <ol class="steps"><li><b>1. Inscrição</b>Atletas e treinadores inscrevem-se. A organização valida a autorização do clube e o tempo.</li><li><b>2. Treinador</b>Cada empresa escolhe o treinador, ou avança sem treinador.</li><li><b>3. Atletas</b>A empresa convida 5 nadadoras e 5 nadadores, com média até 800 pontos World Aquatics.</li><li><b>4. Aceitação</b>Cada atleta aceita um convite. A organização confirma o plantel final.</li></ol>
  <p class="hint" style="margin-top:22px">A organização entra em <a href="#organizacao">Organização</a>.</p>`;
}

// ---------- conta (criar / entrar)
function caixaConta(papel, titulo) {
  const modo = ls.get('mn_modo') === 'entrar' ? 'entrar' : 'criar';
  return `<div class="card conta-box">
   <div class="tabs sm"><button type="button" data-modo="criar" class="${modo === 'criar' ? 'on' : ''}">Criar conta</button><button type="button" data-modo="entrar" class="${modo === 'entrar' ? 'on' : ''}">Já tenho conta</button></div>
   <form class="f" id="fconta" data-papel="${papel}" data-modo="${modo}">
    <p class="hint" style="margin:0">${modo === 'criar' ? h(titulo) : 'Entre com o email e a palavra-passe da sua conta.'}</p>
    <label>Email<input name="email" type="email" required autocomplete="email"></label>
    <label>Palavra-passe <small>${modo === 'criar' ? 'Pelo menos 8 caracteres.' : ''}</small><input name="senha" type="password" required minlength="8" autocomplete="${modo === 'criar' ? 'new-password' : 'current-password'}"></label>
    <p class="msg bad" id="fcontam" hidden></p>
    <div class="btns"><button class="btn" type="submit">${modo === 'criar' ? 'Criar conta e continuar' : 'Entrar'}</button></div>
   </form></div>`;
}

const INFO = {
  atleta: { titulo: 'Atletas', lead: 'Inscreve-te com o teu melhor resultado e a autorização do teu clube. Depois de validado, o teu perfil desportivo fica visível às empresas inscritas e podes aceitar um convite.', conta: 'Primeiro cria a tua conta. Vais usá-la para acompanhar a inscrição e responder aos convites das equipas.' },
  treinador: { titulo: 'Treinadores', lead: 'Cada equipa pode indicar um treinador. Inscreve-te para que as empresas te possam convidar.', conta: 'Primeiro cria a tua conta. Vais usá-la para acompanhar a inscrição e responder aos convites.' },
  empresa: { titulo: 'Empresas', lead: 'Cada empresa forma uma equipa com o seu nome. No backoffice encontra a informação do torneio, escolhe o treinador e convida os atletas.', conta: 'Primeiro crie a conta da empresa. É com ela que entra no backoffice.' },
};
async function paginaPapel(papel) {
  const I = INFO[papel];
  let corpo;
  if (!EU) corpo = caixaConta(papel, I.conta);
  else if (EU.papel !== papel) corpo = `<p class="msg">Tem sessão iniciada com uma conta de ${h(PAPEIS[EU.papel])}. Para esta inscrição, saia e crie outra conta com outro email.</p>`;
  else {
    const reg = EU[papel];
    if (!reg) corpo = papel === 'atleta' ? formAtleta() : papel === 'treinador' ? formTreinador() : formEmpresa();
    else corpo = papel === 'empresa' ? await backoffice(reg) : await areaPessoa(papel, reg);
  }
  return `<p class="crumb"><a href="#">Inscrições</a> ›</p><h1>${I.titulo}</h1><p class="lead">${I.lead}</p>${corpo}`;
}

// ---------- formulários
const evOpts = sel => EV.map(([k, n]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${n}</option>`).join('');
function formAtleta() {
  return `<form class="f" id="fa">
  <fieldset><legend>Dados pessoais</legend>
  <label>Nome completo<input name="nome" required autocomplete="name" maxlength="120"></label>
  <div class="row"><label>Género na competição<select name="genero" required><option value="">Escolher</option><option value="F">Feminino</option><option value="M">Masculino</option></select></label>
  <label>Ano de nascimento<input name="ano" type="number" min="1940" max="2015" required inputmode="numeric"></label></div>
  <div class="row"><label>Email de contacto<input name="email" type="email" required autocomplete="email" value="${h(EU?.email || '')}"></label><label>Telemóvel<input name="tel" type="tel" autocomplete="tel" maxlength="30"></label></div>
  </fieldset>
  <fieldset><legend>Clube</legend>
  <div class="row"><label>Clube<input name="clube" required maxlength="120"></label><label>N.º de licença FPN<input name="licenca" required maxlength="40"></label></div>
  <label>Autorização do clube <small>PDF ou imagem, até 10 MB. Assinada pelo clube, a autorizar a participação na Marca Natação.</small><input name="doc" type="file" accept=".pdf,image/png,image/jpeg" required></label>
  </fieldset>
  <fieldset><legend>Tempo de referência</legend>
  <p class="hint" style="margin:0">O melhor resultado homologado nos últimos 12 meses. A organização confirma os pontos antes de validar.</p>
  <div class="row"><label>Prova<select name="prova" required>${evOpts('50L')}</select></label><label>Piscina<select name="piscina"><option value="25">25 m</option><option value="50">50 m</option></select></label><label>Tempo <small>ex.: 1:02.35</small><input name="tempo" required placeholder="0:28.40" inputmode="decimal"></label></div>
  <div class="row"><label>Competição<input name="competicao" maxlength="120"></label><label>Data<input name="data_resultado" type="date"></label></div>
  <div><span class="hint">Pontos World Aquatics (estimativa)</span><div class="pts" id="ptsv">—</div></div>
  <div><span class="hint">Provas em que gostarias de nadar</span><div class="chips">${EV.map(([k, n]) => `<label><input type="checkbox" name="provas" value="${k}">${n}</label>`).join('')}</div></div>
  </fieldset>
  <fieldset><legend>Consentimento</legend>
  <label class="chk"><input type="checkbox" name="c1" required><span>Autorizo o tratamento dos meus dados para gerir a inscrição e a participação na Marca Natação, nos termos da <a href="#privacidade" data-priv>política de privacidade</a>.</span></label>
  <label class="chk"><input type="checkbox" name="c2" required><span>Autorizo que as empresas inscritas vejam o meu perfil desportivo (nome, género, ano, clube, resultado e pontos). O contacto e o documento ficam só com a organização.</span></label>
  <label class="chk"><input type="checkbox" name="comunicacao"><span>Estou disponível para ações de comunicação da equipa (fotos, apresentação, redes sociais), conforme o que a empresa indicar no convite.</span></label>
  <div id="menor" hidden><p class="msg" style="margin:0">Atleta com menos de 18 anos: é necessário o consentimento do encarregado de educação.</p>
  <label>Nome do encarregado de educação<input name="ee_nome" maxlength="120"></label>
  <label class="chk"><input type="checkbox" name="ee_consentimento"><span>Como encarregado de educação, autorizo a inscrição e o tratamento de dados acima.</span></label></div>
  </fieldset>
  <p class="msg bad" id="fam" hidden></p>
  <div class="btns"><button class="btn" type="submit">Submeter inscrição</button></div>
  </form>`;
}
function formTreinador() {
  return `<form class="f" id="fc"><fieldset><legend>Dados do treinador</legend>
  <label>Nome completo<input name="nome" required autocomplete="name" maxlength="120"></label>
  <div class="row"><label>Email de contacto<input name="email" type="email" required value="${h(EU?.email || '')}"></label><label>Telemóvel<input name="tel" type="tel" maxlength="30"></label></div>
  <div class="row"><label>Clube atual<input name="clube" required maxlength="120"></label><label>Grau de treinador<select name="grau"><option>Grau I</option><option>Grau II</option><option>Grau III</option><option>Grau IV</option></select></label></div>
  <label>Experiência <small>Um parágrafo curto que as empresas vão ler.</small><textarea name="experiencia" rows="3" maxlength="500"></textarea></label>
  </fieldset><fieldset><legend>Consentimento</legend>
  <label class="chk"><input type="checkbox" name="c1" required><span>Autorizo o tratamento dos meus dados para gerir a inscrição, nos termos da <a href="#privacidade" data-priv>política de privacidade</a>.</span></label>
  <label class="chk"><input type="checkbox" name="c2" required><span>Autorizo que as empresas inscritas vejam o meu nome, clube, grau e experiência.</span></label></fieldset>
  <p class="msg bad" id="fam" hidden></p><div class="btns"><button class="btn" type="submit">Submeter inscrição</button></div></form>`;
}
function formEmpresa() {
  return `<form class="f" id="fe"><fieldset><legend>Empresa</legend>
  <div class="row"><label>Nome da empresa<input name="nome" required maxlength="120"></label><label>NIF<input name="nif" required inputmode="numeric" pattern="[0-9]{9}" title="9 dígitos"></label></div>
  <div class="row"><label>Setor<input name="setor" maxlength="80"></label><label>Nome da equipa <small>Como aparece nos resultados</small><input name="nome_equipa" required maxlength="60"></label></div>
  </fieldset><fieldset><legend>Interlocutor</legend>
  <div class="row"><label>Nome<input name="contacto" required maxlength="120"></label><label>Email<input name="email" type="email" required value="${h(EU?.email || '')}"></label><label>Telemóvel<input name="tel" type="tel" maxlength="30"></label></div>
  <label>Compromissos de comunicação para os atletas <small>Mostrado a cada atleta no convite: fotos, presença em ações, redes sociais.</small><textarea name="compromissos" rows="3" maxlength="600"></textarea></label>
  </fieldset><fieldset><legend>Condições</legend>
  <p class="hint" style="margin:0">Inscrição de 1.800 € por equipa: 1.000 € para a organização e 800 € para os nadadores (80 € por atleta). O backoffice fica ativo depois de a organização confirmar a inscrição.</p>
  <label class="chk"><input type="checkbox" name="c1" required><span>Aceito o regulamento e a <a href="#privacidade" data-priv>política de privacidade</a>. Comprometo-me a usar os dados dos atletas apenas para formar a equipa.</span></label></fieldset>
  <p class="msg bad" id="fam" hidden></p><div class="btns"><button class="btn" type="submit">Inscrever empresa</button></div></form>`;
}

// ---------- área do atleta / treinador
async function areaPessoa(papel, me) {
  let convites = [], erro = '';
  try { convites = await rpc('meus_convites'); } catch (e) { erro = e.message; }
  const resumo = papel === 'atleta'
    ? `<p>${gtag(me.genero)} ${tag(me.estado)}</p><p>${h(me.clube)} · ${h(EVN[me.prova] || '')} ${h(me.tempo)} (piscina ${h(me.piscina)} m)</p><div class="pts">${h(me.pontos_validados ?? me.pontos ?? '—')} pontos</div>${me.pontos_validados == null ? '<p class="hint">Estimativa. A organização confirma os pontos ao validar.</p>' : ''}<p class="hint">Autorização: ${h(me.doc_nome || 'enviada')}</p>`
    : `<p>${tag(me.estado)}</p><p>${h(me.clube)} · ${h(me.grau)}</p>`;
  const conv = convites.length ? `<div class="lista">${convites.map(c => `<div class="card">
     <div class="linha"><h3>${h(c.nome_equipa)}</h3>${tag(c.estado)}</div>
     <div class="hint">${h(c.empresa)}${c.setor ? ' · ' + h(c.setor) : ''} · ${h(fmtData(c.criado_em))}</div>
     ${c.compromissos ? `<p><b>Compromissos de comunicação:</b> ${h(c.compromissos)}</p>` : ''}
     ${c.estado === 'pendente' ? `<div class="btns"><button class="btn sm" type="button" data-aceitar="${h(c.convite_id)}" data-eq="${h(c.nome_equipa)}">Aceitar</button><button class="btn sm ghost" type="button" data-recusar="${h(c.convite_id)}">Recusar</button></div>` : ''}
    </div>`).join('')}</div>` : `<p class="empty-s">Ainda sem convites.${me.estado === 'aprovado' ? ' As empresas já podem ver o teu perfil.' : ''}</p>`;
  return `<div class="grid2"><div class="card"><h3>${h(me.nome)}</h3>${resumo}
   ${me.estado === 'pendente' ? '<p class="msg">A organização está a validar a inscrição.</p>' : ''}
   ${me.estado === 'rejeitado' ? `<p class="msg bad">Inscrição não validada${me.nota_org ? ': ' + h(me.nota_org) : '. Fale com a organização.'}</p>` : ''}
   ${me.equipa ? `<p class="msg ok">Já fazes parte de uma equipa${convites.find(c => c.estado === 'aceite') ? ': ' + h(convites.find(c => c.estado === 'aceite').nome_equipa) : ''}.</p>` : ''}
  </div><div><h2 class="h3">Convites</h2>${erro ? `<p class="msg bad">${h(erro)}</p>` : conv}</div></div>`;
}

// ---------- backoffice da empresa
const ptsOf = a => +(a.pontos ?? 0);
function equipa() {
  const ativos = EQ.membros.filter(m => m.estado === 'pendente' || m.estado === 'aceite');
  const ath = ativos.filter(m => m.tipo === 'atleta');
  const F = ath.filter(m => m.genero === 'F'), M = ath.filter(m => m.genero === 'M');
  const sum = ath.reduce((s, m) => s + ptsOf(m), 0);
  const acc = ath.filter(m => m.estado === 'aceite');
  const coach = ativos.find(m => m.tipo === 'treinador');
  return { ath, F, M, sum, acc, coach, avg: ath.length ? Math.round(sum / ath.length) : 0, completo: acc.length === NF + NM };
}
function porque(a, t) {
  if (EQ.membros.some(m => m.pessoa_id === a.id && m.estado === 'recusado')) return 'Recusou o convite.';
  if (a.genero === 'F' && t.F.length >= NF) return 'Já tem 5 atletas femininas.';
  if (a.genero === 'M' && t.M.length >= NM) return 'Já tem 5 atletas masculinos.';
  const remF = NF - t.F.length - (a.genero === 'F' ? 1 : 0), remM = NM - t.M.length - (a.genero === 'M' ? 1 : 0);
  const tomados = new Set(t.ath.map(m => m.pessoa_id).concat(a.id));
  const baixo = g => EQ.atletas.filter(x => x.genero === g && !tomados.has(x.id)).map(ptsOf).sort((p, q) => p - q);
  const resto = baixo('F').slice(0, remF).reduce((s, p) => s + p, 0) + baixo('M').slice(0, remM).reduce((s, p) => s + p, 0);
  if (t.sum + ptsOf(a) + resto > MAXAVG * (NF + NM)) return 'A média passaria os 800 pontos, mesmo completando com os atletas disponíveis de menos pontos.';
  return '';
}
async function backoffice(e) {
  if (e.estado === 'pendente') return `<div class="card"><h3>${h(e.nome)} · ${h(e.nome_equipa)}</h3><p>${tag(e.estado)}</p><p class="msg">A inscrição aguarda confirmação da organização. Depois disso, o backoffice fica ativo.</p>${info()}</div>`;
  if (e.estado === 'rejeitada') return `<p class="msg bad">A inscrição não foi confirmada${e.nota_org ? ': ' + h(e.nota_org) : '. Fale com a organização.'}</p>`;
  const tabs = [['equipa', 'A minha equipa'], ['torneio', 'Informação do torneio']];
  let corpo;
  if (tabEmp === 'torneio') corpo = info();
  else {
    try {
      const [membros, treinadores, atletas] = await Promise.all([rpc('equipa_empresa'), rpc('treinadores_disponiveis'), rpc('atletas_disponiveis')]);
      EQ = { e, membros, treinadores, atletas };
      corpo = construtor();
    } catch (err) { corpo = `<p class="msg bad">${h(err.message)}</p>`; }
  }
  return `<div class="tabs">${tabs.map(([k, n]) => `<button type="button" data-te="${k}" class="${tabEmp === k ? 'on' : ''}">${n}</button>`).join('')}</div>${corpo}`;
}
function pistas(t) {
  const linha = (m, n, g) => m ? `<div class="ln ${g}"><div class="no">${n}</div><div><b>${h(m.nome)}</b><div class="hint">${h(m.clube)} · ${h(EVN[m.prova] || '')} ${h(m.tempo || '')}</div></div><div style="text-align:right"><div class="n"><b>${ptsOf(m)}</b> pts</div>${tag(m.estado)}${m.estado === 'pendente' ? ` <button class="btn sm ghost" type="button" data-anular="${h(m.convite_id)}">Anular</button>` : ''}</div></div>`
    : `<div class="ln ${g} empty"><div class="no">${n}</div><div class="hint">Lugar ${g === 'F' ? 'feminino' : 'masculino'} livre</div><div></div></div>`;
  let out = '', n = 1;
  for (let k = 0; k < NF; k++) out += linha(t.F[k], n++, 'F');
  for (let k = 0; k < NM; k++) out += linha(t.M[k], n++, 'M');
  return out;
}
function construtor() {
  const { e } = EQ; const t = equipa(); const pct = Math.min(100, t.avg / 10);
  const passo1Feito = !!t.coach || e.sem_treinador;
  const recusouC = id => EQ.membros.some(m => m.pessoa_id === id && m.tipo === 'treinador' && m.estado === 'recusado');
  const cab = `<div class="card" style="margin-bottom:16px;display:grid;gap:10px">
   <div class="linha"><h2>${h(e.nome_equipa)}</h2><span>${t.F.length}/5 F · ${t.M.length}/5 M · ${t.acc.length}/10 confirmados</span></div>
   <div><div class="linha"><span>Média World Aquatics (convites ativos)</span><b class="n">${t.avg || '—'} / 800</b></div><div class="meter"><i class="${t.avg > MAXAVG ? 'over' : ''}" style="width:${pct}%"></i></div></div>
   ${t.completo && t.avg <= MAXAVG ? '<p class="msg ok" style="margin:0">Plantel completo e dentro das regras. Falta a confirmação final da organização.</p>' : ''}</div>`;
  const passo1 = `<div class="card"><h3>1. Treinador</h3>${t.coach ? `<p><b>${h(t.coach.nome)}</b> · ${h(t.coach.clube)} · ${h(t.coach.grau)} ${tag(t.coach.estado)}</p>${t.coach.estado === 'pendente' ? `<button class="btn sm ghost" type="button" data-anular="${h(t.coach.convite_id)}">Anular convite</button>` : ''}`
    : e.sem_treinador ? `<p>A equipa segue sem treinador.</p><button class="btn sm ghost" type="button" data-semtr="0">Escolher treinador</button>`
    : `<p class="hint">Escolha primeiro o treinador, ou avance sem treinador.</p><div class="scroll"><table class="stack"><thead><tr><th>Treinador</th><th>Clube</th><th>Grau</th><th></th></tr></thead><tbody>${EQ.treinadores.map(c => `<tr><td><b>${h(c.nome)}</b><div class="hint">${h(c.experiencia || '')}</div></td><td>${h(c.clube)}</td><td>${h(c.grau)}</td><td><button class="btn sm" type="button" data-convc="${h(c.id)}"${recusouC(c.id) ? ' disabled title="Recusou o convite"' : ''}>Convidar</button></td></tr>`).join('') || '<tr><td colspan="4">Ainda não há treinadores validados.</td></tr>'}</tbody></table></div>
      <div style="margin-top:10px"><button class="btn sm ghost" type="button" data-semtr="1">Avançar sem treinador</button></div>`}</div>`;
  let lista = '';
  if (passo1Feito) {
    const convidados = new Set(EQ.membros.filter(m => m.estado === 'pendente' || m.estado === 'aceite').map(m => m.pessoa_id));
    const L = EQ.atletas.filter(a => !convidados.has(a.id))
      .filter(a => (!filt.g || a.genero === filt.g) && (!filt.ev || a.prova === filt.ev || (a.provas || []).includes(filt.ev)) && (!filt.q || (a.nome + ' ' + a.clube).toLowerCase().includes(filt.q.toLowerCase())) && (!filt.max || ptsOf(a) <= +filt.max));
    lista = `<div class="card"><h3>2. Atletas disponíveis</h3>
    <div class="filters"><input type="search" id="fq" placeholder="Procurar nome ou clube" value="${h(filt.q)}" aria-label="Procurar"><select id="fg" aria-label="Género"><option value="">Todos</option><option value="F"${filt.g === 'F' ? ' selected' : ''}>Feminino</option><option value="M"${filt.g === 'M' ? ' selected' : ''}>Masculino</option></select><select id="fev" aria-label="Prova"><option value="">Todas as provas</option>${evOpts(filt.ev)}</select><input id="fmax" type="number" placeholder="Pontos até" value="${h(filt.max)}" aria-label="Pontos máximos"></div>
    <div class="scroll"><table class="stack"><thead><tr><th>Atleta</th><th>Clube</th><th>Melhor resultado</th><th class="n">Pontos</th><th></th></tr></thead><tbody>
    ${L.map(a => { const why = porque(a, t);
      return `<tr><td><b>${h(a.nome)}</b> ${gtag(a.genero)}<div class="hint">${h(a.ano)}${(a.provas || []).length ? ' · ' + a.provas.map(p => h(EVN[p])).join(', ') : ''}${a.comunicacao ? ' · disponível para ações' : ''}</div></td><td>${h(a.clube)}</td><td>${h(EVN[a.prova] || '')} <span style="white-space:nowrap">${h(a.tempo)}</span> <span class="hint">(${h(a.piscina)} m)</span></td><td class="n"><b>${ptsOf(a)}</b></td>
      <td><button class="btn sm" type="button" data-conva="${h(a.id)}"${why ? ` disabled title="${h(why)}"` : ''}>Convidar</button>${why ? `<div class="hint" style="max-width:16em">${h(why)}</div>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="5">Nenhum atleta disponível com estes filtros.</td></tr>'}
    </tbody></table></div></div>`;
  }
  return cab + `<div class="grid2"><div style="display:grid;gap:16px">${passo1}<div><h3>Plantel</h3><div class="lanes">${pistas(t)}</div></div></div><div>${lista || '<p class="empty-s">Escolha o treinador (ou avance sem treinador) para ver a lista de atletas.</p>'}</div></div>
  <p class="hint" style="margin-top:14px">Por proteção de dados, a empresa vê apenas o perfil desportivo de atletas validados. Contactos e documentos ficam com a organização. Cada convite é verificado no servidor: 5 F + 5 M e média até 800 pontos.</p>`;
}
function info() {
  return `<div class="cards" style="margin:16px 0">
  <div class="card"><h3>Inscrição</h3><p>1.800 € por equipa: 1.000 € para a organização e 800 € para os nadadores, a 80 € por atleta.</p></div>
  <div class="card"><h3>Plantel</h3><p>5 nadadoras e 5 nadadores federados, treinador opcional. Média dos 10 até 800 pontos World Aquatics (melhor resultado dos últimos 12 meses).</p></div>
  <div class="card"><h3>Formato</h3><p>Evento de 2 dias com 26 provas. Pontuação 10-8-6-5-4-3-2-1, estafetas a dobrar. Prémios por equipas: 1.000 €, 500 € e 200 €.</p></div></div>
  <p><a class="btn sm alt" href="../docs/Marca-Natacao-proposta.pdf?v=2" target="_blank" rel="noopener">Ler o regulamento (PDF)</a></p>`;
}

// ---------- organização
async function organizacao() {
  const cab = `<h1>Organização</h1><p class="lead">Validar autorizações e tempos, confirmar empresas e acompanhar os plantéis.</p>`;
  if (!EU) return cab + caixaConta('organizacao', 'Crie a sua conta. Depois indique o código da organização.');
  if (!EU.admin) return cab + `<form class="f card" id="forg"><p style="margin:0">Para aceder ao painel, indique o código da organização. Está nas variáveis do serviço "api" no Railway, com o nome ADMIN_CODIGO.</p>
    <label>Código da organização<input name="codigo" required autocomplete="off"></label><p class="msg bad" id="forgm" hidden></p><div class="btns"><button class="btn" type="submit">Confirmar</button></div></form>`;
  try { ORG = await api('/admin/dados'); } catch (e) { return cab + `<p class="msg bad">${h(e.message)}</p>`; }
  const { atletas: A, treinadores: C, empresas: E, convites: I } = ORG;
  const nEq = id => E.find(e => e.id === id)?.nome_equipa || '';
  const pa = A.filter(a => a.estado === 'pendente').length, pc = C.filter(a => a.estado === 'pendente').length, pe = E.filter(a => a.estado === 'pendente').length;
  const tabs = [['atletas', `Atletas${pa ? ` (${pa})` : ''}`], ['treinadores', `Treinadores${pc ? ` (${pc})` : ''}`], ['empresas', `Empresas${pe ? ` (${pe})` : ''}`], ['equipas', 'Equipas']];
  const ord = L => L.slice().sort((a, b) => (a.estado === 'pendente' ? 0 : 1) - (b.estado === 'pendente' ? 0 : 1) || a.nome.localeCompare(b.nome));
  let corpo;
  if (tabOrg === 'atletas') corpo = `<div class="scroll"><table class="stack"><thead><tr><th>Atleta</th><th>Clube e licença</th><th>Resultado</th><th class="n">Pontos</th><th>Autorização</th><th>Estado</th><th></th></tr></thead><tbody>${ord(A).map(a => `<tr>
    <td><b>${h(a.nome)}</b> ${gtag(a.genero)}<div class="hint">${h(a.ano)} · ${h(a.email)}${a.tel ? ' · ' + h(a.tel) : ''}${a.ee_nome ? ` · EE: ${h(a.ee_nome)}${a.ee_consentimento ? ' (consentiu)' : ' (sem consentimento)'}` : ''}</div></td>
    <td>${h(a.clube)}<div class="hint">${h(a.licenca)}</div></td>
    <td>${h(EVN[a.prova] || '')} ${h(a.tempo)} (${h(a.piscina)} m)<div class="hint">${h(a.competicao || '')} ${a.data_resultado ? h(fmtData(a.data_resultado)) : ''}</div></td>
    <td class="n"><b>${h(a.pontos_validados ?? '—')}</b><div class="hint">estim. ${h(a.pontos ?? '—')}</div></td>
    <td>${a.doc_path ? `<button class="btn sm ghost" type="button" data-doc="${h(a.id)}">${h(a.doc_nome || 'Ver documento')}</button>` : '<span class="hint">Sem ficheiro</span>'}</td>
    <td>${tag(a.estado)}${a.equipa ? `<div class="hint">${h(nEq(a.equipa))}</div>` : ''}${a.nota_org ? `<div class="hint">${h(a.nota_org)}</div>` : ''}</td>
    <td><div class="btns">${a.estado !== 'aprovado' ? `<button class="btn sm" type="button" data-oka="${h(a.id)}">Validar</button>` : `<button class="btn sm ghost" type="button" data-oka="${h(a.id)}">Pontos</button>`}${a.estado !== 'rejeitado' && !a.equipa ? `<button class="btn sm ghost" type="button" data-no="atletas" data-id="${h(a.id)}">Rejeitar</button>` : ''}${a.equipa ? `<button class="btn sm ghost" type="button" data-tirar="atletas" data-id="${h(a.id)}">Tirar da equipa</button>` : ''}<button class="btn sm ghost" type="button" data-apagar="atletas" data-id="${h(a.id)}">Apagar</button></div></td></tr>`).join('') || '<tr><td colspan="7">Sem inscrições.</td></tr>'}</tbody></table></div>`;
  else if (tabOrg === 'treinadores') corpo = `<div class="scroll"><table class="stack"><thead><tr><th>Treinador</th><th>Clube</th><th>Grau</th><th>Equipa</th><th>Estado</th><th></th></tr></thead><tbody>${ord(C).map(c => `<tr><td><b>${h(c.nome)}</b><div class="hint">${h(c.email)}${c.tel ? ' · ' + h(c.tel) : ''}</div><div class="hint">${h(c.experiencia || '')}</div></td><td>${h(c.clube)}</td><td>${h(c.grau)}</td><td>${h(nEq(c.equipa))}</td><td>${tag(c.estado)}</td>
    <td><div class="btns">${c.estado !== 'aprovado' ? `<button class="btn sm" type="button" data-ok="treinadores" data-id="${h(c.id)}" data-v="aprovado">Validar</button>` : ''}${c.estado !== 'rejeitado' && !c.equipa ? `<button class="btn sm ghost" type="button" data-no="treinadores" data-id="${h(c.id)}">Rejeitar</button>` : ''}${c.equipa ? `<button class="btn sm ghost" type="button" data-tirar="treinadores" data-id="${h(c.id)}">Tirar da equipa</button>` : ''}<button class="btn sm ghost" type="button" data-apagar="treinadores" data-id="${h(c.id)}">Apagar</button></div></td></tr>`).join('') || '<tr><td colspan="6">Sem inscrições.</td></tr>'}</tbody></table></div>`;
  else if (tabOrg === 'empresas') corpo = `<div class="scroll"><table class="stack"><thead><tr><th>Empresa</th><th>Equipa</th><th>Interlocutor</th><th>Pagamento</th><th>Estado</th><th></th></tr></thead><tbody>${ord(E).map(e => `<tr><td><b>${h(e.nome)}</b><div class="hint">NIF ${h(e.nif)}${e.setor ? ' · ' + h(e.setor) : ''}</div></td><td>${h(e.nome_equipa)}</td><td>${h(e.contacto)}<div class="hint">${h(e.email)}${e.tel ? ' · ' + h(e.tel) : ''}</div></td><td>${e.pago ? '<span class="tag ok">Pago</span>' : '<span class="tag warn">Por pagar</span>'}</td><td>${tag(e.estado)}</td>
    <td><div class="btns">${e.estado !== 'aprovada' ? `<button class="btn sm" type="button" data-ok="empresas" data-id="${h(e.id)}" data-v="aprovada">Confirmar</button>` : ''}${e.estado === 'pendente' ? `<button class="btn sm ghost" type="button" data-no="empresas" data-id="${h(e.id)}">Recusar</button>` : ''}<button class="btn sm ghost" type="button" data-pago="${h(e.id)}" data-v="${e.pago ? '0' : '1'}">${e.pago ? 'Marcar por pagar' : 'Marcar pago'}</button></div></td></tr>`).join('') || '<tr><td colspan="6">Sem inscrições.</td></tr>'}</tbody></table></div>`;
  else {
    const linhas = E.filter(e => e.estado === 'aprovada').map(e => {
      const inv = I.filter(i => i.empresa_id === e.id && (i.estado === 'pendente' || i.estado === 'aceite'));
      const ath = inv.filter(i => i.tipo === 'atleta').map(i => ({ i, a: A.find(a => a.id === i.atleta_id) })).filter(x => x.a);
      const F = ath.filter(x => x.a.genero === 'F').length, M = ath.filter(x => x.a.genero === 'M').length;
      const acc = ath.filter(x => x.i.estado === 'aceite').length;
      const avg = ath.length ? Math.round(ath.reduce((s, x) => s + (x.a.pontos_validados || 0), 0) / ath.length) : 0;
      const ci = inv.find(i => i.tipo === 'treinador'); const c = ci && C.find(x => x.id === ci.treinador_id);
      const v = avg > MAXAVG ? '<span class="tag bad">Média acima de 800</span>' : acc === 10 ? '<span class="tag ok">Plantel válido</span>' : '<span class="tag warn">Incompleto</span>';
      return { e, F, M, acc, avg, c, ci, v, ath };
    });
    corpo = `<div class="scroll"><table class="stack"><thead><tr><th>Equipa</th><th>Treinador</th><th class="n">F</th><th class="n">M</th><th class="n">Confirmados</th><th class="n">Média</th><th>Validação</th></tr></thead><tbody>${linhas.map(x => `<tr><td><b>${h(x.e.nome_equipa)}</b><div class="hint">${h(x.e.nome)}</div></td><td>${x.c ? h(x.c.nome) + ' ' + tag(x.ci.estado) : x.e.sem_treinador ? 'Sem treinador' : '—'}</td><td class="n">${x.F}/5</td><td class="n">${x.M}/5</td><td class="n">${x.acc}/10</td><td class="n">${x.avg || '—'}</td><td>${x.v}</td></tr>`).join('') || '<tr><td colspan="7">Ainda não há empresas confirmadas.</td></tr>'}</tbody></table></div>
    <div class="btns" style="margin-top:14px"><button class="btn sm ghost" type="button" id="csv">Descarregar plantéis (CSV)</button></div>`;
  }
  return cab + `<div class="tabs">${tabs.map(([k, n]) => `<button type="button" data-to="${k}" class="${tabOrg === k ? 'on' : ''}">${n}</button>`).join('')}<button type="button" class="btn sm ghost" id="recarregar" style="margin-left:auto">Atualizar</button></div>${corpo}`;
}
function csvPlanteis() {
  const { atletas: A, treinadores: C, empresas: E, convites: I } = ORG;
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const linhas = [['Equipa', 'Empresa', 'Tipo', 'Nome', 'Género', 'Clube', 'Pontos', 'Estado do convite']];
  for (const e of E.filter(e => e.estado === 'aprovada')) for (const i of I.filter(i => i.empresa_id === e.id && (i.estado === 'pendente' || i.estado === 'aceite'))) {
    const p = i.tipo === 'atleta' ? A.find(a => a.id === i.atleta_id) : C.find(c => c.id === i.treinador_id);
    if (p) linhas.push([e.nome_equipa, e.nome, i.tipo, p.nome, p.genero || '', p.clube, p.pontos_validados ?? '', i.estado]);
  }
  const blob = new Blob(['﻿' + linhas.map(l => l.map(q).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'planteis-marca-natacao.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ------------------------------------------------------------ ligações aos elementos
function msgErro(id, texto) { const m = $(id); if (m) { m.hidden = !texto; m.textContent = texto || ''; } }
function ligar() {
  const fconta = $('#fconta');
  if (fconta) fconta.onsubmit = async ev => {
    ev.preventDefault();
    const d = new FormData(fconta); const b = fconta.querySelector('button[type=submit]'); b.disabled = true; msgErro('#fcontam', '');
    try {
      const r = fconta.dataset.modo === 'criar'
        ? await api('/conta/registar', { metodo: 'POST', corpo: { email: d.get('email'), senha: d.get('senha'), papel: fconta.dataset.papel, acesso: ls.get('mn_acesso') } })
        : await api('/conta/entrar', { metodo: 'POST', corpo: { email: d.get('email'), senha: d.get('senha'), acesso: ls.get('mn_acesso') } });
      token = r.token; ls.set('mn_token', token); await carregarEu(); render();
    } catch (e) { msgErro('#fcontam', e.message); b.disabled = false; }
  };
  document.querySelectorAll('[data-modo]').forEach(b => { if (b.tagName === 'BUTTON') b.onclick = () => { ls.set('mn_modo', b.dataset.modo); render(); }; });

  const fa = $('#fa');
  if (fa) {
    const upd = () => { const d = new FormData(fa); const p = calcPts(d.get('genero'), d.get('piscina'), d.get('prova'), parseT(d.get('tempo'))); $('#ptsv').textContent = p ?? '—';
      const ano = +d.get('ano'); const menor = ano && new Date().getFullYear() - ano < 18; $('#menor').hidden = !menor;
      fa.ee_nome.required = !!menor; fa.ee_consentimento.required = !!menor; };
    fa.addEventListener('input', upd); fa.addEventListener('change', upd); upd();
    fa.onsubmit = async ev => {
      ev.preventDefault(); msgErro('#fam', '');
      const d = new FormData(fa); const t = parseT(d.get('tempo'));
      if (!t) return msgErro('#fam', 'Tempo inválido. Use, por exemplo, 0:28.40 ou 1:02.35.');
      const f = fa.doc.files[0];
      if (!f) return msgErro('#fam', 'Falta a autorização do clube.');
      if (f.size > 10 * 1024 * 1024) return msgErro('#fam', 'O ficheiro tem mais de 10 MB.');
      const tipo = f.type || (f.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : '');
      if (!['application/pdf', 'image/png', 'image/jpeg'].includes(tipo)) return msgErro('#fam', 'A autorização tem de ser PDF, PNG ou JPEG.');
      const b = fa.querySelector('button[type=submit]'); b.disabled = true; b.textContent = 'A enviar…';
      try {
        const doc = await api('/documento', { metodo: 'POST', bruto: f, tipo, cabecalhos: { 'X-Nome-Ficheiro': encodeURIComponent(f.name.slice(0, 150)) } });
        await api('/atletas', { metodo: 'POST', corpo: {
          nome: d.get('nome'), genero: d.get('genero'), ano: +d.get('ano'), email: d.get('email'), tel: d.get('tel'), clube: d.get('clube'), licenca: d.get('licenca'),
          doc_path: doc.doc_path, doc_nome: doc.doc_nome, prova: d.get('prova'), piscina: +d.get('piscina'), tempo: String(d.get('tempo')).trim().replace(',', '.'),
          competicao: d.get('competicao'), data_resultado: d.get('data_resultado') || null, pontos: calcPts(d.get('genero'), d.get('piscina'), d.get('prova'), t),
          provas: d.getAll('provas'), comunicacao: !!d.get('comunicacao'), ee_nome: d.get('ee_nome'), ee_consentimento: !!d.get('ee_consentimento') } });
        await carregarEu(); render(); window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (e) { msgErro('#fam', e.message); b.disabled = false; b.textContent = 'Submeter inscrição'; }
    };
  }
  const simples = (id, caminho, campos) => {
    const f = $(id); if (!f) return;
    f.onsubmit = async ev => {
      ev.preventDefault(); msgErro('#fam', '');
      const d = new FormData(f); const corpo = {}; campos.forEach(k => corpo[k] = d.get(k));
      const b = f.querySelector('button[type=submit]'); b.disabled = true;
      try { await api(caminho, { metodo: 'POST', corpo }); await carregarEu(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
      catch (e) { msgErro('#fam', e.message); b.disabled = false; }
    };
  };
  simples('#fc', '/treinadores', ['nome', 'email', 'tel', 'clube', 'grau', 'experiencia']);
  simples('#fe', '/empresas', ['nome', 'nif', 'setor', 'nome_equipa', 'contacto', 'email', 'tel', 'compromissos']);

  const forg = $('#forg');
  if (forg) forg.onsubmit = async ev => {
    ev.preventDefault(); msgErro('#forgm', '');
    try { await api('/conta/organizacao', { metodo: 'POST', corpo: { codigo: new FormData(forg).get('codigo').trim() } }); await carregarEu(); render(); }
    catch (e) { msgErro('#forgm', e.message); }
  };

  // filtros do backoffice
  const fil = (id, k) => { const el = $(id); if (el) el.oninput = () => { filt[k] = el.value; const pos = el.selectionStart; refazerConstrutor(); const n = $(id); n.focus(); if (pos != null && n.setSelectionRange) try { n.setSelectionRange(pos, pos); } catch {} }; };
  fil('#fq', 'q'); fil('#fg', 'g'); fil('#fev', 'ev'); fil('#fmax', 'max');
  const csv = $('#csv'); if (csv) csv.onclick = csvPlanteis;
  const rec = $('#recarregar'); if (rec) rec.onclick = render;
}
function refazerConstrutor() {
  const alvo = $('#app .grid2')?.parentElement; if (!alvo || !EQ) return;
  const tabs = alvo.querySelector('.tabs')?.outerHTML || '';
  alvo.innerHTML = `<p class="crumb"><a href="#">Inscrições</a> ›</p><h1>${INFO.empresa.titulo}</h1><p class="lead">${INFO.empresa.lead}</p>${tabs}${construtor()}`;
  ligar();
}

async function acao(fn, sucesso) {
  try { await fn(); if (sucesso) aviso(sucesso); await carregarEu(); render(); }
  catch (e) { aviso(e.message); }
}
document.addEventListener('click', async ev => {
  if (ev.target.closest('[data-priv]')) { ev.preventDefault(); privacidade(); return; }
  const b = ev.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
  if (d.te) { tabEmp = d.te; render(); }
  else if (d.to) { tabOrg = d.to; ls.set('mn_orgtab', d.to); render(); }
  else if (d.aceitar) pergunta(`<h3>Aceitar o convite?</h3><p>Vais fazer parte da equipa <b>${h(d.eq)}</b>. Os outros convites pendentes deixam de valer.</p>`, async () => { await rpc('responder_convite', d.aceitar, true); await carregarEu(); render(); }, 'Aceitar');
  else if (d.recusar) pergunta('<h3>Recusar o convite?</h3><p>A empresa deixa de te poder convidar.</p>', async () => { await rpc('responder_convite', d.recusar, false); render(); }, 'Recusar');
  else if (d.convc) acao(() => rpc('convidar_treinador', d.convc), 'Convite enviado ao treinador.');
  else if (d.conva) acao(() => rpc('convidar_atleta', d.conva));
  else if (d.anular) acao(() => rpc('anular_convite', d.anular));
  else if (d.semtr) acao(() => rpc('definir_sem_treinador', d.semtr === '1'));
  else if (d.oka) {
    const a = ORG.atletas.find(x => x.id === d.oka);
    pergunta(`<h3>Validar ${h(a.nome)}</h3><p class="hint">Confirme a autorização do clube e o tempo (${h(EVN[a.prova])} ${h(a.tempo)}, piscina ${h(a.piscina)} m). Estimativa: ${h(a.pontos ?? '—')} pontos.</p>
      <label>Pontos World Aquatics validados<input name="pts" type="number" min="0" max="1300" required value="${h(a.pontos_validados ?? a.pontos ?? '')}"></label>`,
      async f => { await api('/admin/atletas/' + a.id, { metodo: 'PATCH', corpo: { estado: 'aprovado', pontos_validados: +f.get('pts'), nota_org: '' } }); render(); }, 'Validar');
  }
  else if (d.ok) acao(() => api(`/admin/${d.ok}/${d.id}`, { metodo: 'PATCH', corpo: { estado: d.v, nota_org: '' } }));
  else if (d.no) pergunta('<h3>Não validar esta inscrição?</h3><label>Motivo <small>Fica visível para a pessoa ou empresa.</small><textarea name="nota" rows="2" maxlength="300" required></textarea></label>',
      async f => { await api(`/admin/${d.no}/${d.id}`, { metodo: 'PATCH', corpo: { estado: d.no === 'empresas' ? 'rejeitada' : 'rejeitado', nota_org: f.get('nota') } }); render(); }, 'Não validar');
  else if (d.tirar) pergunta('<h3>Tirar da equipa?</h3><p>A pessoa fica outra vez disponível. O convite aceite passa a anulado.</p>', async () => {
      const campo = d.tirar === 'atletas' ? 'atleta_id' : 'treinador_id';
      const conv = ORG.convites.find(i => i[campo] === d.id && i.estado === 'aceite');
      if (conv) await api('/admin/convites/' + conv.id, { metodo: 'PATCH', corpo: { estado: 'anulado' } });
      await api(`/admin/${d.tirar}/${d.id}`, { metodo: 'PATCH', corpo: { equipa: null } }); render(); }, 'Tirar da equipa');
  else if (d.apagar) pergunta('<h3>Apagar esta inscrição?</h3><p>Os dados e o documento são apagados de vez. Use isto quando a pessoa pedir a eliminação dos dados.</p>',
      async () => { await api(`/admin/${d.apagar}/${d.id}`, { metodo: 'DELETE' }); render(); }, 'Apagar de vez');
  else if (d.pago) acao(() => api('/admin/empresas/' + d.pago, { metodo: 'PATCH', corpo: { pago: d.v === '1' } }));
  else if (d.doc) {
    const janela = window.open('', '_blank');
    try { const r = await api('/admin/documento/' + d.doc); const blob = await r.blob(); const url = URL.createObjectURL(blob); if (janela) janela.location = url; else location.href = url; }
    catch (e) { if (janela) janela.close(); aviso(e.message); }
  }
});

function privacidade() {
  $('#dlgb').innerHTML = `<h2>Privacidade e proteção de dados</h2>
  <p class="msg">Texto-base. A versão final deve indicar o responsável pelo tratamento e o contacto para questões de proteção de dados.</p>
  <h3>Que dados recolhemos</h3><p>Atletas: nome, género, ano de nascimento, contactos, clube, licença, resultado de referência e a autorização do clube. Para menores, o nome e o consentimento do encarregado de educação. Treinadores: nome, contactos, clube, grau e experiência. Empresas: dados da empresa e do interlocutor.</p>
  <h3>Para que servem</h3><p>Gerir as inscrições, validar a elegibilidade, formar as equipas e organizar a competição.</p>
  <h3>Quem vê o quê</h3><p>As empresas confirmadas veem só o perfil desportivo de atletas validados (nome, género, ano, clube, resultado e pontos) e o perfil de treinadores. Contactos e documentos ficam apenas com a organização. A composição das equipas é pública durante o evento.</p>
  <h3>Durante quanto tempo</h3><p>Os documentos de autorização são apagados até 6 meses após o fim da edição. Os restantes dados de inscrição são apagados ou anonimizados no fim da edição, salvo os resultados oficiais.</p>
  <h3>Os teus direitos</h3><p>Podes pedir acesso, correção ou eliminação dos teus dados e retirar o consentimento a qualquer momento, junto da organização. Podes também apresentar queixa à CNPD.</p>
  <div class="btns"><button class="btn" type="button" id="dok">Fechar</button></div>`;
  dlg.showModal(); $('#dok').onclick = () => dlg.close();
}

window.addEventListener('hashchange', () => { EQ = null; render(); });
render();
