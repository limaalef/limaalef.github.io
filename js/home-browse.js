/* ═══════════════════════════════════════════════════════════════
   HomeBrowse — times e narradores dos carrosséis da página inicial.
   Busca {HOME_BROWSE_API_BASE} (curadoria feita no admin, sem data).
   Se a API falhar ou a lista vier vazia, mantém o HTML estático da página.
═══════════════════════════════════════════════════════════════ */
const HomeBrowse = (() => {
    const esc = v => Utils.escapeHtml(v);

    // Mesma marcação dos cartões estáticos de index.html
    function card(kind, item) {
        const overflow = kind === 'commentary';
        const href = `/detail.html?type=${kind}&q=${encodeURIComponent(item.name)}`;
        return `<a href="${esc(href)}" class="browse-badge-card">
            <div class="browse-badge-circle${overflow ? ' circle-overflow' : ''}">
                ${item.image ? `<img src="${esc(item.image)}" class="browse-team-logo${overflow ? ' image-overflow' : ''}" alt="" loading="lazy" onerror="this.style.display='none'">` : ''}
            </div>
            <span class="browse-badge-name">${esc(item.label || item.name)}</span>
        </a>`;
    }

    const LISTS = [['clubsList', 'team', 'teams'], ['commentList', 'commentary', 'commentary']];
    const fallback = {};   // HTML estático da página, usado se a API não responder

    // Roda assim que o script carrega (antes da primeira pintura da lista estática)
    function skeleton() {
        const item = kind => `<span class="browse-badge-card" aria-hidden="true">
            <span class="skeleton browse-badge-circle${kind === 'commentary' ? ' circle-overflow' : ''}"></span><span class="skeleton browse-skel-name"></span></span>`;
        LISTS.forEach(([id, kind]) => {
            const list = document.getElementById(id);
            if (!list) return;
            fallback[id] = list.innerHTML;
            list.innerHTML = item(kind).repeat(10);
            list.setAttribute('aria-busy', 'true');
        });
    }

    function fill(listId, kind, items) {
        const list = document.getElementById(listId);
        if (!list) return;
        list.innerHTML = Array.isArray(items) && items.length ? items.map(i => card(kind, i)).join('') : fallback[listId];
        list.removeAttribute('aria-busy');
        list.scrollLeft = 0;
        list.dispatchEvent(new Event('scroll'));   // reavalia as setas do carrossel
    }

    async function load() {
        let data = {};
        try {
            const res = await fetch(CONFIG.HOME_BROWSE_API_BASE, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
            if (res.ok) data = await res.json();
        } catch { /* sem resposta: volta o conteúdo estático */ }
        LISTS.forEach(([id, kind, key]) => fill(id, kind, data[key]));
    }

    if (typeof CONFIG !== 'undefined' && CONFIG.HOME_BROWSE_API_BASE) skeleton();
    else return { load: async () => { } };

    return { load };
})();
