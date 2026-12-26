const AdminDownloads = (() => {
    const TZ_OFFSET_MS   = -3 * 36e5;   // dias do log são em America/Sao_Paulo (UTC-3), como no worker
    const PAGE_SIZE      = 50;          // eventos por página da tabela
    const STALE_MS       = 2 * 60e3;    // reabrir o painel antes disso não consulta de novo (poupa listagens do KV)
    const SHARING_IPS    = 3;           // pedido com este nº de IPs distintos (ou mais) é sinalizado
    const SEARCH_DELAY   = 350;

    const state = { days: 7, actor: '', query: '', cursor: null, token: 0, loadedAt: 0, shown: 0, mode: null };
    let ctx = null;                     // { fetch, apiBase, openOrder }
    let searchTimer = 0;

    const $   = id => document.getElementById(id);
    const esc = s => Utils.escapeHtml(String(s ?? ''));
    const num = n => Number(n || 0).toLocaleString('pt-BR');

    // ── Datas (mesma regra de dias do worker) ───────────────────────────────
    const dayOf = ts => new Date(ts + TZ_OFFSET_MS).toISOString().slice(0, 10);
    const shiftDay = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
    const dayLabel = day => day.slice(8, 10) + '/' + day.slice(5, 7);
    const whenLabel = iso => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

    function fmtBytes(n) {
        if (!(n > 0)) return '—';
        const units = ['B', 'KB', 'MB', 'GB', 'TB'];
        let i = 0, v = n;
        while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
        return v.toLocaleString('pt-BR', { maximumFractionDigits: v >= 100 || i === 0 ? 0 : 1 }) + ' ' + units[i];
    }

    // ── Requisições ─────────────────────────────────────────────────────────
    function params(extra = {}) {
        const to = dayOf(Date.now());
        const p = new URLSearchParams({ from: shiftDay(to, -(state.days - 1)), to });
        if (state.actor) p.set('actor', state.actor);
        const q = state.query.trim();
        if (q) p.set(/^ord-/i.test(q) ? 'order' : q.includes('@') ? 'email' : 'game', q);
        Object.entries(extra).forEach(([k, v]) => v != null && p.set(k, v));
        return p;
    }

    async function get(path, p) {
        const res = await ctx.fetch(`${ctx.apiBase}${path}?${p}`);
        if (res.status === 401 || res.status === 403) return null;      // sessão encerrada pelo Auth
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(body.error || 'HTTP ' + res.status), { status: res.status });
        return body;
    }

    // ── Render ──────────────────────────────────────────────────────────────
    const share = (v, max) => max > 0 ? Math.max(2, Math.round(v / max * 100)) : 0;

    function daysChart(summary) {
        const to = summary.range.to, from = summary.range.from;
        const counts = new Map(summary.byDay.map(d => [d.day, d.downloads]));
        const days = [];
        for (let d = from; d <= to; d = shiftDay(d, 1)) days.push(d);
        const max = Math.max(...days.map(d => counts.get(d) || 0), 0);
        const dense = days.length > 10;
        return days.map((d, i) => {
            const n = counts.get(d) || 0;
            const showLabel = !dense || i % 5 === 0 || i === days.length - 1;
            return `<div class="adm-dl-day" role="listitem" aria-label="${dayLabel(d)}: ${num(n)} downloads" title="${dayLabel(d)}: ${num(n)}">
                <span class="adm-dl-day-value">${dense ? '' : n ? num(n) : ''}</span>
                <span class="adm-dl-day-track"><i class="adm-dl-day-bar${n ? '' : ' is-empty'}" style="--share:${n ? share(n, max) : 0}"></i></span>
                <span class="adm-dl-day-label">${showLabel ? dayLabel(d) : ''}</span>
            </div>`;
        }).join('');
    }

    function rankList(rows, empty = 'Sem dados no período.') {
        if (!rows.length) return `<div class="status-message">${empty}</div>`;
        const max = Math.max(...rows.map(r => r.value));
        return `<ol class="adm-dl-rank-list">${rows.map(r => `
            <li class="adm-dl-rank">
                <div class="adm-dl-rank-main">${r.name}${r.meta ? `<div class="adm-dl-rank-meta">${r.meta}</div>` : ''}</div>
                <span class="adm-dl-rank-value">${r.valueHtml ?? num(r.value)}</span>
                <span class="adm-dl-meter" aria-hidden="true"><i style="--share:${share(r.value, max)}"></i></span>
            </li>`).join('')}</ol>`;
    }

    const orderButton = id => `<button type="button" class="adm-item-name" data-order="${esc(id)}">${esc(String(id).replace('ORD-', ''))}</button>`;

    function renderSummary(s) {
        const t = s.totals;
        $('dl-tile-downloads').textContent = num(t.downloads);
        $('dl-tile-users').textContent     = num(t.uniqueUsers);
        $('dl-tile-orders').textContent    = num(t.uniqueOrders);
        $('dl-tile-ips').textContent       = num(t.uniqueIps);
        $('dl-tile-bytes').textContent     = fmtBytes(t.fileBytes);
        $('dl-truncated').classList.toggle('is-hidden', !s.truncated);

        $('dl-days').innerHTML = daysChart(s);

        $('dl-games').innerHTML = rankList(s.byGame.map(g => ({
            name: `<span class="adm-dl-rank-name">${esc(g.name || g.id || '—')}</span>`,
            meta: esc([g.mode, g.id && g.name ? 'ID ' + g.id : ''].filter(Boolean).join(' · ')),
            value: g.downloads,
            valueHtml: `${num(g.downloads)}<span class="adm-dl-rank-unit"> · ${num(g.uniqueUsers)} usuário${g.uniqueUsers === 1 ? '' : 's'}</span>`
        })));

        $('dl-users').innerHTML = rankList(s.byUser.map(u => ({
            name: `<span class="adm-dl-rank-name">${esc(u.user)}</span>`,
            meta: `Último: ${esc(whenLabel(u.lastAt))} · ${num(u.distinctIps)} IP${u.distinctIps === 1 ? '' : 's'}`,
            value: u.downloads
        })));

        // Sinal de compartilhamento: muitos IPs diferentes no mesmo pedido
        $('dl-orders').innerHTML = rankList(s.byOrder.map(o => ({
            name: `<span class="adm-dl-rank-name">${orderButton(o.order)}</span>`,
            meta: `${esc(o.user || '—')} · ${num(o.distinctCities)} cidade${o.distinctCities === 1 ? '' : 's'} · ${num(o.downloads)} download${o.downloads === 1 ? '' : 's'}`,
            value: o.distinctIps,
            valueHtml: `${num(o.distinctIps)} IP${o.distinctIps === 1 ? '' : 's'}`
                + (o.distinctIps >= SHARING_IPS ? ' ' + pill('waiting', 'Verificar') : '')
        })));

        $('dl-cities').innerHTML = rankList(s.byCity.map(c => ({
            name: `<span class="adm-dl-rank-name">${esc(c.city)}</span>`,
            meta: esc([c.region, c.country].filter(Boolean).join(' · ')),
            value: c.downloads
        })));
    }

    function rowHtml(e) {
        const where = [e.city || '—', e.region].filter(Boolean).join(' · ');
        return `<tr>
            <td data-label="Quando" class="col-fit text-sm nowrap"><span class="adm-dl-cell">${esc(whenLabel(e.at))}</span></td>
            <td data-label="Jogo"><span class="adm-dl-cell">${esc(e.game?.name || e.game?.id || '—')}</span></td>
            <td data-label="Pedido" class="col-fit"><span class="adm-dl-cell">${orderButton(e.order)}</span><span class="adm-dl-cell">${esc(e.user || '—')}</span></td>
            <td data-label="Local"><span class="adm-dl-cell">${esc(where)}<code class="text-xs text-secondary">${esc(e.ip || '—')}</code></span></td>
            <td data-label="Origem" class="col-fit"><span class="adm-dl-cell">${e.actor === 'admin' ? pill('info', 'Admin') : pill('off', 'Cliente')}</span></td>
            <td data-label="Tamanho" class="col-fit text-sm nowrap"><span class="adm-dl-cell">${esc(fmtBytes(e.fileBytes))}</span></td>
        </tr>`;
    }

    function renderEvents(list, append) {
        const tbody = $('dl-tbody');
        tbody.insertAdjacentHTML(append ? 'beforeend' : 'afterbegin', (list.events || []).map(rowHtml).join(''));
        state.shown = (append ? state.shown : 0) + (list.events || []).length;
        state.cursor = list.nextCursor || null;
        $('dl-empty').classList.toggle('is-hidden', state.shown > 0);
        $('dl-table-box').classList.toggle('is-hidden', state.shown === 0);
        $('dl-more').classList.toggle('is-hidden', !state.cursor);
        $('dl-more').disabled = false;
    }

    // ── Estados da tela ─────────────────────────────────────────────────────
    function setView(view, message) {            // 'loading' | 'error' | 'ready'
        $('dl-status').classList.toggle('is-hidden', view === 'ready');
        $('dl-status').textContent = message || '';
        $('dl-content').classList.toggle('is-hidden', view !== 'ready');
    }

    function errorText(e) {
        if (e.status === 503) return 'O log de downloads ainda não está configurado no worker (binding DOWNLOAD_LOG_KV).';
        return 'Não foi possível carregar os downloads: ' + e.message;
    }

    // ── Carregar ────────────────────────────────────────────────────────────
    async function refresh() {
        const token = ++state.token;
        $('dl-refresh').disabled = true;
        setView('loading', 'Carregando downloads...');
        try {
            const [summary, list] = await Promise.all([
                get('/admin/downloads/summary', params()),
                get('/admin/downloads', params({ limit: PAGE_SIZE }))
            ]);
            if (token !== state.token || !summary || !list) return;
            $('dl-tbody').innerHTML = '';
            renderSummary(summary);
            renderEvents(list, false);
            state.loadedAt = Date.now();
            setView('ready');
        } catch (e) {
            if (token === state.token) setView('error', errorText(e));
        } finally {
            if (token === state.token) $('dl-refresh').disabled = false;
        }
    }

    async function loadMore() {
        if (!state.cursor) return;
        const token = state.token;
        const btn = $('dl-more');
        btn.disabled = true;
        try {
            const list = await get('/admin/downloads', params({ limit: PAGE_SIZE, cursor: state.cursor }));
            if (token !== state.token || !list) return;
            renderEvents(list, true);
        } catch (e) {
            btn.disabled = false;
            Utils.showNotification(errorText(e), 'error');
        }
    }
    
    // ── Modo de entrega: proxy ↔ link direto do Drive (emergência) ───────────
    // Independe do log: a chave aparece mesmo se o KV de downloads não estiver configurado.
    const MODE_TEXT = {
        proxy:  'Os downloads passam pelo worker: o arquivo sai com o nome do pedido e a URL do Drive fica oculta.',
        direct: 'O worker valida pedido, pagamento e expiração e redireciona direto ao Drive. O nome do arquivo e a URL do Drive ficam visíveis a quem baixar.',
        forced: 'Forçado pela variável DRIVE_PROXY_DISABLED do worker. Para voltar ao proxy, remova a variável no painel da Cloudflare.',
        missing: 'O worker ainda não tem o modo de emergência (rota /admin/drive-proxy).',
        failed: 'Não foi possível consultar o modo de entrega.'
    };

    // m = resposta de GET/PUT /admin/drive-proxy; nulo = indisponível (problem escolhe o texto)
    function renderMode(m, problem) {
        const toggle = $('dl-mode-toggle');
        if (!m) {
            state.mode = null;
            $('dl-mode-pill').innerHTML = '';
            $('dl-mode-desc').textContent = MODE_TEXT[problem || 'failed'];
            toggle.classList.remove('on'); toggle.setAttribute('aria-checked', 'false'); toggle.disabled = true;
            return;
        }
        state.mode = m;
        const direct = m.mode === 'direct';
        toggle.classList.toggle('on', direct);
        toggle.setAttribute('aria-checked', String(direct));
        toggle.disabled = !!m.forcedByEnv;
        $('dl-mode-pill').innerHTML = direct
            ? pill( m.updated_by === 'auto:429' ? 'error' : 'waiting', m.forcedByEnv ? 'Link direto · forçado' : m.updated_by === 'auto:429' ? `Link direto · automático valido até ${Utils.formatDateTime(m.until)}` : 'Link direto')
            : pill('success', 'Proxy ativo');
        $('dl-mode-desc').textContent = m.forcedByEnv ? MODE_TEXT.forced : direct ? MODE_TEXT.direct : MODE_TEXT.proxy;
    }

    async function loadMode() {
        try {
            const res = await ctx.fetch(`${ctx.apiBase}/admin/drive-proxy`);
            if (res.status === 401 || res.status === 403) return;       // sessão encerrada pelo Auth
            if (res.status === 404) return renderMode(null, 'missing');
            if (!res.ok) return renderMode(null);
            renderMode(await res.json());
        } catch (e) {
            renderMode(null);
        }
    }

    async function toggleMode() {
        const toggle = $('dl-mode-toggle');
        if (toggle.disabled) return;
        const turnOn = !toggle.classList.contains('on');                // ligado = link direto (proxy desligado)
        if (turnOn && !confirm('LIGAR O MODO DE EMERGÊNCIA?\n\nOs downloads passam a ir direto para o Google Drive: o nome do arquivo deixa de ser o do pedido e a URL do Drive fica visível a quem baixar. Pedido, pagamento e expiração continuam sendo validados.')) return;
        const before = state.mode;
        toggle.disabled = true;
        try {
            const res = await ctx.fetch(`${ctx.apiBase}/admin/drive-proxy`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ disabled: turnOn })
            });
            if (res.status === 401 || res.status === 403) return;
            const d = await res.json().catch(() => ({}));
            if (!res.ok) {
                renderMode(before);
                Utils.showNotification('Erro ao salvar o modo de entrega: ' + (d.error || 'HTTP ' + res.status), 'error');
                return;
            }
            renderMode(d);
            Utils.showNotification(turnOn
                ? 'Modo de emergência ligado. Pode levar até cerca de 1 minuto para valer em todos os pontos.'
                : 'Proxy religado.', 'success');
        } catch (e) {
            renderMode(before);
            Utils.showNotification('Falha de conexão: ' + e.message, 'error');
        }
    }

    // ── Eventos ─────────────────────────────────────────────────────────────
    function pickChip(groupId, button) {
        $(groupId).querySelectorAll('.adm-filter-btn').forEach(c => c.classList.toggle('active', c === button));
    }

    function init(deps) {
        ctx = deps;
        $('dl-period').addEventListener('click', e => {
            const b = e.target.closest('.adm-filter-btn'); if (!b) return;
            state.days = parseInt(b.dataset.days, 10); pickChip('dl-period', b); refresh();
        });
        $('dl-actor').addEventListener('click', e => {
            const b = e.target.closest('.adm-filter-btn'); if (!b) return;
            state.actor = b.dataset.actor; pickChip('dl-actor', b); refresh();
        });
        $('dl-search').addEventListener('input', e => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => { state.query = e.target.value; refresh(); }, SEARCH_DELAY);
        });
        $('dl-search').addEventListener('keydown', e => {
            if (e.key !== 'Enter') return;
            clearTimeout(searchTimer); state.query = e.target.value; refresh();
        });
        $('dl-refresh').addEventListener('click', () => { loadMode(); refresh(); });
        $('dl-mode-toggle').addEventListener('click', toggleMode);
        $('dl-more').addEventListener('click', loadMore);
        $('panel-downloads').addEventListener('click', e => {
            const b = e.target.closest('[data-order]');
            if (b) ctx.openOrder(b.dataset.order);
        });
    }

    // Reabrir o painel não consulta de novo logo em seguida (cada consulta usa listagens do KV)
    function load() {
        loadMode();
        if (state.loadedAt && Date.now() - state.loadedAt < STALE_MS) return;
        refresh();
    }

    return { init, load, refresh };
})();
