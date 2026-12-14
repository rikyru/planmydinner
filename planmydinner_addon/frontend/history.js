import { defineComponent } from 'vue';
import { localISO } from './dates.js';
import MensaModal from './mensa.js?v=10';

/**
 * Vista Storico: diario settimanale con kcal/macro per giorno
 * (dati da /integration/summary) e pasti dal piano salvato.
 */
const HistoryView = defineComponent({
    name: 'HistoryView',
    inject: ['toast'],
    components: { MensaModal },
    template: `
        <div class="history-view">
            <h2>Storico</h2>

            <!-- Box pasti dimenticati -->
            <div v-if="unlogged.length" class="card unlogged-box">
                <div style="display:flex;align-items:center;gap:8px;">
                    <strong>📋 Pasti da registrare ({{ unlogged.length }})</strong>
                    <button @click="loadUnlogged" class="btn-sm btn-secondary" style="margin-left:auto;" title="Aggiorna">🔄</button>
                </div>
                <div v-for="m in unlogged" :key="m.date + m.meal_type" class="unlogged-row">
                    <span class="unlogged-row__date">{{ shortDate(m.date) }}</span>
                    <span title="pranzo/cena">{{ m.meal_type === 'pranzo' ? '☀️' : '🌙' }}</span>
                    <span class="unlogged-row__name">{{ m.name }}</span>
                    <button @click="markUnloggedEaten(m)" class="btn-sm btn-consumed" title="Mangiato come da piano" :disabled="!m.recipe_id">✓</button>
                    <button @click="markUnloggedNotEaten(m)" class="btn-sm btn-secondary" title="Non mangiato">✗</button>
                    <button @click="openUnloggedMensa(m)" class="btn-sm btn-secondary" title="Ho mangiato altro">✎</button>
                </div>
            </div>
            <mensa-modal v-if="unloggedMensaFor"
                         :profile-id="profiles[0]?.id"
                         :meal-type="unloggedMensaFor.meal_type"
                         :meal-date="unloggedMensaFor.date"
                         @close="unloggedMensaFor = null"
                         @saved="onUnloggedMensaSaved" />

            <div class="card" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <button @click="shiftWeek(-7)" class="btn-secondary">‹</button>
                <strong style="min-width:170px;text-align:center;">{{ rangeLabel }}</strong>
                <button @click="shiftWeek(7)" class="btn-secondary" :disabled="isCurrentWeek">›</button>
                <button v-if="!isCurrentWeek" @click="goToday" class="btn-today">Questa settimana</button>
                <button @click="backfillFreeMeals" class="btn-sm btn-secondary" style="margin-left:auto;" :disabled="backfilling">
                    {{ backfilling ? '🔄 Stima...' : '🔄 Stima pasti liberi passati' }}
                </button>
                <button @click="openTargets" class="btn-sm btn-secondary">🎯 Obiettivi</button>
            </div>

            <div v-if="loading" class="loading">Caricamento...</div>

            <template v-if="!loading && summary">
                <!-- Riepilogo periodo (vs obiettivo se impostato) -->
                <div class="hist-stats">
                    <div v-for="t in statTiles" :key="t.key" class="hist-stat">
                        <span class="hist-stat__value">{{ t.value }}</span>
                        <span class="hist-stat__label">{{ t.label }}</span>
                        <span v-if="t.target" class="hist-stat__target">obiettivo {{ t.target }}</span>
                        <span v-if="t.delta !== null" class="hist-stat__delta" :class="t.deltaClass">{{ t.delta }}</span>
                    </div>
                    <div class="hist-stat">
                        <span class="hist-stat__value">{{ Math.round((summary.adherence.adherence_score || 0) * 100) }}%</span>
                        <span class="hist-stat__label">aderenza</span>
                    </div>
                </div>

                <!-- Grafico kcal per giorno -->
                <div class="card">
                    <div style="font-size:13px;font-weight:600;color:var(--text-2);margin-bottom:10px;">kcal per giorno</div>
                    <div class="hist-chart" style="position:relative;">
                        <div v-if="kcalTarget" class="hist-target-line" :style="{bottom: targetLinePct + '%'}"
                             :title="'Obiettivo: ' + kcalTarget + ' kcal'"></div>
                        <div v-for="d in summary.days" :key="d.date" class="hist-col"
                             :title="barTitle(d)" @click="scrollToDay(d.date)">
                            <div class="hist-bar" :class="{'hist-bar--empty': !d.nutrition, 'hist-bar--partial': d.nutrition && !d.complete, 'hist-bar--estimated': d.has_estimated_meal, 'hist-bar--today': d.date === today}"
                                 :style="{height: barHeight(d) + '%'}"></div>
                            <span class="hist-day" :class="{'hist-day--today': d.date === today}">{{ dayInitial(d.date) }}</span>
                        </div>
                    </div>
                </div>

                <!-- Equilibrio: frutta e verdura + valutazione AI -->
                <div class="card bal-card">
                    <div class="bal-head">
                        <div style="font-size:13px;font-weight:600;color:var(--text-2);">🥗 Frutta e verdura (g al giorno)</div>
                        <span v-if="produceAvg" class="hint">media {{ produceAvg.total }} g · obiettivo ≥ 400</span>
                    </div>
                    <div class="bal-chart">
                        <div class="bal-target" :style="{ bottom: 400 / produceMax * 100 + '%' }" title="400 g"></div>
                        <div v-for="d in produceDays" :key="d.date" class="bal-col"
                             :title="d.has ? (d.veg + ' g verdura · ' + d.fruit + ' g frutta') : 'nessun dato'">
                            <span class="bal-fruit" :style="{ height: d.fruit / produceMax * 100 + '%' }"></span>
                            <span class="bal-veg" :style="{ height: d.veg / produceMax * 100 + '%' }"></span>
                        </div>
                    </div>
                    <div class="bal-days"><span v-for="d in produceDays" :key="'l' + d.date" class="hist-day">{{ dayInitial(d.date) }}</span></div>
                    <div class="bal-legend"><span><i class="bal-veg"></i>verdura{{ produceAvg ? ' ' + produceAvg.veg + ' g' : '' }}</span>
                        <span><i class="bal-fruit"></i>frutta{{ produceAvg ? ' ' + produceAvg.fruit + ' g' : '' }}</span></div>

                    <div class="bal-ai">
                        <button v-if="!review" class="btn-secondary btn-sm" :disabled="reviewing" @click="runReview">
                            {{ reviewing ? '🔎 Analisi in corso...' : '✨ Equilibrio della settimana (AI)' }}
                        </button>
                        <div v-if="reviewError" class="error">{{ reviewError }}</div>
                        <div v-if="review" class="bal-review">
                            <div class="bal-review-head">
                                <strong>Equilibrio {{ review.voto ? review.voto + '/10' : '' }}</strong>
                                <span class="hint">{{ review.days }} giorni registrati · stime dagli alimenti, non analisi</span>
                            </div>
                            <p style="margin:6px 0;">{{ review.sintesi }}</p>
                            <div class="bal-nutr">
                                <span v-for="n in review.nutrienti" :key="n.nome" class="bal-chip" :class="'bal-' + n.stato"
                                      :title="n.nota">{{ n.nome }}<b>{{ statoLabel(n.stato) }}</b></span>
                            </div>
                            <ul class="bal-notes">
                                <li v-for="n in review.nutrienti.filter(x => x.stato === 'basso' || x.stato === 'alto')" :key="'n' + n.nome">
                                    <strong>{{ n.nome }}</strong> {{ statoLabel(n.stato) }}: {{ n.nota }}</li>
                            </ul>
                            <div v-if="review.punti_forti.length" class="bal-sub">👍 {{ review.punti_forti.join(' · ') }}</div>
                            <div v-if="review.da_migliorare.length" class="bal-sub">⚠️ {{ review.da_migliorare.join(' · ') }}</div>
                            <div class="bal-sub"><strong>Per la prossima settimana</strong></div>
                            <ol class="bal-actions"><li v-for="a in review.azioni" :key="a">{{ a }}</li></ol>
                        </div>
                    </div>
                </div>

                <!-- Diario per giorno -->
                <div v-for="d in summary.days" :key="'card-' + d.date" class="card hist-daycard" :id="'hist-' + d.date">
                    <div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;">
                        <strong style="text-transform:capitalize;">{{ dayLabel(d.date) }}</strong>
                        <span v-if="d.future" class="hint" title="Giorno futuro: escluso dalle medie">· previsto</span>
                        <span v-if="d.nutrition && !d.future" class="hint">
                            {{ Math.round(d.nutrition.kcal) }} kcal ·
                            P {{ Math.round(d.nutrition.protein_g) }}g ·
                            C {{ Math.round(d.nutrition.carbs_g) }}g ·
                            G {{ Math.round(d.nutrition.fat_g) }}g
                            <template v-if="!d.complete">(parziale)</template>
                            <template v-else-if="d.has_estimated_meal">(≈ stima AI)</template>
                        </span>
                        <span v-if="d.meals_planned && !d.future" class="hint"
                              :style="d.main_consumed < d.meals_planned ? 'color:var(--text-3)' : 'color:var(--success)'"
                              title="Pranzo/cena segnati come mangiati (le medie contano solo i registrati)">
                            {{ d.main_consumed === d.meals_planned ? '✓' : '•' }}
                            {{ d.main_consumed }}/{{ d.meals_planned }} registrati
                        </span>
                        <span v-if="d.free_meals" class="meal-badge meal-badge--free"
                              :title="d.has_estimated_meal ? 'Kcal stimate dalla descrizione (AI)' : 'Calorie sconosciute: giorno escluso dalle medie'">
                            🎉 libero{{ d.has_estimated_meal ? ' ≈' : '' }}
                        </span>
                        <span v-if="d.not_eaten" class="meal-badge meal-badge--not-eaten">✗ saltato</span>
                    </div>
                    <div v-if="mealsFor(d.date).length" style="margin-top:8px;display:flex;flex-direction:column;gap:4px;">
                        <div v-for="m in mealsFor(d.date)" :key="m.meal_type" style="display:flex;gap:8px;font-size:13.5px;align-items:baseline;">
                            <span style="min-width:52px;font-size:10.5px;font-weight:700;color:var(--text-3);text-transform:uppercase;">
                                {{ m.meal_type }}
                            </span>
                            <span>{{ m.name }}</span>
                        </div>
                    </div>
                    <div v-else class="hint" style="margin-top:6px;">Nessun pasto pianificato.</div>
                </div>
            </template>

            <!-- Modal obiettivi giornalieri -->
            <div v-if="targetsOpen" class="modal-overlay" @click.self="targetsOpen = false">
                <div class="modal">
                    <h3>🎯 Obiettivi giornalieri</h3>
                    <p class="hint" style="margin:0 0 12px;">
                        Valori indicativi al giorno. Compaiono nello Storico e nella API per OpenFit.
                    </p>
                    <div class="custom-form">
                        <label>kcal / giorno</label>
                        <input v-model.number="targetForm.kcal" type="number" min="0" step="50" placeholder="es. 2200">
                        <label>Proteine (g)</label>
                        <input v-model.number="targetForm.protein_g" type="number" min="0" step="5" placeholder="es. 120">
                        <label>Carboidrati (g)</label>
                        <input v-model.number="targetForm.carbs_g" type="number" min="0" step="10" placeholder="es. 250">
                        <label>Grassi (g)</label>
                        <input v-model.number="targetForm.fat_g" type="number" min="0" step="5" placeholder="es. 70">
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
                        <button @click="suggestFromPlan" class="btn-secondary btn-sm" :disabled="suggesting">
                            {{ suggesting ? '…' : '📋 Dal piano della nutrizionista' }}
                        </button>
                        <button v-if="summary?.averages" @click="suggestTargets" class="btn-secondary btn-sm">
                            📈 Dalle medie di questo periodo
                        </button>
                    </div>
                    <div style="display:flex;gap:10px;margin-top:14px;">
                        <button @click="saveTargets" class="btn-primary" :disabled="savingTargets">
                            {{ savingTargets ? 'Salvataggio…' : '💾 Salva' }}
                        </button>
                        <button @click="targetsOpen = false" class="btn-secondary">Annulla</button>
                    </div>
                </div>
            </div>
        </div>
    `,
    data() {
        const today = localISO();
        const d = new Date(today + 'T12:00:00');
        const monday = new Date(d);
        monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
        return {
            today,
            start: localISO(monday),
            profiles: [],
            summary: null,
            review: null,
            reviewing: false,
            reviewError: null,
            planMeals: {},   // date -> [{meal_type, name}]
            loading: false,
            targetsOpen: false,
            targetForm: { kcal: null, protein_g: null, carbs_g: null, fat_g: null },
            savingTargets: false,
            suggesting: false,
            backfilling: false,
            unlogged: [],
            unloggedMensaFor: null,
        };
    },
    computed: {
        produceDays() {
            return ((this.summary && this.summary.days) || []).filter(d => !d.future).map(d => ({
                date: d.date, has: !!d.nutrition,
                veg: (d.produce && d.nutrition) ? d.produce.veg_g : 0,
                fruit: (d.produce && d.nutrition) ? d.produce.fruit_g : 0 }));
        },
        produceAvg() {
            const ds = this.produceDays.filter(d => d.has);
            if (!ds.length) return null;
            const avg = k => Math.round(ds.reduce((s, d) => s + d[k], 0) / ds.length);
            const veg = avg('veg'), fruit = avg('fruit');
            return { veg, fruit, total: veg + fruit };
        },
        produceMax() {
            return Math.max(500, ...this.produceDays.map(d => d.veg + d.fruit)) * 1.05;
        },
        end() {
            const d = new Date(this.start + 'T12:00:00');
            d.setDate(d.getDate() + 6);
            return localISO(d);
        },
        rangeLabel() {
            const fmt = s => new Date(s + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
            return `${fmt(this.start)} — ${fmt(this.end)}`;
        },
        isCurrentWeek() { return this.start <= this.today && this.today <= this.end; },
        maxKcal() {
            const vals = (this.summary?.days || []).map(d => d.nutrition?.kcal || 0);
            return Math.max(1, ...vals, this.kcalTarget || 0);
        },
        kcalTarget() { return this.summary?.targets?.kcal || null; },
        targetLinePct() {
            // il grafico riserva ~24px in basso alle etichette: riporto la quota
            // della linea alla sola area delle barre (130px totali, ~106 utili)
            return Math.min(96, Math.round((this.kcalTarget / this.maxKcal) * (106 / 130) * 100) + 18);
        },
        statTiles() {
            const avg = this.summary?.averages;
            const targets = this.summary?.targets || {};
            const defs = [
                { key: 'kcal',      label: 'kcal / giorno', unit: '' },
                { key: 'protein_g', label: 'proteine',      unit: 'g' },
                { key: 'carbs_g',   label: 'carboidrati',   unit: 'g' },
                { key: 'fat_g',     label: 'grassi',        unit: 'g' },
            ];
            return defs.map(d => {
                const value = avg ? Math.round(avg[d.key]) : null;
                const target = targets[d.key] ? Math.round(targets[d.key]) : null;
                let delta = null, deltaClass = '';
                if (value !== null && target) {
                    const pct = Math.round(((value - target) / target) * 100);
                    delta = (pct > 0 ? '+' : '') + pct + '%';
                    deltaClass = Math.abs(pct) <= 10 ? 'delta-ok' : (Math.abs(pct) <= 25 ? 'delta-warn' : 'delta-bad');
                }
                return {
                    key: d.key,
                    label: d.label,
                    value: value !== null ? value + d.unit : '—',
                    target: target ? target + d.unit : null,
                    delta, deltaClass,
                };
            });
        },
    },
    mounted() { this.init(); },
    methods: {
        statoLabel(s) {
            return { ok: '✓', basso: '↓ basso', alto: '↑ alto', incerto: '?' }[s] || s;
        },
        async runReview() {
            if (!this.profiles.length) return;
            this.reviewing = true;
            this.reviewError = null;
            try {
                const end = this.end < this.today ? this.end : this.today;
                const params = new URLSearchParams({ profile_id: this.profiles[0].id, end_date: end });
                const resp = await window.apiFetch('/balance/review?' + params, { method: 'POST' });
                const j = await resp.json().catch(() => ({}));
                if (!resp.ok) throw new Error(j.detail || 'Analisi non riuscita');
                this.review = j;
            } catch (e) {
                this.reviewError = e.message;
            } finally {
                this.reviewing = false;
            }
        },
        async init() {
            try {
                const resp = await window.apiFetch('/profiles/');
                this.profiles = resp.ok ? await resp.json() : [];
            } catch (_) { this.profiles = []; }
            await this.load();
            await this.loadUnlogged();
        },
        async loadUnlogged() {
            if (!this.profiles.length) return;
            try {
                const params = new URLSearchParams({ profile_id: this.profiles[0].id });
                const resp = await window.apiFetch('/integration/unlogged-meals?' + params);
                this.unlogged = resp.ok ? (await resp.json()).unlogged : [];
            } catch (_) {
                this.unlogged = [];
            }
        },
        shortDate(dateStr) {
            return new Date(dateStr + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
        },
        async markUnloggedEaten(m) {
            if (!m.recipe_id) return;
            try {
                const resp = await window.apiFetch('/consumed-entries/', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        profile_id: this.profiles[0].id, date: m.date, meal_type: m.meal_type,
                        type: 'planned', consumed_recipe_id: m.recipe_id,
                    }),
                });
                if (!resp.ok) throw new Error(await resp.text());
                this.unlogged = this.unlogged.filter(x => !(x.date === m.date && x.meal_type === m.meal_type));
                this.toast.add('Registrato!', 'success');
                if (this.summary) await this.load();
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },
        async markUnloggedNotEaten(m) {
            try {
                const params = new URLSearchParams({
                    profile_id_A: this.profiles[0].id,
                    profile_id_B: this.profiles[1]?.id || this.profiles[0].id,
                    meal_type: m.meal_type,
                    current_date: m.date,
                });
                const resp = await window.apiFetch('/planner/not-eaten?' + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                this.unlogged = this.unlogged.filter(x => !(x.date === m.date && x.meal_type === m.meal_type));
                this.toast.add('Segnato come non mangiato.', 'success');
                if (this.summary) await this.load();
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },
        openUnloggedMensa(m) {
            this.unloggedMensaFor = { date: m.date, meal_type: m.meal_type };
        },
        async onUnloggedMensaSaved() {
            const m = this.unloggedMensaFor;
            this.unloggedMensaFor = null;
            if (m) this.unlogged = this.unlogged.filter(x => !(x.date === m.date && x.meal_type === m.meal_type));
            await this.load();
        },
        async load() {
            if (!this.profiles.length) return;
            this.loading = true;
            this.review = null;
            this.reviewError = null;
            try {
                const pid = this.profiles[0].id;
                // Storico = diario del consumato: medie/nutrizione solo sui pasti
                // davvero mangiati, non su quelli solo schedulati.
                const params = new URLSearchParams({ profile_id: pid, start_date: this.start,
                                                     end_date: this.end, consumed_only: 'true' });
                const resp = await window.apiFetch('/integration/summary?' + params);
                this.summary = resp.ok ? await resp.json() : null;
                await this.loadPlanMeals(pid);
            } catch (e) {
                this.toast.add('Errore nel caricamento: ' + e.message, 'error');
            } finally {
                this.loading = false;
            }
        },
        async loadPlanMeals(pid) {
            // Mappa date -> pasti dal piano salvato; i piani sono finestre rolling,
            // quindi al massimo servono un paio di fetch per coprire la settimana.
            this.planMeals = {};
            const fetchFor = async (dateStr) => {
                try {
                    const params = new URLSearchParams({ profile_id_A: pid, target_date: dateStr });
                    const resp = await window.apiFetch('/planner/plan-for-date?' + params);
                    if (!resp.ok) return;
                    const plan = await resp.json();
                    for (const day of plan?.daily_plans || []) {
                        this.planMeals[day.date] = (day.meals || [])
                            .filter(m => m.items?.length)
                            .map(m => ({ meal_type: m.meal_type, name: m.items[0].item_name }));
                    }
                } catch (_) { /* giorno senza piano */ }
            };
            await fetchFor(this.start);
            for (const d of this.summary?.days || []) {
                if (!(d.date in this.planMeals)) { await fetchFor(d.date); break; }
            }
        },
        shiftWeek(days) {
            const d = new Date(this.start + 'T12:00:00');
            d.setDate(d.getDate() + days);
            this.start = localISO(d);
            this.load();
        },
        goToday() {
            const d = new Date(this.today + 'T12:00:00');
            d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
            this.start = localISO(d);
            this.load();
        },
        barHeight(d) {
            if (!d.nutrition) return 4;
            return Math.max(6, Math.round((d.nutrition.kcal / this.maxKcal) * 100));
        },
        barTitle(d) {
            const label = this.dayLabel(d.date);
            if (!d.nutrition) return `${label}: nessun dato`;
            const n = d.nutrition;
            const base = `${Math.round(n.kcal)} kcal — P ${Math.round(n.protein_g)}g · C ${Math.round(n.carbs_g)}g · G ${Math.round(n.fat_g)}g`;
            if (!d.complete) return `${label}: ${base} (parziale — pasto libero non stimato, escluso dalle medie)`;
            if (d.has_estimated_meal) return `${label}: ${base} (include una stima AI per il pasto libero)`;
            return `${label}: ${base}`;
        },
        dayInitial(dateStr) {
            return new Date(dateStr + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'short' }).slice(0, 3);
        },
        dayLabel(dateStr) {
            return new Date(dateStr + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'short' });
        },
        mealsFor(dateStr) { return this.planMeals[dateStr] || []; },
        async backfillFreeMeals() {
            this.backfilling = true;
            try {
                const params = new URLSearchParams({ profile_id_A: this.profiles[0].id });
                const resp = await window.apiFetch('/planner/backfill-free-meal-estimates?' + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                const r = await resp.json();
                this.toast.add(
                    r.estimated > 0
                        ? `Stimati ${r.estimated} pasti liberi passati!`
                        : 'Nessun nuovo pasto libero da stimare.',
                    r.estimated > 0 ? 'success' : 'info'
                );
                await this.load();
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.backfilling = false;
            }
        },
        openTargets() {
            const t = this.summary?.targets || {};
            this.targetForm = {
                kcal: t.kcal || null, protein_g: t.protein_g || null,
                carbs_g: t.carbs_g || null, fat_g: t.fat_g || null,
            };
            this.targetsOpen = true;
        },
        suggestTargets() {
            const a = this.summary.averages;
            this.targetForm = {
                kcal: Math.round(a.kcal / 50) * 50,
                protein_g: Math.round(a.protein_g / 5) * 5,
                carbs_g: Math.round(a.carbs_g / 5) * 5,
                fat_g: Math.round(a.fat_g / 5) * 5,
            };
        },
        async suggestFromPlan() {
            this.suggesting = true;
            try {
                const params = new URLSearchParams({ profile_id: this.profiles[0].id });
                const resp = await window.apiFetch('/integration/plan-targets?' + params);
                const data = resp.ok ? await resp.json() : null;
                if (!data?.targets) {
                    this.toast.add(data?.detail || 'Nessun piano da cui derivare gli obiettivi.', 'info');
                    return;
                }
                const t = data.targets;
                this.targetForm = {
                    kcal: Math.round(t.kcal / 50) * 50,
                    protein_g: Math.round(t.protein_g / 5) * 5,
                    carbs_g: Math.round(t.carbs_g / 5) * 5,
                    fat_g: Math.round(t.fat_g / 5) * 5,
                };
                this.toast.add('Obiettivi derivati dal piano (media dei giorni pianificati).', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.suggesting = false;
            }
        },
        async saveTargets() {
            this.savingTargets = true;
            try {
                const targets = {};
                for (const k of ['kcal', 'protein_g', 'carbs_g', 'fat_g']) {
                    if (this.targetForm[k] > 0) targets[k] = this.targetForm[k];
                }
                const pid = this.profiles[0].id;
                const resp = await window.apiFetch('/planner/rules/' + encodeURIComponent(pid), {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ nutrition_targets: targets }),
                });
                if (!resp.ok) throw new Error(await resp.text());
                this.toast.add('Obiettivi salvati!', 'success');
                this.targetsOpen = false;
                await this.load();
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.savingTargets = false;
            }
        },
        scrollToDay(dateStr) {
            document.getElementById('hist-' + dateStr)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        },
    },
});

export default HistoryView;
