// Senha de entrada no site (fase privada). A senha é verificada pela API; muda-se na variável SITE_SENHA do Railway.
(function () {
  var API = 'https://api-production-70f63de6.up.railway.app';
  var K = 'mn_acesso';
  var guardada = null;
  try { guardada = localStorage.getItem(K); } catch (e) {}
  var css = document.createElement('style');
  css.textContent = 'html.fechado body>*:not(#porta){display:none!important}' +
    '#porta{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;padding:20px;background:radial-gradient(120% 120% at 0 0,#0d2a47,#071628 65%);font:15px/1.5 Figtree,system-ui,sans-serif;color:#e9f2f5}' +
    '#porta form{width:min(400px,100%);display:grid;gap:14px;background:#0f2238;border:1px solid #0cc8c344;border-radius:16px;padding:26px}' +
    '#porta img{width:170px;height:auto;justify-self:center;background:#fff;border-radius:12px;padding:8px 12px}' +
    '#porta h1{font:800 22px "Bricolage Grotesque",system-ui,sans-serif;margin:0;text-align:center}' +
    '#porta p{margin:0;color:#9bb0ba;text-align:center}' +
    '#porta input{font:16px Figtree,sans-serif;padding:12px;border-radius:10px;border:1px solid #21404c;background:#071628;color:#fff;min-height:46px}' +
    '#porta button{font:600 15px Figtree,sans-serif;min-height:46px;border:0;border-radius:999px;background:#0cc8c3;color:#071628;cursor:pointer}' +
    '#porta .erro{color:#ff8a7a;min-height:1.5em}';
  document.head.appendChild(css);

  function fechar() {
    document.documentElement.classList.add('fechado');
    var montar = function () {
      if (document.getElementById('porta')) return;
      var logo = (location.pathname.indexOf('/inscricoes') >= 0 ? '../' : '') + 'marca/carimbo.png';
      var d = document.createElement('div');
      d.id = 'porta';
      d.innerHTML = '<form><img src="' + logo + '" alt="Marca Natação"><h1>Acesso reservado</h1>' +
        '<p>O site da Marca Natação ainda está em preparação. Indique a senha que recebeu da organização.</p>' +
        '<input type="password" name="senha" autocomplete="current-password" placeholder="Senha" required aria-label="Senha">' +
        '<button type="submit">Entrar</button><p class="erro" role="alert"></p></form>';
      document.body.appendChild(d);
      var f = d.querySelector('form'), erro = d.querySelector('.erro'), inp = f.senha;
      inp.focus();
      f.onsubmit = function (ev) {
        ev.preventDefault(); erro.textContent = '';
        var b = f.querySelector('button'); b.disabled = true;
        fetch(API + '/acesso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha: inp.value }) })
          .then(function (r) {
            if (r.ok) { try { localStorage.setItem(K, inp.value); } catch (e) {} abrir(); return; }
            erro.textContent = r.status === 429 ? 'Demasiadas tentativas. Tente daqui a 15 minutos.' : 'Senha errada.';
          })
          .catch(function () { erro.textContent = 'Sem ligação ao servidor. Tente outra vez.'; })
          .then(function () { b.disabled = false; });
      };
    };
    if (document.body) montar(); else document.addEventListener('DOMContentLoaded', montar);
  }
  function abrir() {
    document.documentElement.classList.remove('fechado');
    var d = document.getElementById('porta'); if (d) d.remove();
  }
  if (!guardada) { fechar(); return; }
  // confirma em segundo plano que a senha guardada ainda é a atual
  fetch(API + '/acesso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha: guardada }) })
    .then(function (r) { if (r.status === 403) { try { localStorage.removeItem(K); } catch (e) {} fechar(); } })
    .catch(function () {});
})();
