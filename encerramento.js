/* ==========================================================================
   Encerramento "Missão cumprida!"
   Aparece quando TODAS as políticas estão concluídas (substitui a abertura
   "Meta atingida!"). Uma vez por aba, ou sempre com ?encerramento na URL.
   Pula com clique, toque ou Esc. Quem pediu ao sistema para reduzir
   movimento não vê o encerramento.

   Cena 1 (0 a ~9s): pôr do sol no rio; as capivaras (uma por política)
     chegam em fila, o contador sobe até 100% e o título entra.
   Cena 2 (~9s em diante): créditos finais com as políticas e os setores
     guardiões, rolando de baixo para cima, e o botão para o painel.

   Uso: encerramentoProjeto({ total, disseminadas, reunioes, abertura, entrega,
          politicas: [{ nome, setor, data }], capivara: "<svg…>" }, aoFechar)
   ========================================================================== */
(function () {
  const CHAVE = "painel4dx-encerramento";
  const CORES = ["#e6ad00", "#ffd84d", "#f5b300", "#23a136", "#7fd18b", "#7fb8c9", "#ffffff", "#e2463a", "#f28c00"];

  function deveMostrar() {
    const forcar = /[?&]encerramento\b/.test(location.search);
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    if (forcar) return true;
    try {
      if (sessionStorage.getItem(CHAVE)) return false;
      sessionStorage.setItem(CHAVE, "1");
    } catch (e) { /* armazenamento indisponível: mostra mesmo assim */ }
    return true;
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // Bandos de pássaros (silhueta em "v") cruzando o céu do pôr do sol
  const BANDO = `
    <svg class="en-bando" viewBox="0 0 120 40" aria-hidden="true">
      <path d="M10 20 q6 -7 12 0 q6 -7 12 0"/><path d="M44 10 q5 -6 10 0 q5 -6 10 0"/>
      <path d="M40 30 q4 -5 8 0 q4 -5 8 0"/><path d="M74 22 q5 -6 10 0 q5 -6 10 0"/>
      <path d="M96 12 q4 -5 8 0 q4 -5 8 0"/>
    </svg>`;

  const BANDEIRA = `
    <svg class="en-bandeira" viewBox="0 0 40 70" aria-hidden="true">
      <rect x="4" y="4" width="3" height="64" rx="1.5" fill="#f3ead2"/>
      <g class="en-bandeira-pano">
        <path d="M7 6 h28 v20 h-28 z" fill="#fff"/>
        <path d="M7 6 h7 v5 h-7z M21 6 h7 v5 h-7z M14 11 h7 v5 h-7z M28 11 h7 v5 h-7z M7 16 h7 v5 h-7z M21 16 h7 v5 h-7z M14 21 h7 v5 h-7z M28 21 h7 v5 h-7z" fill="#00220a"/>
      </g>
    </svg>`;

  function ondas() {
    const onda = (y, a, p) => {
      let d = `M0 ${y} Q${p / 4} ${y - a} ${p / 2} ${y}`;
      for (let x = p / 2; x < 2880; ) { x += p / 2; d += ` T${x} ${y}`; }
      return d + " V160 H0 Z";
    };
    return `
      <svg class="en-ondas" viewBox="0 0 1440 160" preserveAspectRatio="none" aria-hidden="true">
        <path class="ab-onda en-onda-1" d="${onda(60, 12, 720)}"/>
        <path class="ab-onda en-onda-2" d="${onda(84, 10, 960)}"/>
        <path class="ab-onda en-onda-3" d="${onda(108, 8, 540)}"/>
      </svg>`;
  }

  // Confete + fogos em canvas, sem biblioteca externa
  function efeitos(canvas) {
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const ajustar = () => {
      canvas.width = canvas.clientWidth * dpr; canvas.height = canvas.clientHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    ajustar();
    const W = () => canvas.clientWidth, H = () => canvas.clientHeight;
    let parts = [], rodando = true;
    const cor = () => CORES[(Math.random() * CORES.length) | 0];

    const confete = (x, y, ang, n, abertura = 1.1) => {
      for (let i = 0; i < n; i++) {
        const a = ang + (Math.random() - 0.5) * abertura, v = 7 + Math.random() * 9;
        parts.push({ tipo: "c", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
          w: 6 + Math.random() * 7, h: 3 + Math.random() * 4, rot: Math.random() * 3, vr: (Math.random() - 0.5) * 0.3,
          cor: cor(), redondo: Math.random() < 0.25, osc: Math.random() * 6.28, vida: 0, max: 420 });
      }
    };
    // Fogo: um rojão sobe e estoura em faíscas
    const fogo = (x, yAlvo) => {
      parts.push({ tipo: "r", x, y: H() * 0.86, vx: (Math.random() - 0.5) * 0.8, vy: -(Math.sqrt(2 * 0.12 * (H() * 0.86 - yAlvo))),
        cor: cor(), vida: 0, max: 200 });
    };
    const estouro = (x, y, c) => {
      const n = 46 + ((Math.random() * 20) | 0);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, v = 2.2 + Math.random() * 2.6;
        parts.push({ tipo: "f", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, cor: Math.random() < 0.3 ? "#fff8d0" : c, vida: 0, max: 70 + Math.random() * 30 });
      }
    };

    const passo = () => {
      if (!rodando) return;
      ctx.clearRect(0, 0, W(), H());
      const novas = [];
      for (const p of parts) {
        p.vida++;
        if (p.tipo === "c") {
          p.vy += 0.22; p.vx *= 0.985; p.vy *= 0.985; p.osc += 0.08;
          p.x += p.vx + Math.sin(p.osc) * 0.6; p.y += p.vy; p.rot += p.vr;
          if (p.y > H() + 30 || p.vida > p.max) continue;
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.cor;
          ctx.globalAlpha = Math.min(1, (p.max - p.vida) / 60);
          if (p.redondo) { ctx.beginPath(); ctx.arc(0, 0, p.h, 0, 6.28); ctx.fill(); }
          else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.osc)) + 1);
          ctx.restore();
        } else if (p.tipo === "r") {
          p.vy += 0.12; p.x += p.vx; p.y += p.vy;
          if (p.vy >= -0.4) { estouro(p.x, p.y, p.cor); continue; }
          ctx.globalAlpha = 0.9; ctx.fillStyle = "#fff2a8";
          ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, 6.28); ctx.fill();
          ctx.globalAlpha = 0.35; ctx.fillRect(p.x - 1, p.y, 2, 14);
        } else {
          p.vy += 0.045; p.vx *= 0.975; p.vy *= 0.975; p.x += p.vx; p.y += p.vy;
          if (p.vida > p.max) continue;
          ctx.globalAlpha = Math.max(0, 1 - p.vida / p.max); ctx.fillStyle = p.cor;
          ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, 6.28); ctx.fill();
        }
        novas.push(p);
      }
      // faíscas criadas durante o laço já foram percorridas por ele (for…of vê os itens novos)
      parts = novas;
      ctx.globalAlpha = 1;
      requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
    window.addEventListener("resize", ajustar);

    const k = () => Math.max(0.45, Math.min(1, W() / 1200)); // menos partículas em tela pequena
    return {
      celebrar() {
        confete(0, H() * 0.7, -Math.PI / 3.2, Math.round(90 * k()));
        confete(W(), H() * 0.7, -Math.PI + Math.PI / 3.2, Math.round(90 * k()));
      },
      fogos(n = 5) {
        for (let i = 0; i < n; i++) {
          setTimeout(() => rodando && fogo(W() * (0.12 + Math.random() * 0.76), H() * (0.1 + Math.random() * 0.22)), i * 380);
        }
      },
      parar: () => { rodando = false; window.removeEventListener("resize", ajustar); },
    };
  }

  window.encerramentoProjeto = function (dados, aoFechar) {
    const fim = () => { try { aoFechar && aoFechar(); } catch (e) { console.warn(e); } };
    if (!deveMostrar()) { document.documentElement.classList.remove("pre-abertura"); fim(); return false; }

    const total = dados.total;
    const titulo = "Missão cumprida!";
    const letras = [...titulo].map((c, i) =>
      `<span class="ab-letra" style="--li:${i}">${c === " " ? "&nbsp;" : c}</span>`).join("");

    // Fila de capivaras: uma por política, na ordem do cronograma
    const fila = dados.politicas.map((p, i) =>
      `<div class="en-capy" style="--i:${i}" title="${esc(p.nome)}">${dados.capivara}</div>`).join("");

    const creditos = dados.politicas.map((p) => `
      <li><strong>${esc(p.nome)}</strong><span>${esc(p.setor)}</span>${p.data ? `<em>liberada em ${esc(p.data)}</em>` : ""}</li>`).join("");

    const fatos = [
      `<b>${dados.disseminadas}</b> de <b>${total}</b> políticas disseminadas`,
      dados.reunioes ? `<b>${dados.reunioes}</b> reuniões com os guardiões` : "",
      `de <b>${esc(dados.abertura)}</b> a <b>${esc(dados.entrega)}</b>`,
    ].filter(Boolean).join(" · ");

    const el = document.createElement("div");
    el.className = "abertura encerramento";
    el.style.setProperty("--n", Math.max(1, dados.politicas.length));
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", `Projeto concluído: ${dados.disseminadas} de ${total} políticas disseminadas`);
    el.innerHTML = `
      <div class="en-ceu" aria-hidden="true"></div>
      <div class="en-sol" aria-hidden="true"></div>
      <div class="en-reflexo" aria-hidden="true"></div>
      ${BANDO.replace('class="en-bando"', 'class="en-bando en-bando-1"')}
      ${BANDO.replace('class="en-bando"', 'class="en-bando en-bando-2"')}
      <canvas class="ab-confete en-fx" aria-hidden="true"></canvas>

      <div class="en-cena en-cena-1">
        <div class="ab-kicker">🌿 Disseminação das Políticas Institucionais · MCI · OPSS 2026</div>
        <h1 class="ab-titulo en-titulo">${letras}</h1>
        <div class="en-numero"><span class="en-pct">0</span><span class="ab-pct-sinal">%</span></div>
        <div class="en-contador"><span class="en-cont">0</span> de ${total} políticas</div>
        <div class="en-fatos">${fatos}</div>
      </div>

      <div class="en-cena en-cena-2" aria-hidden="true">
        <div class="en-cred-janela">
          <div class="en-cred-rolo">
            <div class="en-cred-abre">
              <div class="ab-kicker">Projeto concluído · ${esc(dados.entrega)}</div>
              <h2>Obrigado, guardiões!</h2>
              <p>Cada política abaixo chegou a todos por meio de um setor guardião.</p>
            </div>
            <ol class="en-cred-lista">${creditos}</ol>
            <div class="en-cred-fecha">
              <div class="en-cred-100">100%</div>
              <p>SEQUALI · HRCAC · Cáceres-MT</p>
            </div>
          </div>
        </div>
      </div>

      <div class="en-margem" aria-hidden="true">
        <div class="en-fila">${fila}</div>
        ${BANDEIRA}
      </div>
      ${ondas()}
      <button type="button" class="ab-pular en-pular">Ver o painel →</button>`;
    document.body.appendChild(el);
    document.body.classList.add("com-abertura");
    document.documentElement.classList.remove("pre-abertura");

    const fx = efeitos(el.querySelector(".en-fx"));
    const pctEl = el.querySelector(".en-pct");
    const contEl = el.querySelector(".en-cont");
    const botao = el.querySelector(".en-pular");
    let fechado = false;
    const timers = [];
    const depois = (ms, f) => timers.push(setTimeout(() => { if (!fechado) f(); }, ms));

    // Capivaras chegando: cada uma que chega soma uma política
    const PRIMEIRA = 900, INTERVALO = Math.min(260, 4200 / total), VIAGEM = 900;
    el.querySelectorAll(".en-capy").forEach((c, i) => {
      c.style.setProperty("--atraso", `${PRIMEIRA + i * INTERVALO}ms`);
      c.style.setProperty("--viagem", `${VIAGEM}ms`);
      depois(PRIMEIRA + i * INTERVALO + VIAGEM, () => {
        const n = i + 1;
        contEl.textContent = n;
        pctEl.textContent = Math.round((n / total) * 100);
        c.classList.add("chegou");
        if (n === total) chegada();
      });
    });

    function chegada() {
      el.classList.add("en-completo");
      fx.celebrar();
      fx.fogos(6);
      depois(2200, () => fx.fogos(5));
      depois(4200, () => fx.fogos(4));
      // Cena 2: créditos
      depois(3600, () => {
        // Rolagem em pixels: começa logo abaixo da janela e para com o bloco
        // final (100%) no meio dela, em qualquer tamanho de tela
        const janela = el.querySelector(".en-cred-janela");
        const rolo = el.querySelector(".en-cred-rolo");
        const fecha = el.querySelector(".en-cred-fecha");
        const jh = janela.clientHeight;
        el.style.setProperty("--cred-ini", `${Math.round(jh * 0.9)}px`);
        el.style.setProperty("--cred-fim", `${Math.round(-(rolo.scrollHeight - jh / 2 - fecha.offsetHeight / 2))}px`);
        el.classList.add("en-creditos");
        el.querySelector(".en-cena-1").setAttribute("aria-hidden", "true");
        el.querySelector(".en-cena-2").removeAttribute("aria-hidden");
      });
      // Fecha sozinho quando os créditos terminam de rolar
      depois(3600 + 1000 + DURACAO_CREDITOS + 3500, fechar);
    }
    // Créditos: ~1,1s por política, mínimo de 14s
    const DURACAO_CREDITOS = Math.max(14000, total * 1100);
    el.style.setProperty("--cred-dur", `${DURACAO_CREDITOS}ms`);

    function fechar() {
      if (fechado) return;
      fechado = true;
      timers.forEach(clearTimeout);
      el.classList.add("ab-saindo");
      document.removeEventListener("keydown", tecla);
      setTimeout(() => {
        fx.parar(); el.remove(); document.body.classList.remove("com-abertura");
        window.scrollTo(0, 0);
        fim();
      }, 900);
    }
    const tecla = (e) => { if (e.key === "Escape" || e.key === "Enter" || e.key === " ") { e.preventDefault(); fechar(); } };
    el.addEventListener("click", fechar);
    document.addEventListener("keydown", tecla);
    setTimeout(() => botao.focus({ preventScroll: true }), 50);
    return true;
  };
})();
