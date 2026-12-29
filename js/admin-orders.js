// ── Configuração ───────────────────────────────────────────────────────────
const ADM_CFG = {
    apiBase: CONFIG.REQUEST_API_BASE,
    paymentsBase: CONFIG.PAYMENTS_API_BASE || 'https://payments.limaalef.com',
};

AdmNav.layer('match', () => !!document.querySelector('#modal.active:not(.closing)'), () => MatchModal.close());
AdmNav.layer('ent', () => !!document.querySelector('#ent-modal.active'), () => Ent.closeModal());
AdmNav.layer('banner', () => !document.getElementById('bn-editor').classList.contains('is-hidden'), () => AdminBanners.closeEditor());
const session = Auth.admin;
AdminBanners.init();
AdminBrowse.init();
AdminDownloads.init({
    fetch: (url, options) => admFetch(url, options),
    apiBase: ADM_CFG.apiBase,
    openOrder: id => AdmNav.go('orders', id)
});
AdminUserPricing.init({
    fetch: (url, options) => admFetch(url, options),
    apiBase: ADM_CFG.paymentsBase,
    // usuários que já fizeram pedidos (para sugerir o e-mail)
    users: () => {
        const byEmail = new Map();
        allOrders.forEach(o => {
            const email = (o.user?.email || '').trim().toLowerCase();
            if (!email) return;
            const u = byEmail.get(email) || { email, name: o.user?.name || '', orders: 0 };
            u.orders++;
            byEmail.set(email, u);
        });
        return [...byEmail.values()];
    }
});
let allOrders = [];
let filterStatus = '';
let filterQuery = '';

/* Passos de um pedido (admin e página do usuário).
   Ordem fixa: pendente → em análise → pronto → concluído, mesmo que o pedido tenha "regredido".
   "Cancelado" entra no lugar de "Concluído"; se veio antes de "Pronto", ficam só os passos feitos. */
const OrderSteps = (() => {
    const FLOW = ['pending', 'processing', 'ready', 'completed'];
    const DAY = 86400000;
    const CANCEL_AFTER_DAYS = 15;   // prazo aplicado pelo Worker a pedidos "ready" (checagem de hora em hora)

    function build(order) {
        const history = [...(order.statusHistory || [])].sort((a, b) => new Date(a.at) - new Date(b.at));
        const last = {};
        history.forEach(h => { last[h.status] = h; });             // vale a marcação mais recente
        const firstReady = history.find(h => h.status === 'ready');
        const status = order.status;
        const reachedReady = !!(last.ready || last.completed) || ['ready', 'completed', 'expired'].includes(status);
        const cancelled = status === 'cancelled';

        let keys = FLOW;
        if (cancelled) keys = reachedReady
            ? ['pending', 'processing', 'ready', 'cancelled']
            : ['pending', ...(last.processing ? ['processing'] : []), 'cancelled'];
        if (status === 'expired') keys = last.completed ? [...FLOW, 'expired'] : ['pending', 'processing', 'ready', 'expired'];

        // até onde o pedido já chegou: o que ficou para trás conta como feito, mesmo sem registro
        const furthest = Math.max(...[...history.map(h => h.status), status].map(s => FLOW.indexOf(s)));

        return keys.map(key => {
            const entry = last[key] || null;
            const end = key === 'cancelled' || key === 'expired';
            const state = key === status ? 'current'
                : (entry || cancelled || status === 'expired' || FLOW.indexOf(key) < furthest) ? 'done' : 'todo';
            const late = !!(entry && firstReady && ['pending', 'processing'].includes(key) && new Date(entry.at) > new Date(firstReady.at));
            return { key, entry, state, late, end };
        });
    }

    return { build };
})();


// ── Navegação da sidebar ───────────────────────────────────────────────────
function switchPanel(name) {
    document.querySelectorAll('.adm-panel').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.adm-nav-item').forEach(n => n.classList.remove('active'));
    document.getElementById(`panel-${name}`)?.classList.add('active');
    document.querySelector(`.adm-nav-item[data-panel="${name}"]`)?.classList.add('active');

    if (name === 'mp-settings') {
        loadMpSettings();
        checkHealth();
    }
    if (name === 'banners') AdminBanners.load();
    if (name === 'browse') AdminBrowse.load();
    if (name === 'downloads') AdminDownloads.load();
    if (name === 'user-pricing') AdminUserPricing.load();
    if (name === 'paypal-settings') {
        loadPaypalSettings();
        loadExternalSettings();
    }
}

// ── Auth ───────────────────────────────────────────────────────────────────
document.getElementById('adm-login-google').addEventListener('click', () => {
    session.login({ onSuccess: showDashboard });
});

function admLogout() {
    session.logout(() => {
        document.getElementById('adm-auth').classList.remove('is-hidden');
        document.getElementById('adm-dashboard').classList.add('is-hidden');
    });
}

// Requisição autenticada: expiração/403 encerram a sessão de forma única.
const admFetch = (url, options) => session.fetch(url, options);

function showDashboard() {
    const name = session.user?.name || '';

    document.getElementById('adm-auth').classList.add('is-hidden');
    document.getElementById('adm-dashboard').classList.remove('is-hidden');
    document.getElementById('adm-user-name').textContent = name;

    const initials = name
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    const avatarText = initials.length
        ? (initials[0][0] + initials[initials.length - 1][0]).toUpperCase()
        : '';

    const av = document.getElementById('adm-avatar');
    if (session.user?.picture) {
        av.src = session.user.picture;
    } else {
        av.hidden = true;
        document.getElementById('adm-avatar-initials').textContent = avatarText;
    }

    loadOrders();
    AdmNav.start((panel, id) => {
        switchPanel(panel);
        if (panel === 'orders') { if (id) openOrder(id); else if (admEditorOpen()) leaveOrder(); }
    });
}

// ── Carregar pedidos ───────────────────────────────────────────────────────
async function loadOrders() {
    document.getElementById('adm-loading').classList.remove('is-hidden');
    document.getElementById('adm-empty').classList.add('is-hidden');
    document.getElementById('adm-tbody').innerHTML = '';
    try {
        const res = await admFetch(`${ADM_CFG.apiBase}/admin/orders`);
        if (res.status === 401 || res.status === 403) return; // sessão encerrada pelo Auth
        const d = await res.json();
        allOrders = d.orders || [];
        renderTable(); updateStats();
    } catch (e) { document.getElementById('adm-loading').textContent = '⚠ Erro: ' + e.message; }
}
document.getElementById('adm-refresh').addEventListener('click', loadOrders);

