/* ═══════════════════════════════════════════════════════════════
   Programas — hub (carrosséis por categoria) e página do programa.
   Uma página por papel, mesmo arquivo: <body data-page="hub|program">.
   API: índice, /categories/<id>, /programs/<id> (temporadas) e /programs/<id>/seasons/<temporada> (conteúdos).
   Texto i18n: string ou { pt, en } (idioma da página, com o outro de reserva).
   Itens vão para o carrinho único (RequestModule.addCustom) com sport: 'entertainment'.
═══════════════════════════════════════════════════════════════ */
const Ent = (() => {
    const SPORT = 'entertainment';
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
    // Classificação indicativa (campo "classind"): L, 6…18; prefixo "A" = autoclassificação
    function ratingBadge(value) {
        const code = String(value ?? '').trim().toUpperCase();
        const m = code.match(/^(A?)(L|6|10|12|14|16|18)$/);
        if (!m) return '';
        const [, auto, age] = m, pt = LanguageManager.getLanguage().startsWith('pt');
        let label = age === 'L' ? (pt ? 'Livre' : 'All ages')
            : (pt ? `Não recomendado para menores de ${age} anos` : `Not recommended under ${age}`);
        if (auto) label += pt ? ' (autoclassificação)' : ' (self-rated)';
        return `<span class="ent-classind" data-age="${age}" role="img" aria-label="${label}" title="${label}">${code}</span>`;
    }
    // selo depois do subtítulo (aparece mesmo quando um dos dois faltar)
    function subtitleLine(c) {
        const text = L(c.subtitle), badge = ratingBadge(c.classind);
        return text || badge ? `<span class="ent-subline">${text ? `<span class="ent-subtitle">${esc(text)}</span>` : ''}${badge}</span>` : '';
    }

    // "1944–atual" → traduz o "atual" conforme o idioma
    const period = v => String(v || '').replace(/atual|present/i, t('entPresent'));
    const NO_SEASON = 'sem-temporada';
    const SINGLE_SEASON = 'temporada-unica';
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
                <span class="ent-cover${p.cover ? ' has-image' : ''}">${cover}<span class="ent-cover-fallback" aria-hidden="true">${esc(initials(title))}</span><span class="ent-poster-title item-name item-name--wrap">${esc(title)}</span></span>
                ${sub ? `<span class="ent-poster-sub">${esc(sub)}</span>` : ''}
            </a>`;
        },

        render() {
            const cats = (this.data?.categories || []).filter(c => c.programs?.length).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
            if (!cats.length) { $('entCategories').innerHTML = `<div class="empty-state">${t('entEmpty')}</div>`; return; }
            $('entCategories').innerHTML = cats.map(c => `
                <section class="ent-section" id="cat-${esc(c.id)}">
                    <div class="ent-section-head">
                        <h2 class="ent-section-title">${esc(L(c.name))}<span class="counter">${c.programs_count}</span></h2>
                        <div class="ent-section-actions">
                            <a class="home-section-action ent-see-all" href="category.html?id=${encodeURIComponent(c.id)}">${t('entSeeAll')}</a>
                            <div class="ent-nav">
                            <button type="button" class="nav-btn" data-dir="-1" aria-label="${t('entPrev')}">‹</button>
                            <button type="button" class="nav-btn" data-dir="1" aria-label="${t('entNext')}">›</button>
                            </div>
                        </div>
                    </div>
                    <div class="ent-track">${c.programs.map(p => this.poster(p)).join('')}</div>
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

        // Totais no topo (campos do índice)
        updateStats() {
            const d = this.data, size = d.total_size, tb = 1024 ** 4;
            $('totalPrograms').textContent = d.total_records;
            $('totalFiles').textContent = d.total_files;
            $('totalSize').textContent = size < tb ? (size / 1024 ** 3).toFixed(2) + ' GB' : (size / tb).toFixed(2) + ' TB';
            $('totalDuration').textContent = Math.round(d.total_duration / 3600) + 'h';
            $('stats').style.display = 'flex';
            $('stats').removeAttribute('aria-busy');
        },

        // Mesmo desenho da página pronta (totais, cabeçalho e cartazes), para nada saltar ao carregar
        skeleton() {
            const bar = (cls = '') => `<span class="skeleton skeleton--line ${cls}"></span>`;
            const stats = $('stats');
            stats.style.display = 'flex';
            stats.setAttribute('aria-busy', 'true');
            stats.querySelectorAll('.stat-tile-value').forEach(el => el.innerHTML = bar('skel-value'));
            const poster = `<span class="ent-poster"><span class="skeleton ent-cover"></span>${bar('ent-skel-sub')}</span>`;
            $('entCategories').innerHTML = [1, 2].map(() => `<section class="ent-section" aria-hidden="true">
                <div class="ent-section-head">${bar('ent-skel-title')}${bar('ent-skel-link')}</div>
                <div class="ent-track">${poster.repeat(8)}</div></section>`).join('');
        },

        async load() {
            this.skeleton();
            try { this.data = await getJson(''); this.render(); this.updateStats(); }
            catch { $('stats').style.display = 'none'; $('entCategories').innerHTML = errorHtml(); $('entRetry').addEventListener('click', () => this.load()); }
        },

        init() {
            this.load();
            document.addEventListener('languagechange', () => { if (this.data) this.render(); });
        },
    };

    // ═════════════ PROGRAMA ═════════════
    const program = {
        data: null, season: null, query: '', cache: {},

        get contents() { return this.cache[this.season] || []; },   // só a temporada selecionada
        // da mais nova para a mais antiga; "sem temporada" no fim
        get seasons() {
            const rank = s => s.id === NO_SEASON ? -Infinity : (s.number ?? s.year ?? 0);
            return [...(this.data?.seasons || [])].sort((a, b) => rank(b) - rank(a));
        },
        findSeason(id) { return this.seasons.find(s => String(s.id) === String(id)); },
        seasonLabel(s) {
            if (s.id === NO_SEASON) return t('entNoSeason');
            if (s.id === SINGLE_SEASON) return t('entSingleSeason');
            return L(s.title) || `${t('entSeason')} ${s.number ?? s.year ?? ''}`.trim();
        },

        setData(d) {
            this.data = d;
            this.cache = {};
            this.season = this.seasons.length ? String(this.seasons[0].id) : null;
        },

        async fetchSeason(id) {
            if (id == null || this.cache[id]) return;
            const r = await getJson(`programs/${encodeURIComponent(this.data.id)}/seasons/${encodeURIComponent(id)}`);
            this.cache[id] = r.contents || [];
        },

        async selectSeason(id) {
            this.season = id;
            this.renderToolbar();
            $('entList').innerHTML = '<li class="ent-row"><span class="skeleton skeleton--line"></span></li>'.repeat(3);
            try {
                await this.fetchSeason(id);
                if (this.season === id) { this.renderToolbar(); this.renderList(); }   // ignora resposta de aba já trocada
            } catch {
                if (this.season !== id) return;
                $('entList').innerHTML = `<li>${errorHtml()}</li>`;
                $('entRetry').addEventListener('click', () => this.selectSeason(id));
            }
        },

        hostNames(c) { return (c.hosts || []).map(h => h.name).filter(Boolean); },   // na ordem da API
        typeLabel(c) { return c.type ? t(`entType_${c.type}`) : ''; },
        numberLabel(c) { return c.number_label || (c.number != null ? String(c.number).padStart(2, '0') : ''); },

        // item do carrinho (formato do RequestModule)
        cartItem(c) {
            const s = this.findSeason(c.season);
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
            const channel = d.channel;   // os conteúdos chegam por ano: vale a emissora do programa
            const catName = Utils.normalizeSearch(L(d.category?.name));
            // mesmo formato do hub: "1944–atual"
            const year = v => String(v || '').slice(0, 4);
            const total = this.seasons.filter(s => s.id !== NO_SEASON).length;
            const dates = [...new Set([year(d.start_date), d.end_date ? year(d.end_date) : (d.status === 'ongoing' && d.start_date ? t('entPresent') : '')].filter(Boolean))].join('–');
            const badges = [
                channel,
                L(d.country),
                dates,
                d.status && (d.status !== 'ongoing' || !d.start_date) ? status : '',
                total ? `${total} ${t(total === 1 ? 'entSeason' : 'entSeasons').toLowerCase()}` : '',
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
                        ${d.subtitle && L(d.subtitle) ? `<p class="ent-subtitle">${esc(L(d.subtitle))}</p>` : ''}
                        ${d.synopsis ? `<p class="ent-synopsis">${esc(L(d.synopsis))}</p>` : ''}
                        ${tags ? `<div class="match-tags ent-stage-tags">${tags}</div>` : ''}
                    </div>
                </div>`;
        },

        // ── lista ──
        visible() {
            const q = Utils.normalizeSearch(this.query);
            return this.contents
                .filter(c => !q || Utils.normalizeSearch([L(c.title), L(c.subtitle), L(c.description), c.number_label, c.number, c.date, c.channel, c.quality, ...this.hostNames(c)].join(' ')).includes(q))
                .sort((a, b) => (a.number ?? 1e9) - (b.number ?? 1e9) || String(a.date).localeCompare(String(b.date)));
        },

        row(c) {
            const added = this.inCart(c);
            const title = L(c.title) || `${this.typeLabel(c)} ${this.numberLabel(c)}`.trim();
            const num = this.numberLabel(c);
            const meta = [[this.typeLabel(c), num].filter(Boolean).join(' '), fmtDate(c.date)].filter(Boolean).map(esc).join(' · ');
            const logo = c.channel ? `<img src="../channel_logos/${encodeURIComponent(String(c.channel).trim().toLowerCase().replace(/\s+/g, '_'))}.svg" alt="${esc(c.channel)}" class="broadcaster-logo" onerror="this.remove()">` : '';
            const badges = logo + [c.quality, fmtDuration(c.duration), c.format, ...(c.tags || [])].filter(Boolean).map(b => `<span class="tech-badge">${esc(b)}</span>`).join('');
            const first = imgs(c.image)[0];
            const thumb = first ? `<img src="${esc(first)}" alt="" loading="lazy" onerror="this.parentElement.classList.remove('has-image');this.remove()">` : '';
            const showNum = Boolean(num);
            const addText = added ? t('requestAlreadyAdded') : t('requestAddBtnText');
            return `<li class="ent-row">
                <button type="button" class="ent-open" data-open="${esc(c.id)}">
                    <span class="ent-thumb${first ? ' has-image' : ''}">${thumb}${showNum ? `<span class="ent-thumb-num">${esc(num)}</span>` : ''}</span>
                    <span class="ent-row-body">
                        <div class="ent-row-titlesub"><span class="ent-row-title item-name item-name--wrap">${esc(title)}</span>
                        ${subtitleLine(c)}</div>
                        ${meta ? `<span class="ent-row-meta">${meta}</span>` : ''}
                        ${badges ? `<span class="tech-badges row-wrap">${badges}</span>` : ''}
                    </span>
                </button>
                <button type="button" class="button ent-add${added ? ' om-added' : ''}" data-add="${esc(c.id)}" title="${addText}" aria-label="${addText}: ${esc(title)}"><span class="ent-add-text">${addText}</span><span class="ent-add-icon" aria-hidden="true">${added ? '✓' : '+'}</span></button>
            </li>`;
        },

        renderToolbar() {
            const seasons = this.seasons, cur = this.findSeason(this.season);
            const single = cur?.id === SINGLE_SEASON;   // só a temporada única dispensa os chips
            $('entSeasons').innerHTML = seasons.length && !single ? `<div class="chip-group" role="group" aria-label="${t('entSeasons')}">${seasons.map(x => {
                const id = String(x.id), on = id === this.season;
                return `<button type="button" class="chip${on ? ' active' : ''}" data-season="${esc(id)}" aria-pressed="${on}">${esc(this.seasonLabel(x))} <span>${x.contents_count}</span></button>`;
            }).join('')}</div>` : '';
            $('entAddSeason').hidden = !this.contents.length;
            $('entAddSeason').textContent = !cur ? '' : single || cur.id === NO_SEASON ? t('entAddAll') : `${t('entAdd')} ${this.seasonLabel(cur)}`;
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
            const items = this.contents;
            const n = RequestModule.addCustom(items.map(c => this.cartItem(c)));
            Utils.showNotification(n ? t('entAddedN', { n }) : t('requestAlreadyInCart'), n ? 'success' : 'info');
        },

        renderAll() { this.renderHero(); this.renderToolbar(); this.renderList(); },

        async load() {
            const id = new URLSearchParams(location.search).get('id');
            if (!id) { $('entHero').innerHTML = `<div class="empty-state">${t('entNoProgram')}</div>`; $('entBody').hidden = true; return; }
            $('entHero').innerHTML = '<div class="ent-hero-skel"><span class="skeleton ent-cover ent-cover--hero"></span><span class="skeleton skeleton--line"></span></div>';
            try {
                this.setData(await getJson(`programs/${encodeURIComponent(id)}`));
                $('entBody').hidden = false;
                this.renderHero();
                if (this.season != null) await this.selectSeason(this.season);
                else { this.renderToolbar(); this.renderList(); }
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
                if (chip) this.selectSeason(chip.dataset.season);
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
    // Ícones das linhas do modal (os mesmos do modal de partidas; os demais seguem o mesmo traço)
    const ICONS = {
        date: '<svg viewBox="0 0 12 15" fill="currentcolor" xmlns="http://www.w3.org/2000/svg" class="cf-icon-svg"><path d="M11.882 3.187a.476.476 0 0 1 .475.475v11.063a.476.476 0 0 1-.475.475H1.118a.476.476 0 0 1-.475-.475V3.662a.476.476 0 0 1 .475-.475h1.328v.721a1.425 1.425 0 0 0 2.85 0v-.72H7.71v.72a1.425 1.425 0 0 0 2.85 0v-.72zm-.634 3.37H1.752v7.535h9.496zm-7.384.821H2.621V8.67h1.243zm0 2.292H2.621v1.292h1.243zm0 2.292H2.621v1.291h1.243zm.561-8.054V2.475a.554.554 0 1 0-1.108 0v1.433a.554.554 0 1 0 1.108 0zm1.613 3.47H4.794V8.67h1.244zm0 2.292H4.794v1.292h1.244zm0 2.292H4.794v1.291h1.244zm2.174-4.584H6.968V8.67h1.244zm0 2.292H6.968v1.292h1.244zm0 2.292H6.968v1.291h1.244zm1.477-8.054V2.475a.554.554 0 0 0-1.108 0v1.433a.554.554 0 0 0 1.108 0zm.696 3.47H9.142V8.67h1.243zm0 2.292H9.142v1.292h1.243zm0 2.292H9.142v1.291h1.243z"/></svg>',
        channel: '<svg viewBox="0 0 22 23" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M21.0254 8.40554C20.7987 8.20998 20.5218 8.09678 20.3141 8.02584C20.0833 7.94703 19.8184 7.88184 19.5383 7.82624C18.9764 7.71473 18.2727 7.62624 17.4908 7.55704C15.9221 7.41822 13.955 7.34998 12 7.34998C10.045 7.34997 8.0779 7.41821 6.50923 7.55704C5.7273 7.62623 5.02357 7.71473 4.46174 7.82624C4.18161 7.88184 3.91672 7.94703 3.68594 8.02583C3.4782 8.09677 3.20126 8.20998 2.97462 8.40553C2.76112 8.58976 2.63916 8.81815 2.56971 8.97159C2.49263 9.14189 2.43333 9.32752 2.38581 9.50895C2.29052 9.87283 2.21854 10.3144 2.16365 10.7872C2.05319 11.7386 2 12.9242 2 14.1032C2 15.283 2.05326 16.4858 2.16311 17.4726C2.21784 17.9643 2.28883 18.4229 2.38053 18.807C2.46043 19.1416 2.59126 19.5854 2.85131 19.906C3.08981 20.2 3.43086 20.3352 3.60561 20.3981C3.82965 20.4789 4.09015 20.5429 4.36115 20.596C4.90739 20.703 5.60964 20.7873 6.39637 20.853C7.97657 20.9851 9.99449 21.05 12 21.05C14.0055 21.05 16.0234 20.9851 17.6036 20.853C18.3904 20.7873 19.0926 20.703 19.6388 20.596C19.9098 20.5429 20.1703 20.4789 20.3944 20.3981C20.5691 20.3352 20.9102 20.2 21.1487 19.906C21.4087 19.5854 21.5396 19.1416 21.6195 18.807C21.7112 18.4229 21.7822 17.9643 21.8369 17.4726C21.9467 16.4858 22 15.283 22 14.1032C22 12.9242 21.9468 11.7386 21.8363 10.7872C21.7815 10.3144 21.7095 9.87284 21.6142 9.50896C21.5667 9.32752 21.5074 9.14189 21.4303 8.9716C21.3608 8.81815 21.2389 8.58976 21.0254 8.40554Z" stroke="currentcolor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="11.4858" y1="6.44995" x2="8.39999" y2="3.36416" stroke="currentcolor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="1" y1="-1" x2="5.36396" y2="-1" transform="matrix(0.707107 -0.707107 -0.707107 -0.707107 11.1 6.44995)" stroke="currentcolor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        host: '<svg viewBox="0 0 23 23" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M19 10V12C19 15.866 15.866 19 12 19M5 10V12C5 15.866 8.13401 19 12 19M12 19V22M8 22H16M12 15C10.3431 15 9 13.6569 9 12V5C9 3.34315 10.3431 2 12 2C13.6569 2 15 3.34315 15 5V12C15 13.6569 13.6569 15 12 15Z" stroke="currentcolor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        source: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentcolor" class="cf-icon-svg"><path d="M13.27 14.91a.554.554 0 0 1-.392-.946 6.201 6.201 0 1 0-8.763 0 .554.554 0 1 1-.784.784 7.31 7.31 0 1 1 10.331 0 .55.55 0 0 1-.392.162zm-2.16-2.159a.554.554 0 0 1-.392-.946 3.142 3.142 0 1 0-4.444 0 .554.554 0 0 1-.783.784 4.25 4.25 0 1 1 6.011 0 .553.553 0 0 1-.391.162zm-1.117 3.32H9.05V10.99a1.511 1.511 0 1 0-1.108 0v5.081H7a.554.554 0 0 0 0 1.109h2.993a.554.554 0 0 0 0-1.109z"/></svg>',
        quality: '<svg viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7 5V19M17 5V19M3 8H7M17 8H21M3 16H7M17 16H21M3 12H7M17 12H21M6.2 20H17.8C18.9201 20 19.4802 20 19.908 19.782C20.2843 19.5903 20.5903 19.2843 20.782 18.908C21 18.4802 21 17.9201 21 16.8V7.2C21 6.0799 21 5.51984 20.782 5.09202C20.5903 4.71569 20.2843 4.40973 19.908 4.21799C19.4802 4 18.9201 4 17.8 4H6.2C5.0799 4 4.51984 4 4.09202 4.21799C3.71569 4.40973 3.40973 4.71569 3.21799 5.09202C3 5.51984 3 6.07989 3 7.2V16.8C3 17.9201 3 18.4802 3.21799 18.908C3.40973 19.2843 3.71569 19.5903 4.09202 19.782C4.51984 20 5.07989 20 6.2 20Z" stroke="currentcolor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        audio: '<svg viewBox="0 0 22 22" id="Layer_1" data-name="Layer 1" xmlns="http://www.w3.org/2000/svg"><polyline class="cls-1" points="23.45 11.04 21.55 11.04 18.68 17.73 17.73 17.73 17.73 6.27 16.77 6.27 12.96 22.5 12 22.5 12 1.5 11.04 1.5 7.23 17.73 6.27 17.73 6.27 6.27 6.27 6.27 5.32 6.27 2.46 11.04 0.55 11.04"  stroke="currentcolor" stroke-width="2" stroke-linecap="round"/></svg>',
        duration: '<svg viewBox="0 0 23 23" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M23 12C23 18.0751 18.0751 23 12 23C5.92487 23 1 18.0751 1 12C1 5.92487 5.92487 1 12 1C18.0751 1 23 5.92487 23 12ZM3.00683 12C3.00683 16.9668 7.03321 20.9932 12 20.9932C16.9668 20.9932 20.9932 16.9668 20.9932 12C20.9932 7.03321 16.9668 3.00683 12 3.00683C7.03321 3.00683 3.00683 7.03321 3.00683 12Z" fill="currentcolor"/><path d="M12 5C11.4477 5 11 5.44771 11 6V12.4667C11 12.4667 11 12.7274 11.1267 12.9235C11.2115 13.0898 11.3437 13.2343 11.5174 13.3346L16.1372 16.0019C16.6155 16.278 17.2271 16.1141 17.5032 15.6358C17.7793 15.1575 17.6155 14.5459 17.1372 14.2698L13 11.8812V6C13 5.44772 12.5523 5 12 5Z" fill="currentcolor"/></svg>',
        size: '<svg viewBox="0 0 23 23" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M19 9V17.8C19 18.9201 19 19.4802 18.782 19.908C18.5903 20.2843 18.2843 20.5903 17.908 20.782C17.4802 21 16.9201 21 15.8 21H8.2C7.07989 21 6.51984 21 6.09202 20.782C5.71569 20.5903 5.40973 20.2843 5.21799 19.908C5 19.4802 5 18.9201 5 17.8V6.2C5 5.07989 5 4.51984 5.21799 4.09202C5.40973 3.71569 5.71569 3.40973 6.09202 3.21799C6.51984 3 7.0799 3 8.2 3H13M19 9L13 3M19 9H14C13.4477 9 13 8.55228 13 8V3" stroke="currentcolor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        season: '<svg class="cf-icon-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="12" height="9" rx="1.5"/><path d="M4 2.5h8"/></svg>',
        type: '<svg class="cf-icon-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 2h5.5l6.5 6.5-5.5 5.5L2 7.5z"/><path d="M5 5h.01"/></svg>',
        number: '<svg class="cf-icon-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2.5 4.5 13.5M11.500 2.500 10 13.500M2.500 6h11M2.500 10h11"/></svg>',
        format: '<svg class="cf-icon-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.500 1.500h6L13 5v9.500H3.500z"/><path d="M9.500 1.500V5H13"/></svg>',
        subtitles: '<svg class="cf-icon-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.500" y="3" width="13" height="10" rx="2"/><path d="M4 9h3M9 9h3"/></svg>',
        info: '<svg class="cf-icon-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M8 7.500V11M8 5h.01"/></svg>',
    };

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
            const s = program.findSeason(c.season);
            const list = rows => Elements.setDetailList(rows.filter(([, v]) => v !== '' && v != null && v !== false)
                .map(([label, v, icon]) => ({ label, value: esc(v), svg: ICONS[icon] || ICONS.info })));
            const info = list([
                [t('entSeason'), s ? program.seasonLabel(s) : '', 'season'],
                [t('entType'), program.typeLabel(c), 'type'],
                [t('entNumber'), program.numberLabel(c), 'number'],
                [t('entDate'), fmtDate(c.date), 'date'],
                [t('entChannel'), c.channel, 'channel'],
                [t('entDuration'), fmtDuration(c.duration), 'duration'],
            ]);
            const tech = list([
                [t('entQuality'), c.quality, 'quality'],
                [t('entSource'), L(c.source), 'source'],
                [t('entFormat'), c.format, 'format'],
                [t('entSize'), c.size_bytes ? Utils.formatSize(c.size_bytes) : '', 'size'],
                [t('entAudio'), (c.audio || []).join(', '), 'audio'],
                [t('entSubtitles'), (c.subtitles || []).join(', '), 'subtitles'],
            ]);
            const hosts = program.hostNames(c);
            const extra = list([
                [t(hosts.length > 1 ? 'entHosts' : 'entHost'), hosts.join(', '), 'host'],
                ...(c.details || []).map(f => [L(f.label), L(f.value), 'info']),
            ]);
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
            $('entModalTitle').innerHTML = `<div class="section-title modal-title-competition">${esc(L(d.title))}</div><div class="modal-title-phase">${esc(title)}</div>${subtitleLine(c)}`;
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
    // Admin: abre o modal de um conteúdo; contents/<id> já traz o programa e a temporada
    async function openContent(contentId, extraHtml = '') {
        const c = await getJson(`contents/${encodeURIComponent(contentId)}`);
        program.data = { ...c.program, seasons: c.season ? [c.season] : [] };
        Modal.open({ ...c, season: c.season?.id });
        $('ent-modal').querySelector('.modal-foot')?.remove();
        $('entModalBody').insertAdjacentHTML('afterbegin', extraHtml);
    }
    return { init, L, img, getJson, period, openContent, closeModal: () => Modal.close() };
})();

document.addEventListener('DOMContentLoaded', async () => { await window._headerPromise; Ent.init(); });
