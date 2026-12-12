import { defineComponent } from 'vue';

/**
 * "Simula un pasto": prima di decidere (mensa, ristorante, take-away) vedi
 * come chiude la giornata e quanto resta per l'altro pasto. Due modi:
 *  - "Cosa mangio": descrizione libera o pasto salvato -> bilancio;
 *  - "Consigliami": dove mangi (es. cinese) -> 3 ordini dimensionati sulla quota;
 *  - "Mensa": dato l'altro pasto (es. stasera pizza), un vassoio per tipo di
 *    secondo dallo storico mensa, così qualunque cosa ci sia sai cosa prendere;
 *  - "Dalla dispensa": combinazioni proposte dei prodotti in casa (es. ½ pizza
 *    surgelata + fiocchi di latte) o componi tu, anche scansionando un codice a
 *    barre; valori dall'etichetta e, quando lo segni mangiato, si scala la dispensa.
 * "Mettilo nel piano" / "Pasto libero" lo mettono nello slot SENZA segnarlo
 * mangiato: lo si registra dopo, come ogni pasto del piano.
 * Eventi: 'saved' dopo la registrazione, 'close'.
 */
const LEVEL_CLASS = { ok: 'sim-ok', under: 'sim-ok', over: 'sim-warn', way_over: 'sim-bad', unknown: '' };

