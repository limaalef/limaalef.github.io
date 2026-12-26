/* ═══════════════════════════════════════════════════════════════
   Programas — hub (carrosséis por categoria) e página do programa.
   Uma página por papel, mesmo arquivo: <body data-page="hub|program">.
   Dados (KV): {ENTERTAINMENT_API_BASE}/index e /programs/<id> — formato em docs/entertainment-examples.
   Texto i18n: string ou { pt, en } (idioma da página, com o outro de reserva).
   Itens vão para o carrinho único (RequestModule.addCustom) com sport: 'entertainment'.
═══════════════════════════════════════════════════════════════ */
const Ent = (() => {
    const SPORT = 'entertainment';
    const HUB_LIMIT = 10; // itens por carrossel na home (os mais recentes por updated_at)
    const $ = id => document.getElementById(id);
    const esc = v => Utils.escapeHtml(v);
    const t = (key, vars = {}) => Object.entries(vars).reduce((txt, [k, v]) => txt.replace(`{${k}}`, v), LanguageManager.t(key));
    const isPt = () => String(LanguageManager.getLanguage() || 'pt').toLowerCase().startsWith('pt');

    // ── helpers de dados ──
    // `image` aceita texto ou lista; a primeira é a exibida na lista, todas vão para o carrossel do modal
    const imgs = v => (Array.isArray(v) ? v : [v]).filter(Boolean).map(x => img(x));
    const L = v => {
        if (v && typeof v === 'object' && !Array.isArray(v)) {
            const pt = v.pt || '', en = v.en || '';
            return isPt() ? (pt || en) : (en || pt);
        }
        return v ?? '';
    };
    const img = p => !p ? '' : /^(https?:)?\/\/|^\//.test(p) ? p : CONFIG.IMAGE_CONTENT_URL + p;
    const initials = s => String(s).trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

    // "2024", "2024-03" ou "2024-03-10" → 2024 / 03/2024 / 10/03/2024
    function fmtDate(v) {
        const m = String(v ?? '').match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/);
        return m ? [m[3], m[2], m[1]].filter(Boolean).join('/') : String(v ?? '');
    }
    // Duração no padrão dos outros modais (HH:mm:ss). Aceita segundos (número) ou texto já formatado.
    function fmtDuration(v) {
        if (typeof v === 'string' && v.includes(':')) return v;
        const sec = Math.round(+v || 0);
        if (!sec) return '';
        const p = n => String(n).padStart(2, '0');
        return `${p(Math.floor(sec / 3600))}:${p(Math.floor(sec % 3600 / 60))}:${p(sec % 60)}`;
    }
    // "1944–atual" → traduz o "atual" conforme o idioma
    const period = v => String(v || '').replace(/atual|present/i, t('entPresent'));
    const countText = n => t(n === 1 ? 'entContentsOne' : 'entContentsMany', { n });

    async function getJson(path) {
        const res = await fetch(`${CONFIG.ENTERTAINMENT_API_BASE}${path}`, { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
    }

    const errorHtml = () => `<div class="empty-state ent-error">${t('entLoadError')}<br><button type="button" class="button" id="entRetry">${t('entRetry')}</button></div>`;

    // ═════════════ HUB ═════════════
    const hub = {
        data: null,

        poster(p) {
            const title = L(p.title);
            const cover = p.cover ? `<img src="${esc(img(p.cover))}" alt="" loading="lazy" onerror="this.parentElement.classList.remove('has-image');this.remove()">` : '';
            const sub = [period(p.years), p.channel].filter(Boolean).join(' · ');
            return `<a class="ent-poster" href="program.html?id=${encodeURIComponent(p.id)}">
                <span class="ent-cover${p.cover ? ' has-image' : ''}">${cover}<span class="ent-cover-fallback" aria-hidden="true">${esc(initials(title))}</span><span class="ent-poster-title item-name">${esc(title)}</span></span>
                ${sub ? `<span class="ent-poster-sub">${esc(sub)}</span>` : ''}
            </a>`;
        },

        render() {
            const cats = (this.data?.categories || []).filter(c => c.programs?.length).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
            if (!cats.length) { $('entCategories').innerHTML = `<div class="empty-state">${t('entEmpty')}</div>`; return; }
            const recent = c => [...c.programs].sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))).slice(0, HUB_LIMIT);
            $('entCategories').innerHTML = cats.map(c => `
                <section class="ent-section" id="cat-${esc(c.id)}">
                    <div class="ent-section-head">
                        <h2 class="ent-section-title">${esc(L(c.name))}<span class="counter">${c.programs.length}</span></h2>
                        <div class="ent-section-actions">
                            <a class="home-section-action ent-see-all" href="category.html?id=${encodeURIComponent(c.id)}">${t('entSeeAll')}</a>
                            <div class="ent-nav">
                            <button type="button" class="nav-btn" data-dir="-1" aria-label="${t('entPrev')}">‹</button>
                            <button type="button" class="nav-btn" data-dir="1" aria-label="${t('entNext')}">›</button>
                            </div>
                        </div>
                    </div>
                    <div class="ent-track">${recent(c).map(p => this.poster(p)).join('')}</div>
                </section>`).join('');
            document.querySelectorAll('.ent-section').forEach(sec => this.wire(sec));
            if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
        },

        // Setas do carrossel: rolam 80% da largura e desabilitam nas pontas
        wire(sec) {
            const track = sec.querySelector('.ent-track');
            const [prev, next] = sec.querySelectorAll('.nav-btn');
            const sync = () => {
                prev.disabled = track.scrollLeft <= 2;
                next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
            };
            [prev, next].forEach(b => b.addEventListener('click', () => track.scrollBy({ left: +b.dataset.dir * track.clientWidth * 0.8, behavior: 'smooth' })));
            track.addEventListener('scroll', sync, { passive: true });
            sync();
        },

        // Totais no topo: mesmos campos que o collection recebe da API
        updateStats() {
            const d = this.data, box = $('stats');
            const count = d.pagination?.total_items || d.total_registros || d.total_records
                || (d.categories || []).reduce((n, c) => n + (c.programs?.length || 0), 0);
            const size = Number(d.total_size), tb = 1024 ** 4;
            const hours = d.total_hours || (d.total_duration ? d.total_duration / 3600 : 0);
            const values = {
                totalPrograms: count,
                totalFiles: d.total_files,
                totalSize: size ? (size < tb ? (size / 1024 ** 3).toFixed(2) + ' GB' : (size / tb).toFixed(2) + ' TB') : null,
                totalDuration: hours ? Math.round(hours) + 'h' : null,
            };
            Object.entries(values).forEach(([id, v]) => {
                $(id).textContent = v ?? '';
                $(id).parentElement.hidden = v == null;
            });
            // sem nenhum total na resposta, o bloco não aparece
            box.style.display = (values.totalFiles ?? values.totalSize ?? values.totalDuration) == null ? 'none' : 'flex';
        },

        skeleton() {
            $('entCategories').innerHTML = [1, 2].map(() => `<section class="ent-section">
                <div class="ent-section-head"><span class="skeleton skeleton--line" style="max-width:10rem"></span></div>
                <div class="ent-track">${Array.from({ length: 8 }, () => '<span class="ent-poster"><span class="skeleton ent-cover"></span></span>').join('')}</div></section>`).join('');
        },

        async load() {
            this.skeleton();
            try { this.data = await getJson(''); this.render(); this.updateStats(); }
            catch { $('entCategories').innerHTML = errorHtml(); $('entRetry').addEventListener('click', () => this.load()); }
        },

        init() {
            this.load();
            document.addEventListener('languagechange', () => { if (this.data) this.render(); });
        },
    };

    // ═════════════ PROGRAMA ═════════════
    const program = {
        data: null, season: null, query: '',

        get contents() { return this.data?.contents || []; },
        get seasons() { return [...(this.data?.seasons || [])].sort((a, b) => (b.number ?? b.year ?? 0) - (a.number ?? a.year ?? 0)); },
        seasonLabel(s) { return L(s.title) || `${t('entSeason')} ${s.number ?? ''}`.trim(); },
        typeLabel(c) { return c.type ? t(`entType_${c.type}`) : ''; },
        numberLabel(c) { return c.number_label || (c.number != null ? String(c.number).padStart(2, '0') : ''); },

        // item do carrinho (formato do RequestModule)
        cartItem(c) {
            const s = this.seasons.find(x => x.id === c.season);
            return {
                id: c.id, sport: SPORT, program_id: this.data.id,
                label: `${L(this.data.title)} — ${L(c.title) || [s && this.seasonLabel(s), this.numberLabel(c)].filter(Boolean).join(' ')}`,
                date: fmtDate(c.date),
                meta: L(this.data.category?.name) || t('entTitle'),
                station: c.channel || '',
            };
        },
        inCart: c => typeof RequestModule !== 'undefined' && RequestModule.isInCart(c.id, SPORT),   // o admin não tem carrinho

        // ── topo "big screen" (mesma linguagem do herói da partida: imagem 16:9, degradê, texto sobre a imagem) ──
        renderHero() {
            const d = this.data, title = L(d.title);
            document.title = `${title} — Archive @limaalef`;
            const bg = d.backdrop || d.cover;
            const status = d.status ? t(`entStatus_${d.status}`) : '';
            // Tudo vira badge (sem lista duplicada abaixo). Categoria não entra: já aparece acima do nome.
            // Emissora só entra se TODO o conteúdo for de uma única emissora.
            const chans = [...new Set(this.contents.map(c => c.channel).filter(Boolean))];
            const channel = (chans.length ? chans.length === 1 : !!d.channel) ? (chans[0] || d.channel) : '';
            const catName = Utils.normalizeSearch(L(d.category?.name));
            // mesmo formato do hub: "1944–atual"
            const year = v => String(v || '').slice(0, 4);
            const dates = [year(d.start_date), d.end_date ? year(d.end_date) : (d.status === 'ongoing' && d.start_date ? t('entPresent') : '')].filter(Boolean).join('–');
            const badges = [
                channel,
                L(d.country),
                period(d.years) || dates,
                d.status && (d.status !== 'ongoing' || !(d.years || d.start_date)) ? status : '',
                this.seasons.length ? `${this.seasons.length} ${t(this.seasons.length === 1 ? 'entSeason' : 'entSeasons').toLowerCase()}` : '',
                ...(d.genres || []).map(L).filter(g => g && Utils.normalizeSearch(g) !== catName),
                ...(d.facts || []).map(f => [L(f.label), L(f.value)].filter(Boolean).join(': ')),
            ].filter(Boolean);
            const tags = badges.map(x => `<span class="match-tag">${esc(x)}</span>`).join('');
            $('entHero').innerHTML = `
                <div class="ent-stage${bg ? '' : ' ent-stage--no-image'}">
                    ${bg ? `<img class="ent-stage-img" src="${esc(img(bg))}" alt="" onerror="this.parentElement.classList.add('ent-stage--no-image');this.remove()">` : ''}
                    <div class="ent-stage-text">
                        ${d.category ? `<a class="section-title modal-title-competition ent-crumb" href="category.html?id=${encodeURIComponent(d.category.id)}">${esc(L(d.category.name))}</a>` : ''}
                        <h1 class="ent-hero-title">${esc(title)}</h1>
                        ${d.original_title && d.original_title !== title ? `<div class="modal-title-phase">${esc(d.original_title)}</div>` : ''}
                        ${d.synopsis ? `<p class="ent-synopsis">${esc(L(d.synopsis))}</p>` : ''}
                        ${tags ? `<div class="match-tags ent-stage-tags">${tags}</div>` : ''}
                    </div>
                </div>`;
        },

        // ── lista ──
        visible() {
            const q = Utils.normalizeSearch(this.query);
            return this.contents
                .filter(c => !this.seasons.length || c.season === this.season)
                .filter(c => !q || Utils.normalizeSearch([L(c.title), L(c.description), c.number_label, c.number, c.date, c.channel, c.quality].join(' ')).includes(q))
                .sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9) || String(a.date).localeCompare(String(b.date)));
        },

        row(c) {
            const added = this.inCart(c);
            const title = L(c.title) || `${this.typeLabel(c)} ${this.numberLabel(c)}`.trim();
            const num = this.numberLabel(c);
            const meta = [[this.typeLabel(c), num].filter(Boolean).join(' '), fmtDate(c.date), fmtDuration(c.duration)].filter(Boolean).map(esc).join(' · ');
            const logo = c.channel ? `<img src="../channel_logos/${encodeURIComponent(String(c.channel).trim().toLowerCase().replace(/\s+/g, '_'))}.svg" alt="${esc(c.channel)}" class="broadcaster-logo" onerror="this.remove()">` : '';
            const badges = logo + [c.quality, c.format, ...(c.tags || [])].filter(Boolean).map(b => `<span class="tech-badge">${esc(b)}</span>`).join('');
            const first = imgs(c.image)[0];
            const thumb = first ? `<img src="${esc(first)}" alt="" loading="lazy" onerror="this.parentElement.classList.remove('has-image');this.remove()">` : '';
            const showNum = num && !(c.number != null && title.includes(String(c.number)));
            const addText = added ? t('requestAlreadyAdded') : t('requestAddBtnText');
            return `<li class="ent-row">
                <button type="button" class="ent-open" data-open="${esc(c.id)}">
                    <span class="ent-thumb${first ? ' has-image' : ''}">${thumb}${showNum ? `<span class="ent-thumb-num">${esc(num)}</span>` : ''}</span>
                    <span class="ent-row-body">
                        <span class="ent-row-title item-name">${esc(title)}</span>
                        ${meta ? `<span class="ent-row-meta">${meta}</span>` : ''}
                        ${badges ? `<span class="tech-badges row-wrap">${badges}</span>` : ''}
                    </span>
                </button>
                <button type="button" class="button ent-add${added ? ' om-added' : ''}" data-add="${esc(c.id)}" title="${addText}" aria-label="${addText}: ${esc(title)}"><span class="ent-add-text">${addText}</span><span class="ent-add-icon" aria-hidden="true">${added ? '✓' : '+'}</span></button>
            </li>`;
        },

        renderToolbar() {
            const has = this.seasons.length > 0;
            $('entSeasons').innerHTML = has ? `<div class="chip-group" role="group" aria-label="${t('entSeason')}">${this.seasons.map(s => {
                const n = this.contents.filter(c => c.season === s.id).length;
                return `<button type="button" class="chip${s.id === this.season ? ' active' : ''}" data-season="${esc(s.id)}">${esc(this.seasonLabel(s))} <span>${n}</span></button>`;
            }).join('')}</div>` : '';
            $('entAddSeason').hidden = !has;
            const cur = this.seasons.find(x => x.id === this.season);
            $('entAddSeason').textContent = `${t('entAddSeason')} ${cur ? this.seasonLabel(cur) : ''}`.trim();
        },

        renderList() {
            const list = this.visible();
            $('entList').innerHTML = list.length ? list.map(c => this.row(c)).join('') : `<li class="empty-state">${t('entNoItems')}</li>`;
        },

        syncButtons() {
            document.querySelectorAll('.ent-add[data-add]').forEach(b => {
                const c = this.contents.find(x => x.id === b.dataset.add);
                if (!c) return;
                const on = this.inCart(c);
                b.classList.toggle('om-added', on);
                b.title = b.querySelector('.ent-add-text').textContent = on ? t('requestAlreadyAdded') : t('requestAddBtnText');
                b.querySelector('.ent-add-icon').textContent = on ? '✓' : '+';
            });
            Modal.sync();
        },

        add(c) {
            if (this.inCart(c)) { Utils.showNotification(t('requestAlreadyInCart'), 'info'); return; }
            RequestModule.addCustom(this.cartItem(c));
            Utils.showNotification(t('requestAdded'), 'success');
        },

        addSeason() {
            const items = this.contents.filter(c => c.season === this.season);
            const n = RequestModule.addCustom(items.map(c => this.cartItem(c)));
            Utils.showNotification(n ? t('entAddedN', { n }) : t('requestAlreadyInCart'), n ? 'success' : 'info');
        },

        renderAll() { this.renderHero(); this.renderToolbar(); this.renderList(); },

        async load() {
            const id = new URLSearchParams(location.search).get('id');
            if (!id) { $('entHero').innerHTML = `<div class="empty-state">${t('entNoProgram')}</div>`; $('entBody').hidden = true; return; }
            $('entHero').innerHTML = '<div class="ent-hero-skel"><span class="skeleton ent-cover ent-cover--hero"></span><span class="skeleton skeleton--line"></span></div>';
            try {
                this.data = await getJson(`programs/${encodeURIComponent(id)}`);
                this.season = (this.seasons.find(x => this.contents.some(c => c.season === x.id)) || this.seasons[0])?.id ?? null;
                $('entBody').hidden = false;
                this.renderAll();
            } catch {
                $('entBody').hidden = true;
                $('entHero').innerHTML = errorHtml();
                $('entRetry').addEventListener('click', () => this.load());
            }
        },

        init() {
            this.load();
            let timer;
            $('entSearch').addEventListener('input', e => { clearTimeout(timer); timer = setTimeout(() => { this.query = e.target.value; this.renderList(); }, 120); });
            $('entSeasons').addEventListener('click', e => {
                const chip = e.target.closest('[data-season]');
                if (!chip) return;
                this.season = chip.dataset.season;
                this.renderToolbar(); this.renderList();
            });
            $('entAddSeason').addEventListener('click', () => this.addSeason());
            $('entList').addEventListener('click', e => {
                const addBtn = e.target.closest('[data-add]');
                const row = e.target.closest('[data-open]');
                if (addBtn) { e.stopPropagation(); this.add(this.contents.find(c => c.id === addBtn.dataset.add)); return; }
                if (row) Modal.open(this.contents.find(c => String(c.id) === row.dataset.open));
            });
            document.addEventListener('cartchange', () => this.syncButtons());
            document.addEventListener('languagechange', () => { if (this.data) this.renderAll(); Modal.refresh(); });
        },
    };

    // ═════════════ MODAL DO CONTEÚDO ═════════════
    const Modal = {
        current: null,

        ensure() {
            let el = $('ent-modal');
            if (el) return el;
            el = document.createElement('div');
            el.className = 'modal ent-modal';
            el.id = 'ent-modal';
            el.setAttribute('role', 'dialog');
            el.setAttribute('aria-modal', 'true');
            el.innerHTML = `<div class="modal-content modal-down-effect">
                <div class="modal-header modal-down">
                    <button type="button" class="btn close-btn" aria-label="${t('entClose')}" id="entModalClose">×</button>
                    <h2 class="modal-title" id="entModalTitle"></h2>
                </div>
                <div class="modal-body" id="entModalBody"></div>
            </div>`;
            el.addEventListener('click', e => { if (e.target === el) this.close(); });
            el.querySelector('#entModalClose').addEventListener('click', () => this.close());
            document.addEventListener('keydown', e => { if (e.key === 'Escape' && el.classList.contains('active')) this.close(); });
            document.body.appendChild(el);
            return el;
        },

        // Blocos no mesmo formato dos modais de partida: título + lista rótulo/valor (Elements.section)
        sections(c) {
            const s = program.seasons.find(x => x.id === c.season);
            const list = rows => Elements.setDetailList(rows.filter(([, v]) => v !== '' && v != null && v !== false)
                .map(([label, v]) => ({ label, value: esc(v) })));
            const info = list([
                [t('entSeason'), s ? program.seasonLabel(s) : ''],
                [t('entType'), program.typeLabel(c)],
                [t('entNumber'), program.numberLabel(c)],
                [t('entDate'), fmtDate(c.date)],
                [t('entChannel'), c.channel],
                [t('entDuration'), fmtDuration(c.duration)],
            ]);
            const tech = list([
                [t('entQuality'), c.quality],
                [t('entSource'), L(c.source)],
                [t('entFormat'), c.format],
                [t('entSize'), c.size_bytes ? Utils.formatSize(c.size_bytes) : ''],
                [t('entAudio'), (c.audio || []).join(', ')],
                [t('entSubtitles'), (c.subtitles || []).join(', ')],
            ]);
            const extra = list((c.details || []).map(f => [L(f.label), L(f.value)]));
            const desc = c.description ? `<div class="detail-value ent-modal-desc">${esc(L(c.description))}</div>` : '';
            return [
                Elements.section(t('entDescription'), desc, 'detail-item ent-modal-desc-box'),
                Elements.section(t('entContentInfo'), info),
                Elements.section(t('technicalInfo'), tech),
                Elements.section(t('entMoreInfo'), extra),
                ModalBodies._notes(c.notes ? esc(c.notes) : ''),
            ].join('');
        },

        render() {
            const c = this.current;
            if (!c) return;
            const d = program.data;
            const title = L(c.title) || `${program.typeLabel(c)} ${program.numberLabel(c)}`.trim();
            $('entModalTitle').innerHTML = `<div class="section-title modal-title-competition">${esc(L(d.title))}</div><div class="modal-title-phase">${esc(title)}</div>`;
            const pics = imgs(c.image);
            const cid = 'ent-carousel';
            $('entModalBody').innerHTML = `
                ${pics.length ? ImageCarousel.renderHTML(pics, cid) : ''}
                <div class="modal-division">
                    ${this.sections(c)}
                </div>
                `;
            ModalFoot.set($('ent-modal'), `<div class="score-header-buttons"><div class="score-button-container"><button type="button" class="score-button modal-add-btn" id="entModalAdd"><span></span></button></div></div>`);
            if (pics.length > 1) ImageCarousel.init(cid, pics);
            $('entModalAdd').addEventListener('click', () => program.add(c));
            this.sync();
        },

        sync() {
            const btn = $('entModalAdd');
            if (!btn || !this.current) return;
            const on = program.inCart(this.current);
            btn.classList.toggle('om-added', on);
            btn.title = btn.querySelector('span').textContent = on ? t('requestAlreadyAdded') : t('requestAddBtnText');
        },

        open(c) {
            if (!c) return;
            const el = this.ensure();
            this.current = c;
            this.render();
            el.classList.add('active');
            document.body.style.overflow = 'hidden';
        },
        refresh() { if ($('ent-modal')?.classList.contains('active')) this.render(); },
        close() {
            $('ent-modal')?.classList.remove('active');
            document.body.style.overflow = '';
            this.current = null;
        },
    };

    function init() {
        const page = document.body.dataset.page;
        if (page) document.body.classList.add('theme-programs');
        if (page === 'hub') hub.init();
        if (page === 'program') program.init();
    }
    // Admin: abre o modal de um conteúdo sem estar na página do programa
    async function openContent(programId, contentId, extraHtml = '') {
        program.data = await getJson(`programs/${encodeURIComponent(programId)}`);
        const c = program.contents.find(x => String(x.id) === String(contentId));
        if (!c) throw new Error('conteúdo não encontrado no programa');
        Modal.open(c);
        $('ent-modal').querySelector('.modal-foot')?.remove();
        $('entModalBody').insertAdjacentHTML('afterbegin', extraHtml);
    }
    return { init, L, img, getJson, period, openContent, closeModal: () => Modal.close() };
})();

document.addEventListener('DOMContentLoaded', async () => { await window._headerPromise; Ent.init(); });
