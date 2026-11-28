/* Quiz da Escola Sabatina — Compreendendo a Bíblia
   Cronômetro de 45s por pergunta + pontuação por velocidade
   + liberação por data (sábado).
   Grava o resultado no Google Sheets via Apps Script. */

/* ============ CONFIGURAÇÃO ============ */
const CFG = {
  URL_APPS_SCRIPT: 'https://script.google.com/macros/s/AKfycbzJDDJdvVbWpzKBdzt8s2rKpF-gX7LLmAxnhK5zsL8SnKzhI4oNJrINWwrs5Ytw6Skw/exec',
  ANO: 2026,
  TRIMESTRE: 4,

  // Lições que JÁ TÊM arquivo em kahoot/
  LICOES_DISPONIVEIS: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],

  LETRAS: ['a', 'b', 'c', 'd'],

  // 45 segundos por pergunta
  LIMITE_SEGUNDOS: 45,

  // false = libera "Próxima" assim que a pessoa responde
  // true  = só libera quando os 45 segundos terminarem
  BLOQUEAR_ATE_FIM: false,

  /* Data de liberação de cada lição (AAAA-MM-DD).
     Lição que NÃO estiver nesta lista fica liberada sempre.
     Antes da data, a página mostra tela de bloqueio. */
  LIBERACAO: {
    10: '2026-11-28',
    11: '2026-12-05',
    12: '2026-12-12',
    13: '2026-12-19',
  },
};

/* ============ ESTADO ============ */
var estado = {
  licao: null,
  nome: '',
  turma: '',
  perguntas: [],
  indice: 0,
  respostas: {},   // { 0: { letra:'B', tempo:12 }, ... }
  inicio: 0,
  enviado: false,
};

var timerId = null;
var segundosRestantes = 0;
var respondidaNaQuestao = false;

/* ============ UTIL ============ */
function $(id) { return document.getElementById(id); }
function mostrar(id) { $(id).classList.remove('oculto'); }
function esconder(id) { $(id).classList.add('oculto'); }

function escapar(t) {
  var d = document.createElement('div');
  d.textContent = t == null ? '' : String(t);
  return d.innerHTML;
}

function caminhoPerguntas(licao) {
  return 'kahoot/licao-' + CFG.ANO + '-' + CFG.TRIMESTRE + 't-' + licao + '-kahoot.json';
}

function lerLicaoDaURL() {
  var p = new URLSearchParams(window.location.search).get('licao');
  if (!p) return null;
  var n = parseInt(String(p).replace(/\D+/g, ''), 10);
  return isNaN(n) ? null : n;
}

/* ============ LIBERAÇÃO POR DATA ============ */
function hojeISO() {
  var d = new Date();
  var mes = String(d.getMonth() + 1).padStart(2, '0');
  var dia = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mes + '-' + dia;
}

function formatarData(iso) {
  if (!iso) return '';
  var p = String(iso).split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
}

function licaoLiberada(n) {
  var data = CFG.LIBERACAO[n];
  if (!data) return true;
  return hojeISO() >= data;
}

function licoesVisiveis() {
  return CFG.LICOES_DISPONIVEIS.filter(licaoLiberada);
}

function bloquearLicao(n) {
  var data = CFG.LIBERACAO[n];
  esconder('tela-ident');
  esconder('tela-quiz');
  esconder('tela-resultado');
  mostrar('tela-bloqueio');
  $('subtitulo').textContent = 'Lição ' + n + ' · ' + CFG.TRIMESTRE + 'º Trimestre ' + CFG.ANO;
  $('bloqueio-titulo').textContent = 'Quiz da Lição ' + n;
  $('bloqueio-texto').textContent =
    'Este quiz será liberado no sábado, ' + formatarData(data) +
    ', depois do estudo da lição em classe.';
}

function bloquearTudo() {
  esconder('tela-ident');
  mostrar('tela-bloqueio');
  $('bloqueio-titulo').textContent = 'Nenhum quiz disponível';
  $('bloqueio-texto').textContent = 'Não há quiz liberado no momento. Volte no sábado.';
}

/* ============ PONTUAÇÃO ============ */
/* Acertou: 100 base + até 100 de bônus por velocidade → máximo 200
   Errou ou não respondeu: 0 */
function calcularPontos(tempoSegundos) {
  var t = Math.max(0, Math.min(CFG.LIMITE_SEGUNDOS, tempoSegundos));
  return 100 + Math.round((1 - t / CFG.LIMITE_SEGUNDOS) * 100);
}

/* ============ CRONÔMETRO ============ */
function pararTimer() {
  if (timerId) { clearInterval(timerId); timerId = null; }
}

