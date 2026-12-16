import { mountSpecimen, specimenMarkup } from './specimen';
import './experience.css';

export function museumExperience(root: HTMLElement, enter: () => void) {
  root.innerHTML = `<div class="experience">
    <header class="ex-nav"><a href="#inicio" class="ex-brand">museu<span>unicap.</span></a><nav aria-label="Explorar o museu"><a href="#acervo">O acervo</a><a href="#experiencias">Experiências</a><button id="enter-team">Área da equipe ↗</button></nav></header>
    <main><section class="ex-story" id="inicio" aria-label="Uma viagem pelo tempo"><div class="ex-stage">
      <div class="ex-grain" aria-hidden="true"></div><div class="ex-cross ex-cross-one" aria-hidden="true">+</div><div class="ex-cross ex-cross-two" aria-hidden="true">+</div>
      <div class="ex-object">${specimenMarkup()}</div>
      <div class="ex-chapter ex-first"><span class="ex-kicker">CATÓLICA DE PERNAMBUCO / RECIFE</span><h1>O tempo<br>deixa <em>vestígios.</em></h1><p>Um museu para descobrir o que permanece.<br>E imaginar o que vem depois.</p></div>
      <div class="ex-chapter ex-second"><span class="ex-kicker">01 / A MEMÓRIA DA TERRA</span><h2>Antes de nós,<br><em>um mundo inteiro.</em></h2><p>Formas que atravessam o tempo.<br>Perguntas que continuam vivas.</p></div>
      <div class="ex-chapter ex-third"><span class="ex-kicker">02 / OLHAR É SÓ O COMEÇO</span><h2>A descoberta<br><em>move o presente.</em></h2><p>Arqueologia e ciências naturais.<br>Conhecimento para ver o mundo de outro jeito.</p><a href="#acervo" class="ex-link">Continue a descoberta <span>↗</span></a></div>
      <div class="ex-story-bottom"><span>MUSEU DE ARQUEOLOGIA<br>& CIÊNCIAS NATURAIS</span><span class="ex-scroll">ROLE PARA ATRAVESSAR O TEMPO <i>↓</i></span><span class="ex-counter">01 — 03</span></div><div class="ex-progress" aria-hidden="true"></div>
    </div></section>
    <section class="ex-collection" id="acervo"><div class="ex-section-heading"><span class="ex-kicker">03 / ENCONTROS COM O CONHECIMENTO</span><h2>Muitos tempos.<br><em>Novas perspectivas.</em></h2><p>Da história da Terra às marcas da presença humana.<br>Um convite à curiosidade, à pesquisa e à descoberta.</p></div>
      <div class="ex-collection-grid"><button class="ex-piece ex-piece-shell" data-topic="paleo"><span class="ex-piece-index">I / CIÊNCIAS NATURAIS</span><svg viewBox="0 0 300 300" aria-hidden="true"><g fill="none" stroke="currentColor"><path d="M232 233C72 292 6 143 94 72S285 103 224 191 77 201 111 125 219 113 176 164 116 139 148 136" stroke-width="1.5"/><path d="M242 213C91 274 27 146 101 87S263 103 214 179 96 199 119 133 207 116 172 155"/><circle cx="150" cy="150" r="127" stroke-dasharray="1 12"/></g></svg><span class="ex-piece-title">Memória da Terra <span>↗</span></span><small>Paleontologia e formas da natureza</small></button><button class="ex-piece ex-piece-vessel" data-topic="arch"><span class="ex-piece-index">II / ARQUEOLOGIA</span><svg viewBox="0 0 300 300" aria-hidden="true"><defs><linearGradient id="clay"><stop stop-color="#482112"/><stop offset=".4" stop-color="#ba8860"/><stop offset=".7" stop-color="#99704d"/><stop offset="1" stop-color="#45200f"/></linearGradient></defs><path d="M115 55h70l-9 46c-4 16 46 35 47 77 1 41-26 76-73 76s-74-35-73-76c1-42 51-61 47-77z" fill="url(#clay)"/><ellipse cx="150" cy="55" rx="35" ry="7" fill="#351c15" stroke="#b08a62"/><path d="M91 149q59 24 118 0M80 178q70 25 140 0M84 199q66 22 132 0" fill="none" stroke="#d0a071" stroke-opacity=".45"/></svg><span class="ex-piece-title">Marcas humanas <span>↗</span></span><small>Cultura material e modos de viver</small></button></div><p class="ex-art-note">Estudos visuais interpretativos. Não representam peças catalogadas do acervo.</p>
    </section>
    <section class="ex-encounter" id="experiencias"><span class="ex-kicker">ENSINO / PESQUISA / EXTENSÃO</span><h2>Conhecimento<br>se faz em <em>encontro.</em></h2><div class="ex-encounter-bottom"><p>Oficinas, visitas, cursos e novas formas de aprender.<br>As experiências do museu aproximam pessoas,<br>ciência e patrimônio.</p><a href="https://portal.unicap.br/" target="_blank" rel="noopener noreferrer" class="ex-circle-link" aria-label="Conheça a Católica">Conheça<br>a Católica <span>↗</span></a></div></section>
    </main><footer class="ex-footer"><span>MUSEU UNICAP.</span><span>UNIVERSIDADE CATÓLICA DE PERNAMBUCO</span><a href="#inicio">Voltar ao início ↑</a></footer>
  </div>`;
  root.querySelector('#enter-team')!.addEventListener('click', enter);
  const host = root.querySelector<HTMLElement>('.experience')!, story = root.querySelector<HTMLElement>('.ex-story')!;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let progress = 0, target = 0, raf = 0, stopped = false, last = 0;
  const disposeModel = mountSpecimen(root, () => progress);
  function measure() { const bounds = story.getBoundingClientRect(); target = Math.max(0, Math.min(1, -bounds.top / Math.max(1, bounds.height - innerHeight))); request(); }
  function tick(time: number) {
    raf = 0; if (stopped || document.hidden) return;
    const delta = last ? Math.min(64, time - last) : 16; last = time;
    progress += (target - progress) * (reduced.matches ? 1 : 1 - Math.exp(-delta / 105));
    host.style.setProperty('--journey', String(progress));
    host.style.setProperty('--first', String(Math.max(0, 1 - progress * 4.2)));
    host.style.setProperty('--second', String(Math.max(0, 1 - Math.abs(progress - .47) * 5.8)));
    host.style.setProperty('--third', String(Math.max(0, Math.min(1, (progress - .68) * 5))));
    root.querySelectorAll<HTMLElement>('.ex-chapter').forEach((chapter, index) => {
      const active = index === 0 ? progress < .24 : index === 1 ? progress > .29 && progress < .65 : progress > .68;
      chapter.inert = !active; chapter.setAttribute('aria-hidden', String(!active));
    });
    root.querySelector('.ex-counter')!.textContent = `${progress < .27 ? '01' : progress < .68 ? '02' : '03'} — 03`;
    if (Math.abs(target - progress) > .0001) request();
  }
  function request() { if (!raf && !stopped) raf = requestAnimationFrame(tick); }
  const visibility = () => { if (!document.hidden) measure(); };
  window.addEventListener('scroll', measure, { passive: true }); window.addEventListener('resize', measure); document.addEventListener('visibilitychange', visibility);
  const observer = new IntersectionObserver(entries => entries.forEach(entry => { if (entry.isIntersecting) entry.target.classList.add('ex-revealed'); }), { threshold: .12 });
  root.querySelectorAll('.ex-section-heading, .ex-piece, .ex-encounter').forEach(e => observer.observe(e));
  root.querySelectorAll<HTMLButtonElement>('[data-topic]').forEach(button => button.onclick = () => {
    const paleo = button.dataset.topic === 'paleo'; const dialog = document.createElement('dialog');
    dialog.className = 'ex-topic'; dialog.innerHTML = `<button class="ex-topic-close" aria-label="Fechar">×</button><span class="ex-kicker">EXPLORAR O MUSEU</span><h2>${paleo ? 'Memória da Terra.' : 'Marcas humanas.'}</h2><p>${paleo ? 'A paleontologia investiga a vida do passado a partir de seus vestígios. Fósseis conectam a história da Terra à diversidade que conhecemos hoje.' : 'A arqueologia investiga as sociedades por meio da cultura material. Objetos e vestígios ajudam a compreender relações, conhecimentos e transformações ao longo do tempo.'}</p><a href="https://portal.unicap.br/" target="_blank" rel="noopener noreferrer">Conheça a universidade ↗</a>`;
    document.body.append(dialog); dialog.querySelector('button')!.onclick = () => dialog.close(); dialog.onclose = () => dialog.remove(); dialog.showModal();
  });
  measure();
  return () => { stopped = true; cancelAnimationFrame(raf); disposeModel(); observer.disconnect(); window.removeEventListener('scroll', measure); window.removeEventListener('resize', measure); document.removeEventListener('visibilitychange', visibility); };
}