// ── Filtros ────────────────────────────────────────────────────────────────
document.querySelectorAll('.adm-filter-btn').forEach(btn => btn.addEventListener('click', () => {
    document.querySelectorAll('.adm-filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active'); filterStatus = btn.dataset.status; renderTable();
}));
document.getElementById('adm-type').addEventListener('change', renderTable);
document.getElementById('adm-search').addEventListener('input', e => {
    filterQuery = e.target.value.toLowerCase(); renderTable();
});

// ── Render tabela ──────────────────────────────────────────────────────────
function renderTable() {
    const tbody = document.getElementById('adm-tbody');
    document.getElementById('adm-loading').classList.add('is-hidden');
    let orders = allOrders;
    if (filterStatus) orders = orders.filter(o => o.status === filterStatus);
    const type = document.getElementById('adm-type').value;
    if (type) orders = orders.filter(o => (o.items || []).some(it => it.sport === type));
    if (filterQuery) orders = orders.filter(o =>
        o.id.toLowerCase().includes(filterQuery) ||
        (o.user?.name || '').toLowerCase().includes(filterQuery) ||
        (o.user?.email || '').toLowerCase().includes(filterQuery));
    if (!orders.length) {
        tbody.innerHTML = '';
        document.getElementById('adm-empty').classList.remove('is-hidden');
        return;
    }
    document.getElementById('adm-empty').classList.add('is-hidden');
    const now = new Date();
    tbody.innerHTML = orders.map(o => {
        const dt = new Date(o.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
        const total = (o.items || []).length;
        const active = (o.items || []).filter(it =>
            it.link && !it.link.disabled && (!it.link.expiresAt || new Date(it.link.expiresAt) > now)
        ).length;
        const hasAny = (o.items || []).some(it => it.link);
        const linksCell = hasAny
            ? `<span class="fw-700 ${active > 0 ? 'text-success' : 'text-error'}">${active}</span><span class="text-xs text-secondary">/${total}</span>`
            : `<span class="text-secondary">—</span>`;

        // Pagamento
        const pay = o.payment;
        let payCell = `<span class="text-tertiary">—</span>`;
        if (o.externalPayment) {
            payCell = `<span class="status-pill status-pill--success" title="PayPal"><i></i>Pago · Ext.</span>`;
        } else if (o.paymentExternal) {
            payCell = o.paymentAccessGranted
                ? `<span class="status-pill status-pill--success"><i></i>Liberado</span>`
                : `<span class="status-pill status-pill--waiting" title="PayPal"><i></i>Ext. pendente</span>`;
        } else if (pay) {
            const lbl = { approved: 'Pago', pending: 'Aguardando', cancelled: 'Cancelado' }[pay.status] || pay.status;
            payCell = payPill(pay.status, lbl);
        } else if (o.paymentAccessGranted || o.status === 'completed') {
            payCell = `<span class="status-pill status-pill--success"><i></i>Liberado</span>`;
        }

        return `<tr>
            <td class="col-fit"><code class="text-xs text-secondary nowrap">${o.id.replace('ORD-', '')}</code></td>
            <td><div class="fw-600 nowrap">${esc(o.user?.name || '—')}</div></td>
            <td class="col-fit">${statusPill(o.status)}</td>
            <td class="col-fit text-center fw-700 text-accent">${total}</td>
            <td class="col-fit text-center">${linksCell}</td>
            <td class="col-fit text-center">${payCell}</td>
            <td class="col-fit text-sm text-secondary">${dt}</td>
            <td class="col-fit">
                <button class="button button--primary button--small" onclick="AdmNav.go('orders', '${o.id}')">Abrir</button>
                <button type="button" class="button button--danger button--small" aria-label="Apagar pedido" onclick="deleteOrder('${o.id}')">✕</button>
            </td>
        </tr>`;
    }).join('');
}

// Pílulas: fundo neutro, bolinha na cor do tema (estilo compartilhado em ui-components.css)
const ADM_STATUS_KIND = STATUS_KIND;
const ADM_PAY_KIND = { approved: 'success', pending: 'waiting', cancelled: 'error' };
const statusPill = s => pill(ADM_STATUS_KIND[s] || 'off', statusLabel(s));
const payPill = (s, label) => pill(ADM_PAY_KIND[s] || 'off', label);

function statusLabel(s) {
    return { pending: 'Pendente', processing: 'Em análise', ready: 'Pronto', completed: 'Concluído', expired: 'Expirado', cancelled: 'Cancelado' }[s] || s;
}
function updateStats() {
    const c = s => allOrders.filter(o => o.status === s).length;
    document.getElementById('st-total').textContent = allOrders.length;
    document.getElementById('st-pending').textContent = c('pending');
    document.getElementById('st-processing').textContent = c('processing');
    document.getElementById('st-ready').textContent = c('ready');
    document.getElementById('st-completed').textContent = c('completed');
    document.getElementById('st-expired').textContent = c('expired');
}

// ── Modal do pedido ────────────────────────────────────────────────────────
const admEditor = () => document.getElementById('adm-editor');
const admEditorOpen = () => !admEditor().classList.contains('is-hidden');

function showOrderView(on) {
    document.getElementById('adm-list-view').classList.toggle('is-hidden', on);
    admEditor().classList.toggle('is-hidden', !on);
}

// Abre o pedido na própria página. Chamado de novo após cada gravação: atualiza no lugar, sem pular a tela.
async function openOrder(id) {
    const refresh = admEditorOpen() && admCurrentOrder?.id === id;
    const body = document.getElementById('adm-editor-body');
    if (!refresh) {
        document.getElementById('adm-editor-title').textContent = id;
        document.getElementById('adm-editor-pill').innerHTML = '';
        body.innerHTML = '<div class="status-message">Buscando pedido...</div>';
        showOrderView(true);
        window.scrollTo(0, 0);
    }
    const y = window.scrollY;
    try {
        const res = await admFetch(`${ADM_CFG.apiBase}/orders/${id}/admin`);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const order = await res.json();
        admCurrentOrder = order;
        document.getElementById('adm-editor-title').textContent = order.id;
        document.getElementById('adm-editor-pill').innerHTML = statusPill(order.status);
        body.innerHTML = buildOrderDetail(order);
        if (refresh) window.scrollTo(0, y);

        // Calcula e exibe o valor padrão (base × itens) de cada método
        amtInit(order, 'pix');
        amtInit(order, 'ext');
    } catch (e) {
        body.innerHTML = `<div class="status-message">⚠ Não foi possível carregar o pedido: ${esc(e.message)}</div>`;
    }
}

// Volta um nível (o "voltar" do navegador faz o mesmo)
function closeOrder() { AdmNav.up(); }
function leaveOrder() {
    admCurrentOrder = null;
    showOrderView(false);
    window.scrollTo(0, 0);
}

// ── Detalhes do jogo (por id) + dados coletados no pedido ─────────────────
const ADM_SPORT_LABEL = { football: 'Futebol', multisport: 'Outros esportes', motor: 'Automobilismo', carnaval: 'Carnaval', entertainment: 'Programas' };

function buildRequestSection(order, item) {
    const link = item.link;
    const now = new Date();
    let linkText = 'Sem link';
    if (link) {
        const expired = link.expiresAt && new Date(link.expiresAt) < now;
        linkText = link.disabled ? 'Pausado'
            : expired ? 'Expirado'
                : link.expiresAt ? 'Ativo até ' + new Date(link.expiresAt).toLocaleString('pt-BR')
                    : 'Ativo, sem expiração';
    }
    // Tudo isto veio do navegador do usuário: escapa antes de montar HTML.
    const rows = [
        { label: 'Pedido', value: esc(order.id) },
        { label: 'ID solicitado', value: esc(item.id) },
        { label: '', value: esc(ADM_SPORT_LABEL[item.sport] || item.sport), noNewLine: true },
        { label: 'Evento', value: esc(item.meta) },
        { label: '', value: esc(item.label), noNewLine: true },
        { label: 'Data', value: esc(item.date) },
        { label: 'Emissora', value: esc(item.station) },
        { label: 'Link entregue', value: esc(linkText) },
    ];
    return `<div class="modal-division" style="margin-bottom:var(--sp-4)">${Elements.section('Dados coletados no pedido', Elements.setDetailList(rows))}</div>`;
}

function openItemDetails(idx) {
    const item = admCurrentOrder?.items?.[idx];
    if (!item?.id) { Utils.showNotification('Este item não tem ID.', 'warning'); return; }
    if (item.sport === 'entertainment') {
        Ent.openContent(item.id, buildRequestSection(admCurrentOrder, item))
            .catch(e => Utils.showNotification('Não foi possível abrir o item: ' + e.message, 'error'));
        return;
    }
    const sport = Utils.VALID_SPORTS.includes(item.sport) ? item.sport : 'football';
    MatchModal.fetchAndShow(item.id, sport, { requestHtml: buildRequestSection(admCurrentOrder, item) });
}

// Escape volta para a lista (se o modal do jogo estiver aberto, ele fecha primeiro e o Escape é dele)
document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (document.querySelector('.modal.active')) return;
    if (admEditorOpen() && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) closeOrder();
});

