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
                        <div v-if="meals.length" style="margin-bottom:10px;">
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
                        <div v-else style="font-size:13px;color:var(--text-3);margin-bottom:10px;">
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
                        <div v-for="(ing, idx) in proposal.ingredients" :key="idx" style="margin-bottom:6px;">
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
                            </div>
                        </div>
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
                    <div style="display:flex;gap:10px;margin-top:14px;">
                        <button @click="save" class="btn-consumed"
                                :disabled="!proposal.name || !proposal.ingredients.length || saving">
                            {{ saving ? 'Salvataggio...' : '✓ Salva e registra' }}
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
        };
    },
    watch: {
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
                              pantry_id: p.pantry_id, per_100g: p.per_100g, matched_from: null };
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
                const resp = await window.apiFetch('/consumed-entries/mensa', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body),
                });
                if (!resp.ok) throw new Error(await resp.text());
                this.toast.add(`"${body.name}" salvato e registrato!`, 'success');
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
