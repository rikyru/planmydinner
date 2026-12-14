import { defineComponent } from 'vue';
import { localISO } from './dates.js';

/**
 * Ridimensiona a max 1600px e ricodifica in JPEG: upload leggero anche con
 * foto da 12MP (evita il limite 10MB) e normalizza i formati (HEIC).
 */
export async function prepareImage(file) {
    try {
        const bmp = await createImageBitmap(file);
        const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        if (scale === 1 && file.type === 'image/jpeg' && file.size < 2 * 1024 * 1024) return file;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bmp.width * scale);
        canvas.height = Math.round(bmp.height * scale);
        canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.85));
        return blob ? new File([blob], 'pasto.jpg', { type: 'image/jpeg' }) : file;
    } catch (_) {
        return file;   // formato non decodificabile lato client: prova comunque
    }
}

// Portate di un pasto "importante" (pranzo della domenica, cena delle feste)
export const COURSES = [
    { key: 'antipasto', label: '🥗 Antipasti', hint: 'es. salumi, formaggi, uova ripiene, insalata russa' },
    { key: 'primo', label: '🍝 Primo', hint: 'es. lasagna, porzione piccola' },
    { key: 'secondo', label: '🍖 Secondo', hint: 'es. polpettone, un pezzetto di salsiccia' },
    { key: 'contorno', label: '🥦 Contorno', hint: 'es. patate al forno' },
    { key: 'dolce', label: '🍰 Dolce', hint: 'es. tiramisù, una fetta di panettone' },
    { key: 'bevande', label: '🍷 Bevande', hint: 'es. 2 calici di vino, un amaro' },
];

/**
 * Modal "pasto da foto / catalogo mensa", condiviso fra la vista Oggi e la
 * vista Settimana. Registra il consumo per (profileId, mealDate, mealType).
 * Eventi: 'saved' dopo una registrazione riuscita, 'close' per chiudere.
 */