// ── Render detalhe do pedido ───────────────────────────────────────────────
// Dados de pagamento de QUALQUER fonte: Pix via Mercado Pago, PayPal automático ou PayPal registrado manualmente
function buildPaymentData(o) {
    const pay = o.payment, ep = o.externalPayment;
    const payLabels = { approved: 'Pago', pending: 'Aguardando pagamento', cancelled: 'Cancelado' };
    const blocks = [];

    // Pagamento da integração. PayPal aprovado já vem consolidado em externalPayment (evita duplicar).
    if (pay && !(pay.provider === 'paypal' && pay.status === 'approved' && ep)) {
        const pp = pay.provider === 'paypal';
        blocks.push({
            method: pp ? 'PayPal' : 'Pix via Mercado Pago',
            status: pay.status, paidAt: pay.paidAt,
            amount: pay.amount, currency: pay.currency,
            idLabel: pp ? 'ID PayPal' : 'ID MP',
            id: pp ? (pay.captureId || pay.paypalOrderId) : pay.mpPaymentId,
            cancelLabel: pay.status === 'pending' ? (pp ? '✕ Cancelar pagamento' : '✕ Cancelar Pix') : null,
        });
    }
    if (ep) {
        blocks.push({
            method: ep.recordedBy === 'paypal:auto' ? 'PayPal' : 'PayPal (registro manual)',
            status: 'approved', paidAt: ep.paidAt,
            amount: ep.amount, currency: ep.currency,
            idLabel: 'ID da transação', id: ep.reference,
        });
    }
    if (!blocks.length) return '';

    return `
    <div class="adm-sub-title">Dados de pagamento</div>
    ${blocks.map(b => `
    <div class="detail-list mb-4">
        <div class="detail-list-item">
            <span class="detail-list-label">Método</span>
            <span class="detail-list-value">${esc(b.method)}</span>
        </div>
        <div class="detail-list-item">
            <span class="detail-list-label">Status do pagamento</span>
            <span class="detail-list-value">
                ${payPill(b.status, payLabels[b.status] || esc(b.status))}
            </span>
        </div>
        ${(b.amount != null && b.currency) ? `
        <div class="detail-list-item">
            <span class="detail-list-label">Valor</span>
            <span class="detail-list-value">${extMoney(b.amount, b.currency)}</span>
        </div>` : ''}
        ${b.paidAt ? `
        <div class="detail-list-item">
            <span class="detail-list-label">Pago em</span>
            <span class="detail-list-value">${new Date(b.paidAt).toLocaleString('pt-BR')}</span>
        </div>` : ''}
        <div class="detail-list-item">
            <span class="detail-list-label">${esc(b.idLabel)}</span>
            <span class="detail-list-value mono text-xs">${esc(b.id || '—')}</span>
        </div>
        ${b.cancelLabel ? `
        <div class="detail-list-item">
            <span class="detail-list-label"></span>
            <span class="detail-list-value adm-row-actions row-wrap row-wrap--end">
                <button type="button" class="button button--danger button--small" id="cancel-pay-btn-${o.id}"
                    onclick="cancelPayment('${o.id}', this)">${b.cancelLabel}</button>
            </span>
        </div>` : ''}
    </div>`).join('')}`;
}

