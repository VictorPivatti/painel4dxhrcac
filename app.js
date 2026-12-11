/* ===================================================================
   Painel MCI · OPSS 2026 — lógica de cálculo
   Regras definidas pelo SEQUALI (set/2026):
   - Data de liberação do treinamento no Humand = política disseminada.
   - O MCI conta apenas políticas CONCLUÍDAS.
   - Os círculos mensais mostram o MCI ACUMULADO ao fim de cada mês.
   - Atraso é medido contra o FIM da semana prevista (a semana toda é o prazo).
   =================================================================== */

const STATUS_LABEL = {
  concluido: "Concluído",
  andamento: "Em andamento",
  atraso: "Em atraso",
  reagendado: "Reagendado",
  nao: "Não concluído",
};

const STATUS_WEIGHT = { concluido: 100, andamento: 50, reagendado: 30, atraso: 20, nao: 0 };

const MARCO_LABEL = "Relatório de Encerramento do Projeto";

const MS_DIA = 86400000;

function parseDateBR(str) {
  if (!str) return new Date(NaN);
  const m = String(str).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return new Date(NaN);
  const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? dt : new Date(NaN);
}

/* Data de referência: até o encerramento do projeto, é hoje. Depois dele, o
   painel congela na data de encerramento (projeto.encerramento) e passa a
   mostrar o retrato final, em vez de seguir contando dias e semanas. */
let DATA_ENCERRAMENTO = new Date(NaN);
function hojeReal() { const h = new Date(); h.setHours(0, 0, 0, 0); return h; }
function projetoEncerrado() {
  return !Number.isNaN(DATA_ENCERRAMENTO.getTime()) && hojeReal() >= DATA_ENCERRAMENTO;
}
function hojeRef() { return projetoEncerrado() ? new Date(DATA_ENCERRAMENTO) : hojeReal(); }