function iniciarTimer() {
  pararTimer();
  segundosRestantes = CFG.LIMITE_SEGUNDOS;
  respondidaNaQuestao = false;
  atualizarTimerUI();

  timerId = setInterval(function () {
    segundosRestantes--;
    if (segundosRestantes < 0) segundosRestantes = 0;
    atualizarTimerUI();

    if (segundosRestantes <= 0) {
      pararTimer();
      tempoEsgotado();
    }
  }, 1000);
}

function atualizarTimerUI() {
  var num = $('timer-num');
  var barra = $('timer-barra');

  num.textContent = segundosRestantes;

  var pct = (segundosRestantes / CFG.LIMITE_SEGUNDOS) * 100;
  barra.style.width = pct + '%';

  if (pct > 50)       barra.className = '';
  else if (pct > 20)  barra.className = 'medio';
  else                barra.className = 'baixo';

  if (segundosRestantes <= 10) num.className = 'num baixo';
  else                         num.className = 'num';
}

function tempoEsgotado() {
  if (respondidaNaQuestao) {
    liberarProxima();
    return;
  }
  estado.respostas[estado.indice] = { letra: null, tempo: CFG.LIMITE_SEGUNDOS };
  mostrarMsg('Tempo esgotado — 0 pontos', 'esgotado');
  bloquearAlternativas();
  liberarProxima();
}

function mostrarMsg(txt, tipo) {
  var m = $('msg-bonus');
  m.textContent = txt;
  m.className = (tipo === 'bonus') ? 'bonus' : 'esgotado';
  m.classList.remove('oculto');
}

function esconderMsg() {
  $('msg-bonus').classList.add('oculto');
  $('msg-bonus').className = 'bonus oculto';
}

function bloquearAlternativas() {
  var todos = $('alternativas').querySelectorAll('.alt');
  for (var i = 0; i < todos.length; i++) todos[i].classList.add('bloq');
}

function liberarProxima() {
  var total = estado.perguntas.length;
  $('btn-proxima').disabled = false;
  $('btn-proxima').textContent = (estado.indice === total - 1) ? 'Ver resultado' : 'Próxima';
}

/* ============ CARREGAMENTO ============ */
function carregarPerguntas(licao) {
  var url = caminhoPerguntas(licao);
  return fetch(url, { cache: 'no-cache' })
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (dados) {
      if (!Array.isArray(dados) || !dados.length) throw new Error('arquivo vazio');

      return dados.map(function (q, i) {
        return {
          numero: i + 1,
          pergunta: q.pergunta || q.question || ('Pergunta ' + (i + 1)),
          referencia: q.referencia_biblica || q.referencia || '',
          correta: String(q.resposta_certa || q.correta || '').trim().toUpperCase(),
          opcoes: buildOpcoes(q),
        };
      }).filter(function (q) { return q.opcoes.length >= 2; });
    });
}

function buildOpcoes(q) {
  var out = [];
  CFG.LETRAS.forEach(function (l) {
    var v = q[l];
    if (typeof v === 'string' && v.trim()) {
      out.push({ letra: l.toUpperCase(), texto: v.trim() });
    }
  });
  if (!out.length) {
    var arr = q.opcoes || q.options || q.alternativas || [];
    arr.forEach(function (v, i) {
      if (typeof v === 'string' && v.trim()) {
        out.push({ letra: CFG.LETRAS[i].toUpperCase(), texto: v.trim() });
      }
    });
  }
  return out;
}

/* ============ TELA 1 — IDENTIFICAÇÃO ============ */
function iniciarIdentificacao() {
  var daURL = lerLicaoDaURL();

  // 1) Veio na URL mas ainda não é o dia
  if (daURL && !licaoLiberada(daURL)) {
    bloquearLicao(daURL);
    return;
  }

  // 2) Veio na URL e tem arquivo de perguntas
  if (daURL && CFG.LICOES_DISPONIVEIS.indexOf(daURL) !== -1) {
    estado.licao = daURL;
    $('subtitulo').textContent = 'Lição ' + daURL + ' · ' + CFG.TRIMESTRE + 'º Trimestre ' + CFG.ANO;
  } else {
    // 3) Sem lição na URL: monta o seletor só com as liberadas
    var visiveis = licoesVisiveis();
    if (!visiveis.length) { bloquearTudo(); return; }

    var sel = $('campo-licao');
    sel.innerHTML = '<option value="">Selecione…</option>';
    visiveis.slice().reverse().forEach(function (n) {
      var o = document.createElement('option');
      o.value = n;
      o.textContent = 'Lição ' + n;
      sel.appendChild(o);
    });
    mostrar('bloco-licao');
  }

  $('campo-nome').addEventListener('input', validarIdent);
  $('campo-turma').addEventListener('change', validarIdent);
  $('campo-licao').addEventListener('change', validarIdent);
  $('btn-comecar').addEventListener('click', comecarQuiz);
}