// ── Pagamento: peças compartilhadas (Pix/Mercado Pago e PayPal) ───────────
const kvRow = (label, value, cls = '') =>
    `<div class="detail-list-item ${cls}"><span class="detail-list-label">${label}</span><span class="detail-list-value">${value}</span></div>`;

function toggleRow({ key, id, label, on, onText, offText, handler, title }) {
    return kvRow(label, `
        <span class="adm-toggle-label">
            <span class="text-sm text-secondary" id="${key}-label-${id}">${on ? onText : offText}</span>
            <button type="button" role="switch" aria-checked="${on}" aria-label="${esc(label)}" title="${esc(title)}"
                class="adm-toggle ${on ? 'on' : ''}" id="${key}-toggle-${id}" onclick="${handler}('${id}', this)">
                <span class="adm-toggle-knob"></span>
            </button>
        </span>`);
}

// Os dois métodos usam o mesmo bloco; só mudam a moeda (fixa em BRL no Pix, editável no PayPal),
// de onde vem o valor padrão e o campo gravado no pedido.
const AMT = {
    pix: { editCur: false, allowZero: true, settings: 'payment-settings', hintBase: 'Mercado Pago' },
    ext: { editCur: true, allowZero: false, settings: 'external-settings', hintBase: 'PayPal' },
};
const AMT_CUR_RE = /^[A-Z]{3}$/;
const amtState = { pix: null, ext: null };
const amtId = (kind, f) => `amt-${kind}-${f}`;
const amtEl = (kind, f) => document.getElementById(amtId(kind, f));
const amtNum = (kind, f) => { const v = amtEl(kind, f)?.value ?? ''; return v === '' ? null : parseFloat(v); };
const amtFix = v => Number(v || 0).toFixed(2);
const amtCur = kind => AMT[kind].editCur ? (amtEl(kind, 'cur')?.value || '').trim().toUpperCase() : 'BRL';
// Valor bruto a cobrar para que, descontada a taxa de processamento, sobre o valor base
const grossFrom = (base, feePct) => { const r = feePct / 100; return Math.round((r >= 1 ? base : base / (1 - r)) * 100) / 100; };

function amtLoadState(o) {
    const num = v => (v === '' || v == null || isNaN(parseFloat(v))) ? null : parseFloat(v);
    const ds = o.externalDue || null;
    // discountSaved: o pedido tem desconto próprio (mesmo 0); senão vale o desconto padrão do usuário
    amtState.pix = {
        saved: num(o.paymentAmount), savedCur: 'BRL', discount: num(o.paymentDiscount) || 0, discountSaved: o.paymentDiscount != null,
        def: null, defCur: 'BRL', userDefault: false
    };
    amtState.ext = {
        saved: ds ? num(ds.amount) : null, savedCur: ds?.currency || null, discount: num(ds?.discount) || 0, discountSaved: !!ds,
        def: null, defCur: o.externalDueEffective?.currency || 'USD', userDefault: false
    };
}

function amountBlockHtml(o, kind) {
    const c = AMT[kind], st = amtState[kind], n = (o.items || []).length;
    const cur0 = c.editCur ? (st.savedCur || st.defCur) : 'BRL';
    const oninput = `oninput="amtRender('${kind}')"`;
    const curField = c.editCur
        ? `<input class="field field--amount field--currency" id="${amtId(kind, 'cur')}" list="ext-currencies" maxlength="3" placeholder="USD"
               value="${esc(cur0)}" autocomplete="off" ${oninput}
               title="Moeda (código ISO: USD, EUR, BRL...). O valor não é convertido automaticamente.">`
        : `<span class="adm-amount-prefix">R$</span>`;
    const discPrefix = `<span class="adm-amount-prefix" id="${amtId(kind, 'discprefix')}">${c.editCur ? esc(cur0) : 'R$'}</span>`;
    return `
    <div class="detail-list">
        ${kvRow('Valor aplicado', `<span class="adm-amount-status" id="${amtId(kind, 'applied')}"></span>`)}
        ${kvRow(`Valor padrão (base × ${n} ${n === 1 ? 'item' : 'itens'})`, `<span id="${amtId(kind, 'default')}">calculando...</span>`)}
        ${kvRow('Valor personalizado', `<div class="adm-amount-wrap">${curField}
            <input class="field field--amount" id="${amtId(kind, 'amount')}" type="number" min="0" step="0.01" inputmode="decimal"
                placeholder="padrão" value="${st.saved != null ? esc(String(st.saved)) : ''}" ${oninput}
                title="Valor antes do desconto. Deixe o valor padrão para usar base × itens"></div>`)}
        ${kvRow('Desconto', `<div class="adm-amount-wrap">${discPrefix}
            <input class="field field--amount" id="${amtId(kind, 'discount')}" type="number" min="0" step="0.01" inputmode="decimal"
                placeholder="0,00" value="${st.discount > 0 ? st.discount.toFixed(2) : ''}" ${oninput}
                title="Valor abatido do total a pagar"></div>`)}
        ${kvRow('Total a pagar', `<strong id="${amtId(kind, 'total')}">—</strong>`, 'adm-total-row')}
        <div class="detail-list-item adm-msg-row">
            <span class="detail-list-label"><span class="adm-amount-msg" id="${amtId(kind, 'msg')}" role="status" aria-live="polite"></span></span>
            <span class="detail-list-value adm-row-actions row-wrap row-wrap--end">
                <button type="button" class="button button--primary button--small" onclick="amtSave('${o.id}', '${kind}', this)">Salvar valor</button>
            </span>
        </div>
    </div>`;
}