const MensaModal = defineComponent({
    name: 'MensaModal',
    inject: ['toast'],
    props: {
        profileId: { type: String, required: true },
        mealType: { type: String, required: true },
        mealDate: { type: String, required: true },
        mealLabel: { type: String, default: null },   // etichetta per slot non pranzo/cena
    },
    emits: ['close', 'saved'],
    template: `
        <div class="modal-overlay" @click.self="$emit('close')">
            <div class="modal">
                <h3>📷 Pasto da foto — {{ slotLabel }} {{ dateLabel }}</h3>

                <!-- Fase 1: catalogo + scatto/caricamento foto -->
                <div v-if="!proposal">
                    <div v-if="loading" class="loading">Caricamento catalogo...</div>
                    <template v-else>
                        <div v-if="meals.length && !coursesOpen" style="margin-bottom:10px;">
                            <div style="font-size:13px;font-weight:600;margin-bottom:6px;">Salvati — tap per registrare:</div>
                            <div v-for="m in meals" :key="m.id" class="recipe-option" @click="consume(m)">
                                <strong>{{ m.name }}</strong>
                                <span v-if="m.nutrition">
                                    ~{{ Math.round(m.nutrition.kcal) }} kcal ·
                                    P {{ Math.round(m.nutrition.protein_g) }}g ·
                                    C {{ Math.round(m.nutrition.carbs_g) }}g ·
                                    G {{ Math.round(m.nutrition.fat_g) }}g
                                </span>
                                <span>{{ m.ingredients.map(i => i.name).join(', ') }}</span>
                            </div>
                        </div>
                        <div v-else-if="!coursesOpen" style="font-size:13px;color:var(--text-3);margin-bottom:10px;">
                            Nessun pasto salvato: fotografa il piatto (mensa, ristorante, casa...) per iniziare il catalogo.
                        </div>
                        <div style="display:flex;gap:8px;flex-wrap:wrap;">
                            <label class="btn-consumed" style="display:inline-block;cursor:pointer;">
                                {{ analyzing ? '🔎 Analisi in corso...' : '📷 Scatta foto' }}
                                <input type="file" accept="image/*" capture="environment" style="display:none"
                                       :disabled="analyzing" @change="analyzePhoto">
                            </label>
                            <label class="btn-secondary" style="display:inline-block;cursor:pointer;">
                                🖼️ Dalla galleria
                                <input type="file" accept="image/*" style="display:none"
                                       :disabled="analyzing" @change="analyzePhoto">
                            </label>
                            <button class="btn-secondary" :disabled="analyzing || productLoading" @click="startScan">
                                {{ productLoading ? '🔎 Cerco…' : '🏷️ Codice a barre' }}
                            </button>
                        </div>
                        <div v-if="!coursesOpen" style="margin-top:10px;">
                            <button class="btn-secondary" :disabled="analyzing" @click="coursesOpen = true">
                                🍽️ A portate (antipasti, primo, secondo…)
                            </button>
                        </div>
                        <div v-else class="custom-form" style="margin-top:10px;">
                            <div style="font-size:13px;font-weight:600;">🍽️ Pasto a portate — fotografa o scrivi solo quelle che hai mangiato</div>
                            <p v-if="draftRestored" class="hint" style="margin:4px 0 0;">📝 Bozza ripresa: continua da dove eri rimasto.</p>
                            <div v-for="c in courses" :key="c.key" style="margin-top:8px;">
                                <label style="margin:0 0 2px;">{{ c.label }}</label>
                                <div style="display:flex;gap:6px;">
                                    <input v-model="courseText[c.key]" :disabled="analyzing" style="flex:1;"
                                           :placeholder="(coursePhotos[c.key] || []).length ? 'altro, non in foto (facoltativo)' : c.hint">
                                    <label class="btn-secondary" style="cursor:pointer;flex-shrink:0;"
                                           :title="'Foto di ' + c.label">
                                        {{ photoBusy[c.key] ? '🔎' : '📷' }}
                                        <input type="file" accept="image/*" style="display:none"
                                               :disabled="analyzing" @change="coursePhoto(c, $event)">
                                    </label>
                                </div>
                                <div v-for="(ph, i) in (coursePhotos[c.key] || [])" :key="i" class="hint" style="margin:2px 0 0 4px;">
                                    📷 {{ ph.ingredients.map(n => n.name + ' ' + Math.round(n.grams) + ' g').join(', ') }}<template v-if="ph.kcal"> · ~{{ ph.kcal }} kcal</template>
                                    <a href="#" @click.prevent="removeCoursePhoto(c.key, i)" style="margin-left:6px;">✕</a>
                                </div>
                                <div v-if="photoBusy[c.key]" class="hint" style="margin:2px 0 0 4px;">🔎 Analizzo la foto…</div>
                            </div>
                            <p class="hint" style="margin:6px 0 0;">Fotografa ogni portata quando arriva (la bozza resta salvata anche se chiudi), oppure scrivila con quanto («porzione piccola», «un bicchierino»). Il testo accanto a una foto serve solo per ciò che nella foto non c'è.</p>
                            <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
                                <button class="btn-primary" :disabled="analyzing || photosBusy || !coursesFilled" @click="analyzeCourses">
                                    {{ analyzing ? '🔎 Stimo le portate…' : '✨ Riepilogo e conferma' }}
                                </button>
                                <button class="btn-secondary" :disabled="analyzing" @click="coursesOpen = false">Chiudi</button>
                                <button v-if="coursesFilled" class="btn-secondary" :disabled="analyzing" @click="clearDraft(true)">🗑 Svuota</button>
                            </div>
                        </div>
                        <p class="hint" style="margin:6px 0 0;">
                            Prodotto confezionato? Col codice a barre (o se è in dispensa) si usano i valori dell'etichetta.
                        </p>

                        <!-- Oppure a parole -->
                        <div style="margin-top:12px;">
                            <div style="font-size:13px;font-weight:600;margin-bottom:6px;">…oppure descrivilo:</div>
                            <div style="display:flex;gap:8px;">
                                <input v-model="description"
                                       placeholder="es. tramezzini tonno e maionese, insalata a parte"
                                       :disabled="analyzing" @keyup.enter="analyzeText">
                                <button @click="analyzeText" class="btn-primary"
                                        :disabled="analyzing || description.trim().length < 3"
                                        style="flex-shrink:0;">
                                    {{ analyzing ? '…' : '✨ Analizza' }}
                                </button>
                            </div>
                        </div>
                    </template>
                    <div v-if="error" class="error">{{ error }}</div>
                </div>

                <!-- Fase 2: conferma/correzione proposta -->
                <div v-else>
                    <div class="custom-form">
                        <label>Nome del pasto</label>
                        <input v-model="proposal.name">
                        <label>Ingredienti stimati (correggi se serve)</label>
                        <template v-for="g in groups" :key="g.key">
                        <div v-if="g.label" style="display:flex;justify-content:space-between;align-items:baseline;margin:10px 0 4px;font-size:13px;font-weight:600;">
                            <span>{{ g.label }}</span>
                            <span v-if="g.nutrition" class="hint" style="margin:0;">~{{ Math.round(g.nutrition.kcal) }} kcal</span>
                        </div>
                        <div v-for="idx in g.rows" :key="idx" style="margin-bottom:6px;">
                            <template v-for="ing in [proposal.ingredients[idx]]" :key="idx">
                            <div class="custom-row" style="margin-bottom:2px;">
                                <input v-model="ing.name" style="flex:2" :readonly="!!ing.per_100g"
                                       :title="ing.per_100g ? 'Prodotto con valori da etichetta' : ''">
                                <input v-model.number="ing.grams" type="number" min="0" step="10" style="width:80px">
                                <button @click="proposal.ingredients.splice(idx, 1)" class="btn-secondary">✕</button>
                            </div>
                            <div v-if="ing.per_100g" class="hint" style="margin:0 0 0 4px;">
                                {{ ing.pantry_id ? '🥫 dalla dispensa' : '🏷️ dal codice a barre' }} · valori dell'etichetta
                                ({{ Math.round(ing.per_100g.kcal) }} kcal/100 g)<template v-if="ing.matched_from">, al posto di «{{ ing.matched_from }}»</template>
                                <a href="#" @click.prevent="unlink(ing)" style="margin-left:6px;">non è questo</a>
                                <a v-if="!ing.pantry_id && ing.barcode" href="#" @click.prevent="addToPantry(ing)"
                                   style="margin-left:6px;" title="Salva il prodotto in dispensa: da qui in poi si scala quando lo mangi">＋ aggiungi in dispensa</a>
                            </div>
                            </template>
                        </div>
                        <button v-if="g.label" class="btn-secondary btn-sm" @click="addRow(g.key)">+ riga</button>
                        </template>
                        <button class="btn-secondary btn-sm" :disabled="productLoading" @click="startScan" style="margin-top:4px;">
                            {{ productLoading ? '🔎 Cerco…' : '+ 🏷️ Aggiungi da codice a barre' }}
                        </button>
                        <div v-if="proposal.nutrition" style="font-size:13px;margin-top:8px;">
                            {{ recomputing ? 'Ricalcolo…' : 'Stima:' }} <strong>~{{ Math.round(proposal.nutrition.kcal) }} kcal</strong>
                            · P {{ Math.round(proposal.nutrition.protein_g) }}g
                            · C {{ Math.round(proposal.nutrition.carbs_g) }}g
                            · G {{ Math.round(proposal.nutrition.fat_g) }}g
                        </div>
                    </div>
                    <label v-if="canBeFree" style="display:flex;gap:6px;align-items:center;margin-top:10px;font-size:13px;">
                        <input type="checkbox" v-model="asFreeMeal" style="width:auto;">
                        🎉 Conta come pasto libero (feste, cena fuori…)
                    </label>
                    <div style="display:flex;gap:10px;margin-top:14px;">
                        <button @click="save" class="btn-consumed"
                                :disabled="!proposal.name || !proposal.ingredients.length || saving">
                            {{ saving ? 'Salvataggio...' : (asFreeMeal && canBeFree ? '🎉 Registra come pasto libero' : '✓ Salva e registra') }}
                        </button>
                        <button @click="proposal = null" class="btn-secondary">↩ Indietro</button>
                    </div>
                    <div v-if="error" class="error">{{ error }}</div>
                </div>

                <button @click="$emit('close')" class="btn-secondary" style="margin-top:12px;">Chiudi</button>
            </div>

            <!-- Scanner codice a barre -->
            <div v-if="scanning" class="modal-overlay" @click.self="stopScan">
                <div class="modal" style="max-width:420px;">
                    <h3>Inquadra il codice a barre</h3>
                    <video ref="video" autoplay playsinline muted
                           style="width:100%;border-radius:8px;background:#000;max-height:50vh;"></video>
                    <p class="hint">Oppure inserisci il codice a mano:</p>
                    <div style="display:flex;gap:6px;">
                        <input v-model="manualCode" placeholder="Es. 8034066309120" style="flex:1;" inputmode="numeric"
                               @keyup.enter="productFromCode(manualCode)">
                        <button class="btn-sm btn-primary" @click="productFromCode(manualCode)">Cerca</button>
                    </div>
                    <div style="margin-top:10px;"><button class="btn-secondary" @click="stopScan">Chiudi</button></div>
                </div>
            </div>
        </div>
    `,
    data() {
        return {
            meals: [],
            loading: false,
            error: null,
            analyzing: false,
            proposal: null,
            saving: false,
            description: '',
            scanning: false,
            manualCode: '',
            productLoading: false,
            recomputing: false,
            courses: COURSES,
            coursesOpen: false,
            courseText: {},
            coursePhotos: {},     // portata -> [{ ingredients, kcal }] già analizzate
            photoBusy: {},        // portata -> n foto in analisi
            draftRestored: false,
            asFreeMeal: false,
        };
    },
    watch: {
        // la bozza a portate resta sul telefono: si fotografa una portata alla volta
        courseText: { deep: true, handler() { this.saveDraft(); } },
        coursePhotos: { deep: true, handler() { this.saveDraft(); } },
        // grammi cambiati, righe tolte o aggiunte: la stima si aggiorna (con calma)
        'proposal.ingredients': {
            deep: true,
            handler() {
                if (!this.proposal || this._skipRecompute) { this._skipRecompute = false; return; }
                clearTimeout(this._recomputeTimer);
                this._recomputeTimer = setTimeout(() => this.recompute(), 700);
            },
        },
    },
    beforeUnmount() {
        this.stopScan();
        clearTimeout(this._recomputeTimer);
    },
    computed: {
        coursesFilled() {
            return COURSES.some(c => (this.courseText[c.key] || '').trim().length >= 2
                                     || (this.coursePhotos[c.key] || []).length);
        },
        photosBusy() {
            return Object.values(this.photoBusy).some(n => n > 0);
        },
        draftKey() {
            return `pmd-courses:${this.profileId}:${this.mealDate}:${this.mealType}`;
        },
        canBeFree() {
            return this.mealType === 'pranzo' || this.mealType === 'cena';
        },
        // righe divise per portata (nell'ordine delle portate); senza portate un gruppo solo
        groups() {
            const ings = this.proposal?.ingredients || [];
            const idx = ings.map((_, i) => i);
            if (!ings.some(i => i.course)) return [{ key: 'all', label: null, rows: idx }];
            const by = this.proposal.nutrition?.by_course || {};
            const out = COURSES.map(c => ({ key: c.key, label: c.label, nutrition: by[c.key] || null,
                                            rows: idx.filter(i => ings[i].course === c.key) }))
                .filter(g => g.rows.length);
            const rest = idx.filter(i => !COURSES.some(c => c.key === ings[i].course));
            if (rest.length) out.push({ key: null, label: '➕ Altro', nutrition: null, rows: rest });
            return out;
        },
        slotLabel() {
            if (this.mealLabel) return this.mealLabel;
            return { pranzo: 'Pranzo', cena: 'Cena' }[this.mealType] || this.mealType;
        },
        dateLabel() {
            const todayIso = localISO();
            if (this.mealDate === todayIso) return '';
            const d = new Date(this.mealDate + 'T12:00:00');
            return '— ' + d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
        },
    },
    mounted() {
        this.loadCatalog();
        this.loadDraft();
    },
    methods: {
        async loadCatalog() {
            this.loading = true;
            try {
                const params = new URLSearchParams({ profile_id: this.profileId });
                const resp = await window.apiFetch('/consumed-entries/mensa?' + params);
                this.meals = resp.ok ? await resp.json() : [];
            } catch (_) {
                this.meals = [];
            } finally {
                this.loading = false;
            }
        },
        async analyzePhoto(ev) {
            const file = ev.target.files?.[0];
            if (!file) return;
            this.analyzing = true;
            this.error = null;
            try {
                const prepared = await prepareImage(file);
                const form = new FormData();
                form.append('file', prepared, prepared.name || 'pasto.jpg');
                const params = new URLSearchParams({ profile_id: this.profileId });
                const resp = await window.apiFetch('/consumed-entries/photo/analyze?' + params, {
                    method: 'POST',
                    body: form,   // niente Content-Type: lo imposta il browser (multipart)
                });
                if (!resp.ok) {
                    const err = await resp.json().catch(() => ({}));
                    throw new Error(err.detail || 'Analisi fallita.');
                }
                this.setProposal(await resp.json());
            } catch (e) {
                this.error = e.message;
            } finally {
                this.analyzing = false;
                ev.target.value = '';   // permette di ricaricare lo stesso file
            }
        },
        async analyzeText() {
            const description = this.description.trim();
            if (description.length < 3) return;
            this.analyzing = true;
            this.error = null;
            try {
                const params = new URLSearchParams({ profile_id: this.profileId });
                const resp = await window.apiFetch('/consumed-entries/text/analyze?' + params, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ description }),
                });
                if (!resp.ok) {
                    const err = await resp.json().catch(() => ({}));
                    throw new Error(err.detail || 'Analisi fallita.');
                }
                this.setProposal(await resp.json());
                this.description = '';
            } catch (e) {
                this.error = e.message;
            } finally {
                this.analyzing = false;
            }
        },
        loadDraft() {
            try {
                const d = JSON.parse(localStorage.getItem(this.draftKey) || 'null');
                if (!d) return;
                this._skipDraftSave = true;
                this.courseText = d.text || {};
                this.coursePhotos = d.photos || {};
                if (this.coursesFilled) { this.coursesOpen = true; this.draftRestored = true; }
            } catch (_) { /* bozza illeggibile: si riparte */ }
        },
        saveDraft() {
            if (this._skipDraftSave) { this._skipDraftSave = false; return; }
            try {
                if (this.coursesFilled) {
                    localStorage.setItem(this.draftKey, JSON.stringify({ text: this.courseText, photos: this.coursePhotos }));
                } else {
                    localStorage.removeItem(this.draftKey);
                }
            } catch (_) { /* storage pieno o disattivato */ }
        },
        clearDraft(reset) {
            try { localStorage.removeItem(this.draftKey); } catch (_) { /* niente */ }
            if (reset) { this.courseText = {}; this.coursePhotos = {}; this.draftRestored = false; }
        },
        async coursePhoto(c, ev) {
            const file = ev.target.files?.[0];
            ev.target.value = '';
            if (!file) return;
            this.photoBusy = { ...this.photoBusy, [c.key]: (this.photoBusy[c.key] || 0) + 1 };
            this.error = null;
            try {
                const prepared = await prepareImage(file);
                const form = new FormData();
                form.append('file', prepared, prepared.name || 'pasto.jpg');
                const params = new URLSearchParams({ profile_id: this.profileId });
                const resp = await window.apiFetch('/consumed-entries/photo/analyze?' + params, { method: 'POST', body: form });
                if (!resp.ok) {
                    const err = await resp.json().catch(() => ({}));
                    throw new Error(err.detail || 'analisi fallita');
                }
                const r = await resp.json();
                const photo = { ingredients: (r.ingredients || []).map(i => ({ ...i, course: c.key })),
                                kcal: r.nutrition ? Math.round(r.nutrition.kcal) : null };
                this.coursePhotos = { ...this.coursePhotos, [c.key]: [...(this.coursePhotos[c.key] || []), photo] };
            } catch (e) {
                this.toast.add(c.label + ': ' + e.message, 'error');
            } finally {
                this.photoBusy = { ...this.photoBusy, [c.key]: this.photoBusy[c.key] - 1 };
            }
        },
        removeCoursePhoto(key, i) {
            const list = [...(this.coursePhotos[key] || [])];
            list.splice(i, 1);
            this.coursePhotos = { ...this.coursePhotos, [key]: list };
        },
        async analyzeCourses() {
            const filled = COURSES.filter(c => (this.courseText[c.key] || '').trim().length >= 2);
            if (!this.coursesFilled) return;
            this.analyzing = true;
            this.error = null;
            try {
                const params = new URLSearchParams({ profile_id: this.profileId });
                // una stima per portata, in parallelo: ogni ingrediente sa da che portata viene
                const parts = await Promise.all(filled.map(async c => {
                    const text = this.courseText[c.key].trim();
                    const resp = await window.apiFetch('/consumed-entries/text/analyze?' + params, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ description: c.label.replace(/^\S+\s/, '') + ': ' + text }),
                    });
                    if (!resp.ok) {
                        const err = await resp.json().catch(() => ({}));
                        throw new Error(c.label + ': ' + (err.detail || 'analisi fallita'));
                    }
                    const r = await resp.json();
                    return [c.key, (r.ingredients || []).map(i => ({ ...i, course: c.key }))];
                }));
                const fromText = Object.fromEntries(parts);
                // nell'ordine delle portate: prima ciò che è in foto, poi il testo
                const ingredients = COURSES.flatMap(c => [
                    ...(this.coursePhotos[c.key] || []).flatMap(ph => ph.ingredients.map(i => ({ ...i }))),
                    ...(fromText[c.key] || [])]);
                const label = { pranzo: 'Pranzo', cena: 'Cena' }[this.mealType] || 'Pasto';
                this.proposal = { name: label + ' a portate', ingredients, nutrition: null };
                // la stima (con i totali per portata) la fa il watcher
                this.coursesOpen = false;
            } catch (e) {
                this.error = e.message;
            } finally {
                this.analyzing = false;
            }
        },
        addRow(course) {
            this.proposal.ingredients.push({ name: '', food_group: 'altro', grams: 100, course,
                                             pantry_id: null, per_100g: null, matched_from: null });
        },
        setProposal(p) {
            this._skipRecompute = true;   // arriva già con la stima del server
            this.proposal = p;
        },
        async recompute() {
            const ingredients = (this.proposal?.ingredients || []).filter(i => i.name && i.grams > 0);
            if (!ingredients.length) return;
            this.recomputing = true;
            try {
                const resp = await window.apiFetch('/consumed-entries/nutrition-preview', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ profile_id: this.profileId, ingredients }),
                });
                if (resp.ok && this.proposal) this.proposal.nutrition = await resp.json();
            } catch (_) { /* resta la stima di prima */ } finally {
                this.recomputing = false;
            }
        },
        unlink(ing) {
            // abbinamento sbagliato: torna l'ingrediente stimato, con i valori di tabella
            if (ing.matched_from) ing.name = ing.matched_from;
            ing.pantry_id = null;
            ing.per_100g = null;
            ing.matched_from = null;
        },
        async startScan() {
            this.manualCode = '';
            this.scanning = true;
            if (!('BarcodeDetector' in window)) {
                this.toast.add('Scanner non supportato dal browser: scrivi il codice.', 'info');
                return;
            }
            try {
                this._stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
                await this.$nextTick();
                const video = this.$refs.video;
                video.srcObject = this._stream;
                const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
                const tick = async () => {
                    if (!this.scanning) return;
                    try {
                        const codes = await detector.detect(video);
                        if (codes && codes.length) { this.productFromCode(codes[0].rawValue); return; }
                    } catch (_) { /* frame non pronto */ }
                    this._detectTimer = setTimeout(tick, 400);
                };
                this._detectTimer = setTimeout(tick, 600);
            } catch (_) {
                this.toast.add('Fotocamera non disponibile: scrivi il codice.', 'info');
            }
        },
        stopScan() {
            this.scanning = false;
            clearTimeout(this._detectTimer);
            if (this._stream) { this._stream.getTracks().forEach(t => t.stop()); this._stream = null; }
        },
        async productFromCode(code) {
            code = (code || '').trim();
            if (!code) return;
            this.stopScan();
            this.productLoading = true;
            try {
                const resp = await window.apiFetch('/consumed-entries/product/' + encodeURIComponent(code));
                const p = await resp.json().catch(() => ({}));
                if (!resp.ok) throw new Error(p.detail || resp.statusText);
                if (!p.found) {
                    this.toast.add('Prodotto non trovato o senza valori nutrizionali (' + code + ').', 'info');
                    return;
                }
                const row = { name: p.name, food_group: 'altro', grams: p.grams || 100,
                              pantry_id: p.pantry_id, per_100g: p.per_100g, matched_from: null,
                              barcode: p.barcode || code, pack_g: p.grams || null };
                const short = (p.name || '').split('·')[0].trim() || p.name;
                if (this.proposal) {
                    this.proposal.ingredients.push(row);
                } else {
                    this.proposal = { name: short, ingredients: [row], nutrition: null };   // la stima la fa il watcher
                }
                this.toast.add('«' + short + '»' + (p.in_pantry ? ' dalla dispensa' : ': valori dal codice a barre')
                               + ' — controlla i grammi', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.productLoading = false;
            }
        },
        async addToPantry(ing) {
            // il prodotto scansionato non era in dispensa: lo si salva con i valori
            // dell'etichetta e la confezione intera, così il pasto poi lo scala
            try {
                const resp = await window.apiFetch('/pantry/items', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: ing.name, quantity: ing.pack_g || ing.grams || 100, unit: 'g',
                                           barcode: ing.barcode, nutrition: ing.per_100g }),
                });
                const item = await resp.json().catch(() => ({}));
                if (!resp.ok) throw new Error(item.detail || resp.statusText);
                ing.pantry_id = item.id;
                this.toast.add('«' + ((ing.name || '').split('·')[0].trim()) + '» aggiunto in dispensa', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },
        async save() {
            if (!this.proposal?.name) return;
            this.saving = true;
            this.error = null;
            try {
                const body = {
                    profile_id: this.profileId,
                    date: this.mealDate,
                    meal_type: this.mealType,
                    name: this.proposal.name,
                    ingredients: this.proposal.ingredients.filter(i => i.name && i.grams > 0),
                };
                let resp;
                if (this.asFreeMeal && this.canBeFree) {
                    // pasto libero con la stima già fatta: conta nei liberi della settimana
                    const params = new URLSearchParams({ profile_id: this.profileId, meal_type: this.mealType,
                                                         target_date: this.mealDate });
                    resp = await window.apiFetch('/simulate/choose?' + params, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ name: body.name, ingredients: body.ingredients, as_free_meal: true }),
                    });
                } else {
                    resp = await window.apiFetch('/consumed-entries/mensa', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(body),
                    });
                }
                if (!resp.ok) throw new Error(await resp.text());
                this.clearDraft(false);
                this.toast.add(this.asFreeMeal && this.canBeFree ? `🎉 "${body.name}" registrato come pasto libero`
                                                                 : `"${body.name}" salvato e registrato!`, 'success');
                this.$emit('saved');
                this.$emit('close');
            } catch (e) {
                this.error = 'Errore nel salvataggio: ' + e.message;
            } finally {
                this.saving = false;
            }
        },
        async consume(meal) {
            try {
                const params = new URLSearchParams({
                    profile_id: this.profileId,
                    meal_date: this.mealDate,
                    meal_type: this.mealType,
                });
                const resp = await window.apiFetch(`/consumed-entries/mensa/${meal.id}/consume?` + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                this.toast.add(`"${meal.name}" registrato!`, 'success');
                this.$emit('saved');
                this.$emit('close');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },
    },
});

export default MensaModal;
