function ppSetMsg(id, text, kind = '') {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.className = 'adm-amount-msg' + (kind ? ' ' + kind : '');
}
async function ppRequest(method, path, body) {
    const res  = await admFetch(`${ADM_CFG.paymentsBase}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { res, data };
}

function renderPaypalSettings(d) {
    admPp = d;
    const live = d.mode === 'live';
    document.getElementById('pp-mode-pill').innerHTML =
        `<span class="status-pill status-pill--${live ? 'success' : 'waiting'}"><i></i>${live ? 'LIVE' : 'SANDBOX'}</span>`;
    for (const m of ['sandbox', 'live']) {
        const btn = document.getElementById(`pp-mode-${m}`);
        const on  = d.mode === m;
        btn.className = 'button button--small ' + (on ? 'button--primary' : '');
        btn.disabled  = on;
        btn.title     = on ? 'Ambiente em operação' : (d[m].configured ? `Ativar ${m}` : `Configure as credenciais ${m} primeiro`);

        const v = d[m];
        const dot = document.getElementById(`pp-dot-${m}`);
        dot.className = 'mp-status-dot ' + (v.configured ? 'ok' : 'err');
        dot.title     = v.configured ? 'Configurado' : 'Não configurado';
        // Campos de credencial NUNCA são preenchidos com valores do servidor — só placeholders.
        const idEl = document.getElementById(`pp-${m}-client-id`);
        const scEl = document.getElementById(`pp-${m}-secret`);
        const whEl = document.getElementById(`pp-${m}-webhook`);
        idEl.value = ''; scEl.value = ''; whEl.value = '';
        idEl.placeholder = v.configured ? `${v.client_id_masked} (configurado)` : 'Client ID';
        scEl.placeholder = v.configured ? '••••••• (configurado)' : 'Client Secret';
        whEl.placeholder = v.webhook_id_set ? `${v.webhook_id_masked} (definido)` : `Webhook ID (${m})`;
    }
    const site = document.getElementById('pp-site-url');
    site.value       = d.site_url || '';
    site.placeholder = location.origin;
    document.getElementById('pp-webhook-url').textContent = d.webhook_url || '—';
    document.getElementById('pp-updated').textContent =
        d.updated_at ? `${new Date(d.updated_at).toLocaleString('pt-BR')} · ${d.updated_by || ''}` : '—';
}

async function loadPaypalSettings() {
    try {
        const { res, data } = await ppRequest('GET', '/admin/paypal-settings');
        if (!res.ok) return ppSetMsg('pp-msg', data.error || `Erro (HTTP ${res.status})`, 'err');
        renderPaypalSettings(data);
    } catch (e) {
        ppSetMsg('pp-msg', 'Falha de conexão: ' + e.message, 'err');
    }
}

async function savePaypalSite() {
    const site = document.getElementById('pp-site-url').value.trim() || location.origin;
    ppSetMsg('pp-msg', '');
    try {
        const { res, data } = await ppRequest('PUT', '/admin/paypal-settings', { site_url: site });
        if (!res.ok) return ppSetMsg('pp-msg', data.error || `Erro (HTTP ${res.status})`, 'err');
        renderPaypalSettings(data);
        ppSetMsg('pp-msg', data.unchanged ? 'Nada a alterar.' : 'URL salva.', 'ok');
    } catch (e) { ppSetMsg('pp-msg', 'Falha de conexão: ' + e.message, 'err'); }
}

async function savePaypalEnv(mode) {
    const id = document.getElementById(`pp-${mode}-client-id`).value.trim();
    const sc = document.getElementById(`pp-${mode}-secret`).value.trim();
    const wh = document.getElementById(`pp-${mode}-webhook`).value.trim();
    const msg = `pp-${mode}-msg`;
    const env = {};
    if (id) env.client_id     = id;
    if (sc) env.client_secret = sc;
    if (wh) env.webhook_id    = wh;
    if (!Object.keys(env).length) return ppSetMsg(msg, 'Preencha algum campo para salvar.', 'err');

    ppSetMsg(msg, sc ? 'Validando no PayPal...' : 'Salvando...');
    try {
        const { res, data } = await ppRequest('PUT', '/admin/paypal-settings', { [mode]: env });
        if (!res.ok) return ppSetMsg(msg, data.error || `Erro (HTTP ${res.status})`, 'err');
        renderPaypalSettings(data);                       // também limpa os campos (inclusive o secret)
        ppSetMsg(msg, data.unchanged ? 'Nada a alterar.' : (sc ? 'Salvo — credenciais validadas no PayPal.' : 'Salvo.'), 'ok');
    } catch (e) { ppSetMsg(msg, 'Falha de conexão: ' + e.message, 'err'); }
}

async function removePaypalEnv(mode) {
    if (!admPp?.[mode]?.configured) return ppSetMsg(`pp-${mode}-msg`, 'Nada configurado neste ambiente.', 'err');
    if (admPp.mode === mode) return ppSetMsg(`pp-${mode}-msg`, 'Este é o ambiente ativo: alterne para o outro antes de remover.', 'err');
    if (!confirm(`Remover as credenciais do PayPal (${mode})?`)) return;
    try {
        const { res, data } = await ppRequest('PUT', '/admin/paypal-settings', { [mode]: { remove: true } });
        if (!res.ok) return ppSetMsg(`pp-${mode}-msg`, data.error || `Erro (HTTP ${res.status})`, 'err');
        renderPaypalSettings(data);
        ppSetMsg(`pp-${mode}-msg`, 'Credenciais removidas.', 'ok');
    } catch (e) { ppSetMsg(`pp-${mode}-msg`, 'Falha de conexão: ' + e.message, 'err'); }
}

async function testPaypal(mode) {
    const msg = `pp-${mode}-msg`;
    ppSetMsg(msg, 'Testando...');
    try {
        const { res, data } = await ppRequest('POST', '/admin/paypal-settings/test', { mode });
        if (!res.ok) return ppSetMsg(msg, data.error || `Erro (HTTP ${res.status})`, 'err');
        if (!data.ok) return ppSetMsg(msg, '⚠ ' + data.error, 'err');
        const parts = ['✓ Credenciais aceitas pelo PayPal'];
        if (data.webhook === 'ok') {
            parts.push(data.missing_events?.length ? `⚠ webhook sem os eventos: ${data.missing_events.join(', ')}` : '✓ webhook encontrado');
        } else if (data.webhook === 'not_found') {
            parts.push(`⚠ Webhook ID não existe no ambiente ${mode} (foi criado no app/ambiente certo?)`);
        } else {
            parts.push('⚠ sem Webhook ID: o pagamento só é confirmado se o usuário voltar à página');
        }
        ppSetMsg(msg, parts.join(' · '), data.webhook === 'ok' && !data.missing_events?.length ? 'ok' : 'err');
    } catch (e) { ppSetMsg(msg, 'Falha de conexão: ' + e.message, 'err'); }
}

async function setPaypalMode(mode) {
    if (!admPp || admPp.mode === mode) return;
    if (!admPp[mode].configured) return ppSetMsg('pp-msg', `Configure e salve as credenciais ${mode} antes de ativar.`, 'err');
    const body = { mode };
    if (mode === 'live') {
        if (!confirm('ATIVAR O MODO LIVE?\n\nA partir de agora os pagamentos serão REAIS, com as credenciais de produção.')) return;
        if ((prompt('Digite LIVE para confirmar:') || '').trim().toUpperCase() !== 'LIVE') return ppSetMsg('pp-msg', 'Ativação cancelada.', 'err');
        body.confirm_live = true;
    } else if (!confirm('Voltar para o modo SANDBOX? Novos pagamentos deixarão de ser reais.')) return;
    try {
        const { res, data } = await ppRequest('PUT', '/admin/paypal-settings', body);
        if (!res.ok) return ppSetMsg('pp-msg', data.error || `Erro (HTTP ${res.status})`, 'err');
        renderPaypalSettings(data);
        ppSetMsg('pp-msg', `Ambiente ativo: ${mode}. Pagamentos já iniciados continuam no ambiente em que foram criados.`, 'ok');
    } catch (e) { ppSetMsg('pp-msg', 'Falha de conexão: ' + e.message, 'err'); }
}

// ── Configurações do Mercado Pago ─────────────────────────────────────────
async function loadMpSettings() {
    try {
        const res  = await admFetch(`${ADM_CFG.paymentsBase}/admin/payment-settings`, {
        });
        const data = await res.json();

        document.getElementById('mp-base-amount').value  = data.base_amount || '';
        document.getElementById('mp-fee-percent').value  = data.fee_percent || '';
        document.getElementById('mp-public-key').value   = data.mp_public_key || '';
        // Access token não retorna (segredo); deixa placeholder indicativo
        document.getElementById('mp-access-token').placeholder = data.mp_configured ? '••••••• (configurado)' : 'APP_USR-...';

        const dot = document.getElementById('mp-status-dot');
        dot.className = 'mp-status-dot ' + (data.mp_configured ? 'ok' : 'err');
        dot.title     = data.mp_configured ? 'Configurado' : 'Não configurado';

        recalcSettingsTotal('mp');
    } catch(e) {
        console.error('[loadMpSettings]', e);
    }
}

async function saveMpSettings() {
    const body = {};
    const at = document.getElementById('mp-access-token').value.trim();
    const pk = document.getElementById('mp-public-key').value.trim();
    const ba = document.getElementById('mp-base-amount').value;
    const fp = document.getElementById('mp-fee-percent').value;

    if (at) body.mp_access_token = at;
    if (pk) body.mp_public_key   = pk;
    if (ba !== '') body.base_amount = parseFloat(ba);
    if (fp !== '') body.fee_percent = parseFloat(fp);

    const msg = document.getElementById('mp-save-msg');
    msg.classList.add('is-hidden');

    try {
        const res  = await admFetch(`${ADM_CFG.paymentsBase}/admin/payment-settings`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const data = await res.json();
        if (res.ok && data.success) {
            msg.classList.remove('is-hidden');
            msg.innerHTML = `<span class="status-pill status-pill--success"><i></i>Configurações salvas. Valor total: R$ ${(data.total_amount||0).toFixed(2).replace('.',',')}</span>`;
            document.getElementById('mp-access-token').value = '';
            loadMpSettings();
        } else {
            msg.classList.remove('is-hidden');
            msg.innerHTML = `<span class="status-pill status-pill--error"><i></i>⚠ Erro: ${esc(data.error||'desconhecido')}</span>`;
        }
    } catch(e) {
        msg.classList.remove('is-hidden');
        msg.innerHTML = `<span class="status-pill status-pill--error"><i></i>⚠ ${esc(e.message)}</span>`;
    }
}

// Total (valor base com a taxa embutida) das configurações: p = 'mp' (Pix) ou 'ext' (PayPal)
function recalcSettingsTotal(p) {
    const val  = id => document.getElementById(id)?.value || '';
    const base = parseFloat(val(`${p}-base-amount`)) || 0;
    const fee  = parseFloat(val(`${p}-fee-percent`)) || 0;
    const cur  = p === 'ext' ? (val('ext-currency-setting').trim().toUpperCase() || 'USD') : 'BRL';
    const pre  = document.getElementById('ext-base-prefix');
    if (p === 'ext' && pre) pre.textContent = cur;
    const el = document.getElementById(`${p}-total-preview`);
    if (!el) return;
    el.textContent = base <= 0 ? '—' : extMoney(grossFrom(base, fee), AMT_CUR_RE.test(cur) ? cur : 'USD');
}

// ── Health check ──────────────────────────────────────────────────────────
async function checkHealth() {
    const statusEl = document.getElementById('mp-health-status');
    const subEl    = document.getElementById('mp-health-sub');
    statusEl.textContent = 'Verificando...';
    subEl.textContent    = '';
    try {
        const res  = await fetch(`${ADM_CFG.paymentsBase}/health`);
        const data = await res.json();
        statusEl.textContent = res.ok ? 'Worker online' : '⚠ Worker com erro';
        subEl.textContent    = `MP: ${data.mercadopago} · PayPal: ${data.paypal} · ${data.timestamp ? new Date(data.timestamp).toLocaleString('pt-BR') : ''}`;
        document.getElementById('mp-health-card').style.borderColor = res.ok ? 'var(--success-color)' : 'var(--error-color)';
    } catch(e) {
        statusEl.textContent = 'Worker inacessível';
        subEl.textContent    = e.message;
        document.getElementById('mp-health-card').style.borderColor = 'var(--error-color)';
    }
}

// ── Toggle de acesso manual ───────────────────────────────────────────────
function applyAccessGrantUI(orderId, toggleEl, granted) {
    toggleEl.classList.toggle('on', granted);
    toggleEl.setAttribute('aria-checked', String(granted));
    const labelEl = document.getElementById(`access-grant-label-${orderId}`);
    if (labelEl) labelEl.textContent = granted ? 'Liberado' : 'Requer pagamento';
    // Liberado: nenhuma informação de valor faz sentido, então some.
    const ext = document.getElementById(`external-toggle-${orderId}`)?.classList.contains('on');
    document.getElementById(`order-amount-block-${orderId}`)?.classList.toggle('is-hidden', granted || !!ext);
    document.getElementById(`order-access-note-${orderId}`)?.classList.toggle('is-hidden', !granted);
}

async function toggleAccessGrant(orderId, toggleEl) {
    const wasOn  = toggleEl.classList.contains('on');
    const newVal = !wasOn;
    applyAccessGrantUI(orderId, toggleEl, newVal);   // feedback imediato
    toggleEl.disabled = true;

    try {
        const res = await admFetch(`${ADM_CFG.apiBase}/orders/${orderId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paymentAccessGranted: newVal }),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) {
            applyAccessGrantUI(orderId, toggleEl, wasOn);   // reverte
            notify('Erro ao salvar o acesso: ' + (d.error || `HTTP ${res.status}`));
        } else {
            notify(newVal ? 'Acesso liberado sem pagamento.' : 'Pagamento voltou a ser exigido.', 'success');
            loadOrders();
        }
    } catch (e) {
        applyAccessGrantUI(orderId, toggleEl, wasOn);
        notify('Falha de conexão: ' + e.message);
    } finally {
        toggleEl.disabled = false;
    }
}