function buildOrderDetail(o) {
    const now = new Date();
    const items = o.items || [];
    const total = items.length;
    const active = items.filter(it =>
        it.link && !it.link.disabled && (!it.link.expiresAt || new Date(it.link.expiresAt) > now)
    ).length;

    const itemsHtml = items.map((item, idx) => {
        const link = item.link;
        const adminUrl = link ? (link.proxyUrl || '#') : null;
        const expired = link && link.expiresAt && new Date(link.expiresAt) < now;
        const disabled = link?.disabled;
        const url = link ? (link.url || '#') : null;
        const expText = !link ? '' : (link.expiresAt
            ? (expired ? 'Expirado' : '') + ' ' + new Date(link.expiresAt).toLocaleString('pt-BR')
            : '∞ Sem expiração');

        const linkRow = link
            ? `<div class="adm-item-link-row">
                <span class="adm-item-link-exp ${expired ? 'expired' : ''}">${expText}</span>
                ${disabled ? '<span class="status-pill status-pill--off text-xs"><i></i>OFF</span>' : ''}
                ${adminUrl ? `<a href="${adminUrl}" class="button button--small">
                    Download
                </a>` : ''}
                <button type="button" class="button button--small"
                    onclick="toggleItemLink('${o.id}',${idx},${disabled ? 'true' : 'false'})">
                    ${disabled ? 'Ligar' : 'Pausar'}
                </button>
                <button type="button" class="button button--danger button--small" aria-label="Remover link" onclick="removeItemLink('${o.id}',${idx})">✕</button>
               </div>`
            : `<div class="adm-item-no-link">Sem link</div>`;

        return `
        <div class="adm-item" id="adm-item-${idx}">
            <div class="adm-item-header">
                <div>
                    <div class="adm-item-label">${item.id
                ? `<button type="button" class="adm-item-name" title="Ver detalhes do item" onclick="openItemDetails(${idx})">${esc(item.label)}</button>`
                : esc(item.label)}${item.station ? ' · ' + esc(item.station) : ''}</div>
                    <div class="adm-item-meta">${esc(item.meta || '')}${item.date ? ' · ' + esc(item.date) : ''}</div>
                </div>
                <div>
                    ${linkRow}
                </div>
            </div>
            <div class="adm-item-fields">
                <input class="field" id="lnk-url-${idx}" placeholder="https://..." aria-label="URL do link" value="${esc(link?.url || '')}">
                <select class="field field--end-aligned field--select" id="lnk-expiry-${idx}" aria-label="Expiração">
                    ${link?.expiresAt ? '<option value="keep" selected>Manter atual</option>' : ''}
                    <option value="0" ${link?.expiresAt ? '' : 'selected'}>Sem expiração</option>
                    <option value="168">7 dias</option>
                    <option value="360">15 dias</option>
                    <option value="720">30 dias</option>
                    <option value="1440">60 dias</option>
                    <option value="2160">90 dias</option>
                </select>
                <button type="button" class="button button--primary button--small" onclick="saveItemLink('${o.id}',${idx}, this)">Salvar link</button>
            </div>
        </div>`;
    }).join('') || `<div class="text-secondary text-mdm">Nenhum item.</div>`;

    const bulkHtml = total > 0 ? `
        <div class="adm-links-bulk">
            <div class="adm-links-bulk-info">
                <strong class="${active > 0 ? 'text-success' : 'text-error'}">${active}</strong>
                de ${total} link(s) ativo(s)
            </div>
            <div class="adm-bulk-actions row-wrap row-wrap--loose">
                <button type="button" class="button button--small" onclick="disableAllLinks('${o.id}')">Desativar todos</button>
                <button type="button" class="button button--small" onclick="toggleActivatePanel()">Ativar todos...</button>
            </div>
        </div>
        <div class="adm-expiry-inline" id="activate-panel">
            <label>Novo prazo:</label>
            <select class="field" id="activate-expiry">
                <option value="168">7 dias</option>
                <option value="360">15 dias</option>
                <option value="720" selected>30 dias</option>
                <option value="1440">60 dias</option>
                <option value="2160">90 dias</option>
                <option value="0">Sem expiração</option>
            </select>
            <button type="button" class="button" onclick="activateAllLinks('${o.id}')">Confirmar</button>
            <button type="button" class="button" onclick="toggleActivatePanel()">Cancelar</button>
        </div>` : '';

    // ── Pagamento ──
    const granted = !!o.paymentAccessGranted;
    const external = !!o.paymentExternal;
    const ep = o.externalPayment || null;
    const autoPaid = ep?.recordedBy === 'paypal:auto';   // identificado automaticamente → sem formulário manual
    const due = o.externalDueEffective || null;   // valor aplicado (personalizado ou padrão) — pré-preenche o registro
    amtLoadState(o);
    const toLocalInput = iso => {
        const d = iso ? new Date(iso) : new Date();
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 16);
    };

    // Registro manual do pagamento externo (PayPal)
    const recordHtml = `
                    <div class="adm-sub-title">Pagamento externo (PayPal)</div>
                    <div class="detail-list mb-4">
                        <div class="detail-list-item">
                            <span class="detail-list-label">Status</span>
                            <span class="detail-list-value">
                                ${ep ? `<span class="status-pill status-pill--success"><i></i>Pago</span>` : `<span class="status-pill status-pill--waiting"><i></i>Aguardando registro</span>`}
                            </span>
                        </div>
                        <div class="detail-list-item">
                            <span class="detail-list-label">Moeda</span>
                            <span class="detail-list-value">
                                <input class="field field--amount" id="ext-currency" list="ext-currencies" maxlength="3"
                                    placeholder="USD" value="${esc(ep?.currency || due?.currency || '')}" autocomplete="off"
                                    style="text-transform:uppercase">
                            </span>
                        </div>
                        <div class="detail-list-item">
                            <span class="detail-list-label">Valor recebido</span>
                            <span class="detail-list-value">
                                <input class="field field--amount" id="ext-amount" type="number" min="0" step="0.01"
                                    inputmode="decimal" placeholder="0,00" value="${ep ? esc(String(ep.amount)) : (due ? esc(String(due.amount)) : '')}">
                            </span>
                        </div>
                        <div class="detail-list-item">
                            <span class="detail-list-label">Data e hora do pagamento</span>
                            <span class="detail-list-value">
                                <input class="field field--amount" id="ext-paid-at" type="datetime-local"
                                    style="width:auto" value="${toLocalInput(ep?.paidAt)}">
                            </span>
                        </div>
                        <div class="detail-list-item">
                            <span class="detail-list-label">ID da transação (opcional)</span>
                            <span class="detail-list-value">
                                <input class="field field--amount" id="ext-ref" type="text" maxlength="100"
                                    style="width:180px" value="${esc(ep?.reference || '')}">
                            </span>
                        </div>
                        ${ep ? `
                        <div class="detail-list-item">
                            <span class="detail-list-label text-tertiary">Registrado em</span>
                            <span class="detail-list-value text-xs text-secondary">
                                ${new Date(ep.recordedAt).toLocaleString('pt-BR')}${ep.recordedBy ? ' · ' + esc(ep.recordedBy) : ''}
                            </span>
                        </div>` : ''}
                        <div class="detail-list-item adm-msg-row">
                            <span class="detail-list-label">
                                <span class="adm-amount-msg" id="ext-msg-${o.id}" role="status" aria-live="polite"></span>
                            </span>
                            <span class="detail-list-value adm-row-actions row-wrap row-wrap--end">
                                ${ep ? `<button type="button" class="button button--danger button--small"
                                    onclick="clearExternalPayment('${o.id}', this)">Remover registro</button>` : ''}
                                <button type="button" class="button button--primary button--small"
                                    onclick="saveExternalPayment('${o.id}', this)">${ep ? 'Atualizar pagamento' : 'Registrar pagamento'}</button>
                            </span>
                        </div>
                    </div>
`;

    // Coluna 1: formas de pagamento e o que já foi pago
    const paymentHtml = `
    <div class="adm-sec">
        <div class="block-title">Pagamento</div>
        <div class="adm-payment-section">
            <div class="detail-list">
                ${toggleRow({
        key: 'access-grant', id: o.id, label: 'Acesso manual', on: granted, onText: 'Liberado', offText: 'Requer pagamento',
        handler: 'toggleAccessGrant', title: 'Liberar acesso sem exigir pagamento'
    })}
                ${toggleRow({
        key: 'external', id: o.id, label: 'Pagamento externo (PayPal)', on: external, onText: 'Ativo', offText: 'Desativado',
        handler: 'toggleExternal', title: 'O pagamento é feito fora da integração (PayPal) e registrado manualmente'
    })}
            </div>
            <div id="ext-block-${o.id}" class="${external ? '' : 'is-hidden'}">${autoPaid ? '' : recordHtml}</div>
            ${buildPaymentData(o)}
        </div>
    </div>`;

    // Coluna 2: valor cobrado. Mesmos campos (valor, desconto, total) para Pix e PayPal.
    const amountHtml = `
    <div class="adm-sec">
        <div class="block-title">Valor do pedido</div>
        <div id="order-access-note-${o.id}" class="adm-access-note ${granted ? '' : 'is-hidden'}">
            Acesso liberado sem cobrança: nenhum valor será exigido neste pedido.
        </div>
        <div id="order-amount-block-${o.id}" class="${(granted || external) ? 'is-hidden' : ''}">${amountBlockHtml(o, 'pix')}</div>
        <div id="ext-due-block-${o.id}" class="${external ? '' : 'is-hidden'}">${amountBlockHtml(o, 'ext')}</div>
    </div>`;

    return `
    <div class="adm-editor-body-grid">
    <div class="adm-col">
    <div class="adm-sec">
        <div class="block-title">Usuário e status</div>
        <div>
            <div class="detail-list">
                <div class="detail-list-item">
                    <span class="detail-list-label">Nome</span>
                    <span class="detail-list-value">${esc(o.user?.name || '—')}</span>
                </div>
                <div class="detail-list-item">
                    <span class="detail-list-label">E-mail</span>
                    <span class="detail-list-value">${esc(o.user?.email || '—')}</span>
                </div>
                <div class="detail-list-item">
                    <span class="detail-list-label">Contato</span>
                    <span class="detail-list-value">${esc(o.contact?.channel || '—')}: ${esc(o.contact?.value || '')}</span>
                </div>
                <div class="detail-list-item">
                    <span class="detail-list-label">Status</span>
                    <span class="detail-list-value">
                        <select id="order-status-sel" class="field field--end-aligned field--select">
                            ${['pending', 'processing', 'ready', 'completed', 'expired', 'cancelled'].map(s =>
        `<option value="${s}" ${o.status === s ? 'selected' : ''}>${statusLabel(s)}</option>`).join('')}
                        </select>
                    </span>
                </div>
                ${o.notes ? `<div class="detail-list-item">
                    <span class="detail-list-label">Obs</span>
                    <span class="detail-list-value">${esc(o.notes)}</span>
                </div>` : ''}
            </div>
        </div>
    </div>

    ${paymentHtml}
    </div>
    <div class="adm-col">
    ${amountHtml}
    </div>
    </div>

    ${timelineHtml(o)}
    
    <div class="adm-sec">
        <div class="block-title">Itens e links <span class="counter">${total}</span></div>
        ${bulkHtml}
        <div class="adm-items-list">${itemsHtml}</div>
    </div>

    <div class="adm-editor-actions">
        <button type="button" class="button" onclick="closeOrder()">Voltar</button>
        <button type="button" class="button button--primary" onclick="saveStatus('${o.id}', this)">Salvar status</button>
    </div>`;
}