function validarIdent() {
  var nome = $('campo-nome').value.trim();
  var turma = $('campo-turma').value;
  var licao = estado.licao || parseInt($('campo-licao').value, 10);
  $('btn-comecar').disabled = !(nome.length >= 3 && turma && licao);
}

function comecarQuiz() {
  estado.nome = $('campo-nome').value.trim();
  estado.turma = $('campo-turma').value;
  if (!estado.licao) estado.licao = parseInt($('campo-licao').value, 10);

  // Segunda barreira: confere de novo antes de carregar as perguntas
  if (!licaoLiberada(estado.licao)) { bloquearLicao(estado.licao); return; }

  $('btn-comecar').disabled = true;
  $('btn-comecar').textContent = 'Carregando…';

  carregarPerguntas(estado.licao)
    .then(function (perguntas) {
      if (!perguntas.length) throw new Error('sem perguntas válidas');
      estado.perguntas = perguntas;
      estado.indice = 0;
      estado.respostas = {};
      estado.inicio = Date.now();
      esconder('tela-ident');
      mostrar('tela-quiz');
      renderPergunta();
    })
    .catch(function (err) {
      $('btn-comecar').disabled = false;
      $('btn-comecar').textContent = 'Começar o quiz';
      var m = $('msg-ident');
      m.classList.remove('oculto');
      m.textContent = 'Não foi possível carregar as perguntas da lição ' +
        estado.licao + ' (' + err.message + '). Avise o professor.';
    });
}

/* ============ TELA 2 — PERGUNTAS ============ */
function renderPergunta() {
  var q = estado.perguntas[estado.indice];
  var total = estado.perguntas.length;

  esconderMsg();

  $('contador').textContent = 'Pergunta ' + (estado.indice + 1) + ' de ' + total;
  $('barra').style.width = (estado.indice / total * 100) + '%';
  $('pergunta').textContent = q.pergunta;

  if (q.referencia) {
    $('ref-pergunta').textContent = q.referencia;
    $('ref-pergunta').classList.remove('oculto');
  } else {
    $('ref-pergunta').classList.add('oculto');
  }

  var box = $('alternativas');
  box.innerHTML = '';
  q.opcoes.forEach(function (op) {
    var div = document.createElement('div');
    div.className = 'alt';
    div.setAttribute('role', 'button');
    div.setAttribute('tabindex', '0');
    div.innerHTML =
      '<span class="letra">' + op.letra + '</span>' +
      '<span class="txt">' + escapar(op.texto) + '</span>';
    div.addEventListener('click', function () { selecionar(op.letra, div); });
    div.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selecionar(op.letra, div); }
    });
    box.appendChild(div);
  });

  $('btn-proxima').disabled = true;
  $('btn-proxima').textContent = (estado.indice === total - 1) ? 'Ver resultado' : 'Próxima';
  $('btn-proxima').onclick = proxima;

  iniciarTimer();
}

function selecionar(letra, el) {
  if (respondidaNaQuestao) return;
  respondidaNaQuestao = true;

  var tempo = CFG.LIMITE_SEGUNDOS - segundosRestantes;
  if (tempo < 0) tempo = 0;

  estado.respostas[estado.indice] = { letra: letra, tempo: tempo };

  var todos = $('alternativas').querySelectorAll('.alt');
  for (var i = 0; i < todos.length; i++) todos[i].classList.remove('sel');
  el.classList.add('sel');
  bloquearAlternativas();

  var q = estado.perguntas[estado.indice];
  if (letra === q.correta) {
    mostrarMsg('+' + calcularPontos(tempo) + ' pontos · ' + tempo + 's', 'bonus');
  } else {
    mostrarMsg('Resposta incorreta · 0 pontos', 'esgotado');
  }

  if (CFG.BLOQUEAR_ATE_FIM) {
    // mantém o cronômetro rodando; o botão libera quando zerar
  } else {
    pararTimer();
    liberarProxima();
  }
}