// ── Pagamento externo (PayPal) ────────────────────────────────────────────
function extMsg(orderId, text, kind = '') {
    const el = document.getElementById(`ext-msg-${orderId}`);
    if (!el) return;
    el.textContent = text;
    el.className = 'adm-amount-msg' + (kind ? ' ' + kind : '');
}

function applyExternalUI(orderId, toggleEl, on) {
    toggleEl.classList.toggle('on', on);
    toggleEl.setAttribute('aria-checked', String(on));
    const labelEl = document.getElementById(`external-label-${orderId}`);
    if (labelEl) labelEl.textContent = on ? 'Ativo' : 'Desativado';
    document.getElementById(`ext-block-${orderId}`)?.classList.toggle('is-hidden', !on);
    const granted = document.getElementById(`access-grant-toggle-${orderId}`)?.classList.contains('on');
    document.getElementById(`order-amount-block-${orderId}`)?.classList.toggle('is-hidden', on || !!granted);
    document.getElementById(`ext-due-block-${orderId}`)?.classList.toggle('is-hidden', !on);
}

async function putOrder(orderId, body) {
    const res = await admFetch(`${ADM_CFG.apiBase}/orders/${orderId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const d = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data: d };
}

async function toggleExternal(orderId, toggleEl) {
    const wasOn  = toggleEl.classList.contains('on');
    const newVal = !wasOn;
    applyExternalUI(orderId, toggleEl, newVal);
    toggleEl.disabled = true;
    try {
        const r = await putOrder(orderId, { paymentExternal: newVal });
        if (!r.ok) {
            applyExternalUI(orderId, toggleEl, wasOn);
            notify('Erro ao salvar: ' + (r.data.error || `HTTP ${r.status}`));
        } else {
            notify(newVal ? 'Pagamento externo ativado.' : 'Pagamento externo desativado.', 'success');
            loadOrders();
        }
    } catch (e) {
        applyExternalUI(orderId, toggleEl, wasOn);
        notify('Falha de conexão: ' + e.message);
    } finally {
        toggleEl.disabled = false;
    }
}

// ── Formatação de moeda ───────────────────────────────────────────────────
const extMoney = (v, cur) => {
    try { return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: cur }).format(v); }
    catch { return `${cur} ${Number(v).toFixed(2)}`; }
};

// ── Configurações do pagamento externo (valor base, taxa, moeda) ──────────
async function loadExternalSettings() {
    try {
        const res  = await admFetch(`${ADM_CFG.paymentsBase}/admin/external-settings`);
        const data = await res.json();
        document.getElementById('ext-base-amount').value      = data.base_amount || '';
        document.getElementById('ext-fee-percent').value      = data.fee_percent || '';
        document.getElementById('ext-currency-setting').value = data.currency || 'USD';
        recalcSettingsTotal('ext');
    } catch (e) {
        console.error('[loadExternalSettings]', e);
    }
}

async function saveExternalSettings() {
    const ba  = document.getElementById('ext-base-amount').value;
    const fp  = document.getElementById('ext-fee-percent').value;
    const cur = document.getElementById('ext-currency-setting').value.trim().toUpperCase();
    const body = {};
    if (ba !== '')  body.base_amount = parseFloat(ba);
    if (fp !== '')  body.fee_percent = parseFloat(fp);
    if (cur !== '') body.currency    = cur;

    const msg = document.getElementById('ext-save-msg');
    try {
        const res  = await admFetch(`${ADM_CFG.paymentsBase}/admin/external-settings`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const data = await res.json();
        msg.classList.remove('is-hidden');
        if (res.ok && data.success) {
            msg.innerHTML = `<span class="status-pill status-pill--success"><i></i>Salvo. Valor total: ${extMoney(data.total_amount || 0, data.currency)}</span>`;
            loadExternalSettings();
        } else {
            msg.innerHTML = `<span class="status-pill status-pill--error"><i></i>⚠ Erro: ${esc(data.error || 'desconhecido')}</span>`;
        }
    } catch (e) {
        msg.classList.remove('is-hidden');
        msg.innerHTML = `<span class="status-pill status-pill--error"><i></i>⚠ ${esc(e.message)}</span>`;
    }
}

async function saveExternalPayment(orderId, btn) {
    const amount   = parseFloat(document.getElementById('ext-amount')?.value);
    const currency = (document.getElementById('ext-currency')?.value || '').trim().toUpperCase();
    const paidRaw  = document.getElementById('ext-paid-at')?.value;
    const ref      = (document.getElementById('ext-ref')?.value || '').trim();
    extMsg(orderId, '');
    if (isNaN(amount) || amount <= 0)      return extMsg(orderId, 'Informe um valor maior que zero.', 'err');
    if (!/^[A-Z]{3}$/.test(currency))      return extMsg(orderId, 'Informe a moeda (ex.: USD).', 'err');
    if (!paidRaw)                          return extMsg(orderId, 'Informe a data e hora do pagamento.', 'err');

    const paidAt = new Date(paidRaw);       // datetime-local é interpretado no fuso do navegador
    btn.disabled = true;
    try {
        const r = await putOrder(orderId, { externalPayment: { amount, currency, paidAt: paidAt.toISOString(), reference: ref } });
        if (r.ok) {
            notify('Pagamento externo registrado.', 'success');
            openOrder(orderId);
            loadOrders();
        } else {
            extMsg(orderId, r.data.error || `Não foi possível salvar (HTTP ${r.status}).`, 'err');
        }
    } catch (e) {
        extMsg(orderId, 'Falha de conexão: ' + e.message, 'err');
    } finally {
        btn.disabled = false;
    }
}

async function clearExternalPayment(orderId, btn) {
    if (!confirm('Remover o registro de pagamento externo deste pedido?\nO pedido voltará a exigir pagamento.')) return;
    btn.disabled = true;
    try {
        const r = await putOrder(orderId, { externalPayment: null });
        if (r.ok) {
            notify('Registro removido.', 'success');
            openOrder(orderId);
            loadOrders();
        } else {
            btn.disabled = false;
            notify('Erro: ' + (r.data.error || `HTTP ${r.status}`));
        }
    } catch (e) {
        btn.disabled = false;
        notify('Falha de conexão: ' + e.message);
    }
}

// ── Cancelar pagamento pendente ───────────────────────────────────────────
async function cancelPayment(orderId, btn) {
    if (!confirm('Cancelar o pagamento pendente deste pedido?\nO usuário precisará iniciar um novo pagamento.')) return;
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Cancelando...';
    try {
        const res = await admFetch(`${ADM_CFG.paymentsBase}/payments/${orderId}/cancel`, { method: 'DELETE' });
        const d = await res.json().catch(() => ({}));
        if (res.ok && d.success) {
            notify('Pagamento cancelado.', 'success');
            openOrder(orderId);
            loadOrders();
        } else {
            btn.disabled = false; btn.textContent = label;
            notify('Erro: ' + (d.error || `HTTP ${res.status}`));
        }
    } catch (e) {
        btn.disabled = false; btn.textContent = label;
        notify('Falha de conexão: ' + e.message);
    }
}

function esc(s) { return Utils.escapeHtml(s); }


// Só depois de tudo declarado: restaura a sessão e desenha a tela
if (session.restore()) showDashboard();