// ── Linha do tempo de status e e-mails ────────────────────────────────────
const TL_MAIL_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="3" width="13" height="10" rx="2"/><path d="m2 4.500 6 4.500 6-4.500"/></svg>';
const fullDate = v => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// "há 5 minutos" nas primeiras 24 horas; depois, data e hora
function whenText(at) {
    const min = Math.floor((Date.now() - new Date(at)) / 60000);
    if (min >= 24 * 60 || min < 0) return fullDate(at);
    if (min < 1) return 'agora';
    const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'always' });
    return min < 60 ? rtf.format(-min, 'minute') : rtf.format(-Math.floor(min / 60), 'hour');
}
setInterval(() => document.querySelectorAll('[data-when]').forEach(el => { el.textContent = whenText(el.dataset.when); }), 60000);

function mailHtml(mail) {
    if (!mail) return '';
    // mostra só o estágio mais avançado
    const [state, label] = mail.clicked ? ['clicked', 'Clicado'] : mail.opened ? ['opened', 'Aberto']
        : mail.delivered ? ['delivered', 'Entregue'] : mail.sent ? ['sent', 'Enviado'] : ['failed', 'Falha no envio'];
    const tip = mail.at ? `${mail.sent ? 'Enviado' : 'Tentativa'} em ${fullDate(mail.at)}` : 'Sem data de envio';
    return `<span class="tl-mail tl-mail--${state}" tabindex="0" data-tip="${esc(tip)}" aria-label="E-mail: ${label}. ${esc(tip)}">${TL_MAIL_ICON}${label}</span>`;
}

