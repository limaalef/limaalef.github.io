/* ═══════════════════════════════════════════════════════════════
   Navegação do admin — um "voltar" sobe exatamente um nível.
     Pedidos (raiz) → painel → detalhe (pedido / programa) → janela aberta
   • Trocar de painel substitui a entrada: voltar de qualquer painel cai em Pedidos.
   • Modal e editor de banner são "camadas": voltar fecha só a camada.
   • Desenhar a tela nunca cria histórico (era a origem das entradas duplicadas).
═══════════════════════════════════════════════════════════════ */
const AdmNav = (() => {
    const scroll = {};
    let render = () => { }, current = '', pending = null, started = false;

    const hashOf = (panel, id) => '#' + panel + (id ? '=' + encodeURIComponent(id) : '');
    const parse = hash => {
        const m = String(hash).match(/^#([a-z-]+)(?:=(.+))?$/);
        if (!m) return { panel: 'orders', id: '' };
        const panel = m[1] === 'order' ? 'orders' : m[1];
        return { panel, id: m[2] ? decodeURIComponent(m[2]) : '' };
    };
    const depth = () => history.state?.depth || 0;

    function show() {
        const v = parse(location.hash), key = hashOf(v.panel, v.id);
        if (key === current) return;
        if (current) scroll[current] = window.scrollY;
        current = key;
        render(v.panel, v.id);
        const y = v.id ? 0 : (scroll[key] || 0);
        requestAnimationFrame(() => window.scrollTo(0, y));
    }
    const push = (hash, d, extra = {}) => history.pushState({ adm: true, depth: d, ...extra }, '', hash);
    const replace = (hash, d) => history.replaceState({ adm: true, depth: d }, '', hash);

    function go(panel, id = '') {
        const hash = hashOf(panel, id);
        if (hash === current && !history.state?.layer) return;
        if (id) push(hash, depth() + 1);
        else if (depth() > 0) {
            // volta à raiz e só então aplica o destino (history.go é assíncrono)
            pending = hash; history.go(-depth()); return;
        } else if (panel !== 'orders') push(hash, 1);
        else replace(hash, 0);
        show();
    }

    // ── camadas (modais e editores): observadas pelas classes, sem alterar quem as abre ──
    const layers = [];
    function layer(id, isOpen, close) {
        const l = { id, isOpen, close, open: false };
        layers.push(l);
        new MutationObserver(() => sync(l)).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    }
    function sync(l) {
        const open = l.isOpen();
        if (open === l.open) return;
        l.open = open;
        if (open) push(location.hash, depth() + 1, { layer: l.id });
        else if (history.state?.layer === l.id) history.back();
    }

    window.addEventListener('popstate', () => {
        layers.forEach(l => { if (l.open && history.state?.layer !== l.id) { l.open = false; l.close(); } });
        if (pending) {
            const hash = pending; pending = null;
            if (hash === '#orders') replace(hash, 0); else push(hash, 1);
        }
        show();
    });
    window.addEventListener('hashchange', show);

    function start(renderFn) {
        render = renderFn;
        history.scrollRestoration = 'manual';
        if (!started && !history.state?.adm) {
            const v = parse(location.hash);
            replace('#orders', 0);
            if (v.id) { if (v.panel !== 'orders') push(hashOf(v.panel), 1); push(hashOf(v.panel, v.id), depth() + 1); }
            else if (v.panel !== 'orders') push(hashOf(v.panel), 1);
        }
        started = true; current = '';
        show();
    }
    const up = () => { if (depth() > 0) history.back(); else location.href = '/index.html'; };

    // item já selecionado no menu (barra inferior no celular): o clique não faz nada
    document.addEventListener('click', e => { if (e.target.closest('.adm-nav-item.active')) e.stopPropagation(); }, true);

    return { start, go, up, layer };
})();
window.AdmNav = AdmNav;