const SimulateModal = defineComponent({
    name: 'SimulateModal',
    inject: ['toast'],
    props: {
        profileId: { type: String, required: true },
        profileBId: { type: String, default: null },
        mealType: { type: String, default: 'cena' },
        mealDate: { type: String, required: true },
    },
    emits: ['close', 'saved'],
    template: `
        <div class="modal-overlay" @click.self="$emit('close')">
            <div class="modal sim-modal">
                <h3>🧮 Simula un pasto</h3>
                <div class="sim-row sim-slots">
                    <span class="sim-label">Per</span>
                    <button v-for="t in ['pranzo', 'cena']" :key="t" class="chip"
                            :class="{ 'chip--on': slot === t }" @click="setSlot(t)">{{ t }}</button>
                </div>
                <div class="sim-row">
                    <button class="chip" :class="{ 'chip--on': mode === 'eat' }" @click="mode = 'eat'">Cosa mangio</button>
                    <button class="chip" :class="{ 'chip--on': mode === 'advice' }" @click="mode = 'advice'">Consigliami cosa prendere</button>
                    <button class="chip" :class="{ 'chip--on': mode === 'mensa' }" @click="mode = 'mensa'">🍱 Mensa: cosa prendo</button>
                    <button class="chip" :class="{ 'chip--on': mode === 'pantry' }" @click="openPantry">🥫 Dalla dispensa</button>
                </div>

                <!-- Cosa mangio: descrizione o pasto salvato -->
                <div v-if="mode === 'eat'">
                    <div class="sim-input">
                        <input v-model="description" :disabled="busy" @keyup.enter="simulateText"
                               placeholder="es. lasagne e cotoletta in mensa, involtini + riso cantonese">
                        <button class="btn-primary" :disabled="busy || description.trim().length < 3"
                                @click="simulateText">{{ busy ? '…' : 'Simula' }}</button>
                    </div>
                    <div v-if="saved.length && !result" class="sim-saved">
                        <div class="sim-hint">oppure un pasto salvato:</div>
                        <button v-for="m in saved.slice(0, 8)" :key="m.id" class="chip" :disabled="busy"
                                @click="simulateSaved(m)">{{ m.name }}<span v-if="m.nutrition"> · {{ Math.round(m.nutrition.kcal) }}</span></button>
                    </div>
                </div>

                <!-- Mensa: dai vassoi registrati, dato l altro pasto -->
                <div v-else-if="mode === 'mensa'">
                    <div class="sim-input">
                        <input v-model="otherDesc" :disabled="busy" @keyup.enter="mensa"
                               :placeholder="'e ' + (slot === 'pranzo' ? 'stasera' : 'a pranzo') + '? es. pizza margherita (vuoto = quello del piano)'">
                        <button class="btn-primary" :disabled="busy" @click="mensa">{{ busy ? '…' : 'Proponi' }}</button>
                    </div>
                    <div v-if="mensaRes" class="sim-advice">
                        <div class="sim-hint">
                            <template v-if="mensaRes.other">Con «{{ mensaRes.other.name }}» (~{{ mensaRes.other.nutrition.kcal }} kcal) {{ mensaRes.other.meal_type === 'cena' ? 'a cena' : 'a pranzo' }}, </template>
                            per {{ slot === 'pranzo' ? 'il pranzo' : 'la cena' }} restano ~{{ mensaRes.room_kcal }} kcal<template v-if="mensaRes.aim_kcal > mensaRes.room_kcal">: troppo poco per un vassoio, miro a ~{{ mensaRes.aim_kcal }} e la giornata sfora un po</template>.
                            Un vassoio per tipo di secondo, dai tuoi {{ mensaRes.trays }} registrati: prendi quello che trovi.
                        </div>
                        <div v-for="(o, i) in mensaRes.options" :key="i" class="recipe-option sim-option"
                             :class="{ 'sim-picked': result === o }" @click="result = o">
                            <strong>{{ o.category_label }}</strong>
                            <span>{{ o.name }}</span>
                            <span><b :class="o.fits ? 'sim-ok' : 'sim-warn'">~{{ o.meal.kcal }} kcal</b> · P {{ o.meal.protein_g }} g · C {{ o.meal.carbs_g }} g · G {{ o.meal.fat_g }} g<template v-if="o.dropped.length"> · <b>senza {{ o.dropped.join(' e ') }}</b></template><template v-if="o.times > 1"> · preso {{ o.times }} volte</template></span>
                        </div>
                        <div v-if="!mensaRes.options.length" class="sim-hint">Nessun vassoio stimabile nello storico.</div>
                        <button v-if="mensaRes.other && mensaRes.other.ingredients" class="btn-secondary" :disabled="busy"
                                @click="takeOther">📅 Metti «{{ mensaRes.other.name }}» {{ mensaRes.other.meal_type === 'cena' ? 'a cena' : 'a pranzo' }} come pasto libero</button>
                    </div>
                </div>

                <!-- Dalla dispensa: proposte + componi tu -->
                <div v-else-if="mode === 'pantry'">
                    <div v-if="!pantryRes" class="sim-hint"><template v-if="busy">Guardo cosa c'è in dispensa…</template></div>
                    <template v-else>
                        <div class="sim-hint">Quota per {{ slot === 'pranzo' ? 'il pranzo' : 'la cena' }}: ~{{ pantryRes.quota_kcal }} kcal<template v-if="pantryRes.protein_quota_g">, ~{{ pantryRes.protein_quota_g }} g proteine</template>. Valori dall'etichetta 📦 dove ci sono.</div>
                        <div v-if="pantryRes.options.length" class="sim-advice">
                            <div class="sim-hint"><strong>Proposte</strong> con quello che hai:</div>
                            <div v-for="(o, i) in pantryRes.options" :key="i" class="recipe-option sim-option"
                                 :class="{ 'sim-picked': result === o }" @click="result = o">
                                <strong>{{ o.name }}</strong>
                                <span><b :class="levelClass(o)">~{{ o.meal.kcal }} kcal</b> · P {{ o.meal.protein_g }} g · C {{ o.meal.carbs_g }} g · G {{ o.meal.fat_g }} g</span>
                            </div>
                        </div>
                        <div class="sim-hint" style="margin-top:10px;"><strong>Componi tu</strong> (tocca una porzione per aggiungerla):</div>
                        <div class="sim-input">
                            <input v-model="pantryFilter" placeholder="cerca in dispensa…">
                            <button class="btn-secondary" :disabled="busy || productLoading" @click="startScan">📷 Codice a barre</button>
                        </div>
                        <div class="sim-pantry-list">
                            <div v-for="p in pantryShown" :key="p.pantry_id" class="sim-pantry-row">
                                <span class="sim-pantry-name" :title="p.name">{{ p.label ? '📦 ' : '' }}{{ p.short_name }}
                                    <small class="sim-hint"><template v-if="p.piece_g">{{ p.available }} pz (~{{ p.available_g }} g)</template><template v-else>{{ p.available_g ? p.available_g + ' g' : p.available + ' ' + p.unit }}<template v-if="p.pack_g && p.pack_g !== p.available_g"> (conf. {{ p.pack_g }} g)</template></template><template v-if="p.per_100g"> · {{ Math.round(p.per_100g.kcal) }} kcal/100 g</template></small>
                                </span>
                                <span class="sim-pantry-btns">
                                    <template v-if="p.pack_g">
                                        <button v-for="f in fractions(p)" :key="f.label" class="chip" @click="addToPlate(p, f.grams)">{{ f.label }}</button>
                                    </template>
                                    <button v-else class="chip" @click="addToPlate(p, 100)">+ 100 g</button>
                                </span>
                            </div>
                            <div v-if="!pantryShown.length" class="sim-hint">Niente in dispensa con questo nome.</div>
                        </div>
                        <div v-if="plate.length" class="sim-plate">
                            <div class="sim-hint"><strong>Nel piatto</strong></div>
                            <div v-for="(it, idx) in plate" :key="idx" class="custom-row">
                                <span style="flex:2">{{ it.per_100g ? '📦 ' : '' }}{{ it.short }}</span>
                                <input v-model.number="it.grams" type="number" min="0" step="10" style="width:80px"> g
                                <span class="sim-hint" style="width:70px;text-align:right">{{ it.per_100g ? Math.round(it.per_100g.kcal * (it.grams || 0) / 100) + ' kcal' : '' }}</span>
                                <button @click="plate.splice(idx, 1)" class="btn-secondary">✕</button>
                            </div>
                            <button class="btn-primary" :disabled="busy || !plate.some(i => i.grams > 0)" @click="simulatePlate">{{ busy ? '…' : 'Simula «' + plateName + '»' }}</button>
                        </div>
                    </template>
                </div>

                <!-- Consigliami -->
                <div v-else>
                    <div class="sim-input">
                        <input v-model="place" :disabled="busy" @keyup.enter="suggest"
                               placeholder="es. cinese, pizzeria, sushi, kebab, mensa con primi e secondi">
                        <button class="btn-primary" :disabled="busy || place.trim().length < 2"
                                @click="suggest">{{ busy ? '…' : 'Consigli' }}</button>
                    </div>
                    <input v-model="notes" class="sim-notes" :disabled="busy"
                           placeholder="note facoltative (es. ho molta fame, niente fritto)">
                    <div v-if="advice" class="sim-advice">
                        <div class="sim-hint">Quota per {{ slot }}: ~{{ advice.quota_kcal }} kcal, ~{{ advice.protein_quota_g }} g proteine</div>
                        <div v-for="(o, i) in advice.options" :key="i" class="recipe-option sim-option"
                             :class="{ 'sim-picked': result === o }" @click="result = o">
                            <strong>{{ o.name }}</strong>
                            <span><b :class="levelClass(o)">~{{ o.meal.kcal }} kcal</b> · P {{ o.meal.protein_g }} g · C {{ o.meal.carbs_g }} g · G {{ o.meal.fat_g }} g</span>
                            <span v-if="o.why">{{ o.why }}</span>
                        </div>
                        <div v-if="advice.avoid.length" class="sim-hint">Da evitare: {{ advice.avoid.join(', ') }}</div>
                        <ul v-if="advice.tips.length" class="sim-tips"><li v-for="t in advice.tips" :key="t">{{ t }}</li></ul>
                    </div>
                </div>

                <div v-if="error" class="error">{{ error }}</div>

                <!-- Bilancio -->
                <div v-if="result" class="sim-result" :class="levelClass(result)">
                    <div class="sim-head">
                        <strong>{{ result.name }}</strong>
                        <span class="sim-badge">{{ result.verdict.text || '' }}</span>
                    </div>
                    <div class="sim-macros">~{{ result.meal.kcal }} kcal · P {{ result.meal.protein_g }} g · C {{ result.meal.carbs_g }} g · G {{ result.meal.fat_g }} g
                        <span v-if="result.protein_quota_g && result.meal.protein_g < result.protein_quota_g * 0.7" class="sim-hint"> · poche proteine (quota ~{{ result.protein_quota_g }} g)</span>
                    </div>
                    <div v-if="result.target" class="sim-bar" :title="result.day_total + ' / ' + result.target.kcal + ' kcal'">
                        <span class="sim-seg sim-fixed" :style="seg(result.fixed_kcal)" title="colazione/spuntini/extra"></span>
                        <span class="sim-seg sim-meal" :style="seg(result.meal.kcal)" :title="slot"></span>
                        <span v-if="result.other.day_kcal" class="sim-seg sim-other" :class="{ 'sim-assumed': result.other.assumed }" :style="seg(result.other.day_kcal)" :title="result.other.meal_type"></span>
                        <span class="sim-target" :style="{ left: Math.min(100, result.target.kcal / scaleMax * 100) + '%' }"></span>
                    </div>
                    <div v-if="result.target" class="sim-legend">
                        <span><i class="sim-fixed"></i>fissi {{ result.fixed_kcal }}</span>
                        <span><i class="sim-meal"></i>{{ slot }} {{ result.meal.kcal }}</span>
                        <span v-if="result.other.day_kcal"><i class="sim-other" :class="{ 'sim-assumed': result.other.assumed }"></i>{{ result.other.meal_type }} {{ result.other.day_kcal }}{{ result.other.consumed ? '' : result.other.decided ? ' (deciso)' : result.other.assumed ? ' (stima: quota)' : ' (previsto)' }}</span>
                        <span>| obiettivo {{ result.target.kcal }}</span>
                    </div>
                    <table v-if="result.macros && result.macros.length" class="sim-macro-table">
                        <thead><tr><th></th><th>pasto</th><th>giornata</th><th>obiettivo</th><th></th></tr></thead>
                        <tbody>
                            <tr v-for="m in result.macros" :key="m.key" :class="'sim-m-' + m.status">
                                <td>{{ m.label }}</td><td>{{ m.meal }} g</td><td><strong>{{ m.total }} g</strong></td>
                                <td>{{ m.target }} g</td>
                                <td class="sim-m-bar"><div class="sim-m-wrap"><div class="sim-m-track"><span :style="{ width: Math.min(m.pct, 150) / 1.5 + '%' }"></span><i></i></div><em>{{ m.pct }}%</em></div></td>
                            </tr>
                        </tbody>
                    </table>
                    <ul class="sim-lines"><li v-for="l in (result.verdict.lines || [result.verdict.text])" :key="l">{{ l }}</li></ul>

                    <details class="sim-ings">
                        <summary>Ingredienti stimati ({{ result.ingredients.length }}) — correggi i grammi</summary>
                        <div v-for="(ing, idx) in result.ingredients" :key="idx" class="custom-row">
                            <input v-model="ing.name" style="flex:2">
                            <input v-model.number="ing.grams" type="number" min="0" step="10" style="width:80px">
                            <button @click="result.ingredients.splice(idx, 1)" class="btn-secondary">✕</button>
                        </div>
                        <button class="btn-secondary" :disabled="busy" @click="recompute">↻ Ricalcola</button>
                    </details>

                    <div class="sim-actions">
                        <button class="btn-consumed" :disabled="busy" @click="take(false)">📅 Mettilo a {{ slot }}</button>
                        <button class="btn-free" :disabled="busy" @click="take(true)">🎉 Come pasto libero</button>
                        <button class="btn-secondary" @click="result = null">↩ Prova altro</button>
                    </div>
                </div>

                <button @click="$emit('close')" class="btn-secondary" style="margin-top:12px;">Chiudi</button>
            </div>

            <!-- Scanner codice a barre (prodotto non in dispensa o per i valori giusti) -->
            <div v-if="scanning" class="modal-overlay" @click.self="stopScan">
                <div class="modal" style="max-width:420px;">
                    <h3>Inquadra il codice a barre</h3>
                    <video ref="video" autoplay playsinline muted
                           style="width:100%;border-radius:8px;background:#000;max-height:50vh;"></video>
                    <p class="hint">Oppure inserisci il codice a mano:</p>
                    <div style="display:flex;gap:6px;">
                        <input v-model="manualCode" placeholder="Es. 8001120..." style="flex:1;" inputmode="numeric"
                               @keyup.enter="productFromCode(manualCode)">
                        <button class="btn-sm btn-primary" @click="productFromCode(manualCode)">Cerca</button>
                    </div>
                    <div style="margin-top:10px;"><button class="btn-secondary" @click="stopScan">Chiudi</button></div>
                </div>
            </div>
        </div>
    `,
    data() {
        return { slot: this.mealType || 'cena', mode: 'eat', description: '', place: '', notes: '',
                 busy: false, error: null, result: null, advice: null, saved: [],
                 otherDesc: '', mensaRes: null,
                 pantryRes: null, pantryFilter: '', plate: [], scanning: false, manualCode: '', productLoading: false };
    },
    computed: {
        pantryShown() {
            const q = this.pantryFilter.trim().toLowerCase();
            const list = (this.pantryRes?.products || []);
            return q ? list.filter(p => p.name.toLowerCase().includes(q)) : list;
        },
        plateName() {
            return this.plate.filter(i => i.grams > 0).map(i => {
                if (i.piece_g) {
                    const n = i.grams / i.piece_g;
                    if (Math.abs(n - Math.round(n)) < 0.01) return (Math.round(n) === 1 ? '' : Math.round(n) + ' × ') + i.short;
                }
                if (i.pack_g && Math.abs(i.grams - i.pack_g / 2) < 1) return '½ ' + i.short;
                if (i.pack_g && Math.abs(i.grams - i.pack_g / 4) < 1) return '¼ ' + i.short;
                if (i.pack_g && Math.abs(i.grams - i.pack_g) < 1) return i.short;
                return i.short + ' (' + Math.round(i.grams) + ' g)';
            }).join(' + ');
        },
        scaleMax() {
            const r = this.result;
            if (!r || !r.target) return 1;
            return Math.max(r.target.kcal, r.fixed_kcal + r.meal.kcal + (r.other.day_kcal || 0)) * 1.05;
        },
    },
    mounted() { this.loadSaved(); },
    beforeUnmount() { this.stopScan(); },
    methods: {
        levelClass(r) { return LEVEL_CLASS[r?.verdict?.level] || ''; },
        seg(kcal) { return { width: Math.max(0, kcal / this.scaleMax * 100) + '%' }; },
        params() {
            return new URLSearchParams({ profile_id: this.profileId, meal_type: this.slot, target_date: this.mealDate });
        },
        async post(path, body) {
            this.busy = true;
            this.error = null;
            try {
                const resp = await window.apiFetch(path + '?' + this.params(), {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
                const j = await resp.json().catch(() => ({}));
                if (!resp.ok) throw new Error(j.detail || 'Errore');
                return j;
            } catch (e) {
                this.error = e.message;
                return null;
            } finally {
                this.busy = false;
            }
        },
        async loadSaved() {
            try {
                const resp = await window.apiFetch('/consumed-entries/mensa?' + new URLSearchParams({ profile_id: this.profileId }));
                this.saved = resp.ok ? await resp.json() : [];
            } catch (_) { this.saved = []; }
        },
        async setSlot(t) {
            if (this.slot === t) return;
            this.slot = t;
            // stesso pasto, altro slot: ricalcola il bilancio (senza LLM)
            if (this.mode === 'mensa' && this.mensaRes) { this.result = null; await this.mensa(); }
            else if (this.mode === 'pantry' && this.pantryRes) {
                const cur = this.result;
                await this.loadPantry();
                if (cur) { this.result = cur; await this.recompute(); }
            }
            else if (this.advice && this.place.trim()) { this.result = null; await this.suggest(); }
            else if (this.result) await this.recompute();
        },
        async simulateText() {
            const description = this.description.trim();
            if (description.length < 3) return;
            const r = await this.post('/simulate/meal', { description });
            if (r) this.result = r;
        },
        async simulateSaved(m) {
            const r = await this.post('/simulate/meal', { candidate_id: m.id });
            if (r) this.result = r;
        },
        async recompute() {
            const cur = this.result;
            const r = await this.post('/simulate/meal', {
                name: cur.name, ingredients: cur.ingredients.filter(i => i.name && i.grams > 0) });
            if (r) {
                if (this.advice) {
                    const i = this.advice.options.indexOf(cur);
                    if (i >= 0) this.advice.options.splice(i, 1, Object.assign(r, { why: cur.why }));
                }
                this.result = r;
            }
        },
        async suggest() {
            const place = this.place.trim();
            if (place.length < 2) return;
            this.result = null;
            const r = await this.post('/simulate/suggest', { place, notes: this.notes.trim() });
            if (r) this.advice = r;
        },
        async mensa() {
            this.result = null;
            const r = await this.post('/simulate/mensa', { other_description: this.otherDesc.trim() || null });
            if (r) this.mensaRes = r;
        },
        // ---- Dalla dispensa
        async openPantry() {
            this.mode = 'pantry';
            this.result = null;
            if (!this.pantryRes) await this.loadPantry();
        },
        async loadPantry() {
            const r = await this.post('/simulate/pantry', {});
            if (r) this.pantryRes = r;
        },
        fractions(p) {
            if (p.piece_g) {
                // a pezzi (uova, mozzarelle): 1, 2, 3 pezzi
                return [1, 2, 3].map(n => ({ label: n + ' pz', grams: n * p.piece_g }))
                    .filter(f => f.grams <= p.available_g + 0.5);
            }
            const out = [];
            if (p.pack_g >= 200) out.push({ label: '¼', grams: Math.round(p.pack_g / 4) });
            out.push({ label: '½', grams: Math.round(p.pack_g / 2) });
            out.push({ label: 'intera', grams: p.pack_g });
            return out.filter(f => !p.available_g || f.grams <= p.available_g + 0.5);
        },
        addToPlate(p, grams) {
            const it = this.plate.find(i => (p.pantry_id && i.pantry_id === p.pantry_id) || i.name === p.name);
            if (it) { it.grams = grams; return; }
            this.plate.push({ name: p.name, short: p.short_name || p.name, grams, pack_g: p.pack_g || null,
                              piece_g: p.piece_g || null,
                              pantry_id: p.label ? p.pantry_id : null, per_100g: p.per_100g || null,
                              food_group: p.food_group || 'altro' });
        },
        async simulatePlate() {
            const ingredients = this.plate.filter(i => i.grams > 0).map(i => ({
                name: i.name, food_group: i.food_group || 'altro', grams: i.grams,
                pantry_id: i.pantry_id || null,
                // valori per 100 g da etichetta: dalla dispensa li rilegge il server, dal barcode servono qui
                per_100g: i.pantry_id ? null : (i.from_barcode ? i.per_100g : null) }));
            const r = await this.post('/simulate/meal', { name: this.plateName, ingredients });
            if (r) this.result = r;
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
                const resp = await window.apiFetch('/routine/product/' + encodeURIComponent(code));
                const p = await resp.json().catch(() => ({}));
                if (!resp.ok) throw new Error(p.detail || resp.statusText);
                if (!p.found || !p.nutrition) {
                    this.toast.add('Prodotto non trovato o senza valori nutrizionali (' + code + ').', 'info');
                    return;
                }
                // se è in dispensa (stesso codice) si usa quella riga, così poi si scala
                const inPantry = (this.pantryRes?.products || []).find(x => x.barcode && x.barcode === p.barcode);
                if (inPantry) { this.addToPlate(inPantry, inPantry.pack_g || p.grams || 100); return; }
                const short = (p.name || '').split('·')[0].trim() || p.name;
                this.plate.push({ name: p.name, short, grams: p.grams || 100, pack_g: p.grams || null,
                                  pantry_id: null, per_100g: p.nutrition, from_barcode: true, food_group: 'altro' });
                this.toast.add('«' + short + '»: valori dal codice a barre', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.productLoading = false;
            }
        },
        async takeOther() {
            // l altro pasto deciso (es. la pizza) nel piano come pasto libero, con la stima già fatta
            const o = this.mensaRes.other;
            this.busy = true;
            this.error = null;
            try {
                const p = new URLSearchParams({ profile_id: this.profileId, meal_type: o.meal_type, target_date: this.mealDate });
                const resp = await window.apiFetch('/simulate/choose?' + p, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: o.name, as_free_meal: true, profile_id_B: this.profileBId,
                                           ingredients: o.ingredients.filter(i => i.name && i.grams > 0) }) });
                const j = await resp.json().catch(() => ({}));
                if (!resp.ok) throw new Error(j.detail || 'Errore');
                this.toast.add('"' + o.name + '" messo a ' + o.meal_type + ' come pasto libero', 'success');
                this.$emit('saved');
            } catch (e) {
                this.error = 'Errore nel salvataggio: ' + e.message;
            } finally {
                this.busy = false;
            }
        },
        async take(asFree) {
            // nel piano ma NON consumato: si segna mangiato dopo, come gli altri pasti
            const r = this.result;
            this.busy = true;
            this.error = null;
            try {
                const resp = await window.apiFetch('/simulate/choose?' + this.params(), {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: r.name, as_free_meal: asFree, profile_id_B: this.profileBId,
                                           ingredients: r.ingredients.filter(i => i.name && i.grams > 0) }) });
                const j = await resp.json().catch(() => ({}));
                if (!resp.ok) throw new Error(j.detail || 'Errore');
                this.toast.add(`"${r.name}" messo a ${this.slot}${asFree ? ' come pasto libero' : ''} (da segnare quando lo mangi)`, 'success');
                this.$emit('saved');
                this.$emit('close');
            } catch (e) {
                this.error = 'Errore nel salvataggio: ' + e.message;
            } finally {
                this.busy = false;
            }
        },
    },
});

export default SimulateModal;