function timelineHtml(order) {
    return `<div class="adm-sec">
        <div class="block-title">Andamento</div>
        <ol class="tl">${OrderSteps.build(order).map(s => `
            <li class="tl-step tl-${s.state}${s.late ? ' tl-late' : ''}${s.end ? ' tl-end' : ''}"${s.state === 'current' ? ' aria-current="step"' : ''}>
                <span class="tl-dot" aria-hidden="true"></span>
                <span class="tl-label">${statusLabel(s.key)}</span>
                ${s.entry ? `<span class="tl-when" data-when="${esc(s.entry.at)}" title="${fullDate(s.entry.at)}">${whenText(s.entry.at)}</span>` : ''}
                ${mailHtml(s.entry?.mail)}
            </li>`).join('')}
        </ol>
    </div>`;
}

// ── Valor do pedido (Pix/Mercado Pago e PayPal) ───────────────────────────
let admCurrentOrder = null;
const notify = (message, type = 'error') => Utils.showNotification(message, type);

function amtMsg(kind, text, cls = '') {
    const el = amtEl(kind, 'msg');
    if (!el) return;
    el.textContent = text;
    el.className = 'adm-amount-msg' + (cls ? ' ' + cls : '');
}

// Busca o valor base e a taxa configurados e calcula o valor padrão (base × itens)
async function amtInit(order, kind) {
    const c = AMT[kind], st = amtState[kind];
    const defEl = amtEl(kind, 'default');
    if (!defEl) return;
    try {
        const email = (order.user?.email || '').trim().toLowerCase();
        const [res, upData] = await Promise.all([
            admFetch(`${ADM_CFG.paymentsBase}/admin/${c.settings}`),
            email ? admFetch(`${ADM_CFG.paymentsBase}/admin/user-pricing/${encodeURIComponent(email)}`).then(r => r.ok ? r.json() : null).catch(() => null) : null
        ]);
        const data = await res.json();
        // valores padrão do usuário (Valores por usuário) sobrepõem o valor base e a moeda globais
        const up = upData?.pricing?.[kind === 'pix' ? 'mp' : 'paypal'] || null;
        const userBase = parseFloat(up?.base_amount) || 0;
        // o desconto do usuário é por item: no pedido vale desconto × quantidade de itens
        const userDisc = Math.round((parseFloat(up?.discount) || 0) * ((order.items || []).length || 1) * 100) / 100;
        const base = userBase > 0 ? userBase : (parseFloat(data.base_amount) || 0);
        st.userDefault = !!(userBase > 0 || userDisc > 0 || (c.editCur && up?.currency));
        if (!st.discountSaved && st.saved === null && userDisc > 0) {
            st.discount = userDisc;
            const discInput = amtEl(kind, 'discount');
            if (discInput) discInput.value = userDisc.toFixed(2);
        }
        if (c.editCur) {
            st.defCur = up?.currency || data.currency || 'USD';
            const curInput = amtEl(kind, 'cur');
            if (st.saved === null && curInput) curInput.value = st.defCur;
        }
        const n = (order.items || []).length || 1;
        if (base <= 0) {
            defEl.textContent = 'não configurado'; st.def = null;
        } else {
            st.def = Math.round(base * n * 100) / 100;   // sem taxa: ela é calculada na cobrança
            defEl.textContent = extMoney(st.def, st.defCur) + (st.userDefault ? ' · valor do usuário' : '');
            const input = amtEl(kind, 'amount');
            if (st.saved === null && input) input.value = st.def.toFixed(2);   // pré-preenche com o padrão
        }
    } catch {
        defEl.textContent = '—';
    }
    amtRender(kind);
}

// Mostra SEMPRE qual valor está valendo, o total já com desconto e se há alteração não salva.
function amtRender(kind) {
    const c = AMT[kind], st = amtState[kind];
    const appliedEl = amtEl(kind, 'applied');
    if (!appliedEl) return;
    const cur = amtCur(kind);
    const curOk = !c.editCur || AMT_CUR_RE.test(cur);
    if (c.editCur && curOk) { const dp = amtEl(kind, 'discprefix'); if (dp) dp.textContent = cur; }

    const typed = amtNum(kind, 'amount');
    const disc = amtNum(kind, 'discount') || 0;
    const effective = st.saved ?? st.def;
    const effCur = st.saved !== null ? (st.savedCur || st.defCur) : st.defCur;
    const hasTyped = typed !== null && !isNaN(typed);
    const base = hasTyped ? typed : effective;
    const money = v => extMoney(v, curOk ? cur : effCur);
    const total = base === null ? null : Math.max(0, base - disc);

    const totalEl = amtEl(kind, 'total');
    if (totalEl) totalEl.textContent = total === null ? '—' : money(total);

    const dirty = (hasTyped && (effective === null || amtFix(typed) !== amtFix(effective)))
        || (c.editCur && curOk && cur !== effCur)
        || amtFix(disc) !== amtFix(st.discount);
    let pill, hint = '';
    if (!curOk) {
        pill = `<span class="status-pill status-pill--error"><i></i>Moeda inválida</span>`;
        hint = 'Use o código ISO de 3 letras (ex.: USD, EUR, BRL)';
    } else if (base !== null && disc > base) {
        pill = `<span class="status-pill status-pill--error"><i></i>Desconto maior que o valor</span>`;
    } else if (dirty && base !== null) {
        pill = `<span class="status-pill status-pill--waiting"><i></i>Alteração não salva · ${money(total)}</span>`;
        if (c.editCur && cur !== effCur) hint = 'Moeda alterada — o valor não é convertido automaticamente';
    } else if (st.saved !== null) {
        pill = `<span class="status-pill status-pill--success"><i></i>Salvo · ${money(Math.max(0, st.saved - st.discount))}</span>`;
        hint = 'Valor personalizado' + (st.discount > 0 ? ` · desconto de ${money(st.discount)}` : '');
    } else if (st.def !== null && st.def > 0) {
        pill = `<span class="status-pill"><i></i>Padrão · ${money(Math.max(0, st.def - st.discount))}</span>`;
        hint = st.userDefault ? 'Valores padrão deste usuário (Valores por usuário)' : 'Nenhum valor personalizado salvo';
    } else {
        pill = `<span class="status-pill status-pill--error"><i></i>Nenhum valor definido</span>`;
        hint = `Configure o valor base em ${c.hintBase}`;
    }
    appliedEl.innerHTML = pill + (hint ? `<span class="text-xs text-tertiary">${hint}</span>` : '');
}

