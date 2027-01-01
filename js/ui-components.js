/* ============================================================
   UI COMPONENTS — marcação das peças compartilhadas (estilos em
   css/ui-components.css). Usada por pedidos, admin e storage.
   Não depende de nada das páginas, exceto stepsHtml() que usa t().
   ============================================================ */

function uiEscape(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Ícones de traço único (herdam a cor do texto)
const ICON_PATHS = {
    copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    download: '<path d="M12 4v11"/><path d="M7.5 11 12 15.5 16.5 11"/><path d="M5 19.5h14"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    back: '<path d="M15 6l-6 6 6 6"/>',
    chevron: '<path d="M6 9.5l6 6 6-6"/>',
    arrow: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
    'chevron-right': '<path d="M9 6l6 6-6 6"/>',
    disk: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><path d="M3.5 14.5h17"/><path d="M16.5 17h.01"/>',
    cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 11a3.8 3.8 0 0 1-.5 7.5H7z"/>',
};
function icon(name, size = 16) {
    return `<svg class="inline-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name]}</svg>`;
}

// Pílula de status: fundo neutro, bolinha na cor do tema.
// kind: success | waiting | error | info | accent | off (ou vazio = neutro)
function pill(kind, label) {
    return `<span class="status-pill${kind ? ` status-pill--${kind}` : ''}"><i></i>${label}</span>`;
}
const STATUS_KIND = { pending: 'pending', processing: 'processing', ready: 'ready', completed: 'completed', expired: 'expired', cancelled: 'cancelled' };

// Linha rótulo → valor. modifier: 'muted' | 'mono' (opcional)
function keyValueRow(label, valueHtml, modifier = '') {
    return `<div class="key-value${modifier ? ` key-value--${modifier}` : ''}"><span class="key-value-label">${label}</span><span class="key-value-value">${valueHtml}</span></div>`;
}

// Indicador: valor grande + rótulo. highlight = valor em accent
function statTile(value, label, highlight = false) {
    return `<div class="stat-tile${highlight ? ' stat-tile--highlight' : ''}"><div class="stat-tile-value">${value}</div><div class="stat-tile-label">${label}</div></div>`;
}

// Passos do pedido em ordem fixa: pendente → em análise → pronto → concluído, mesmo que tenha "regredido".
// "Cancelado" e "Expirado" vêm depois de "Concluído" se o pedido já passou por ele; sem isso, "Cancelado"
// entra no lugar de "Concluído" e, se veio antes de "Pronto", ficam só os passos feitos.
function orderSteps(order) {
    const FLOW = ['pending', 'processing', 'ready', 'completed'];
    const history = [...(order.statusHistory || [])].sort((a, b) => new Date(a.at) - new Date(b.at));
    const last = {};
    history.forEach(h => { last[h.status] = h; });             // vale a marcação mais recente
    const firstReady = history.find(h => h.status === 'ready');
    const status = order.status;
    const reachedReady = !!(last.ready || last.completed) || ['ready', 'completed', 'expired'].includes(status);
    const closed = status === 'cancelled' || status === 'expired';

    let keys = FLOW;
    // um pedido que já foi concluído continua mostrando esse passo antes de "Cancelado"
    if (status === 'cancelled') keys = last.completed ? [...FLOW, 'cancelled']
        : reachedReady ? ['pending', 'processing', 'ready', 'cancelled']
            : ['pending', ...(last.processing ? ['processing'] : []), 'cancelled'];
    if (status === 'expired') keys = last.completed ? [...FLOW, 'expired'] : ['pending', 'processing', 'ready', 'expired'];

    // o que ficou para trás conta como feito, mesmo sem registro
    const furthest = Math.max(...[...history.map(h => h.status), status].map(k => FLOW.indexOf(k)));

    return keys.map(key => {
        const entry = last[key] || null;
        const end = key === 'cancelled' || key === 'expired';
        const current = key === status;
        const state = current && !end && key !== 'completed' ? 'active'
            : (current || entry || closed || FLOW.indexOf(key) < furthest) ? 'done' : 'todo';
        const late = !!(entry && firstReady && (key === 'pending' || key === 'processing') && new Date(entry.at) > new Date(firstReady.at));
        return { key, entry, state, current, late, end };
    });
}

// Stepper do pedido (página do usuário e admin).
// label(passo) troca o rótulo; extra(passo) acrescenta conteúdo abaixo dele.
function stepsHtml(o, { label, extra } = {}) {
    const names = {
        pending: 'requestProgressReceived', processing: 'requestProgressAnalysis', ready: 'requestProgressReady',
        completed: 'requestStatusCompleted', cancelled: 'requestStatusCancelled', expired: 'requestStatusExpired'
    };
    return `<ol class="stepper">${orderSteps(o).map(s => {
        const cls = [s.state, s.late && 'late', s.end && 'cancelled'].filter(Boolean).join(' ');
        const mark = s.end ? icon('close', 12) : s.state === 'done' ? icon('check', 12) : '';
        return `<li class="stepper-step ${cls}"${s.current ? ' aria-current="step"' : ''}>
            <span class="stepper-dot">${mark}</span>
            <span class="stepper-label">${label ? label(s) : t(names[s.key])}</span>
            ${extra ? extra(s) : ''}
        </li>`;
    }).join('')}</ol>`;
}

// Miniatura gerada a partir do ID do item: cor estável por ID, tirada da paleta --chart-* do tema
function itemThumb(item) {
    const id = String(item.id ?? item.label ?? '');
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 6;
    const txt = id.length > 6 ? id.slice(-6) : id;
    return `<span class="thumbnail" style="--c:var(--chart-${h + 1})" aria-hidden="true"><span>${uiEscape(txt)}</span></span>`;
}

// Métodos de pagamento. Logotipos oficiais em /icons/payments/ (ver README da pasta):
//   <nome>.svg       → para fundo claro
//   <nome>-dark.svg  → para fundo escuro
// Se só um dos arquivos existir, ele é usado nos dois temas; se nenhum existir, aparece só o nome.
const PAY_METHODS = {
    pix: { name: 'Pix', logo: '/icons/payments/pix' },
    paypal: { name: 'PayPal', logo: '/icons/payments/paypal' },
};
function payMethodKey(o) {
    return (o.externalPayment || o.paymentExternal === true || o.payment?.provider === 'paypal') ? 'paypal' : 'pix';
}
function methodLogo(key) {
    const m = PAY_METHODS[key];
    return `<span class="payment-logo">
        <img class="payment-logo-light" src="${m.logo}.svg" alt="" onerror="paymentLogoFallback(this)">
        <img class="payment-logo-dark" src="${m.logo}-dark.svg" alt="" onerror="paymentLogoFallback(this)">
    </span>`;
}
function paymentLogoFallback(img) {
    const wrap = img.parentNode;
    img.remove();
    if (wrap && wrap.querySelector('img')) wrap.classList.add('single');
}


// Rodapé fixo dos modais (ações principais: Adicionar à lista, Assistir, Estatísticas…).
// Fica depois do .modal-body, dentro do .modal-content (que é quem rola), e permanece visível na base.
const ModalFoot = {
    el(modal) {
        const content = modal?.querySelector('.modal-content');
        if (!content) return null;
        let foot = content.querySelector(':scope > .modal-foot');
        if (!foot) { foot = document.createElement('div'); foot.className = 'modal-foot'; content.appendChild(foot); }
        return foot;
    },
    // Substitui o conteúdo do rodapé (HTML ou elemento); vazio = rodapé some
    set(modal, content) {
        const foot = this.el(modal);
        if (!foot) return null;
        if (content instanceof Node) foot.replaceChildren(content);
        else foot.innerHTML = content || '';
        return foot;
    },
    clear(modal) { this.set(modal, ''); },
    // Move para o rodapé a linha de botões que os cabeçalhos renderizam (ex.: '#modalScore .score-header-buttons')
    adopt(modal, selector) {
        const row = modal?.querySelector(selector);
        if (row && row.children.length) this.set(modal, row);

    },
};

// Mantém o foco do teclado dentro do modal aberto
document.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const modal = [...document.querySelectorAll('.modal.active')].pop();
    if (!modal) return;
    const items = [...modal.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(el => !el.disabled && el.offsetParent);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (!modal.contains(document.activeElement) || (!e.shiftKey && document.activeElement === last)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
});

// Cartões de partida enquanto a lista carrega (collection e detail)
function cardSkeletons(n = 10) {
    const bar = cls => `<span class="skeleton skeleton--line ${cls}"></span>`;
    const team = `<div class="card-skel-team"><span class="skeleton card-skel-logo"></span>${bar('card-skel-name')}</div>`;
    const card = `<div class="card-skel">${bar('card-skel-title')}<div class="card-skel-rule"></div>${bar('card-skel-date')}${team}${team}${bar('card-skel-badge')}</div>`;
    return `<div class="matches-grid" aria-hidden="true">${card.repeat(n)}</div>`;
}