function proxima() {
  pararTimer();
  if (estado.indice < estado.perguntas.length - 1) {
    estado.indice++;
    renderPergunta();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else {
    finalizar();
  }
}

/* ============ TELA 3 — RESULTADO ============ */
function finalizar() {
  pararTimer();

  var acertos = 0;
  var pontosTotal = 0;

  estado.perguntas.forEach(function (q, i) {
    var r = estado.respostas[i] || { letra: null, tempo: CFG.LIMITE_SEGUNDOS };
    if (r.letra && r.letra === q.correta) {
      acertos++;
      pontosTotal += calcularPontos(r.tempo);
    }
  });

  var total = estado.perguntas.length;
  var pct = Math.round(acertos / total * 100);
  var duracao = Math.round((Date.now() - estado.inicio) / 1000);

  $('pontos-total').textContent = pontosTotal;
  $('pct').textContent = pct + '%';
  $('det-acertos').textContent = acertos + ' de ' + total + ' corretas';

  var msg = 'Continue estudando a lição.';
  if (pct === 100) msg = 'Perfeito! Nota máxima.';
  else if (pct >= 80) msg = 'Excelente desempenho!';
  else if (pct >= 60) msg = 'Bom resultado — revise os pontos errados.';
  else if (pct >= 40) msg = 'Vale reler a lição com atenção.';
  $('msg-resultado').textContent = msg;

  esconder('tela-quiz');
  mostrar('tela-resultado');
  window.scrollTo({ top: 0, behavior: 'smooth' });

  gravar(acertos, total, pontosTotal, duracao);
  montarGabarito();
}

function gravar(acertos, total, pontos, duracao) {
  var bloco = $('status-envio');
  bloco.classList.remove('oculto');

  if (!CFG.URL_APPS_SCRIPT || CFG.URL_APPS_SCRIPT.indexOf('COLE_AQUI') === 0) {
    bloco.className = 'erro';
    bloco.textContent = 'Resultado NÃO foi registrado: a URL de gravação ainda não foi configurada. Mostre esta tela ao professor.';
    return;
  }

  bloco.className = 'aviso';
  bloco.textContent = 'Registrando seu resultado…';

  var corpo = {
    nome: estado.nome,
    turma: estado.turma,
    licao: String(estado.licao),
    acertos: acertos,
    total: total,
    pontos: pontos,
    duracao: duracao,
    respostas: estado.respostas,
  };

  fetch(CFG.URL_APPS_SCRIPT, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(corpo),
  })
    .then(function (r) { return r.json(); })
    .then(function (res) {
      if (res && res.ok) {
        estado.enviado = true;
        bloco.className = 'aviso';
        bloco.textContent = 'Resultado registrado. Obrigado, ' + primeiroNome(estado.nome) + '!';
      } else if (res && res.motivo === 'ja_respondeu') {
        bloco.className = 'aviso';
        bloco.textContent = 'Você já havia respondido esta lição. Este novo envio não foi gravado.';
      } else {
        bloco.className = 'erro';
        bloco.textContent = 'Não foi possível registrar. Mostre esta tela ao professor.';
      }
    })
    .catch(function () {
      bloco.className = 'erro';
      bloco.textContent = 'Sem conexão para registrar. Anote sua pontuação (' + pontos +
        ' pontos) e mostre ao professor.';
    });
}

function montarGabarito() {
  var lista = $('lista-gabarito');
  lista.innerHTML = '';
  var acertos = 0;

  estado.perguntas.forEach(function (q, i) {
    var r = estado.respostas[i] || { letra: null, tempo: CFG.LIMITE_SEGUNDOS };
    var acertou = r.letra && r.letra === q.correta;
    var pts = acertou ? calcularPontos(r.tempo) : 0;
    if (acertou) acertos++;

    var corretaTxt = '';
    q.opcoes.forEach(function (o) {
      if (o.letra === q.correta) corretaTxt = o.texto;
    });

    var li = document.createElement('li');
    li.innerHTML =
      '<span class="q">' + (i + 1) + '. ' + escapar(q.pergunta) + '</span>' +
      '<span class="r ' + (acertou ? 'certa' : 'errada') + '">' +
        (acertou
          ? '✔ Acertou em ' + r.tempo + 's · ' + pts + ' pontos'
          : '✘ ' + (r.letra ? 'Você marcou ' + r.letra : 'Sem resposta') +
            ' · Correta: <strong>' + q.correta + '</strong> · 0 ponto') +
      '</span>' +
      '<div class="r" style="margin-top:4px;color:#5b6b80">' + escapar(corretaTxt) + '</div>' +
      (q.referencia ? '<div class="r" style="margin-top:4px;font-size:.78rem;color:#8a97a8">' + escapar(q.referencia) + '</div>' : '');
    lista.appendChild(li);
  });

  $('sub-gabarito').textContent = acertos + ' de ' + estado.perguntas.length + ' corretas';
}

function primeiroNome(n) {
  return String(n).trim().split(/\s+/)[0];
}

/* ============ INÍCIO ============ */
document.addEventListener('DOMContentLoaded', function () {
  iniciarIdentificacao();
  $('btn-gabarito').addEventListener('click', function () {
    $('bloco-gabarito').classList.toggle('oculto');
    if (!$('bloco-gabarito').classList.contains('oculto')) {
      $('bloco-gabarito').scrollIntoView({ behavior: 'smooth' });
    }
  });
});