function dataValida(str) {
  return !Number.isNaN(parseDateBR(str).getTime());
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function fmtPct(n) {
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

async function loadData() {
  const res = await fetch("data.json", { cache: "no-store" });
  if (!res.ok) throw new Error("Não foi possível carregar data.json");
  return res.json();
}

function buildModel(data) {
  const { projeto, mesesEsperado, politicas, semanas, cronograma, acoes, adesaoTreinamento, adesaoPorUnidade, adesaoInfo } = data;
  const metaInicial = projeto.metaInicial;
  const metaFinal = projeto.metaFinal;
  // Cada política vale 1/19 do índice; a meta de 80% equivale a 15,2 políticas.

  const semanaByNumero = new Map(semanas.map((s) => [s.numero, s]));
  const isMarco = (numero) => !!semanaByNumero.get(numero)?.marco;
  const linhas = acoes.filter((a) => !isMarco(a.semana) && a.politica !== MARCO_LABEL);

  DATA_ENCERRAMENTO = parseDateBR(projeto.encerramento);
  const hoje = hojeRef();

  // --- Validação de datas: qualquer valor preenchido fora de dd/mm/aaaa é erro ---
  const datasInvalidas = linhas
    .filter((a) => a.inicio && !dataValida(a.inicio))
    .map((a) => ({ politica: a.politica, valor: a.inicio }));

  // --- Status mais avançado por política ---
  const statusPorPolitica = new Map();
  for (const a of linhas) {
    const atual = statusPorPolitica.get(a.politica);
    if (!atual || STATUS_WEIGHT[a.status] > STATUS_WEIGHT[atual.status]) {
      statusPorPolitica.set(a.politica, a);
    }
  }

  // --- MCI: conta apenas políticas concluídas ---
  const concluidas = Array.from(statusPorPolitica.values()).filter((a) => a.status === "concluido");
  const disseminadas = concluidas.length;
  // MCI = proporção de políticas disseminadas sobre o total. 9/19 = 47,37%.
  const mci = round2((disseminadas / politicas.length) * 100);

  // --- Evolução acumulada por mês ---
  // Ao fim de cada mês: MCI considerando as políticas concluídas até aquele mês.
  const mesAtual = hoje.getMonth();
  const anoAtual = hoje.getFullYear();
  const evolucaoMensal = mesesEsperado.map((mes) => {
    const futuro = anoAtual < 2026 || (anoAtual === 2026 && mesAtual < mes.mesIndex);
    if (futuro) return null; // mês ainda não começou: não inventa valor
    const qtd = concluidas.filter((a) => {
      const d = parseDateBR(a.inicio);
      if (Number.isNaN(d.getTime())) return false;
      return d.getFullYear() === 2026 && d.getMonth() <= mes.mesIndex;
    }).length;
    return round2((qtd / politicas.length) * 100);
  });

  const previstas = politicas.length;
  const realizadas = disseminadas;
  const execucao = Array.from(statusPorPolitica.values()).filter((a) => a.status === "andamento").length;

  // --- Aderência ao cronograma ---
  // Prazo de uma política = a semana prevista inteira. "No prazo" = liberou até a sexta daquela semana.
  const aderencia = [];
  for (const a of linhas) {
    const semana = semanaByNumero.get(a.semana);
    const real = parseDateBR(a.inicio);
    if (!semana || Number.isNaN(real.getTime())) {
      aderencia.push({ linha: a, estado: "sem-data" });
      continue;
    }
    if (real > hoje) {
      aderencia.push({ linha: a, estado: "programado" });
      continue;
    }
    const limite = parseDateBR(semana.fim);
    const dias = Math.round((real - limite) / MS_DIA); // negativo = liberou antes do fim do prazo
    aderencia.push({
      linha: a,
      estado: dias > 0 ? "atrasado" : "no-prazo",
      dias: dias > 0 ? dias : 0,
      delta: dias,
    });
  }
  const aderenciaPorChave = new Map(aderencia.map((x) => [`${x.linha.semana}::${x.linha.politica}`, x]));
  const iniciadas = aderencia.filter((x) => x.estado === "no-prazo" || x.estado === "atrasado");
  const noPrazo = iniciadas.filter((x) => x.estado === "no-prazo").length;
  const atrasadas = iniciadas.filter((x) => x.estado === "atrasado");
  const atrasoMedio = atrasadas.length
    ? Math.round(atrasadas.reduce((s, x) => s + x.dias, 0) / atrasadas.length)
    : 0;

  // Série do ritmo: liberações já ocorridas, em ordem de semana
  const serieRitmo = iniciadas
    .slice()
    .sort((a, b) => a.linha.semana - b.linha.semana || a.linha.politica.localeCompare(b.linha.politica));
  // Sequência atual de liberações no prazo, contada do fim para trás
  let sequenciaNoPrazo = 0;
  for (let i = serieRitmo.length - 1; i >= 0; i--) {
    if (serieRitmo[i].estado !== "no-prazo") break;
    sequenciaNoPrazo++;
  }
  // Onde a sequência começa (para a marca de virada)
  const indiceVirada = sequenciaNoPrazo > 0 && sequenciaNoPrazo < serieRitmo.length
    ? serieRitmo.length - sequenciaNoPrazo
    : -1;

  // Série de reuniões: mesmas políticas já iniciadas, classificadas por reunião realizada
  // Reuniões semanais com TODOS os guardiões: um registro por semana (data.reunioes),
  // independente das políticas. Entram só semanas já iniciadas (abertura incluída);
  // a semana corrente sem reunião ainda está "em aberto", não é pendência.
  const regReunioes = data.reunioes || {};
  const serieReuniao = semanas
    .filter((s) => (!s.marco || s.numero === 0) && parseDateBR(s.inicio) <= hoje)
    .map((s) => {
      const realizada = regReunioes[String(s.numero)] === "Sim";
      const encerrada = hoje > parseDateBR(s.fim);
      return { semana: s.numero, realizada, emAberto: !realizada && !encerrada };
    });
  const reunioesRealizadas = serieReuniao.filter((x) => x.realizada).length;
  const reunioesPendentes = serieReuniao.filter((x) => !x.realizada && !x.emAberto).length;
  const semanasSemReuniao = serieReuniao.filter((x) => !x.realizada && !x.emAberto).map((x) => x.semana);

  // --- Adesão ao treinamento (relatório externo, repassado manualmente) ---
  const adesaoPorPolitica = new Map(Object.entries(adesaoTreinamento || {}));

  // --- Pendências: prazo da semana já venceu e a política não avançou ---
  const previstoFimPorPolitica = new Map();
  for (const [semanaStr, nomes] of Object.entries(cronograma)) {
    const semana = semanaByNumero.get(Number(semanaStr));
    if (!semana) continue;
    for (const nome of nomes) previstoFimPorPolitica.set(nome, semana.fim);
  }
  let pendencias = 0;
  for (const p of politicas) {
    const fim = previstoFimPorPolitica.get(p.nome);
    if (!fim || hoje <= parseDateBR(fim)) continue;
    const st = statusPorPolitica.get(p.nome)?.status;
    if (st !== "concluido" && st !== "andamento" && st !== "reagendado") pendencias++;
  }

  // --- Semana atual ---
  let semanaAtual = semanas.find((s) => hoje >= parseDateBR(s.inicio) && hoje <= parseDateBR(s.fim)) || null;
  if (!semanaAtual && hoje >= parseDateBR(semanas[0].inicio)) {
    const passadas = semanas.filter((s) => hoje >= parseDateBR(s.inicio));
    semanaAtual = passadas.length ? passadas[passadas.length - 1] : null;
  }

  const reunioes = reunioesRealizadas; // semanas com reunião realizada

  // --- Próximas disseminações ---
  const proximas = [];
  for (const s of semanas) {
    if (s.marco) continue;
    for (const nome of cronograma[String(s.numero)] || []) {
      if (statusPorPolitica.get(nome)?.status === "concluido") continue;
      if (hoje > parseDateBR(s.fim)) continue;
      proximas.push({ politica: nome, semana: s.numero, inicio: s.inicio, fim: s.fim });
    }
  }

  const mesIdxAtual = Math.min(3, Math.max(0, mesAtual - 7));
  const esperadoAtual = mesesEsperado[mesIdxAtual].esperado;

  let statusMci = { label: "Atenção", tone: "danger" };
  if (mci >= metaFinal) statusMci = { label: "Meta atingida", tone: "success" };
  else if (mci >= esperadoAtual) statusMci = { label: "Dentro do esperado", tone: "warning" };

  return {
    projeto, mesesEsperado, evolucaoMensal, esperadoAtual,
    disseminadas, totalPoliticas: politicas.length, mci,
    previstas, realizadas, execucao, pendencias, semanaAtual, reunioes,
    proximas3: proximas.slice(0, 3), statusMci, datasInvalidas,
    noPrazo, totalIniciadas: iniciadas.length, atrasoMedio,
    aderenciaPorChave, serieRitmo, sequenciaNoPrazo, indiceVirada,
    serieReuniao, reunioesRealizadas, reunioesPendentes, semanasSemReuniao,
    linhasOrdenadas: [...linhas].sort((a, b) => a.semana - b.semana),
    semanaByNumero,
    politicaSetor: new Map(politicas.map((p) => [p.nome, p.setor])),
    adesaoPorPolitica,
    adesaoPorUnidade: adesaoPorUnidade || {},
    adesaoInfo: { meta: 90, alerta: 70, ...(adesaoInfo || {}) },
  };
}

function render(model) {
  const { projeto } = model;

  document.getElementById("hdr-titulo").textContent = projeto.objetivo
    .replace("{metaInicial}", projeto.metaInicial)
    .replace("{metaFinal}", projeto.metaFinal);
  document.getElementById("hdr-abertura").textContent = projeto.abertura;
  document.getElementById("hdr-dissem").textContent = projeto.disseminacao;
  document.getElementById("hdr-prazo").textContent = projeto.prazo;
  document.getElementById("md-texto").textContent = projeto.medidaDirecao;

  // Alerta de datas inválidas
  const alerta = document.getElementById("alerta-datas");
  if (model.datasInvalidas.length) {
    alerta.hidden = false;
    alerta.innerHTML =
      "<strong>Datas fora do formato dd/mm/aaaa — não entram no cálculo:</strong> " +
      model.datasInvalidas.map((d) => `${d.politica} (${d.valor})`).join(" · ");
  } else {
    alerta.hidden = true;
  }

  // Círculos mensais (acumulados)
  const mesesEl = document.getElementById("meses-grid");
  mesesEl.innerHTML = "";
  model.mesesEsperado.forEach((mes, i) => {
    const valor = model.evolucaoMensal[i];
    const futuro = valor === null;
    const circunf = 2 * Math.PI * 32;
    const dash = futuro ? 0 : circunf * (Math.min(100, valor) / 100);
    const wrap = document.createElement("div");
    wrap.className = "mes-item";
    wrap.innerHTML = `
      <div class="mes-label">${mes.label.toUpperCase()}</div>
      <div class="mes-gauge">
        <svg viewBox="0 0 80 80">
          <circle cx="40" cy="40" r="32" stroke="var(--track)" stroke-width="6" fill="none"/>
          <circle cx="40" cy="40" r="32" stroke="url(#trimGrad)" stroke-width="6" fill="none"
            stroke-linecap="round" stroke-dasharray="${dash} ${circunf}" transform="rotate(-90 40 40)"
            class="mes-arco" data-dash="${dash}" data-circ="${circunf}" style="--i:${i}"/>
        </svg>
        <div class="mes-valor${futuro ? " mes-futuro" : ""}">${futuro ? "—" : fmtPct(valor) + "<span>%</span>"}</div>
      </div>
      <div class="mes-esperado">Esperado ${mes.esperado.toLocaleString("pt-BR")}%</div>
    `;
    mesesEl.appendChild(wrap);
  });

  // Barra
  document.getElementById("barra-fill").style.width = `${Math.min(100, model.mci)}%`;
  document.getElementById("barra-meta-marker").style.left = `${projeto.metaFinal}%`;
  document.getElementById("barra-meta-label").textContent = `Meta ${projeto.metaFinal}%`;

  const pendentes = model.totalPoliticas - model.disseminadas - model.execucao;
  document.getElementById("capy-count").textContent =
    (model.semanaAtual && !model.semanaAtual.marco ? `Semana ${String(model.semanaAtual.numero).padStart(2, "0")} · ` : "") +
    `${model.disseminadas} disseminadas · ${model.execucao} em andamento · ${pendentes} a iniciar`;

  document.getElementById("atual-valor").innerHTML = fmtPct(model.mci) + "<span>%</span>";
  document.getElementById("atual-meta").textContent = `Meta consolidada – ${projeto.metaFinal}%`;
  document.getElementById("meta-final-valor").innerHTML = projeto.metaFinal + "<span>%</span>";
  document.getElementById("prazo-final-valor").textContent = projeto.prazo;

  const badge = document.getElementById("mci-status-badge");
  badge.textContent = `MCI: ${model.statusMci.label}`;
  badge.className = "badge-status tone-" + model.statusMci.tone;
  const atualStatus = document.getElementById("atual-status");
  if (atualStatus) {
    atualStatus.textContent = model.statusMci.label;
    atualStatus.className = "atual-status tone-" + model.statusMci.tone;
    atualStatus.hidden = false;
  }

  // Cards
  document.getElementById("card-mci").textContent = `${fmtPct(model.mci)}%`;
  document.getElementById("card-mci-hint").textContent = `de ${projeto.metaInicial}% para ${projeto.metaFinal}%`;
  document.getElementById("card-previstas").textContent = model.previstas;
  document.getElementById("card-realizadas").textContent = model.realizadas;
  document.getElementById("card-execucao").textContent = model.execucao;

  const cardPend = document.getElementById("card-pendencias");
  cardPend.textContent = model.pendencias;
  cardPend.className = "mini-valor " + (model.pendencias > 0 ? "text-danger" : "text-success");

  const cardPrazo = document.getElementById("card-prazo");
  cardPrazo.textContent = `${model.noPrazo}/${model.totalIniciadas}`;
  const pctPrazo = model.totalIniciadas ? (model.noPrazo / model.totalIniciadas) * 100 : 0;
  cardPrazo.className = "mini-valor " + (pctPrazo >= 70 ? "text-success" : pctPrazo >= 40 ? "" : "text-danger");
  document.getElementById("card-prazo-hint").textContent = model.atrasoMedio
    ? `liberadas na semana prevista · atraso médio ${model.atrasoMedio} dias`
    : "liberadas na semana prevista";

  const encerrado = projetoEncerrado();
  document.getElementById("card-semana").textContent = encerrado
    ? "Fim"
    : model.semanaAtual ? String(model.semanaAtual.numero).padStart(2, "0") : "—";
  document.getElementById("card-semana-hint").textContent = encerrado
    ? `projeto encerrado em ${projeto.encerramento}`
    : model.semanaAtual ? `${model.semanaAtual.inicio} a ${model.semanaAtual.fim}` : "fora do período";
  // Selo do cabeçalho: deixa claro que o painel é o retrato final, não um acompanhamento parado
  if (encerrado) {
    const selo = document.getElementById("atualizado-em")?.parentElement;
    if (selo) {
      selo.textContent = `🏁 Projeto encerrado em ${projeto.encerramento} · retrato final`;
      selo.classList.add("badge-encerrado");
    }
  }
  document.getElementById("card-reuniao").textContent = model.reunioes;

  // Próximas disseminações
  const proxEl = document.getElementById("proximas-lista");
  proxEl.innerHTML = model.proximas3.length
    ? ""
    : `<li class="prox-vazio">Nenhuma disseminação futura no calendário.</li>`;
  for (const p of model.proximas3) {
    const li = document.createElement("li");
    li.className = "prox-item";
    li.innerHTML = `<div class="prox-politica">${p.politica}</div>
      <div class="prox-detalhe">Semana ${String(p.semana).padStart(2, "0")} · ${p.inicio} a ${p.fim}</div>`;
    proxEl.appendChild(li);
  }

  renderReuniao(model);
  renderVeredito(model);
  renderFesta(model);
  renderRio(model);
  renderRanking(model);

  const fonteAdesao = document.getElementById("placar-fonte");
  if (fonteAdesao && model.adesaoInfo.dataRelatorio) {
    const ai = model.adesaoInfo;
    fonteAdesao.textContent = `% Adesão${ai.final ? " final (fase encerrada)" : ""}: ${ai.abrangencia}, ${ai.fonte} em ${ai.dataRelatorio}` +
      (ai.mediaGeral != null ? ` · média geral ${ai.mediaGeral.toLocaleString("pt-BR", { minimumFractionDigits: 1 })}%` : "") +
      ` · meta ${ai.meta}% (amarelo a partir de ${ai.alerta}%).`;
  }

  // Placar semanal
  const placarEl = document.getElementById("placar-body");
  placarEl.innerHTML = "";

  for (const linha of model.linhasOrdenadas) {
    const semanaInfo = model.semanaByNumero.get(linha.semana);
    const setor = model.politicaSetor.get(linha.politica) || "";
    const ad = model.aderenciaPorChave.get(`${linha.semana}::${linha.politica}`);
    const row = document.createElement("div");
    row.className = "placar-row" + (linha.status === "concluido" ? " row-ok" : "");
    row.innerHTML = `
      <div class="col-semana" data-rotulo="Semana">${String(linha.semana).padStart(2, "0")}</div>
      <div class="col-politica">${linha.politica}</div>
      <div class="col-periodo" data-rotulo="Previsto">${semanaInfo ? `${semanaInfo.inicio} a ${semanaInfo.fim}` : ""}</div>
      <div class="col-setor" data-rotulo="Setor">${setor}</div>
      <div class="col-inicio" data-rotulo="Liberado">${linha.inicio ? (dataValida(linha.inicio) ? linha.inicio : `<span class="data-ruim" title="Formato inválido">${linha.inicio}</span>`) : "—"}</div>
      <div class="col-atraso" data-rotulo="Atraso">${atrasoBadge(ad)}</div>
      <div class="col-status" data-rotulo="Status"><span class="status-pill status-${linha.status}">${STATUS_LABEL[linha.status]}</span></div>
      <div class="col-adesao" data-rotulo="% Adesão">${adesaoBadge(model.adesaoPorPolitica.get(linha.politica), model.adesaoInfo)}</div>
    `;
    placarEl.appendChild(row);
  }

  // Marcos (abertura e encerramento) juntos no fim: o placar começa direto nas
  // políticas, e o bloco deixa claro que essas duas linhas não são disseminações.
  const marcos = [model.semanaByNumero.get(0), model.semanaByNumero.get(18)].filter(Boolean);
  if (marcos.length) placarEl.appendChild(marcosBloco(marcos));
}

/* Gráfico de reuniões: uma barra por política já iniciada, em ordem de semana.
   Diverging, mesmo desenho do gráfico de ritmo que este substitui — acima da
   linha = reunião realizada, abaixo = ainda não realizada. Altura uniforme
   (aqui não há "quanto", só sim/não).
   Par de cores validado para daltonismo (script validate_palette do skill dataviz). */
const COR_SEM_REUNIAO = "#d93500";
const COR_COM_REUNIAO = "#1a8f4c";

function renderReuniao(model) {
  const secao = document.getElementById("secao-reuniao");
  const serie = model.serieReuniao;
  if (!serie.length) {
    secao.hidden = true;
    return;
  }
  secao.hidden = false;

  // Desenha na largura real do card (textos em px normais) e com altura baixa:
  // o gráfico é só sim/não, não precisa de muito espaço vertical.
  const estreito = window.innerWidth < 700;
  const larguraCaixa = Math.round(secao.querySelector(".ritmo-svg").clientWidth || 760);
  const W = estreito ? 400 : Math.max(600, larguraCaixa);
  const H = estreito ? 118 : 118;
  const padE = estreito ? 46 : 64, padD = estreito ? 8 : 12;
  const padTopo = estreito ? 10 : 10, alturaEixo = 24;
  const larguraPlot = W - padE - padD;
  const alturaPlot = H - padTopo - alturaEixo;

  const yZero = padTopo + alturaPlot / 2;
  const altBarra = (alturaPlot / 2) - 4;

  const banda = larguraPlot / serie.length;
  const larguraBarra = Math.min(estreito ? 12 : 16, banda * 0.42);

  let barras = "";
  let rotulos = "";
  let alvos = "";

  serie.forEach((item, i) => {
    const cx = padE + banda * i + banda / 2;
    const x = cx - larguraBarra / 2;
    const realizada = item.realizada;
    const sem = String(item.semana).padStart(2, "0");
    rotulos += `<text x="${cx}" y="${H - 8}" class="rot-eixo" text-anchor="middle">${sem}</text>`;
    if (item.emAberto) {
      // semana corrente ainda sem reunião: marcador neutro sobre a linha, sem barra
      barras += `<circle cx="${cx}" cy="${yZero}" r="4" class="reuniao-aberta"/>`;
      alvos += `<rect x="${padE + banda * i}" y="${padTopo}" width="${banda}" height="${alturaPlot}" fill="transparent" class="alvo-ritmo"><title>Semana ${sem} · em andamento, reunião ainda não registrada</title></rect>`;
      return;
    }
    const cor = realizada ? COR_COM_REUNIAO : COR_SEM_REUNIAO;
    const yTopo = realizada ? yZero - altBarra : yZero;
    const r = 4;
    const d = realizada
      ? `M${x},${yZero} L${x},${yTopo + r} Q${x},${yTopo} ${x + r},${yTopo} L${x + larguraBarra - r},${yTopo} Q${x + larguraBarra},${yTopo} ${x + larguraBarra},${yTopo + r} L${x + larguraBarra},${yZero} Z`
      : `M${x},${yZero} L${x},${yZero + altBarra - r} Q${x},${yZero + altBarra} ${x + r},${yZero + altBarra} L${x + larguraBarra - r},${yZero + altBarra} Q${x + larguraBarra},${yZero + altBarra} ${x + larguraBarra},${yZero + altBarra - r} L${x + larguraBarra},${yZero} Z`;
    // Halo atrás da barra pendente (animação F): chama o olho para a ação que falta
    if (!realizada) barras += `<path d="${d}" fill="none" stroke="${cor}" stroke-width="2" class="halo-pendente"/>`;
    barras += `<path d="${d}" fill="${cor}" class="barra-reuniao ${realizada ? "barra-sim" : "barra-nao"}" style="--i:${i}"/>`;

    const titulo = `Semana ${sem}${item.semana === 0 ? " (abertura)" : ""} · ${realizada ? "reunião com os guardiões realizada" : "semana sem reunião"}`;
    alvos += `<rect x="${padE + banda * i}" y="${padTopo}" width="${banda}" height="${alturaPlot}" fill="transparent" class="alvo-ritmo"><title>${titulo}</title></rect>`;
  });

  secao.querySelector(".ritmo-svg").innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Reunião semanal com os guardiões, por semana">
      <line x1="${padE}" y1="${yZero}" x2="${W - padD}" y2="${yZero}" class="linha-zero"/>
      <text x="${padE - 8}" y="${yZero + 4}" class="rot-eixo" text-anchor="end">reunião</text>
      <text x="${padE - 8}" y="${yZero - altBarra + 6}" class="rot-direcao" text-anchor="end">realizada ▲</text>
      <text x="${padE - 8}" y="${yZero + altBarra - 2}" class="rot-direcao" text-anchor="end">não houve ▼</text>
      ${barras}
      ${rotulos}
      ${alvos}
    </svg>`;

  secao.querySelector(".ritmo-leitura").textContent =
    `${model.reunioesRealizadas} de ${serie.filter((x) => !x.emAberto).length} semanas com reunião realizada. ` +
    (model.semanasSemReuniao.length
      ? `Sem reunião: semana ${model.semanasSemReuniao.map((n) => String(n).padStart(2, "0")).join(", ")}.`
      : "Nenhuma semana sem reunião.");
}

/* Capivara na água, desenhada em SVG. Três estados:
   - concluida: marrom cheia (política disseminada)
   - andamento: marrom com passarinho na cabeça (treinamento pronto, aguardando liberação)
   - pendente: contorno claro (ainda não iniciada) */
function iconeCapivara(estado) {
  const concluida = estado === "concluida";
  const andamento = estado === "andamento";
  const ativa = concluida || andamento;

  const corpo   = ativa ? "#a8784c" : "#ebe6d6";
  const sombra  = ativa ? "#8a5f3a" : "#e0dac8";
  const focinho = ativa ? "#7a5234" : "#ddd6c2";
  const traco   = ativa ? "#4e3521" : "#cfc8b4";
  const olho    = ativa ? "#20150d" : "#cfc8b4";

  const passarinho = andamento
    ? `<g class="capy-passaro">
         <ellipse cx="29" cy="1.2" rx="3.1" ry="2.5" fill="#f5c518" stroke="${traco}" stroke-width=".9"/>
         <circle cx="31.4" cy="-1.3" r="2" fill="#f5c518" stroke="${traco}" stroke-width=".9"/>
         <path d="M33.2 -1.6 L35.4 -.9 L33.2 -.2 Z" fill="#f28c00" stroke="${traco}" stroke-width=".7" stroke-linejoin="round"/>
         <circle cx="31.9" cy="-1.8" r=".5" fill="#20150d"/>
       </g>`
    : "";

  return `<svg viewBox="0 -4 40 31" class="capy-svg" aria-hidden="true">
      <path d="M9 22 L9 25.6 M13 22.5 L13 25.6 M22 22 L22 25.6 M26 21 L26 25.6"
            stroke="${traco}" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M9 22 L9 25.2 M13 22.5 L13 25.2 M22 22 L22 25.2 M26 21 L26 25.2"
            stroke="${sombra}" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M5 22.5 C2.2 21.5 2 16.5 4 13.5 C6.5 9.8 11.5 9 17.5 9 C21 9 23.2 8 25 6.4
               C27.8 4.3 33 4.2 36.3 5.8 C38.6 7 39.3 9.4 39.3 12.4 C39.3 15.6 38 17.2 35.4 17.6
               C32.6 18 30.6 18.8 29.2 20.4 C27.8 22 25.6 23 22.5 23 L7 23 C6.3 23 5.6 22.8 5 22.5 Z"
            fill="${corpo}" stroke="${traco}" stroke-width="1.3" stroke-linejoin="round"/>
      <path d="M34.5 7 C37.5 7.4 39.2 9.4 39.2 12.4 C39.2 15.4 38 17 35.4 17.5 C34 15.5 33.8 10 34.5 7 Z"
            fill="${focinho}" opacity=".55"/>
      <ellipse cx="26.6" cy="5.2" rx="1.9" ry="1.5" fill="${focinho}" stroke="${traco}" stroke-width="1.1"/>
      <circle cx="31" cy="9.6" r="1.25" fill="${olho}"/>
      ${ativa ? `<circle cx="31.45" cy="9.1" r=".42" fill="#fff"/>
      <ellipse cx="32.2" cy="13.3" rx="1.7" ry="1" fill="#e98a7a" opacity=".55"/>` : ""}
      <path d="M37.6 8.6 L38.5 9.6" stroke="${traco}" stroke-width="1" stroke-linecap="round"/>
      ${passarinho}
    </svg>`;
}

function atrasoBadge(ad) {
  if (!ad) return `<span class="atraso-na">—</span>`;
  if (ad.estado === "no-prazo") return `<span class="atraso-ok">No prazo</span>`;
  if (ad.estado === "atrasado") return `<span class="atraso-late">+${ad.dias} dias</span>`;
  if (ad.estado === "programado") return `<span class="atraso-prog">Programado</span>`;
  return `<span class="atraso-na">—</span>`;
}

/* Adesão ao treinamento (relatório do Humand, HRC I + HRC II, repassado manualmente).
   Critério oficial do relatório: >= meta (90%) verde, >= alerta (70%) amarelo,
   abaixo disso vermelho. Sem dado para a política = traço. A mini barra usa a
   escala real de 0 a 100%, com um traço marcando a meta. */
function adesaoBadge(pct, info) {
  if (pct === undefined || pct === null) return `<span class="atraso-na">—</span>`;
  const cls = pct >= info.meta ? "adesao-ok" : pct >= info.alerta ? "adesao-media" : "adesao-baixa";
  return `<span class="adesao-cel"><span class="${cls}">${pct.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</span>` +
    `<span class="adesao-trilho" aria-hidden="true" style="--meta:${info.meta}"><i class="${cls}-barra" style="--pct:${Math.min(100, pct)}"></i></span></span>`;
}

function marcosBloco(semanas) {
  const div = document.createElement("div");
  div.className = "placar-marco marcos-bloco";
  div.innerHTML = `
    <div class="marcos-cabeca">📌 Marcos do projeto <span>· não contabilizados nas disseminações</span></div>
    ${semanas.map((s) => `
      <div class="marco-item">
        <div class="marco-titulo">${s.rotulo}</div>
        <div class="marco-sub">${s.inicio}${s.descricao ? ` · ${s.descricao}` : ""}</div>
        ${s.notaMarco ? `<div class="marco-relatorio">${s.notaMarco}</div>` : ""}
      </div>`).join("")}
  `;
  return div;
}

/* Veredito "Estamos ganhando?": responde em 5 segundos se a meta vem.
   Projeção linear: supõe que o ritmo médio desde o início da disseminação
   continua até o prazo. O texto diz "no ritmo atual" para não soar como certeza. */
function fmtNum1(n) { return n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }

function calcularVeredito(model) {
  const { projeto, disseminadas, totalPoliticas } = model;
  const hoje = hojeRef();
  const prazo = parseDateBR(projeto.prazo);
  const inicio = parseDateBR(projeto.disseminacao);
  const metaQtd = Math.ceil((projeto.metaFinal / 100) * totalPoliticas - 1e-9);
  const faltam = Math.max(0, metaQtd - disseminadas);
  const dias = Math.max(0, Math.ceil((prazo - hoje) / MS_DIA));
  const semanasPassadas = Math.max(1, (hoje - inicio) / (7 * MS_DIA));
  const semanasRestantes = dias / 7;
  const ritmoAtual = disseminadas / semanasPassadas;
  const ritmoNecessario = faltam ? faltam / Math.max(semanasRestantes, 1 / 7) : 0;
  const naoConcluidas = totalPoliticas - disseminadas;
  const projecao = disseminadas + ritmoAtual * semanasRestantes;

  let tom, frase;
  if (disseminadas >= totalPoliticas) {
    tom = "success"; frase = `Projeto concluído! ${disseminadas} de ${totalPoliticas} políticas disseminadas (100%).`;
  } else if (!faltam) {
    tom = "success"; frase = `Meta atingida! ${disseminadas} de ${totalPoliticas} políticas disseminadas.`;
  } else if (naoConcluidas < faltam || !dias) {
    tom = "danger"; frase = "Meta em risco: não restam políticas ou dias suficientes para chegar aos 80%.";
  } else if (projecao >= metaQtd) {
    tom = "success"; frase = `No ritmo atual, chegamos aos ${projeto.metaFinal}% antes de ${projeto.prazo}.`;
  } else if (ritmoNecessario <= ritmoAtual * 1.5) {
    tom = "warning"; frase = "Precisamos acelerar um pouco para chegar à meta no prazo.";
  } else {
    tom = "danger"; frase = "Meta em risco: o ritmo necessário está bem acima do atual.";
  }
  return { metaQtd, faltam, dias, ritmoAtual, ritmoNecessario, tom, frase };
}

function renderVeredito(model) {
  const sec = document.getElementById("veredito");
  if (!sec) return;
  const v = calcularVeredito(model);
  sec.hidden = false;
  sec.className = `card veredito tom-${v.tom}`;
  document.getElementById("veredito-frase").textContent = v.frase;
  document.getElementById("vn-faltam").textContent = v.faltam;
  document.getElementById("vn-faltam-rot").textContent =
    v.faltam === 1 ? `política para os ${model.projeto.metaFinal}% (meta: ${v.metaQtd})` : `políticas para os ${model.projeto.metaFinal}% (meta: ${v.metaQtd})`;
  document.getElementById("vn-dias").textContent = v.dias;
  document.getElementById("vn-dias-rot").textContent = projetoEncerrado()
    ? `dias restantes · encerrado em ${model.projeto.encerramento}`
    : `dias até ${model.projeto.prazo}`;
  document.getElementById("vn-ritmo").textContent = v.faltam ? fmtNum1(v.ritmoNecessario) : "—";
  document.getElementById("vn-ritmo-rot").textContent = v.faltam
    ? `por semana necessárias · ritmo atual ${fmtNum1(v.ritmoAtual)}`
    : `meta já alcançada · ritmo atual ${fmtNum1(v.ritmoAtual)} por semana`;
}

/* Comemoração: políticas liberadas no Humand nos últimos 7 dias (inclusive).
   Sem nenhuma, o cartão some. Com a meta batida, o título muda. */
function renderFesta(model) {
  const sec = document.getElementById("festa");
  if (!sec) return;
  const hoje = hojeRef();
  const recentes = model.linhasOrdenadas.filter((l) => {
    if (l.status !== "concluido") return false;
    const d = parseDateBR(l.inicio);
    if (Number.isNaN(d.getTime())) return false;
    const dias = (hoje - d) / MS_DIA;
    return dias >= 0 && dias <= 7;
  });
  const metaBatida = model.mci >= model.projeto.metaFinal;
  if (!recentes.length && !metaBatida) { sec.hidden = true; return; }
  sec.hidden = false;
  sec.classList.toggle("festa-meta", metaBatida);
  const concluido = model.disseminadas >= model.totalPoliticas;
  document.getElementById("festa-titulo").textContent = concluido
    ? `🏁 Projeto concluído: ${model.disseminadas} de ${model.totalPoliticas} políticas disseminadas`
    : metaBatida
    ? `🏆 Meta de ${model.projeto.metaFinal}% atingida!`
    : `🎉 ${recentes.length === 1 ? "Concluída" : "Concluídas"} nos últimos 7 dias`;
  document.getElementById("festa-lista").innerHTML = recentes
    .map((l) => `<li><strong>${l.politica}</strong><span>liberada em ${l.inicio}</span></li>`).join("");
}

/* Linha do tempo do rio: da abertura (semana 00) à entrega (semana 18).
   Cada capivara fica na semana PREVISTA da política; a cor diz o status.
   O atraso real aparece ao passar o mouse, para não poluir o desenho. */
function renderRio(model) {
  const sec = document.getElementById("secao-rio");
  if (!sec) return;
  const s0 = model.semanaByNumero.get(0), s18 = model.semanaByNumero.get(18);
  if (!s0 || !s18) { sec.hidden = true; return; }
  sec.hidden = false;

  // Desenha na largura real do card (1 unidade = 1px): textos ficam no tamanho
  // normal. Abaixo de 480px o rio rola para os lados em vez de encolher.
  const caixa = sec.querySelector(".rio-scroll");
  const W = Math.max(480, Math.round(caixa.clientWidth || 720)), H = 150, padE = 22, padD = 22;
  const t0 = parseDateBR(s0.inicio).getTime(), t1 = parseDateBR(s18.inicio).getTime();
  const xDe = (t) => padE + ((t - t0) / (t1 - t0)) * (W - padE - padD);
  const rioTopo = 86, rioBase = 108;

  // Rio com margens onduladas
  const onda = (y, amp, fase) => {
    let d = "";
    for (let x = 0; x <= W; x += 16) d += `${x ? "L" : "M"}${x},${(y + Math.sin(x / 40 + fase) * amp).toFixed(1)} `;
    return d;
  };
  const margemSup = onda(rioTopo, 3, 0);
  let margemInf = "";
  for (let x = W; x >= 0; x -= 16) margemInf += `L${x},${(rioBase + Math.sin(x / 36 + 1.3) * 2).toFixed(1)} `;
  const rio = `<path d="${margemSup}${margemInf}Z" class="rio-agua"/>
    <path d="${onda(rioTopo + 8, 1.6, 1)}" class="rio-corrente"/>
    <path d="${onda(rioTopo + 15, 1.6, 2.4)}" class="rio-corrente rio-corrente2"/>`;

  // Rótulos das semanas
  let semanas = "";
  for (const [num, sem] of model.semanaByNumero) {
    if (sem.marco) continue;
    const meio = parseDateBR(sem.inicio).getTime() + 2 * MS_DIA;
    semanas += `<text x="${xDe(meio).toFixed(1)}" y="${rioBase + 17}" class="rot-eixo rio-sem" text-anchor="middle">${String(num).padStart(2, "0")}</text>`;
  }

  // Capivaras (empilhadas quando a semana tem duas políticas)
  const porSemana = new Map();
  for (const l of model.linhasOrdenadas) {
    if (!porSemana.has(l.semana)) porSemana.set(l.semana, []);
    porSemana.get(l.semana).push(l);
  }
  let capys = "", ordem = 0;
  const semanaPx = (7 * MS_DIA / (t1 - t0)) * (W - padE - padD);
  const larg = Math.min(34, semanaPx * 0.92), alt = larg * 31 / 40;
  for (const [num, linhas] of [...porSemana].sort((a, b) => a[0] - b[0])) {
    const sem = model.semanaByNumero.get(num);
    if (!sem) continue;
    const cx = xDe(parseDateBR(sem.inicio).getTime() + 2 * MS_DIA);
    linhas.forEach((l, j) => {
      const estado = l.status === "concluido" ? "concluida" : l.status === "andamento" ? "andamento" : "pendente";
      const ad = model.aderenciaPorChave.get(`${l.semana}::${l.politica}`);
      const quando = l.status === "concluido"
        ? `liberada em ${l.inicio}${ad && ad.estado === "atrasado" ? ` (+${ad.dias} dias)` : ad && ad.estado === "no-prazo" ? " (no prazo)" : ""}`
        : STATUS_LABEL[l.status].toLowerCase();
      const y = rioTopo + 4 - alt - j * (alt - 3);
      const svg = iconeCapivara(estado).replace('class="capy-svg"', 'class="rio-capy-svg"').replace("<svg ", `<svg x="${(cx - larg / 2).toFixed(1)}" y="${y}" width="${larg}" height="${alt}" overflow="visible" `);
      capys += `<g class="rio-capy" style="--i:${ordem++}"><title>${l.politica} · semana ${String(l.semana).padStart(2, "0")} · ${quando}</title>${svg}</g>`;
    });
  }

  // Hoje e marcos
  const hoje = hojeRef();
  const th = Math.min(Math.max(hoje.getTime(), t0), t1);
  const xh = xDe(th).toFixed(1);
  const encerrado = projetoEncerrado();
  const hojeTxt = `${String(hoje.getDate()).padStart(2, "0")}/${String(hoje.getMonth() + 1).padStart(2, "0")}`;
  // pílula sempre dentro do desenho, mesmo com o marcador colado na borda
  const pilW = encerrado ? 104 : 64;
  const pilX = Math.min(Math.max(2, xh - pilW / 2), W - pilW - 2);
  const marcadorHoje = `<g class="rio-hoje">
      <line x1="${xh}" y1="15" x2="${xh}" y2="${rioBase + 5}" class="rio-hoje-linha"/>
      <rect x="${pilX}" y="0" width="${pilW}" height="18" rx="9" class="rio-hoje-pilula"/>
      <text x="${pilX + pilW / 2}" y="13" text-anchor="middle" class="rio-hoje-txt">${encerrado ? "encerrado" : "hoje"} ${hojeTxt}</text>
    </g>`;
  const marco = (x, ico, txt, anc) => `<text x="${x}" y="${rioTopo - 5}" text-anchor="middle" class="rio-marco-ico">${ico}</text>
      <text x="${x}" y="${H - 4}" text-anchor="${anc}" class="rio-marco-txt">${txt}</text>`;
  const marcos = marco(xDe(t0), "🚩", `Abertura ${s0.inicio.slice(0, 5)}`, "start") +
    marco(xDe(t1), "🏁", `Entrega ${s18.inicio.slice(0, 5)}`, "end");

  sec.querySelector(".rio-svg").innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Linha do tempo das políticas por semana prevista">
      ${rio}${semanas}${marcos}${capys}${marcadorHoje}
    </svg>`;

  // Em tela estreita o rio rola para os lados: abre já centralizado no "hoje"
  const rolagem = caixa;
  requestAnimationFrame(() => {
    if (rolagem.scrollWidth > rolagem.clientWidth) {
      rolagem.scrollLeft = (xh / W) * rolagem.scrollWidth - rolagem.clientWidth / 2;
    }
  });


}

/* Ranking de adesão (HRC I + HRC II): da maior para a menor, em escala real
   de 0 a 100%, com a meta oficial e a média geral marcadas no trilho. */
function renderRanking(model) {
  const sec = document.getElementById("secao-ranking");
  if (!sec) return;
  const info = model.adesaoInfo;
  const itens = [...model.adesaoPorPolitica].map(([politica, pct]) => ({ politica, pct })).sort((a, b) => b.pct - a.pct);
  if (!itens.length) { sec.hidden = true; return; }
  sec.hidden = false;
  sec.classList.toggle("rk-final", !!info.final);

  const fmt = (n) => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const media = info.mediaGeral != null ? info.mediaGeral : itens.reduce((s, x) => s + x.pct, 0) / itens.length;
  // Na adesão final, longe da meta, medalha soaria como comemoração: só a posição.
  const medalhas = info.final ? [] : ["🥇", "🥈", "🥉"];
  const unid = (politica) => {
    const u = model.adesaoPorUnidade[politica];
    if (!u) return "";
    return `<em class="rk-unid">HRC I ${fmt(u["HRC I"])}% · HRC II ${fmt(u["HRC II"])}%</em>`;
  };
  // Política liberada há pouco tempo na data do relatório: adesão baixa é esperada,
  // não é desempenho ruim do setor. Sinaliza para a comparação ser justa.
  const dataRel = parseDateBR(info.dataRelatorio);
  const recente = (politica) => {
    const l = model.linhasOrdenadas.find((x) => x.politica === politica);
    const ini = l ? parseDateBR(l.inicio) : new Date(NaN);
    if (Number.isNaN(ini.getTime()) || Number.isNaN(dataRel.getTime())) return "";
    const dias = Math.round((dataRel - ini) / MS_DIA);
    if (info.final || dias < 0 || dias >= 30) return ""; // na adesão final a data é de recebimento, não de extração
    return `<em class="rk-recente" title="Liberada em ${l.inicio}; relatório de ${info.dataRelatorio}">${dias <= 1 ? "1 dia" : `${dias} dias`} no ar</em>`;
  };
  document.getElementById("ranking-sub").textContent = info.final
    ? `Colaboradores com o treinamento concluído e aprovado ÷ colaboradores atribuídos, por política (${info.abrangencia}). ${info.fonte}, dados finais recebidos em ${info.dataRelatorio}.`
    : `Percentual de colaboradores dos dois hospitais (${info.abrangencia}) que concluíram o treinamento de cada política. ${info.fonte}, ${info.dataRelatorio}.`;
  renderAdesaoFinal(model, fmt);
  document.getElementById("rk-escala-eixo").innerHTML =
    `<span style="left:${media}%">média ${fmt(media)}%</span><span class="rk-escala-meta" style="left:${info.meta}%">meta ${info.meta}%</span><span style="left:100%">100%</span>`;
  // Empates dividem a posição (e a medalha): posição = 1 + quantos têm valor maior
  const posicao = (x) => 1 + itens.filter((y) => y.pct > x.pct).length;
  document.getElementById("ranking-lista").innerHTML = itens.map((x, i) => {
    const cls = x.pct >= info.meta ? "adesao-ok" : x.pct >= info.alerta ? "adesao-media" : "adesao-baixa";
    return `<li class="rk" style="--i:${i}">
      <span class="rk-pos">${medalhas[posicao(x) - 1] || `${posicao(x)}º`}</span>
      <div class="rk-nome" title="${x.politica} · ${model.politicaSetor.get(x.politica) || ""}"><strong>${x.politica}</strong>${recente(x.politica)}${unid(x.politica)}<span>${model.politicaSetor.get(x.politica) || ""}</span></div>
      <div class="rk-trilho" style="--meta:${info.meta};--media:${media}"><i class="${cls}-barra" style="--pct:${Math.min(100, x.pct)}"></i></div>
      <span class="rk-valor ${cls}">${fmt(x.pct)}%</span>
    </li>`;
  }).join("");

  const semDado = model.linhasOrdenadas
    .filter((l) => l.status === "concluido" && !model.adesaoPorPolitica.has(l.politica)).map((l) => l.politica);
  document.getElementById("ranking-nota").textContent = (semDado.length
    ? `Disseminadas sem dado no relatório: ${semDado.join(", ")}. ` : "") +
    (info.final ? "Esta adesão não era o indicador do MCI (que mediu a disseminação das 19 políticas) e fica registrada como linha de base para o 4DX 2027." : "");
}

/* Fase de adesão encerrada: resumo honesto no topo da seção de ranking,
   com o total geral e cada unidade contra a meta oficial. */
function renderAdesaoFinal(model, fmt) {
  const info = model.adesaoInfo;
  const box = document.getElementById("adesao-final");
  if (!box) return;
  if (!info.final || !info.unidades) { box.hidden = true; return; }
  box.hidden = false;
  document.getElementById("ranking-eyebrow").textContent = "🏅 Adesão ao treinamento · fase encerrada";
  document.getElementById("ranking-titulo").textContent = `Adesão final: ${fmt(info.mediaGeral)}%, longe da meta de ${info.meta}%`;
  const n = (v) => v.toLocaleString("pt-BR");
  const bloco = (rotulo, pct, conc, atr) => {
    const cls = pct >= info.meta ? "adesao-ok" : pct >= info.alerta ? "adesao-media" : "adesao-baixa";
    return `<div class="af-item">
      <span class="af-rotulo">${rotulo}</span>
      <strong class="af-valor ${cls}">${fmt(pct)}%</strong>
      <span class="af-conta">${n(conc)} de ${n(atr)} treinamentos atribuídos</span>
    </div>`;
  };
  const u = info.unidades;
  const ord = [...model.adesaoPorPolitica].sort((x, y) => y[1] - x[1]);
  const [maior, menor] = [ord[0], ord[ord.length - 1]];
  const lib = model.linhasOrdenadas.find((l) => l.politica === menor[0])?.inicio;
  const leitura = `Nenhuma política passou de ${fmt(maior[1])}% (${maior[0]}). ` +
    `Na prática, de cada 5 treinamentos atribuídos, cerca de 1 foi concluído e aprovado. ` +
    `A menor adesão foi ${menor[0]} (${fmt(menor[1])}%)${lib ? `, liberada em ${lib}` : ""}.`;
  box.innerHTML =
    bloco("HRCAC (I + II)", info.mediaGeral, info.concluidos, info.atribuidos) +
    bloco("HRC I", u["HRC I"].adesao, u["HRC I"].concluidos, u["HRC I"].atribuidos) +
    bloco("HRC II", u["HRC II"].adesao, u["HRC II"].concluidos, u["HRC II"].atribuidos) +
    `<p class="af-leitura">${leitura}</p>`;
}

/* ==========================================================================
   v9 · Animações que mostram o dado chegando
   Cada seção anima uma única vez, quando entra na tela. Quem pediu ao sistema
   para reduzir movimento (ou navegador sem IntersectionObserver) vê direto os
   valores finais. Sem JavaScript, nada fica escondido: os estados "antes"
   só existem enquanto a classe .anim-pronto estiver aplicada.
   ========================================================================== */
const REDUZ_MOVIMENTO = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

function aoAparecer(el, preparar, tocar) {
  if (!el) return;
  if (REDUZ_MOVIMENTO || !("IntersectionObserver" in window)) return;
  el.classList.add("anim-pronto");
  if (preparar) preparar();
  const io = new IntersectionObserver((entradas) => {
    if (!entradas.some((e) => e.isIntersecting)) return;
    io.disconnect();
    el.classList.add("anim-play");
    void el.getBoundingClientRect(); // garante que o estado inicial foi pintado antes da transição
    if (tocar) requestAnimationFrame(() => tocar());
  }, { threshold: 0.1 });
  io.observe(el);
}

// A · Números contando de zero até o valor. Mexe só nos nós de texto, então
// spans internos (como o "%" menor do card Atual) ficam intactos.
const RE_NUMERO = /\d+(?:,\d+)?/g;
function prepararContagem(els) {
  const nos = [];
  for (const el of els) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (/\d/.test(n.nodeValue)) nos.push({ n, final: n.nodeValue });
    }
  }
  const escrever = (fator) => {
    for (const { n, final } of nos) {
      n.nodeValue = final.replace(RE_NUMERO, (m) => {
        const casas = (m.split(",")[1] || "").length;
        const v = parseFloat(m.replace(",", ".")) * fator;
        return casas ? v.toFixed(casas).replace(".", ",") : String(Math.round(v));
      });
    }
  };
  escrever(0);
  return (duracao = 2000) => {
    const t0 = performance.now();
    const passo = (t) => {
      const p = Math.min(1, (t - t0) / duracao);
      escrever(p < 0.5 ? 8 * p ** 4 : 1 - Math.pow(-2 * p + 2, 4) / 2); // começa e termina suave
      if (p < 1) requestAnimationFrame(passo);
      else for (const { n, final } of nos) n.nodeValue = final; // texto exato no final
    };
    requestAnimationFrame(passo);
  };
}

function animarPainel() {
  // A · card Atual
  const cardAtual = document.querySelector(".card-atual");
  let contarAtual;
  aoAparecer(cardAtual,
    () => { contarAtual = prepararContagem([document.getElementById("atual-valor")]); },
    () => contarAtual(2400));

  // A · números do veredito
  const veredito = document.getElementById("veredito");
  let contarVeredito;
  if (veredito && !veredito.hidden) aoAparecer(veredito,
    () => { contarVeredito = prepararContagem(veredito.querySelectorAll(".vn-valor")); },
    () => contarVeredito(2000));

  // Comemoração: peixinhos pulam quando o cartão aparece (CSS)
  const festa = document.getElementById("festa");
  if (festa && !festa.hidden) aoAparecer(festa);

  // A · oito cartões de indicadores
  const grade = document.querySelector(".cards-grid");
  let contarCards;
  aoAparecer(grade,
    () => { contarCards = prepararContagem(grade.querySelectorAll(".mini-valor")); },
    () => contarCards(2000));

  // B · círculos dos meses se desenhando, com contagem no centro
  const meses = document.getElementById("meses-grid");
  let contarMeses;
  aoAparecer(meses,
    () => {
      meses.querySelectorAll(".mes-arco").forEach((c) => c.setAttribute("stroke-dasharray", `0 ${c.dataset.circ}`));
      contarMeses = prepararContagem(meses.querySelectorAll(".mes-valor"));
    },
    () => {
      meses.querySelectorAll(".mes-arco").forEach((c) => c.setAttribute("stroke-dasharray", `${c.dataset.dash} ${c.dataset.circ}`));
      contarMeses(2200);
    });

  // C + F · barras de reunião crescendo e halo da pendente (tudo em CSS)
  aoAparecer(document.querySelector("#secao-reuniao .ritmo-svg"));

  // Linha do tempo: capivaras surgem em sequência; ranking: barras crescem (CSS)
  aoAparecer(document.getElementById("secao-rio")); // a seção inteira: o desenho pode estar rolado para o lado
  aoAparecer(document.getElementById("ranking-lista"));

  // D + E · linhas do placar em cascata e mini barras de adesão (CSS)
  const placar = document.getElementById("placar-body");
  if (placar) [...placar.children].forEach((linha, i) => linha.style.setProperty("--i", i));
  aoAparecer(placar);
}

// Cabeçalho do placar: sombra só enquanto estiver "colado" no topo da tela
function vigiarCabecalho() {
  const cab = document.querySelector(".placar-cols-head");
  const corpo = document.getElementById("placar-body");
  if (!cab || !corpo) return;
  let agendado = false;
  const atualizar = () => {
    agendado = false;
    const topo = cab.getBoundingClientRect().top;
    const fimCorpo = corpo.getBoundingClientRect().bottom;
    cab.classList.toggle("colado", Math.abs(topo) < 1 && window.scrollY > 0 && fimCorpo > cab.offsetHeight);
  };
  window.addEventListener("scroll", () => {
    if (!agendado) { agendado = true; requestAnimationFrame(atualizar); }
  }, { passive: true });
  atualizar();
}

async function main() {
  try {
    const data = await loadData();
    modeloAtual = buildModel(data);
    render(modeloAtual);
    // Animações são enfeite: se falharem, o painel continua com os valores finais
    // Animações do painel: se a meta foi batida, primeiro a abertura comemorativa;
    // o painel só anima depois que ela sai (senão animaria escondido atrás dela)
    const animar = () => { try { animarPainel(); } catch (e) { console.warn("Animações desativadas:", e); } };
    const m = modeloAtual;
    const s18 = m.semanaByNumero.get(18);
    if (m.disseminadas >= m.totalPoliticas && typeof window.encerramentoProjeto === "function") {
      // Todas as políticas concluídas: encerramento com créditos aos setores guardiões
      window.encerramentoProjeto({
        total: m.totalPoliticas, disseminadas: m.disseminadas, reunioes: m.reunioesRealizadas,
        abertura: m.projeto.abertura, entrega: s18 ? s18.inicio : m.projeto.prazo,
        politicas: m.linhasOrdenadas.filter((l) => l.status === "concluido")
          .map((l) => ({ nome: l.politica, setor: m.politicaSetor.get(l.politica) || "", data: l.inicio })),
        capivara: iconeCapivara("concluida"),
      }, animar);
    } else if (m.mci >= m.projeto.metaFinal && typeof window.aberturaMeta === "function") {
      window.aberturaMeta({ mci: m.mci, meta: m.projeto.metaFinal, disseminadas: m.disseminadas, total: m.totalPoliticas, prazo: m.projeto.prazo }, animar);
    } else {
      document.documentElement.classList.remove("pre-abertura"); // meta não batida: mostra o painel já
      animar();
    }
    vigiarCabecalho();
  } catch (err) {
    document.documentElement.classList.remove("pre-abertura");
    console.error(err);
    document.body.innerHTML =
      '<div style="padding:2rem;font-family:sans-serif">Não foi possível carregar os dados do painel. Verifique se o arquivo <code>data.json</code> está publicado junto com esta página.</div>';
  }
}

// O rio acompanha a largura do card (sem reanimar as capivaras)
let timerRio, larguraRio = 0;
window.addEventListener("resize", () => {
  clearTimeout(timerRio);
  timerRio = setTimeout(() => {
    const caixa = document.querySelector("#secao-rio .rio-scroll");
    if (!caixa || !modeloAtual) return;
    if (Math.abs(caixa.clientWidth - larguraRio) > 8) { larguraRio = caixa.clientWidth; renderRio(modeloAtual); }
    renderReuniao(modeloAtual);
  }, 200);
});

// Redesenha o gráfico quando a tela muda de faixa (o viewBox depende da largura)
let modeloAtual = null;
let larguraAnterior = window.innerWidth < 700;
let timerResize;
window.addEventListener("resize", () => {
  clearTimeout(timerResize);
  timerResize = setTimeout(() => {
    const agora = window.innerWidth < 700;
    if (agora !== larguraAnterior && modeloAtual) {
      larguraAnterior = agora;
      renderReuniao(modeloAtual);
    }
  }, 150);
});

main();