// Grava valor + desconto. Pix: paymentAmount/paymentDiscount. PayPal: externalDue {amount, currency, discount}
// (valor personalizado vazio e sem desconto no PayPal = volta ao padrão).
async function amtSave(orderId, kind, btn) {
    const c = AMT[kind], st = amtState[kind];
    const cur = amtCur(kind);
    amtMsg(kind, '');
    if (c.editCur && !AMT_CUR_RE.test(cur)) return amtMsg(kind, 'Moeda inválida: use o código ISO de 3 letras (ex.: USD, EUR, BRL).', 'err');

    const discRaw = amtNum(kind, 'discount');
    const disc = discRaw === null ? 0 : discRaw;
    if (isNaN(disc) || disc < 0) return amtMsg(kind, 'Informe um desconto válido (0 ou maior).', 'err');

    let amount = amtNum(kind, 'amount');
    const reset = c.editCur && amount === null && disc === 0;
    if (!reset) {
        if (amount === null && c.editCur && st.def !== null) amount = st.def;
        if (amount === null || isNaN(amount) || amount < 0 || (!c.allowZero && amount <= 0))
            return amtMsg(kind, c.allowZero ? 'Informe um valor válido (0 ou maior).' : 'Informe um valor maior que zero.', 'err');
        if (disc > amount) return amtMsg(kind, 'O desconto não pode ser maior que o valor.', 'err');
    }
    const body = kind === 'pix'
        ? { paymentAmount: amount, paymentDiscount: disc }
        : { externalDue: reset ? null : { amount, currency: cur, discount: disc } };

    const label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Salvando...';
    try {
        const r = await putOrder(orderId, body);
        if (!r.ok) return amtMsg(kind, r.data.error || `Não foi possível salvar (HTTP ${r.status}).`, 'err');
        notify(reset ? 'Voltou ao valor padrão.' : `Valor salvo: ${extMoney(Math.max(0, amount - disc), cur)}`, 'success');
        if (kind === 'pix') {
            st.saved = amount; st.discount = disc;
            amtRender(kind);
            amtMsg(kind, `Valor salvo: ${extMoney(Math.max(0, amount - disc), cur)}`, 'ok');
        } else {
            openOrder(orderId);
        }
        loadOrders();
    } catch (e) {
        amtMsg(kind, 'Falha de conexão: ' + e.message, 'err');
    } finally {
        btn.disabled = false; btn.textContent = label;
    }
}

// ── Operações de link ─────────────────────────────────────────────────────
async function saveItemLink(orderId, itemIdx, btn) {
    const url = document.getElementById(`lnk-url-${itemIdx}`)?.value.trim();
    const gdriveEl = document.getElementById(`lnk-gdrive-${itemIdx}`);
    const gdrive = gdriveEl?.value.trim();
    const expSel = document.getElementById(`lnk-expiry-${itemIdx}`)?.value ?? '0';
    if (!url && !gdrive) { notify('Informe a URL ou o ID do arquivo no Google Drive.', 'warning'); return; }

    // Expiração é independente do estado ligado/pausado: "Sem expiração" (0) = link que não vence, NÃO desativado.
    // O estado (disabled) nunca é enviado aqui; só o botão Pausar/Ligar muda isso.
    const body = { url: url || null };
    if (gdriveEl) body.gdrive_id = gdrive || null;                       // sem campo na tela, preserva o existente
    if (expSel !== 'keep') body.expiry_hours = Math.max(0, parseInt(expSel) || 0);   // 0 = sem expiração
    btn.disabled = true; btn.textContent = 'Salvando...';
    const res = await admFetch(`${ADM_CFG.apiBase}/orders/${orderId}/item/${itemIdx}/link`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const data = await res.json();
    if (data.success) { notify('Link salvo.', 'success'); openOrder(orderId); loadOrders(); }
    else { notify(data.error || 'Erro ao salvar o link.'); btn.disabled = false; btn.textContent = 'Salvar link'; }
}

// enable = estado DESEJADO (true = ligar/ativar o compartilhamento, false = pausar)
async function toggleItemLink(orderId, itemIdx, enable) {
    const res = await admFetch(`${ADM_CFG.apiBase}/orders/${orderId}/item/${itemIdx}/link`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ disabled: !enable }),
    });
    if (!res.ok) { const d = await res.json().catch(() => ({})); notify(d.error || `Erro ao ${enable ? 'ligar' : 'pausar'} o link.`); return; }
    openOrder(orderId); loadOrders();
}

async function removeItemLink(orderId, itemIdx) {
    if (!confirm('Remover o link deste item?')) return;
    await admFetch(`${ADM_CFG.apiBase}/orders/${orderId}/item/${itemIdx}/link`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ remove: true }),
    });
    openOrder(orderId); loadOrders();
}

function toggleActivatePanel() { document.getElementById('activate-panel').classList.toggle('open'); }

async function disableAllLinks(orderId) {
    if (!confirm('Desativar todos os links?')) return;
    await admFetch(`${ADM_CFG.apiBase}/orders/${orderId}/links/disable-all`, {
        method: 'PUT',
    });
    openOrder(orderId); loadOrders();
}

async function activateAllLinks(orderId) {
    const hours = parseInt(document.getElementById('activate-expiry').value);
    await admFetch(`${ADM_CFG.apiBase}/orders/${orderId}/links/activate-all`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiry_hours: hours || null }),
    });
    openOrder(orderId); loadOrders();
}

async function saveStatus(id, btn) {
    const status = document.getElementById('order-status-sel').value;
    btn.disabled = true;
    try {
        const res = await admFetch(`${ADM_CFG.apiBase}/orders/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status }),
        });
        if (!res.ok) { const d = await res.json().catch(() => ({})); notify(d.error || `Erro ao salvar o status (HTTP ${res.status}).`); return; }
        notify('Status salvo.', 'success');
        closeOrder(); loadOrders();
    } catch (e) {
        notify('Falha de conexão: ' + e.message);
    } finally {
        btn.disabled = false;
    }
}

async function deleteOrder(id) {
    if (!confirm(`Apagar permanentemente o pedido ${id}?`)) return;
    await admFetch(`${ADM_CFG.apiBase}/orders/${id}`, {
        method: 'DELETE',
    });
    loadOrders();
}

// ── Configurações do PayPal (credenciais por ambiente + modo ativo) ───────
// O Client Secret só SAI daqui: o servidor nunca o devolve (só "configurado" e IDs mascarados).
let admPp = null;   // última visão pública devolvida pelo servidor
