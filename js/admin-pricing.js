/* Valores padrão por usuário (Mercado Pago e PayPal) */
const AdminUserPricing = (() => {
    const STALE_MS = 60e3;

    const state = { rows: [], global: null, email: '', loaded: null, loadedAt: 0, token: 0, edits: 0 };
    let ctx = null;

    const $ = id => document.getElementById(id);
    const esc = s => Utils.escapeHtml(String(s ?? ''));
    const FIELDS = ['mp-base', 'mp-discount', 'pp-base', 'pp-cur', 'pp-discount', 'role'];
    const ROLES = { basic: 'Basic', advanced: 'Advanced', vip: 'VIP' };
    const roleOf = v => (ROLES[String(v || '').toLowerCase()] ? String(v).toLowerCase() : 'basic');   // vazio = basic
    const CUR_RE = /^[A-Z]{3}$/;

    function money(v, currency) {
        const n = Number(v || 0);
        try { return n.toLocaleString('pt-BR', { style: 'currency', currency: currency || 'BRL' }); }
        catch { return `${currency} ${n.toFixed(2)}`; }
    }
    // Valor cobrado para que, descontada a taxa de processamento, sobre o valor base (mesma regra do worker)
    const grossFrom = (base, feePct) => {
        const r = (feePct || 0) / 100;
        return Math.round((r >= 1 ? base : base / (1 - r)) * 100) / 100;
    };
    const normEmail = v => String(v || '').trim().toLowerCase();
    const isEmail = v => /^[^\s@]+@[^\s@]+$/.test(v);

    // ── Requisições ─────────────────────────────────────────────────────────
    async function request(path, options) {
        const res = await ctx.fetch(`${ctx.apiBase}${path}`, options);
        if (res.status === 401 || res.status === 403) return null;      // sessão encerrada pelo Auth
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(body.error || 'HTTP ' + res.status), { status: res.status });
        return body;
    }
    const notify = (msg, type = 'error') => Utils.showNotification(msg, type);

    // ── Formulário ──────────────────────────────────────────────────────────
    const val = id => $('up-' + id).value.trim();

    function readForm() {
        const mp = { base_amount: val('mp-base'), discount: val('mp-discount') };
        const paypal = { base_amount: val('pp-base'), currency: val('pp-cur').toUpperCase(), discount: val('pp-discount') };
        return { mp, paypal, user_role: val('role') };
    }

    // Mesmo formato de readForm(), a partir de um cadastro salvo
    function formOf(pricing) {
        const p = pricing || {}, str = v => v == null ? '' : String(v);
        return {
            mp: { base_amount: str(p.mp?.base_amount), discount: str(p.mp?.discount) },
            paypal: { base_amount: str(p.paypal?.base_amount), currency: str(p.paypal?.currency), discount: str(p.paypal?.discount) },
            user_role: roleOf(p.user_role)
        };
    }

    // keepInputs: o admin já começou a digitar enquanto o cadastro carregava; não sobrescreve o que ele digitou
    function fillForm(pricing, keepInputs = false) {
        const f = formOf(pricing);
        if (!keepInputs) {
            $('up-mp-base').value = f.mp.base_amount;
            $('up-mp-discount').value = f.mp.discount;
            $('up-pp-base').value = f.paypal.base_amount;
            $('up-pp-cur').value = f.paypal.currency;
            $('up-pp-discount').value = f.paypal.discount;
            $('up-role').value = f.user_role;
        }
        state.loaded = JSON.stringify(f);
    }

    function clearForm() { fillForm(null); }

    const dirty = () => JSON.stringify(readForm()) !== state.loaded;
    const hasValues = f => !!(f.user_role !== 'basic' || f.mp.base_amount || f.mp.discount || f.paypal.base_amount || f.paypal.currency || f.paypal.discount);

    function renderStatus() {
        const email = normEmail($('up-email').value);
        const ok = isEmail(email);
        const f = readForm();
        const existing = state.rows.some(r => r.email === email);
        const ppCur = f.paypal.currency || state.global?.paypal?.currency || 'USD';

        // Prévia: valor cobrado por item, já com a taxa global
        const g = state.global;
        // Valores cadastrados são sem taxa; o desconto é abatido antes de somar a taxa
        const prev = (base, disc, fee, cur) => {
            const b = parseFloat(base);
            if (!(b > 0)) return '';
            const net = Math.max(0, b - (parseFloat(disc) || 0));
            return `Total por item ao usuário: ${money(grossFrom(net, fee), cur)} (com taxa de ${fee || 0}%)`;
        };
        $('up-mp-hint').textContent = prev(f.mp.base_amount, f.mp.discount, g?.mp.fee_percent, 'BRL')
            || (g ? `Sem valor próprio: usa o padrão de ${money(g.mp.base_amount, 'BRL')} por item` : '');
        $('up-pp-hint').textContent = prev(f.paypal.base_amount, f.paypal.discount, g?.paypal.fee_percent, ppCur)
            || (g ? `Sem valor próprio: usa o padrão de ${money(g.paypal.base_amount, g.paypal.currency)} por item` : '');
        $('up-pp-cur').placeholder = g?.paypal.currency || 'USD';

        let pill;
        if (!email) pill = '';
        else if (!ok) pill = `<span class="status-pill status-pill--error"><i></i>E-mail inválido</span>`;
        else if (dirty()) pill = `<span class="status-pill status-pill--waiting"><i></i>Alteração não salva</span>`;
        else if (existing) pill = `<span class="status-pill status-pill--success"><i></i>Valores próprios salvos</span>`;
        else pill = `<span class="status-pill"><i></i>Usa os padrões</span>`;
        $('up-status').innerHTML = pill;

        $('up-save').disabled = !ok || !dirty();
        $('up-remove').disabled = !ok || !existing;
        $('up-save').textContent = ok && dirty() && !hasValues(f) && existing ? 'Remover valores' : 'Salvar valores';
    }

    function setMsg(text, kind = '') {
        const el = $('up-msg');
        el.textContent = text || '';
        el.className = 'adm-up-msg' + (kind ? ' ' + kind : '');
    }

    function validate(f) {
        for (const [label, v] of [['Valor por item (Mercado Pago)', f.mp.base_amount], ['Desconto por item (Mercado Pago)', f.mp.discount],
        ['Valor por item (PayPal)', f.paypal.base_amount], ['Desconto por item (PayPal)', f.paypal.discount]]) {
            if (v !== '' && (isNaN(parseFloat(v)) || parseFloat(v) < 0)) return `${label}: informe um número maior ou igual a zero.`;
        }
        if (f.paypal.currency && !CUR_RE.test(f.paypal.currency)) return 'Moeda do PayPal: use o código ISO de 3 letras (ex.: USD, EUR).';
        return '';
    }

    // ── Dados ───────────────────────────────────────────────────────────────
    async function loadUser(email) {
        const token = ++state.token;
        const edits = state.edits;
        state.email = email;
        setMsg('');
        if (!isEmail(email)) { clearForm(); renderStatus(); return; }
        try {
            const data = await request(`/admin/user-pricing/${encodeURIComponent(email)}`);
            if (!data || token !== state.token) return;
            state.global = data.global;
            fillForm({ ...data.pricing, user_role: data.user_role ?? data.pricing?.user_role }, state.edits !== edits);
        } catch (e) {
            clearForm();
            setMsg('Não foi possível consultar: ' + e.message, 'err');
        }
        renderStatus();
    }

    async function save() {
        const email = normEmail($('up-email').value);
        const f = readForm();
        const problem = validate(f);
        if (problem) return setMsg(problem, 'err');
        const removing = !hasValues(f);
        const btn = $('up-save'), label = btn.textContent;
        btn.disabled = true; btn.textContent = 'Salvando...';
        try {
            const data = await request(`/admin/user-pricing/${encodeURIComponent(email)}`, { method: 'PUT', body: JSON.stringify(f) });
            if (!data) return;
            fillForm({ ...data.pricing, user_role: data.user_role ?? data.pricing?.user_role ?? f.user_role });
            notify(removing ? 'Valores do usuário removidos.' : 'Valores do usuário salvos.', 'success');
            setMsg(removing ? 'Voltou aos padrões globais.' : 'Salvo. Vale para todos os pedidos deste usuário que não tenham valor próprio.', 'ok');
            await refreshList();
        } catch (e) {
            setMsg(e.message, 'err');
        } finally {
            btn.textContent = label;
            renderStatus();
        }
    }

    async function remove() {
        const email = normEmail($('up-email').value);
        if (!confirm(`Remover os valores padrão de ${email}?\n\nOs pedidos voltam a usar os padrões globais (valores salvos manualmente em cada pedido continuam).`)) return;
        try {
            const data = await request(`/admin/user-pricing/${encodeURIComponent(email)}`, { method: 'DELETE' });
            if (!data) return;
            clearForm();
            notify('Valores do usuário removidos.', 'success');
            setMsg('');
            await refreshList();
        } catch (e) {
            setMsg(e.message, 'err');
        }
        renderStatus();
    }

    // ── Lista de usuários com valor próprio ─────────────────────────────────
    function userName(email) {
        const u = (ctx.users?.() || []).find(x => x.email === email);
        return u?.name || '';
    }

    function cellMp(p) {
        if (!p) return '<span class="text-tertiary">—</span>';
        const parts = [];
        if (p.base_amount) parts.push(`${money(p.base_amount, 'BRL')} / item`);
        if (p.discount) parts.push(`desc. ${money(p.discount, 'BRL')} / item`);
        return esc(parts.join(' · ')) || '<span class="text-tertiary">—</span>';
    }
    function cellPp(p) {
        if (!p) return '<span class="text-tertiary">—</span>';
        const cur = p.currency || state.global?.paypal?.currency || 'USD';
        const parts = [];
        if (p.base_amount) parts.push(`${money(p.base_amount, cur)} / item`);
        else if (p.currency) parts.push(`moeda ${p.currency}`);
        if (p.discount) parts.push(`desc. ${money(p.discount, cur)} / item`);
        return esc(parts.join(' · ')) || '<span class="text-tertiary">—</span>';
    }

    function renderList() {
        $('up-count').textContent = state.rows.length;
        const empty = !state.rows.length;
        $('up-empty').classList.toggle('is-hidden', !empty);
        $('up-table-box').classList.toggle('is-hidden', empty);
        $('up-tbody').innerHTML = state.rows.map(r => {
            const name = userName(r.email);
            const when = r.updatedAt ? new Date(r.updatedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';
            return `<tr>
                <td data-label="Usuário"><span class="adm-up-cell"><strong>${esc(name || r.email)}</strong>${name ? `<br><span class="text-xs text-secondary">${esc(r.email)}</span>` : ''}</span></td>
                <td data-label="Perfil"><span class="adm-up-cell">${ROLES[roleOf(r.user_role)]}</span></td>
                <td data-label="Mercado Pago"><span class="adm-up-cell">${cellMp(r.mp)}</span></td>
                <td data-label="PayPal"><span class="adm-up-cell">${cellPp(r.paypal)}</span></td>
                <td data-label="Atualizado"><span class="adm-up-cell">${esc(when)}</span></td>
                <td data-label=""><button type="button" class="button button--small" data-edit="${esc(r.email)}">Editar</button></td>
            </tr>`;
        }).join('');
    }

    function renderKnownUsers() {
        const seen = new Map();
        (ctx.users?.() || []).forEach(u => { if (u.email && !seen.has(u.email)) seen.set(u.email, u); });
        $('up-emails').innerHTML = [...seen.values()]
            .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email))
            .map(u => `<option value="${esc(u.email)}">${esc(u.name || '')}${u.orders ? ` · ${u.orders} ${u.orders === 1 ? 'pedido' : 'pedidos'}` : ''}</option>`)
            .join('');
    }

    async function refreshList() {
        const data = await request('/admin/user-pricing');
        if (!data) return;
        state.rows = data.users || [];
        state.global = data.global || state.global;
        state.loadedAt = Date.now();
        renderList();
        renderStatus();
    }

    async function load(force) {
        renderKnownUsers();
        if (!force && state.loadedAt && Date.now() - state.loadedAt < STALE_MS) { renderList(); return; }
        try {
            await refreshList();
        } catch (e) {
            $('up-empty').textContent = 'Não foi possível carregar: ' + e.message;
            $('up-empty').classList.remove('is-hidden');
        }
    }

    function edit(email) {
        $('up-email').value = email;
        loadUser(email);
        $('up-email').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function init(c) {
        ctx = c;
        $('up-refresh').addEventListener('click', () => load(true));
        $('up-save').addEventListener('click', save);
        $('up-remove').addEventListener('click', remove);
        $('up-email').addEventListener('change', () => loadUser(normEmail($('up-email').value)));
        $('up-email').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); loadUser(normEmail($('up-email').value)); } });
        $('up-email').addEventListener('input', renderStatus);
        FIELDS.forEach(f => $('up-' + f).addEventListener('input', () => { state.edits++; setMsg(''); renderStatus(); }));
        $('up-tbody').addEventListener('click', e => {
            const btn = e.target.closest('[data-edit]');
            if (btn) edit(btn.dataset.edit);
        });
        renderStatus();
    }

    return { init, load };
})();
