import { defineComponent } from 'vue';
import { prepareImage } from './mensa.js?v=10';

const Recipes = defineComponent({
    name: 'Recipes',
    inject: ['toast'],
    template: `
        <div class="recipes-view">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
                <h2>Ricette</h2>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button @click="deleteAllRecipes" class="btn-danger" :disabled="recipes.length === 0">🗑️ Elimina tutte</button>
                    <label class="btn-secondary" style="cursor:pointer;">
                        {{ photoAnalyzing ? '🔎 Analisi...' : '📷 Da foto' }}
                        <input type="file" accept="image/*" style="display:none"
                               :disabled="photoAnalyzing" @change="recipeFromPhoto">
                    </label>
                    <button @click="openAdd" class="btn-primary">+ Aggiungi ricetta</button>
                    <button @click="importFromUrl" class="btn-secondary" :disabled="importing">
                        {{ importing ? '📥 Importo…' : '📥 Importa da URL' }}
                    </button>
                </div>
            </div>

            <div v-if="loading" class="loading">Caricamento...</div>

            <!-- Importa in blocco -->
            <div class="card" style="margin-bottom:20px;">
                <div style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;"
                     @click="showBulk = !showBulk">
                    <h3 style="margin:0;">📥 Importa in blocco (JSON)</h3>
                    <span style="font-size:18px;color:#868e96;">{{ showBulk ? '▲' : '▼' }}</span>
                </div>

                <div v-if="showBulk" style="margin-top:16px;">
                    <p style="font-size:13px;color:#495057;margin:0 0 8px;">
                        Incolla un array JSON di ricette nel formato semplificato.
                        Puoi farlo generare a ChatGPT con questo prompt:<br>
                        <em>"Genera 10 ricette in formato JSON array con i campi: name (string), time (minuti, int), difficulty (facile/media/difficile), mood (normale/veloce/festivo/leggero), cooking (tegame/forno/vapore/griglia/crudo), ingredients (array di {name, food_group (carboidrati/proteina/verdure/legumi/latticini/condimenti), grams}). Formato esatto: [{...}, {...}]"</em>
                    </p>

                    <details style="margin-bottom:10px;">
                        <summary style="cursor:pointer;font-size:13px;color:#4263eb;">Mostra formato esempio</summary>
                        <pre style="background:#f1f3f5;border-radius:6px;padding:10px;font-size:12px;overflow-x:auto;margin-top:6px;">{{ exampleJson }}</pre>
                    </details>

                    <textarea v-model="bulkJson"
                              rows="8"
                              placeholder='[{"name":"Pollo al limone","time":25,"difficulty":"facile","mood":"normale","cooking":"tegame","ingredients":[{"name":"Petto di pollo","food_group":"proteina","grams":150}]}]'
                              style="width:100%;font-family:monospace;font-size:12px;padding:8px;border:1px solid #ced4da;border-radius:6px;resize:vertical;">
                    </textarea>

                    <div style="display:flex;align-items:center;gap:12px;margin-top:10px;">
                        <button @click="runBulkImport" class="btn-primary" :disabled="bulkLoading || !bulkJson.trim()">
                            {{ bulkLoading ? 'Importazione...' : '📥 Importa' }}
                        </button>
                        <span v-if="bulkResult" :style="{color: bulkResult.errors.length ? '#e67700' : '#2f9e44', fontSize:'13px'}">
                            ✅ {{ bulkResult.created }} importate
                            <span v-if="bulkResult.skipped"> · ⏭ {{ bulkResult.skipped }} saltate (già esistenti)</span>
                            <span v-if="bulkResult.errors.length"> · ⚠️ {{ bulkResult.errors.length }} errori</span>
                        </span>
                        <span v-if="bulkError" style="color:#c92a2a;font-size:13px;">{{ bulkError }}</span>
                    </div>
                    <ul v-if="bulkResult && bulkResult.errors.length" style="color:#c92a2a;font-size:12px;margin-top:6px;">
                        <li v-for="e in bulkResult.errors" :key="e">{{ e }}</li>
                    </ul>
                </div>
            </div>

            <!-- Completa il catalogo: ingredienti del piano senza ricette -->
            <div class="card" style="margin-bottom:20px;">
                <div style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;"
                     @click="showGaps = !showGaps; if (showGaps && !gaps) fetchGaps()">
                    <h3 style="margin:0;">✨ Completa il catalogo
                        <span class="hint" v-if="gaps">({{ gaps.missing_proteins.length + gaps.missing_carbs.length }} ingredienti scoperti)</span>
                    </h3>
                    <span style="font-size:18px;color:var(--text-3);">{{ showGaps ? '▲' : '▼' }}</span>
                </div>

                <div v-if="showGaps" style="margin-top:14px;">
                    <p class="hint" style="margin:0 0 10px;">
                        Il piano nutrizionale ammette questi ingredienti, ma non esiste nessuna
                        ricetta che li usi: il planner è costretto a ripetere quelli che hai.
                        L'AI ne scrive una per ciascuno — poi le trovi qui sotto, modificabili.
                    </p>

                    <div v-if="gapsLoading" class="hint">Carico...</div>
                    <div v-else-if="!gaps" class="hint">Nessun dato: serve un piano importato.</div>
                    <div v-else>
                        <div style="display:flex;gap:18px;flex-wrap:wrap;margin-bottom:10px;font-size:13.5px;">
                            <span>Proteine coperte: <strong>{{ gaps.proteins_covered }}/{{ gaps.proteins_total }}</strong></span>
                            <span>Carboidrati coperti: <strong>{{ gaps.carbs_covered }}/{{ gaps.carbs_total }}</strong></span>
                            <span>Ricette in catalogo: <strong>{{ gaps.catalog_size }}</strong></span>
                        </div>

                        <div v-if="gaps.missing_proteins.length" style="margin-bottom:8px;">
                            <strong style="font-size:13px;">Proteine senza ricette:</strong>
                            <span v-for="n in gaps.missing_proteins" :key="n" class="gap-chip">{{ n }}</span>
                        </div>
                        <div v-if="gaps.missing_carbs.length" style="margin-bottom:8px;">
                            <strong style="font-size:13px;">Carboidrati senza ricette:</strong>
                            <span v-for="n in gaps.missing_carbs" :key="n" class="gap-chip">{{ n }}</span>
                        </div>
                        <div v-if="!gaps.missing_proteins.length && !gaps.missing_carbs.length" class="hint">
                            Tutti gli ingredienti del piano hanno almeno una ricetta. 👌
                        </div>

                        <div v-if="gaps.duplicates && gaps.duplicates.length" style="margin:10px 0;">
                            <strong style="font-size:13px;">Doppioni:</strong>
                            <span v-for="d in gaps.duplicates" :key="d.name" class="gap-chip">{{ d.name }} ×{{ d.count }}</span>
                            <button class="btn-secondary btn-sm" style="margin-left:8px;"
                                    @click="dedupe" :disabled="enriching">🧹 Rimuovi doppioni</button>
                        </div>

                        <div style="display:flex;gap:10px;align-items:center;margin-top:12px;flex-wrap:wrap;">
                            <label class="hint">Quante ricette generare:</label>
                            <input type="number" v-model.number="enrichLimit" min="1" max="20"
                                   style="width:70px;">
                            <button class="btn-primary" @click="enrich"
                                    :disabled="enriching || (!gaps.missing_proteins.length && !gaps.missing_carbs.length)">
                                {{ enriching ? 'Genero... (può volerci un minuto)' : '✨ Genera le ricette mancanti' }}
                            </button>
                        </div>

                        <div v-if="enrichResult" style="margin-top:12px;">
                            <div v-if="enrichResult.created.length">
                                <strong style="font-size:13px;">Create:</strong>
                                <ul style="margin:6px 0 0 18px;font-size:13px;">
                                    <li v-for="c in enrichResult.created" :key="c.id">
                                        {{ c.name }} <span class="hint">({{ c.protein }} + {{ c.carb }})</span>
                                    </li>
                                </ul>
                            </div>
                            <ul v-if="enrichResult.skipped.length"
                                style="margin:6px 0 0 18px;font-size:12.5px;color:var(--text-3);">
                                <li v-for="sk in enrichResult.skipped" :key="sk">{{ sk }}</li>
                            </ul>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Catalogo pasti mensa (da foto) -->
            <div class="card" style="margin-bottom:20px;">
                <div style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;"
                     @click="showMensa = !showMensa">
                    <h3 style="margin:0;">🍱 Pasti da foto <span class="hint" v-if="mensaMeals.length">({{ mensaMeals.length }})</span></h3>
                    <span style="font-size:18px;color:var(--text-3);">{{ showMensa ? '▲' : '▼' }}</span>
                </div>

                <div v-if="showMensa" style="margin-top:14px;">
                    <p class="hint" style="margin:0 0 10px;">
                        I pasti mappati dalla foto (mensa, ristorante, casa...). Correggi qui nomi e grammature:
                        le modifiche valgono anche per i macro dei consumi già registrati.
                        Il segno <strong>🍽️/🚫</strong> decide se un pasto può essere pescato dalla
                        generazione del piano: di default i pasti con "mensa" nel nome sono esclusi.
                    </p>
                    <div v-if="mensaMeals.length === 0" class="hint">Nessun pasto ancora: usa "📷 Da foto" dalla vista Oggi o dal popup del giorno.</div>

                    <div v-for="m in mensaMeals" :key="m.id"
                         :class="{ 'photo-meal-off': !m.plan_eligible }"
                         style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;margin-bottom:8px;">
                        <!-- Riga compatta -->
                        <div style="display:flex;align-items:center;gap:10px;cursor:pointer;" @click="toggleMensaEdit(m)">
                            <strong style="flex:1;">{{ m.name }}</strong>
                            <span class="hint" v-if="m.nutrition">~{{ Math.round(m.nutrition.kcal) }} kcal</span>
                            <span class="hint">usato {{ m.usage_count }}×</span>
                            <button class="btn-secondary btn-sm" style="padding:2px 8px;"
                                    :title="m.plan_eligible ? 'Il planner può proporlo: clicca per escluderlo' : 'Escluso dal planner: clicca per ammetterlo'"
                                    :disabled="mensaPlanSavingId === m.id"
                                    @click.stop="toggleMensaPlanEligible(m)">
                                {{ m.plan_eligible ? '🍽️' : '🚫' }}
                            </button>
                            <span style="color:var(--text-3);">{{ mensaEditId === m.id ? '▲' : '✏️' }}</span>
                        </div>

                        <!-- Editor espanso -->
                        <div v-if="mensaEditId === m.id" style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
                            <input v-model="mensaEdit.name" placeholder="Nome pasto">
                            <div v-for="(ing, idx) in mensaEdit.ingredients" :key="idx"
                                 style="display:grid;grid-template-columns:1fr 90px auto;gap:8px;align-items:center;">
                                <input v-model="ing.name">
                                <input v-model.number="ing.grams" type="number" min="0" step="10">
                                <button @click="mensaEdit.ingredients.splice(idx, 1)" class="btn-secondary btn-sm">✕</button>
                            </div>
                            <div style="display:flex;gap:8px;margin-top:4px;">
                                <button @click="saveMensaEdit" class="btn-primary btn-sm"
                                        :disabled="mensaSaving || !mensaEdit.name || !mensaEdit.ingredients.length">
                                    {{ mensaSaving ? 'Salvataggio...' : '💾 Salva' }}
                                </button>
                                <button @click="mensaEditId = null" class="btn-secondary btn-sm">Annulla</button>
                                <button @click="deleteMensa(m)" class="btn-danger btn-sm" style="margin-left:auto;">🗑️ Elimina</button>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div v-if="!loading && recipes.length === 0" class="empty-state">
                <p>Nessuna ricetta nel catalogo. Aggiungine una!</p>
            </div>

            <div v-if="toFix.length" style="margin:8px 0;padding:8px 12px;border:1px solid #b26b0055;border-radius:8px;background:#b26b000d;">
                ⚠️ <strong>{{ toFix.length }}</strong> ricette da sistemare
                <span class="hint">(proteine basse o pasto sbilanciato)</span>
                <button class="btn-sm" style="margin-left:8px;" @click="onlyToFix = !onlyToFix">
                    {{ onlyToFix ? 'Mostra tutte' : 'Mostra solo queste' }}
                </button>
            </div>

            <div v-if="!loading && recipes.length > 0" class="recipe-filters" style="margin:8px 0;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                <input v-model="search" type="search" placeholder="🔍 Cerca ricetta o ingrediente"
                       style="flex:1;min-width:180px;" />
                <select v-model.number="maxTime" style="width:130px;">
                    <option :value="0">Tempo: tutti</option>
                    <option :value="15">≤ 15 min</option>
                    <option :value="30">≤ 30 min</option>
                    <option :value="45">≤ 45 min</option>
                    <option :value="60">≤ 60 min</option>
                </select>
                <select v-model="diffFilter" style="width:130px;">
                    <option value="">Difficoltà: tutte</option>
                    <option value="facile">Facile</option>
                    <option value="media">Media</option>
                    <option value="difficile">Difficile</option>
                </select>
                <button class="btn-sm" @click="onlyFav = !onlyFav">
                    {{ onlyFav ? '★ Solo preferiti: ON' : '☆ Solo preferiti' }}
                </button>
                <span class="hint">{{ visibleRecipes.length }}/{{ recipes.length }}</span>
            </div>

            <table v-if="!loading && recipes.length > 0" class="recipe-table">
                <thead>
                    <tr>
                        <th>Nome</th>
                        <th>Ingrediente principale</th>
                        <th>kcal</th>
                        <th>Tempo</th>
                        <th>Difficoltà</th>
                        <th>Azioni</th>
                    </tr>
                </thead>
                <tbody>
                    <tr v-for="r in visibleRecipes" :key="r.id" :class="{'row-to-fix': r.balance && !r.balance.ok}">
                        <td>
                            <span class="recipe-name-cell">{{ r.name }}</span>
                            <span v-if="r.tags && r.tags.manual" class="badge-manual">⭐ Personale</span>
                            <span v-if="r.tags && r.tags.imported" class="badge-imported">📥 Importata</span>
                            <span v-if="r.tags && r.tags.favorite" class="badge-manual" style="background:#2e7d32;color:#fff;">👍 Preferita</span>
                            <span v-if="r.tags && r.tags.disliked" class="badge-imported" style="background:#777;color:#fff;">🚫 Esclusa</span>
                            <span v-if="r.balance && !r.balance.ok" class="badge-warn"
                                  :title="balanceTitle(r)"
                                  style="background:#b26b00;color:#fff;border-radius:4px;padding:1px 6px;font-size:11px;margin-left:4px;">⚠️ da sistemare</span>
                            <div v-if="r.balance && !r.balance.ok" class="hint" style="font-size:11px;color:#b26b00;margin-top:2px;">
                                {{ balanceLine(r) }}
                                <button v-if="hasLowProtein(r)" class="btn-sm" style="margin-left:6px;"
                                        :disabled="fixingId === r.id" @click="applyProteinTarget(r)">
                                    {{ fixingId === r.id ? '…' : 'Applica adattamento' }}
                                </button>
                            </div>
                        </td>
                        <td>{{ mainIngredientLabel(r) }}</td>
                        <td :title="recipeKcalTitle(r)">
                            <span v-if="recipeKcal(r)">{{ recipeKcal(r) }}</span>
                            <span v-else class="hint">—</span>
                        </td>
                        <td>{{ r.total_time_minutes ? r.total_time_minutes + ' min' : '—' }}</td>
                        <td>{{ r.difficulty || '—' }}</td>
                        <td>
                            <button @click="rate(r, r.tags && r.tags.favorite ? 'none' : 'up')" class="btn-sm"
                                    :title="r.tags && r.tags.favorite ? 'Togli dai preferiti' : 'Preferita'">
                                {{ r.tags && r.tags.favorite ? '★' : '☆' }}
                            </button>
                            <button @click="rate(r, r.tags && r.tags.disliked ? 'none' : 'down')" class="btn-sm"
                                    :title="r.tags && r.tags.disliked ? 'Riattiva nel planner' : 'Non proporre più'">
                                {{ r.tags && r.tags.disliked ? '🚫' : '👎' }}
                            </button>
                            <button @click="openEdit(r)" class="btn-sm">Modifica</button>
                            <button @click="deleteRecipe(r.id)" class="btn-sm btn-danger">Elimina</button>
                        </td>
                    </tr>
                </tbody>
            </table>

            <!-- Modal aggiungi/modifica -->
            <div v-if="showModal" class="modal-overlay" @click.self="closeModal">
                <div class="modal" style="max-width:560px;max-height:90vh;overflow-y:auto;">
                    <h3>{{ editedRecipe.id ? 'Modifica ricetta' : 'Nuova ricetta' }}</h3>

                    <div class="form-section">
                        <label>Nome ricetta *</label>
                        <input v-model="editedRecipe.name" placeholder="Es. Pollo al limone con patate">
                    </div>

                    <div class="form-row" style="gap:12px;">
                        <div class="form-section" style="flex:1">
                            <label>Tempo (minuti)</label>
                            <input v-model.number="editedRecipe.total_time_minutes" type="number" min="5" step="5">
                        </div>
                        <div class="form-section" style="flex:1">
                            <label>Difficoltà</label>
                            <select v-model="editedRecipe.difficulty">
                                <option value="facile">Facile</option>
                                <option value="media">Media</option>
                                <option value="difficile">Difficile</option>
                            </select>
                        </div>
                    </div>

                    <div class="form-row" style="gap:12px;">
                        <div class="form-section" style="flex:1">
                            <label>Umore</label>
                            <select v-model="editedRecipe.mood">
                                <option value="normale">Normale</option>
                                <option value="veloce">Veloce</option>
                                <option value="festivo">Festivo</option>
                                <option value="leggero">Leggero</option>
                            </select>
                        </div>
                        <div class="form-section" style="flex:1">
                            <label>Cottura</label>
                            <select v-model="editedRecipe.cooking_method">
                                <option value="tegame">Tegame</option>
                                <option value="forno">Forno</option>
                                <option value="vapore">Vapore</option>
                                <option value="griglia">Griglia</option>
                                <option value="crudo">Crudo</option>
                                <option value="bollitura">Bollitura</option>
                            </select>
                        </div>
                    </div>

                    <div class="form-section">
                        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px;flex-wrap:wrap;">
                            <label style="margin:0">Ingredienti</label>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                <button @click="addIngredient('proteina')" class="btn-sm">+ Proteina</button>
                                <button @click="addIngredient('carboidrati')" class="btn-sm">+ Carbo</button>
                                <button @click="addIngredient('verdure')" class="btn-sm">+ Verdura</button>
                                <button @click="addIngredient('condimenti')" class="btn-sm">+ Condimento</button>
                                <button @click="addIngredient('altro')" class="btn-sm">+ Altro</button>
                            </div>
                        </div>
                        <div v-if="groupSummary" class="hint" style="margin-bottom:6px">Composizione: {{ groupSummary }}</div>
                        <table class="ingredient-table">
                            <thead>
                                <tr>
                                    <th>Nome</th>
                                    <th>Gruppo alimentare</th>
                                    <th>Grammi</th>
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr v-for="(ing, idx) in editedRecipe.ingredients" :key="idx">
                                    <td><input v-model="ing.name" placeholder="Es. Pollo" style="width:100%"></td>
                                    <td>
                                        <select v-model="ing.food_group" style="width:100%">
                                            <option value="carboidrati">Carboidrati</option>
                                            <option value="proteina">Proteina (generica)</option>
                                            <option value="carne_bianca">Carne bianca</option>
                                            <option value="carne_rossa">Carne rossa</option>
                                            <option value="pesce">Pesce</option>
                                            <option value="uova">Uova</option>
                                            <option value="legumi">Legumi</option>
                                            <option value="latticini">Latticini</option>
                                            <option value="verdure">Verdure</option>
                                            <option value="grassi">Grassi</option>
                                            <option value="condimenti">Condimenti</option>
                                            <option value="altro">Altro</option>
                                        </select>
                                    </td>
                                    <td><input v-model.number="ing.grams" type="number" min="0" step="5" style="width:70px"> g</td>
                                    <td><button @click="removeIngredient(idx)" class="btn-sm btn-danger">×</button></td>
                                </tr>
                            </tbody>
                        </table>
                        <div v-if="editedRecipe.ingredients.length === 0" style="color:#999;font-size:13px;margin-top:6px;">
                            Aggiungi almeno un ingrediente.
                        </div>
                    </div>

                    <div class="form-section" v-if="previewLoading || preview">
                        <label style="margin:0">Valori nutrizionali <span class="hint">(stima a porzione, live)</span></label>
                        <div v-if="previewLoading" class="hint">calcolo…</div>
                        <div v-else-if="preview && preview.nutrition">
                            <div style="font-weight:600;font-size:15px">
                                {{ Math.round(preview.nutrition.kcal) }} kcal
                                <span class="hint" style="font-weight:400">· P {{ Math.round(preview.nutrition.protein_g) }}g · C {{ Math.round(preview.nutrition.carbs_g) }}g · G {{ Math.round(preview.nutrition.fat_g) }}g</span>
                            </div>
                            <div v-if="preview.warnings.includes('no_added_fat')" style="color:#b26b00;font-size:12px;margin-top:4px">
                                ⚠️ Nessun olio/grasso tra gli ingredienti: la stima include un olio di cottura. Aggiungilo per un calcolo esatto.
                            </div>
                            <ul v-if="preview.issues.length" style="margin:6px 0 0;padding-left:18px;font-size:12px;color:#999">
                                <li v-for="(it, i) in preview.issues" :key="i">{{ it.ingredient }}: {{ issueLabel(it.issue) }}</li>
                            </ul>
                            <div v-if="preview.suggestions && preview.suggestions.length" style="margin-top:8px;">
                                <div class="hint" style="margin-bottom:4px;">Suggerimenti</div>
                                <div v-for="(sg, i) in preview.suggestions" :key="'sg'+i"
                                     style="display:flex;align-items:center;gap:8px;margin-bottom:4px;flex-wrap:wrap;">
                                    <button class="btn-sm" @click="applySuggestion(sg)">
                                        <template v-if="sg.action === 'add_ingredient'">+ {{ sg.name }} {{ sg.grams }}g</template>
                                        <template v-else>{{ sg.ingredient }}: usa {{ sg.grams }}g</template>
                                    </button>
                                    <span class="hint" style="font-size:11px;">{{ sg.reason }}</span>
                                </div>
                            </div>
                        </div>
                        <div v-else class="hint">Aggiungi ingredienti con grammi per vedere la stima.</div>
                    </div>

                    <div style="display:flex;gap:10px;margin-top:20px;">
                        <button @click="saveRecipe"
                                class="btn-primary"
                                :disabled="!editedRecipe.name || editedRecipe.ingredients.length === 0">
                            Salva
                        </button>
                        <button @click="closeModal" class="btn-secondary">Annulla</button>
                    </div>
                </div>
            </div>
        </div>
    `,
    data() {
        return {
            recipes: [],
            loading: false,
            showModal: false,
            editedRecipe: this._emptyRecipe(),
            preview: null,          // anteprima nutrizionale della bozza
            previewLoading: false,
            importing: false,       // import ricetta da URL in corso
            onlyToFix: false,       // filtro: solo ricette da sistemare
            onlyFav: false,         // filtro: solo preferiti
            search: '',             // ricerca per nome/ingrediente
            maxTime: 0,             // filtro tempo max (0 = tutti)
            diffFilter: '',         // filtro difficoltà
            fixingId: null,         // ricetta in corso di adattamento proteico
            // Catalogo pasti mensa
            showMensa: false,
            mensaMeals: [],
            mensaEditId: null,
            mensaEdit: { name: '', ingredients: [] },
            mensaSaving: false,
            mensaPlanSavingId: null,
            // Completa il catalogo
            showGaps: false,
            gaps: null,
            gapsLoading: false,
            enriching: false,
            enrichLimit: 8,
            enrichResult: null,
            photoAnalyzing: false,
            profiles: [],
            // Bulk import
            showBulk: false,
            bulkJson: '',
            bulkLoading: false,
            bulkResult: null,
            bulkError: null,
            exampleJson: JSON.stringify([
                {
                    name: "Pollo al limone",
                    time: 25,
                    difficulty: "facile",
                    mood: "normale",
                    cooking: "tegame",
                    ingredients: [
                        { name: "Petto di pollo", food_group: "proteina", grams: 150 },
                        { name: "Patate", food_group: "verdure", grams: 120 },
                    ],
                },
                {
                    name: "Pasta alla norma",
                    time: 30,
                    difficulty: "facile",
                    mood: "normale",
                    cooking: "tegame",
                    ingredients: [
                        { name: "Pasta", food_group: "carboidrati", grams: 80 },
                        { name: "Melanzane", food_group: "verdure", grams: 150 },
                    ],
                },
            ], null, 2),
        };
    },
    computed: {
        toFix() {
            return this.recipes.filter(r => r.balance && !r.balance.ok);
        },
        visibleRecipes() {
            let list = this.onlyToFix ? this.toFix : this.recipes;
            if (this.onlyFav) list = list.filter(r => r.tags && r.tags.favorite);
            if (this.maxTime) list = list.filter(r => (r.total_time_minutes || 0) <= this.maxTime);
            if (this.diffFilter) list = list.filter(r => (r.difficulty || '').toLowerCase() === this.diffFilter);
            const q = (this.search || '').trim().toLowerCase();
            if (q) list = list.filter(r => this._matchesQuery(r, q));
            return list;
        },
        groupSummary() {
            const label = (fg) => {
                if (['proteina', 'carne_bianca', 'carne_rossa', 'pesce', 'uova', 'legumi'].includes(fg)) return 'proteine';
                if (fg === 'carboidrati') return 'carbo';
                if (fg === 'verdure') return 'verdure';
                if (fg === 'latticini') return 'latticini';
                if (fg === 'grassi' || fg === 'condimenti') return 'condimenti';
                return 'altro';
            };
            const counts = {};
            for (const ing of this.editedRecipe.ingredients) {
                if (!(ing.name || '').trim()) continue;
                const l = label(ing.food_group);
                counts[l] = (counts[l] || 0) + 1;
            }
            return Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(' · ');
        },
    },
    methods: {
        // --- kcal per porzione (dal catalogo) ---
        _portionNutrition(r) {
            const per = r.nutrition_per_portion;
            if (!per) return null;
            const pid = this.profiles[0]?.id;
            return (pid && per[pid]) || per[Object.keys(per)[0]] || null;
        },
        recipeKcal(r) {
            const n = this._portionNutrition(r);
            return n ? Math.round(n.kcal) : null;
        },
        recipeKcalTitle(r) {
            const n = this._portionNutrition(r);
            if (!n) return 'Nessuna stima disponibile per questa ricetta';
            const src = Object.entries(n.sources || {})
                .map(([k, v]) => `${v} ${k.replace('table_cooked', 'tabella (peso cotto)').replace('table', 'tabella')}`)
                .join(', ');
            return `A porzione: ${Math.round(n.kcal)} kcal · P ${Math.round(n.protein_g)}g · `
                 + `C ${Math.round(n.carbs_g)}g · G ${Math.round(n.fat_g)}g`
                 + (src ? ` — fonti: ${src}` : '');
        },

        // --- Ricetta da foto ---
        async fetchProfiles() {
            try {
                const resp = await window.apiFetch('/profiles/');
                this.profiles = resp.ok ? await resp.json() : [];
            } catch (_) { this.profiles = []; }
        },
        async recipeFromPhoto(ev) {
            const file = ev.target.files?.[0];
            if (!file) return;
            this.photoAnalyzing = true;
            try {
                const prepared = await prepareImage(file);
                const form = new FormData();
                form.append('file', prepared, prepared.name || 'ricetta.jpg');
                const pid = this.profiles[0]?.id || 'persona_a';
                const resp = await window.apiFetch('/consumed-entries/photo/analyze?profile_id=' + encodeURIComponent(pid), {
                    method: 'POST', body: form,
                });
                if (!resp.ok) {
                    const err = await resp.json().catch(() => ({}));
                    throw new Error(err.detail || 'Analisi fallita.');
                }
                const proposal = await resp.json();
                // Pre-compila il modal di modifica: l'utente aggiusta e salva nel catalogo
                this.editedRecipe = {
                    id: null,
                    name: proposal.name,
                    total_time_minutes: 30,
                    difficulty: 'facile',
                    mood: 'normale',
                    cooking_method: 'tegame',
                    ingredients: proposal.ingredients.map(i => ({
                        name: i.name, food_group: i.food_group || 'altro', grams: i.grams,
                    })),
                };
                this.showModal = true;
                this.toast.add('Ricetta riconosciuta: controlla e salva!', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.photoAnalyzing = false;
                ev.target.value = '';
            }
        },

        // --- Completa il catalogo ---
        async profileId() {
            try {
                const resp = await window.apiFetch('/profiles/');
                const profiles = resp.ok ? await resp.json() : [];
                return profiles.length ? profiles[0].id : null;
            } catch (_) { return null; }
        },
        async fetchGaps() {
            this.gapsLoading = true;
            try {
                const pid = await this.profileId();
                if (!pid) { this.gaps = null; return; }
                const resp = await window.apiFetch('/planner/catalog-gaps?profile_id_A=' + encodeURIComponent(pid));
                this.gaps = resp.ok ? await resp.json() : null;
            } catch (_) {
                this.gaps = null;
            } finally {
                this.gapsLoading = false;
            }
        },
        async enrich() {
            this.enriching = true;
            this.enrichResult = null;
            try {
                const pid = await this.profileId();
                const params = new URLSearchParams({ profile_id_A: pid, limit: this.enrichLimit });
                const resp = await window.apiFetch('/planner/enrich-catalog?' + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                this.enrichResult = await resp.json();
                const n = this.enrichResult.created.length;
                this.toast.add(n ? `${n} ricette generate!` : 'Nessuna ricetta generata.', n ? 'success' : 'error');
                await this.fetchGaps();
                await this.fetchRecipes();
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.enriching = false;
            }
        },
        async dedupe() {
            if (!confirm('Rimuovere le copie in più? Di ogni gruppo resta la prima.')) return;
            this.enriching = true;
            try {
                const pid = await this.profileId();
                const params = new URLSearchParams({ profile_id_A: pid, apply: 'true' });
                const resp = await window.apiFetch('/planner/dedupe-catalog?' + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                const data = await resp.json();
                this.toast.add(`${data.removed.length} doppioni rimossi.`, 'success');
                await this.fetchGaps();
                await this.fetchRecipes();
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.enriching = false;
            }
        },

        // --- Catalogo pasti mensa ---
        async fetchMensaMeals() {
            try {
                const resp = await window.apiFetch('/consumed-entries/mensa');
                this.mensaMeals = resp.ok ? await resp.json() : [];
            } catch (_) {
                this.mensaMeals = [];
            }
        },
        toggleMensaEdit(m) {
            if (this.mensaEditId === m.id) { this.mensaEditId = null; return; }
            this.mensaEditId = m.id;
            this.mensaEdit = {
                name: m.name,
                ingredients: m.ingredients.map(i => ({ name: i.name, food_group: i.food_group || 'altro', grams: i.grams })),
            };
        },
        async saveMensaEdit() {
            this.mensaSaving = true;
            try {
                const body = {
                    name: this.mensaEdit.name,
                    ingredients: this.mensaEdit.ingredients.filter(i => i.name && i.grams > 0),
                };
                const resp = await window.apiFetch(`/consumed-entries/mensa/${this.mensaEditId}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body),
                });
                if (!resp.ok) throw new Error(await resp.text());
                this.toast.add('Pasto mensa aggiornato!', 'success');
                this.mensaEditId = null;
                await this.fetchMensaMeals();
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.mensaSaving = false;
            }
        },
        async toggleMensaPlanEligible(m) {
            // Il PUT rimpiazza il pasto: rimanda nome e ingredienti attuali invariati.
            this.mensaPlanSavingId = m.id;
            try {
                const body = {
                    name: m.name,
                    ingredients: m.ingredients.map(i => ({
                        name: i.name, food_group: i.food_group || 'altro', grams: i.grams,
                    })),
                    plan_eligible: !m.plan_eligible,
                };
                const resp = await window.apiFetch(`/consumed-entries/mensa/${m.id}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body),
                });
                if (!resp.ok) throw new Error(await resp.text());
                const data = await resp.json();
                m.plan_eligible = data.plan_eligible;
                this.toast.add(
                    m.plan_eligible ? 'Il planner può proporlo.' : 'Escluso dal planner.',
                    'success',
                );
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.mensaPlanSavingId = null;
            }
        },
        async deleteMensa(m) {
            if (!confirm(`Eliminare "${m.name}" dal catalogo mensa?`)) return;
            try {
                const resp = await window.apiFetch(`/consumed-entries/mensa/${m.id}`, { method: 'DELETE' });
                if (!resp.ok) throw new Error(await resp.text());
                this.toast.add('Pasto mensa eliminato.', 'success');
                this.mensaEditId = null;
                await this.fetchMensaMeals();
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },

        _emptyRecipe() {
            return {
                id: null,
                name: '',
                total_time_minutes: 30,
                difficulty: 'facile',
                mood: 'normale',
                cooking_method: 'tegame',
                ingredients: [
                    { name: '', food_group: 'proteina', grams: 150 },
                ],
            };
        },
        async fetchRecipes() {
            this.loading = true;
            try {
                const resp = await window.apiFetch('/recipes/');
                this.recipes = await resp.json();
            } catch (e) {
                this.toast.add('Errore nel caricamento ricette: ' + e.message, 'error');
            } finally {
                this.loading = false;
            }
        },
        openAdd() {
            this.editedRecipe = this._emptyRecipe();
            this.showModal = true;
        },
        openEdit(recipe) {
            // Ricostruisce la struttura piatta dal formato backend
            const ingredients = (recipe.content || []).map(ing => {
                const quantities = ing.quantities || {};
                const firstKey = Object.keys(quantities)[0];
                const grams = firstKey ? (quantities[firstKey].grams_equiv ?? quantities[firstKey].qty ?? 0) : 0;
                return { name: ing.name, food_group: ing.food_group, grams: Math.round(grams) };
            });
            this.editedRecipe = {
                id: recipe.id,
                name: recipe.name,
                total_time_minutes: recipe.total_time_minutes || 30,
                difficulty: recipe.difficulty || 'facile',
                mood: recipe.tags?.mood?.[0] || 'normale',
                cooking_method: recipe.tags?.cooking_methods?.[0] || 'tegame',
                ingredients: ingredients.length > 0 ? ingredients : [{ name: '', food_group: 'proteina', grams: 150 }],
            };
            this.showModal = true;
        },
        closeModal() {
            this.showModal = false;
            this.preview = null;
            clearTimeout(this._previewTimer);
        },
        issueLabel(issue) {
            return {
                no_grams: 'senza grammi (non conteggiato)',
                unknown: 'sconosciuto, nessuna stima',
                estimated_llm: 'stima AI',
            }[issue] || issue;
        },
        _previewContent() {
            const pA = localStorage.getItem('profile_a_id') || 'persona_a';
            return this.editedRecipe.ingredients
                .filter(ing => (ing.name || '').trim() && ing.grams > 0)
                .map(ing => ({
                    name: ing.name,
                    food_group: ing.food_group,
                    quantities: { [pA]: { qty: ing.grams, unit: 'g', grams_equiv: ing.grams } },
                }));
        },
        requestPreview() {
            // debounce: l'utente sta ancora digitando nome/grammi
            clearTimeout(this._previewTimer);
            this._previewTimer = setTimeout(() => this.fetchPreview(), 450);
        },
        async fetchPreview() {
            const content = this._previewContent();
            if (!content.length) { this.preview = null; return; }
            const pA = localStorage.getItem('profile_a_id') || 'persona_a';
            this.previewLoading = true;
            try {
                const resp = await window.apiFetch('/recipes/preview-nutrition', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ content, profile_id: pA }),
                });
                if (!resp.ok) throw new Error(await resp.text());
                const data = await resp.json();
                this.preview = data.by_profile[pA] || null;
            } catch (_) {
                this.preview = null;   // best-effort: l'anteprima non blocca il form
            } finally {
                this.previewLoading = false;
            }
        },
        addIngredient(group = 'verdure') {
            const defaults = { proteina: 150, carboidrati: 80, verdure: 150, condimenti: 10, altro: 50 };
            this.editedRecipe.ingredients.push({ name: '', food_group: group, grams: defaults[group] ?? 100 });
        },
        applySuggestion(sg) {
            if (sg.action === 'add_ingredient') {
                this.editedRecipe.ingredients.push({
                    name: sg.name, food_group: sg.food_group || 'altro', grams: sg.grams });
            } else if (sg.action === 'set_grams') {
                const ing = this.editedRecipe.ingredients.find(
                    i => (i.name || '').trim().toLowerCase() === (sg.ingredient || '').trim().toLowerCase());
                if (ing) ing.grams = sg.grams;
            }
        },
        removeIngredient(idx) {
            this.editedRecipe.ingredients.splice(idx, 1);
        },
        _buildPayload() {
            const pA = localStorage.getItem('profile_a_id') || 'persona_a';
            const pB = localStorage.getItem('profile_b_id') || 'persona_b';
            const content = this.editedRecipe.ingredients.map(ing => ({
                name: ing.name,
                food_group: ing.food_group,
                quantities: {
                    [pA]: { qty: ing.grams, unit: 'g', grams_equiv: ing.grams },
                    [pB]: { qty: ing.grams, unit: 'g', grams_equiv: ing.grams },
                },
            }));
            return {
                name: this.editedRecipe.name,
                total_time_minutes: this.editedRecipe.total_time_minutes,
                difficulty: this.editedRecipe.difficulty,
                content,
                steps: this.editedRecipe.steps || [],
                tags: {
                    mood: [this.editedRecipe.mood],
                    cooking_methods: [this.editedRecipe.cooking_method],
                    cleanup: ['facile'],
                },
            };
        },
        async saveRecipe() {
            if (!this.editedRecipe.name || this.editedRecipe.ingredients.length === 0) return;
            const isEdit = !!this.editedRecipe.id;
            const url = isEdit ? `/recipes/${this.editedRecipe.id}` : '/recipes/';
            const method = isEdit ? 'PUT' : 'POST';
            try {
                const resp = await window.apiFetch(url, {
                    method,
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(this._buildPayload()),
                });
                if (!resp.ok) throw new Error(await resp.text());
                this.closeModal();
                await this.fetchRecipes();
                this.toast.add(isEdit ? 'Ricetta aggiornata!' : 'Ricetta aggiunta!', 'success');
            } catch (e) {
                this.toast.add('Errore nel salvataggio: ' + e.message, 'error');
            }
        },
        async deleteAllRecipes() {
            if (!confirm(`Eliminare tutte le ${this.recipes.length} ricette? Questa azione è irreversibile.`)) return;
            try {
                const resp = await window.apiFetch('/recipes/all', { method: 'DELETE' });
                if (!resp.ok) throw new Error(await resp.text());
                const result = await resp.json();
                await this.fetchRecipes();
                this.toast.add(`🗑️ ${result.deleted} ricette eliminate.`, 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },
        async importFromUrl() {
            const url = (window.prompt('Incolla il link della ricetta da importare:') || '').trim();
            if (!url) return;
            this.importing = true;
            try {
                const resp = await window.apiFetch('/recipes/import-url', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ url }),
                });
                if (!resp.ok) {
                    let msg = 'Errore import';
                    try { msg = (await resp.json()).detail || msg; } catch {}
                    throw new Error(msg);
                }
                const d = await resp.json();
                const ings = (d.ingredients || []).map(i => ({
                    name: i.name || '', food_group: i.food_group || 'altro', grams: i.grams || 0,
                }));
                this.editedRecipe = {
                    id: null, name: d.name || '',
                    total_time_minutes: d.total_time_minutes || 30,
                    difficulty: d.difficulty || 'facile', mood: 'normale',
                    cooking_method: 'tegame',
                    ingredients: ings.length ? ings : [{ name: '', food_group: 'proteina', grams: 150 }],
                    steps: d.steps || [],
                };
                this.showModal = true;
                this.toast.add('Ricetta importata: controlla grammi/gruppi e salva.', 'success');
            } catch (e) {
                this.toast.add('Import fallito: ' + e.message, 'error');
            } finally {
                this.importing = false;
            }
        },
        _matchesQuery(r, q) {
            if ((r.name || '').toLowerCase().includes(q)) return true;
            const c = r.content;
            const ings = Array.isArray(c) ? c : (c && c.components) || [];
            return ings.some(i => (i && i.name || '').toLowerCase().includes(q));
        },
        async rate(r, rating) {
            try {
                const resp = await window.apiFetch(`/recipes/${r.id}/rate`, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ rating }),
                });
                if (!resp.ok) throw new Error(await resp.text());
                // aggiorna i tag locali senza ricaricare tutto
                const tags = { ...(r.tags || {}) };
                delete tags.favorite; delete tags.disliked;
                if (rating === 'up') tags.favorite = ['true'];
                else if (rating === 'down') tags.disliked = ['true'];
                r.tags = tags;
                const msg = rating === 'up' ? 'Aggiunta ai preferiti ⭐'
                    : rating === 'down' ? 'Non verrà più proposta' : 'Preferenza azzerata';
                this.toast.add(msg, 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },
        async deleteRecipe(id) {
            if (!confirm('Eliminare questa ricetta?')) return;
            try {
                const resp = await window.apiFetch(`/recipes/${id}`, { method: 'DELETE' });
                if (!resp.ok) throw new Error(await resp.text());
                await this.fetchRecipes();
                this.toast.add('Ricetta eliminata.', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },
        async runBulkImport() {
            this.bulkResult = null;
            this.bulkError = null;
            let items;
            try {
                items = JSON.parse(this.bulkJson);
                if (!Array.isArray(items)) throw new Error('Il JSON deve essere un array [...]');
            } catch (e) {
                this.bulkError = 'JSON non valido: ' + e.message;
                return;
            }
            this.bulkLoading = true;
            try {
                const pA = localStorage.getItem('profile_a_id') || 'persona_a';
                const pB = localStorage.getItem('profile_b_id') || 'persona_b';
                const params = new URLSearchParams({ profile_a_id: pA, profile_b_id: pB });
                const resp = await window.apiFetch('/recipes/bulk?' + params, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(items),
                });
                if (!resp.ok) throw new Error(await resp.text());
                this.bulkResult = await resp.json();
                if (this.bulkResult.created > 0) {
                    this.toast.add(`${this.bulkResult.created} ricette importate!`, 'success');
                    await this.fetchRecipes();
                }
            } catch (e) {
                this.bulkError = 'Errore: ' + e.message;
            } finally {
                this.bulkLoading = false;
            }
        },
        hasLowProtein(r) {
            return !!(r.balance && (r.balance.warnings || []).some(w => w.type === 'low_protein'));
        },
        async applyProteinTarget(r) {
            this.fixingId = r.id;
            try {
                const resp = await window.apiFetch(`/recipes/${r.id}/apply-protein-target`, { method: 'POST' });
                if (!resp.ok) throw new Error((await resp.json()).detail || await resp.text());
                await this.fetchRecipes();
                this.toast.add('Proteine portate a target ✓', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.fixingId = null;
            }
        },
        balanceTitle(r) {
            const ws = (r.balance && r.balance.warnings) || [];
            return ws.map(w => w.text + (w.adapt ? ' — ' + w.adapt : '')).join(' · ');
        },
        balanceLine(r) {
            const ws = (r.balance && r.balance.warnings) || [];
            if (!ws.length) return '';
            const w = ws[0];
            return w.text + (w.adapt ? ' — ' + w.adapt : '');
        },
        mainIngredientLabel(recipe) {
            if (!recipe.content || recipe.content.length === 0) return '—';
            const ing = recipe.content[0];
            const quantities = ing.quantities || {};
            const firstKey = Object.keys(quantities)[0];
            const grams = firstKey ? Math.round(quantities[firstKey].grams_equiv ?? quantities[firstKey].qty ?? 0) : 0;
            return `${ing.name} (${grams}g)`;
        },
    },
    watch: {
        'editedRecipe.ingredients': {
            handler() { if (this.showModal) this.requestPreview(); },
            deep: true,
        },
        showModal(open) {
            if (open) this.requestPreview();
            else { this.preview = null; clearTimeout(this._previewTimer); }
        },
    },
    mounted() {
        this.fetchRecipes();
        this.fetchMensaMeals();
        this.fetchProfiles();
    },
});

export default Recipes;
