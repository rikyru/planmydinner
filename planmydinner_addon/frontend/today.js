import { defineComponent } from 'vue';
import { localISO } from './dates.js';
import MensaModal from './mensa.js?v=10';
import SimulateModal from './simulate.js?v=7';
import RoutineStrip from './routine.js?v=19';
import MealNutrition, { portionFactor } from './meal-nutrition.js?v=4';

const TodayView = defineComponent({
    name: 'TodayView',
    inject: ['toast'],
    components: { MensaModal, SimulateModal, RoutineStrip, MealNutrition },
    template: `
        <div class="today-view">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
                <button class="btn-sm" @click="changeDay(-1)" title="Giorno precedente">‹</button>
                <h2 style="margin:0;text-transform:capitalize">{{ formattedDate }}<span v-if="isToday" class="hint" style="text-transform:none"> · oggi</span></h2>
                <button class="btn-sm" @click="changeDay(1)" title="Giorno successivo">›</button>
                <button v-if="!isToday" class="btn-sm" @click="goToday()">Torna a oggi</button>
            </div>

            <!-- Obiettivo energetico del giorno (da OpenFit) -->
            <div v-if="dayTarget && dayTarget.kcal" class="card" style="padding:10px 14px;margin-bottom:10px;">
                <div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;">
                    <strong style="font-size:15px;">🎯 Obiettivo {{ Math.round(dayTarget.kcal) }} kcal</strong>
                    <span class="hint">stimato oggi <strong>{{ Math.round(dayKcal) }}</strong></span>
                    <span :style="{color: dayRemaining >= 0 ? '#2a9d8f' : '#d62828', fontWeight:600}">
                        {{ dayRemaining >= 0 ? 'restano ' + Math.round(dayRemaining) : (Math.round(-dayRemaining) + ' oltre') }} kcal
                    </span>
                </div>
                <div class="adherence-bar-wrap" style="margin:6px 0;">
                    <div class="adherence-bar-fill" :style="{width: Math.min(100, dayKcal / dayTarget.kcal * 100) + '%',
                         background: dayKcal > dayTarget.kcal * 1.05 ? '#d62828' : undefined}"></div>
                </div>
                <div v-if="dayMacros" class="macro-bars">
                    <div v-for="m in macroBars" :key="m.key" class="macro-bar" :class="m.state">
                        <span class="macro-bar-label">{{ m.label }}</span>
                        <div class="macro-bar-track"><div class="macro-bar-fill" :style="{width: m.width + '%'}"></div></div>
                        <span class="macro-bar-value">{{ m.value }}<template v-if="m.target">/{{ m.target }}</template> g</span>
                    </div>
                </div>
                <div v-if="dayProduce" class="hint produce-line" :class="{ 'produce-ok': dayProduce.total_g >= dayProduce.target_g }"
                     title="Dai pasti di oggi (previsti compresi). Riferimento: almeno 400 g di frutta + verdura">
                    🥗 Frutta e verdura {{ dayProduce.total_g }} / {{ dayProduce.target_g }} g
                    · verdura {{ dayProduce.veg_g }} g · frutta {{ dayProduce.fruit_g }} g
                </div>
                <div class="hint" v-if="dayTrainingNote">🏋️ {{ dayTrainingNote }}</div>

                <!-- Grassi: da dove vengono oggi -->
                <div v-if="fatInfo" class="fat-box" :class="fatInfo.over > 0 ? 'fat-over' : 'fat-ok'">
                    <div style="font-weight:600;">{{ fatInfo.headline }}</div>
                    <div v-if="fatInfo.sources.length" class="fat-sources">
                        <span v-for="(s, i) in fatInfo.sources" :key="i" class="fat-chip" :title="s.where">
                            {{ s.name }} <b>{{ s.fat }} g</b>
                        </span>
                    </div>
                    <div v-if="fatInfo.fixedNote" class="hint" style="margin-top:4px;">💡 {{ fatInfo.fixedNote }}</div>
                </div>

                <!-- Ultimi 7 giorni: costanza su kcal e grassi -->
                <div v-if="weekStats" class="week-dots">
                    <div class="week-dots-row">
                        <span class="hint" style="min-width:64px;">kcal</span>
                        <span v-for="d in weekStats.days" :key="'k' + d.date" class="dot" :class="d.kcalOk === null ? 'dot-na' : (d.kcalOk ? 'dot-ok' : 'dot-ko')" :title="d.label + ': ' + d.kcalText"></span>
                        <strong>{{ weekStats.kcalOk }}/{{ weekStats.n }}</strong>
                    </div>
                    <div class="week-dots-row">
                        <span class="hint" style="min-width:64px;">grassi</span>
                        <span v-for="d in weekStats.days" :key="'f' + d.date" class="dot" :class="d.fatOk === null ? 'dot-na' : (d.fatOk ? 'dot-ok' : 'dot-ko')" :title="d.label + ': ' + d.fatText"></span>
                        <strong>{{ weekStats.fatOk }}/{{ weekStats.n }}</strong>
                    </div>
                    <div class="hint">{{ weekStats.message }}</div>
                </div>
            </div>

            <!-- Adherence strip -->
            <div v-if="adherence && adherence.planned_slots > 0" class="adherence-strip">
                <span>Questa settimana: {{ adherence.in_plan_consumed }}/{{ adherence.planned_slots }} pasti</span>
                <div class="adherence-bar-wrap">
                    <div class="adherence-bar-fill" :style="{width: (adherence.adherence_score * 100) + '%'}"></div>
                </div>
                <span class="adherence-score">{{ Math.round(adherence.adherence_score * 100) }}%</span>
            </div>

            <!-- Free meal widget -->
            <div v-if="adherence" class="free-meal-widget">
                <span class="free-meal-count">
                    🎉 Pasti liberi questa settimana: <strong>{{ adherence.free_meals || 0 }}</strong>
                    <span v-if="adherence.free_meal_quota != null"> / {{ adherence.free_meal_quota }}</span>
                </span>
                <span v-if="freeMealMessage" class="free-meal-msg">{{ freeMealMessage }}</span>
            </div>

            <!-- Pasti fissi: colazione & spuntini (opt-out) -->
            <routine-strip v-if="profileA" ref="routineStrip" :profile-id="profileA.id" :meal-date="today"
                           @changed="onRoutineChanged" />

            <div v-if="loading" class="loading">Caricamento...</div>
            <div v-if="error" class="error">{{ error }}</div>

            <div v-if="!loading && !error && !todayPlan && profiles.length >= 2" class="no-plan-banner">
                <span>Nessun piano per questa settimana: puoi comunque registrare cosa mangi.</span>
                <button @click="generateWeek" :disabled="generating" class="btn-sm btn-secondary">
                    {{ generating ? 'Generazione...' : 'Genera piano' }}
                </button>
            </div>

            <div v-if="!loading && !error && profiles.length < 2">
                <p>Crea almeno 2 profili nella sezione Profili per usare il pianificatore.</p>
            </div>

            <div v-if="displayPlan">
                <div v-for="meal in displayPlan.meals" :key="meal.meal_type" class="meal-box">
                    <div class="meal-header meal-header--sim">
                        <h3>{{ meal.meal_type === 'pranzo' ? '🍽 Pranzo' : '🌙 Cena' }}</h3>
                        <button v-if="profileA" class="btn-sm btn-secondary" title="Prima di decidere: come chiude la giornata e cosa resta per l'altro pasto"
                                @click="openSimulate(meal.meal_type)">🧮 Simula</button>
                    </div>

                    <div v-if="meal.items && meal.items.length > 0">
                        <!-- Free meal display -->
                        <div v-if="isFree(meal)" class="meal-free-badge">
                            🎉 Pasto libero — {{ meal.items[0].item_name }}
                        </div>
                        <div v-if="isFree(meal) && mealNut(meal.meal_type)" class="meal-nutrition-wrap">
                            <meal-nutrition :info="mealNut(meal.meal_type)" compact />
                        </div>

                        <!-- Normal meal content -->
                        <div v-else>
                            <div class="recipe-name">{{ meal.items[0].item_name }}</div>

                            <!-- kcal/macro del pasto vs obiettivo + suggerimenti -->
                            <div v-if="mealNut(meal.meal_type)" class="meal-nutrition-wrap">
                                <meal-nutrition :info="mealNutForCard(meal)" />
                            </div>

                            <!-- Proteine sotto la dose del piano: azioni rapide -->
                            <div v-if="proteinWarnings(meal).length"
                                 style="color:#b26b00;font-size:12px;margin:4px 0;padding:6px 8px;background:#b26b000d;border-radius:6px;">
                                <div v-for="(w, i) in proteinWarnings(meal)" :key="i" style="margin-bottom:4px;">
                                    ⚠️ {{ w.text }}<template v-if="w.adapt"> — <strong>{{ w.adapt }}</strong></template>
                                    <span v-if="w.extra" style="display:block;margin-left:16px;opacity:.9;">↳ {{ w.extra.text }}</span>
                                    <div v-if="w.type === 'low_protein'" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
                                        <button v-if="meal.items[0].recipe_id" class="btn-sm"
                                                :disabled="balanceBusy" @click="applyProteinToMeal(meal)">
                                            {{ w.adapt ? w.adapt.replace('aggiungi', '+') : '+ proteina' }}
                                        </button>
                                        <button v-if="w.extra" class="btn-sm"
                                                :disabled="balanceBusy" @click="addSnackExtra(w.extra)">
                                            + Merenda: {{ w.extra.name }} {{ w.extra.grams }}g
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <!-- Componenti inline: protein / carb / verdure -->
                            <div v-if="recipeDetails[meal.meal_type]" class="meal-components">
                                <div v-for="p in getProteins(meal.meal_type)" :key="'p-' + p.name" class="component component-protein">
                                    <span class="component-icon">🥩</span>
                                    <span class="component-label">Proteina</span>
                                    <span class="component-name">{{ p.name }}</span>
                                    <span class="component-grams">{{ getGrams(meal.meal_type, p) }}g</span>
                                </div>
                                <div v-for="c in getCarbs(meal.meal_type)" :key="'c-' + c.name" class="component component-carb">
                                    <span class="component-icon">🌾</span>
                                    <span class="component-label">Carbo</span>
                                    <span class="component-name">{{ c.name }}</span>
                                    <span class="component-grams">{{ getGrams(meal.meal_type, c) }}g</span>
                                </div>
                                <div v-for="veg in getVegetables(meal.meal_type)" :key="veg.name" class="component component-veg">
                                    <span class="component-icon">🥦</span>
                                    <span class="component-label">Verdure</span>
                                    <span class="component-name">{{ veg.name }}</span>
                                    <span class="component-grams">{{ getGrams(meal.meal_type, veg) }}g</span>
                                </div>
                            </div>
                            <div v-else-if="meal.items[0].recipe_id && !recipeDetails[meal.meal_type]" class="components-loading">
                                Caricamento dettagli...
                            </div>
                            <div v-else-if="!meal.items[0].recipe_id" class="components-hint">
                                Cambia ricetta per vedere i dettagli nutrizionali.
                            </div>

                            <!-- Pannello dettaglio espandibile -->
                            <div v-if="expandedMeal === meal.meal_type && recipeDetails[meal.meal_type]" class="detail-panel">
                                <h4>Ingredienti completi</h4>
                                <table class="detail-table">
                                    <thead>
                                        <tr>
                                            <th>Ingrediente</th>
                                            <th>Gruppo</th>
                                            <th v-if="profileA">{{ profileA.name }}</th>
                                            <th v-if="profileB">{{ profileB.name }}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        <tr v-for="ing in recipeDetails[meal.meal_type].content" :key="ing.name">
                                            <td>{{ ing.name }}</td>
                                            <td class="group-badge">{{ ing.food_group }}</td>
                                            <td v-if="profileA">{{ formatQty(ing, profileA.id, meal.meal_type) }}</td>
                                            <td v-if="profileB">{{ formatQty(ing, profileB.id, meal.meal_type) }}</td>
                                        </tr>
                                    </tbody>
                                </table>
                                <div v-if="getCookingMethod(meal.meal_type)" class="detail-meta">
                                    <span>Cottura: <strong>{{ getCookingMethod(meal.meal_type) }}</strong></span>
                                </div>
                                <div v-if="recipeDetails[meal.meal_type].description" class="detail-meta">
                                    <span>Note: {{ recipeDetails[meal.meal_type].description }}</span>
                                </div>
                            </div>
                        </div>
                    </div>
                    <div v-else class="recipe-name empty">Nessuna ricetta assegnata</div>

                    <!-- Meal actions -->
                    <div class="meal-actions">
                        <!-- Free meal: only show undo -->
                        <template v-if="isFree(meal)">
                            <button @click="cancelFreeMeal(meal.meal_type)" class="btn-undo-free">Annulla pasto libero</button>
                        </template>

                        <!-- Free meal input prompt -->
                        <template v-else-if="showFreeMealPrompt === meal.meal_type">
                            <input v-model="freeMealTitle"
                                   placeholder="Cosa mangi? (es. Pizza)"
                                   style="padding:5px 8px;border:1px solid #ced4da;border-radius:6px;font-size:13px;flex:1;"
                                   @keyup.enter="submitFreeMeal(meal.meal_type)">
                            <button @click="submitFreeMeal(meal.meal_type)" class="btn-free">OK</button>
                            <button @click="showFreeMealPrompt=null" class="btn-secondary">Annulla</button>
                        </template>

                        <!-- Normal meal actions -->
                        <template v-else>
                            <!-- Primary: Ho mangiato / gia' registrato -->
                            <div v-if="isLogged(meal.meal_type)" class="meal-logged-badge">
                                ✓ Pasto registrato
                                <span style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                                    <button @click="openMensaModal(meal.meal_type)" class="btn-sm btn-secondary"
                                            title="Registra un altro pasto al posto di questo">✎ Correggi</button>
                                    <button @click="undoLogged(meal.meal_type)" class="btn-sm btn-secondary"
                                            :disabled="undoing === meal.meal_type">✕ Annulla</button>
                                </span>
                            </div>
                            <button v-else-if="meal.items?.[0]?.recipe_id"
                                    @click="markConsumed(meal.meal_type)" class="btn-consumed btn-action-primary">✓ Ho mangiato</button>
                            <div v-else class="components-hint">
                                Registra cosa hai mangiato con "Libero", "Personalizzato" o "Da foto".
                            </div>

                            <!-- Swap row (solo se c'è una ricetta) -->
                            <div v-if="meal.items?.[0]?.recipe_id" class="action-row-swaps">
                                <button @click="openComponentModal(meal.meal_type, meal.items[0].recipe_id, 'carb')"
                                        class="btn-swap">↕ Carbo</button>
                                <button @click="openComponentModal(meal.meal_type, meal.items[0].recipe_id, 'protein')"
                                        class="btn-swap">↕ Proteina</button>
                                <button @click="openComponentModal(meal.meal_type, meal.items[0].recipe_id, 'veg')"
                                        class="btn-swap">↕ Verdura</button>
                            </div>

                            <!-- Secondary actions -->
                            <div class="action-row-secondary">
                                <button v-if="meal.items?.[0]?.recipe_id && recipeDetails[meal.meal_type]"
                                        @click="openEditMeal(meal.meal_type)" class="btn-secondary">✎ Modifica / extra</button>
                                <button @click="openChangeModal(meal.meal_type)" class="btn-secondary">↺ Cambia</button>
                                <button v-if="recipeDetails[meal.meal_type]"
                                        @click="toggleDetail(meal.meal_type)"
                                        class="btn-detail">
                                    {{ expandedMeal === meal.meal_type ? '✕ Chiudi' : '📋 Dettaglio' }}
                                </button>
                                <button @click="openFreeMealPrompt(meal.meal_type)" class="btn-free">🎉 Libero</button>
                                <button @click="openCustomModal(meal.meal_type)" class="btn-secondary">✏️ Personalizzato</button>
                                <button @click="openMensaModal(meal.meal_type)" class="btn-secondary">📷 Da foto</button>
                            </div>
                        </template>
                    </div>
                </div>

                <!-- Segna tutta la giornata con un tap -->
                <div v-if="canMarkDay" style="margin-top:12px;">
                    <button @click="markDayConsumed" class="btn-consumed" :disabled="markingDay">
                        {{ markingDay ? 'Registrazione...' : '✓✓ Segna tutta la giornata come consumata' }}
                    </button>
                </div>
            </div>

            <!-- Modal cambio ricetta / componente -->
            <div v-if="showModal" class="modal-overlay" @click.self="closeModal">
                <div class="modal">
                    <h3>Scegli una ricetta per {{ currentMealType === 'pranzo' ? 'pranzo' : 'cena' }}</h3>
                    <div v-if="loadingOptions" class="loading">Caricamento opzioni...</div>
                    <div v-if="modalError" class="error">{{ modalError }}</div>
                    <div v-for="option in recipeOptions" :key="option.option_id" class="recipe-option"
                         @click="applyRecipe(option.recipe_id)">
                        <strong>{{ option.name }}
                            <span v-if="option.divergence_strategy === 'llm_generated'" class="ai-badge">✨ AI</span>
                        </strong>
                        <span>{{ option.total_time_minutes }} min · {{ option.difficulty }}</span>
                        <span v-if="option.key_ingredients && option.key_ingredients.length">
                            {{ option.key_ingredients.join(', ') }}
                        </span>
                    </div>
                    <div v-if="!loadingOptions" style="display:flex;gap:10px;margin-top:6px;flex-wrap:wrap;">
                        <button @click="requestAiOptions" class="btn-fantasy btn-sm" :disabled="loadingAiOptions">
                            {{ loadingAiOptions ? '✨ Genero...' : '✨ Proponi 3 con AI' }}
                        </button>
                        <button @click="toggleRecipeSearch" class="btn-secondary btn-sm">
                            🔍 Cerca tra le tue ricette
                        </button>
                        <button @click="closeModal" class="btn-secondary">Annulla</button>
                    </div>

                    <div v-if="currentComponent" class="custom-component">
                        <label class="hint">Oppure scrivi tu {{ currentComponent === 'carb' ? 'il carboidrato' : currentComponent === 'protein' ? 'la proteina' : 'la verdura' }}:</label>
                        <div class="custom-component__row">
                            <input v-model="customComponentName" type="text"
                                   placeholder="es. bresaola"
                                   @keyup.enter="applyCustomComponent">
                            <input v-model.number="customComponentGrams" type="number"
                                   min="1" max="2000" placeholder="g">
                            <button class="btn-primary btn-sm"
                                    :disabled="!customComponentName.trim() || applyingCustomComponent"
                                    @click="applyCustomComponent">
                                {{ applyingCustomComponent ? '...' : 'Usa' }}
                            </button>
                        </div>
                        <p class="hint" style="margin:4px 0 0;">
                            Grammi vuoti: quelli che il piano prevede per questo componente.
                        </p>
                    </div>

                    <div v-if="showRecipeSearch" style="margin-top:12px;border-top:1px solid var(--border);padding-top:12px;">
                        <input v-model="recipeSearchQuery" type="text" placeholder="Cerca per nome..."
                               style="width:100%;box-sizing:border-box;">
                        <div v-if="loadingAllRecipes" class="hint" style="margin-top:6px;">Caricamento ricette...</div>
                        <div v-else style="max-height:260px;overflow-y:auto;margin-top:6px;">
                            <div v-for="r in filteredCatalogRecipes" :key="r.id" class="recipe-option"
                                 @click="applyRecipe(r.id)">
                                <strong>{{ r.name }}</strong>
                                <span>{{ r.total_time_minutes ? r.total_time_minutes + ' min · ' : '' }}{{ r.difficulty }}</span>
                            </div>
                            <div v-if="!filteredCatalogRecipes.length" class="hint">Nessuna ricetta trovata.</div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Mensa / foto pasto modal (componente condiviso) -->
            <mensa-modal v-if="showMensaModal"
                         :profile-id="profileA.id"
                         :meal-type="mensaMealType"
                         :meal-date="today"
                         @close="closeMensaModal"
                         @saved="onMensaSaved" />

            <!-- Simula un pasto (mensa, ristorante, take-away) -->
            <simulate-modal v-if="simulateMealType"
                            :profile-id="profileA.id"
                            :profile-b-id="profileB ? profileB.id : null"
                            :meal-type="simulateMealType"
                            :meal-date="today"
                            @close="simulateMealType = null"
                            @saved="onMensaSaved" />

            <!-- Custom meal modal -->
            <div v-if="showCustomModal" class="modal-overlay" @click.self="showCustomModal=false">
                <div class="modal">
                    <h3>Pasto personalizzato — {{ customMealType === 'pranzo' ? 'Pranzo' : 'Cena' }}</h3>
                    <div class="custom-form">
                        <label>Nome del pasto</label>
                        <input v-model="customForm.title" placeholder="Es. Pasta e pane con uova e legumi">
                        <label>Componenti <span class="components-hint">(anche più proteine / carbi / verdure)</span></label>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 8px;">
                            <button @click="addCustomComp('proteina')" class="btn-sm">+ Proteina</button>
                            <button @click="addCustomComp('carboidrati')" class="btn-sm">+ Carbo</button>
                            <button @click="addCustomComp('verdure')" class="btn-sm">+ Verdura</button>
                            <button @click="addCustomComp('condimenti')" class="btn-sm">+ Condimento</button>
                        </div>
                        <div v-for="(c, idx) in customForm.components" :key="idx" class="custom-row" style="margin-bottom:4px;gap:6px;">
                            <input v-model="c.name" placeholder="Es. uova" style="flex:1">
                            <select v-model="c.food_group" style="width:130px">
                                <option value="carboidrati">Carboidrati</option>
                                <option value="proteina">Proteina</option>
                                <option value="carne_bianca">Carne bianca</option>
                                <option value="carne_rossa">Carne rossa</option>
                                <option value="pesce">Pesce</option>
                                <option value="uova">Uova</option>
                                <option value="legumi">Legumi</option>
                                <option value="latticini">Latticini</option>
                                <option value="verdure">Verdure</option>
                                <option value="condimenti">Condimenti</option>
                                <option value="altro">Altro</option>
                            </select>
                            <input v-model.number="c.grams" type="number" min="0" step="10" placeholder="g" style="width:70px">
                            <button @click="customForm.components.splice(idx, 1)" class="btn-sm btn-danger">×</button>
                        </div>
                        <div v-if="!customForm.components.length" class="components-hint">Aggiungi almeno un componente.</div>
                        <label>Note (opzionale)</label>
                        <input v-model="customForm.notes" placeholder="...">
                    </div>
                    <div style="display:flex;gap:10px;margin-top:16px;">
                        <button @click="submitCustomMeal"
                                class="btn-consumed"
                                :disabled="!customForm.title || !customValid">
                            Applica
                        </button>
                        <button @click="showCustomModal=false" class="btn-secondary">Annulla</button>
                    </div>
                </div>
            </div>
        </div>
    `,
    data() {
        return {
            profiles: [],
            dailyPlans: [],
            todayPlan: null,
            recipeDetails: {},   // keyed by meal_type ('pranzo'/'cena')
            expandedMeal: null,  // meal_type currently expanded
            loading: false,
            error: null,
            generating: false,
            showModal: false,
            currentMealType: null,
            recipeOptions: [],
            loadingOptions: false,
            loadingAiOptions: false,
            modalError: null,
            // Ricerca libera tra le proprie ricette (modal cambio ricetta)
            showRecipeSearch: false,
            currentComponent: null,
            currentRecipeId: null,
            customComponentName: '',
            customComponentGrams: null,
            applyingCustomComponent: false,
            allRecipes: [],
            loadingAllRecipes: false,
            recipeSearchQuery: '',
            today: localISO(),
            // Adherence
            adherence: null,
            todayStatus: null,
            // Free meal
            showFreeMealPrompt: null,
            freeMealTitle: '',
            // Mark whole day
            markingDay: false,
            // Mensa / foto pasto
            showMensaModal: false,
            undoing: null,
            simulateMealType: null,
            mensaMealType: null,
            // Custom meal
            showCustomModal: false,
            customForm: { title: '', components: [], notes: '' },
            daySummary: null,   // {nutrition, targets, meals} del giorno (obiettivo energetico)
            weekStats: null,    // 7 giorni precedenti: kcal/grassi nel target
            balanceBusy: false, // azione bilanciamento (adatta proteine / aggiungi merenda) in corso
            customMealType: null,
        };
    },
    computed: {
        isToday() {
            return this.today === localISO();
        },
        dayTarget() { return this.daySummary ? this.daySummary.targets : null; },
        dayMacros() { return this.daySummary ? this.daySummary.nutrition : null; },
        dayKcal() { return this.dayMacros ? (this.dayMacros.kcal || 0) : 0; },
        dayRemaining() { return (this.dayTarget ? this.dayTarget.kcal : 0) - this.dayKcal; },
        dayProduce() { return this.daySummary ? this.daySummary.produce : null; },
        dayTrainingNote() { return this.daySummary ? this.daySummary.training_note : null; },
        macroBars() {
            const n = this.dayMacros || {}, t = this.dayTarget || {};
            return [['protein_g', 'Proteine', 'min'], ['carbs_g', 'Carbo', 'max'], ['fat_g', 'Grassi', 'max']]
                .map(([key, label, kind]) => {
                    const value = Math.round(n[key] || 0);
                    const target = t[key] ? Math.round(t[key]) : null;
                    let state = '';
                    if (target) {
                        const r = value / target;
                        if (kind === 'max') state = r > 1.1 ? 'over' : (r > 0.9 ? 'near' : 'good');
                        else state = r >= 0.9 ? 'good' : 'near';
                    }
                    return { key, label, value, target, state,
                             width: target ? Math.min(100, value / target * 100) : 0 };
                });
        },
        fatInfo() {
            // quanto grasso oggi, rispetto all'obiettivo, e chi lo porta
            const s = this.daySummary;
            const target = this.dayTarget && this.dayTarget.fat_g;
            if (!s || !s.nutrition || !target) return null;
            const fat = s.nutrition.fat_g || 0;
            const over = Math.round(fat - target);
            const where = { fissi: 'pasti fissi', pranzo: 'pranzo', cena: 'cena', extra: 'extra' };
            const sources = (s.fat_sources || []).slice(0, 4).map(x => ({
                name: x.where === 'pranzo' || x.where === 'cena' ? x.name + ' (' + x.where + ')' : x.name,
                fat: Math.round(x.fat_g), where: where[x.where] || x.where }));
            let headline;
            if (over > 3) headline = '🧈 Grassi ' + over + ' g oltre: circa ' + (over * 9) + ' kcal di troppo solo da qui';
            else if (over >= -3) headline = '🧈 Grassi al limite: ' + Math.round(fat) + ' su ' + Math.round(target) + ' g';
            else headline = '✅ Grassi sotto controllo: restano ' + (-over) + ' g';
            const fixed = s.routine_fat_g;
            let fixedNote = null;
            if (fixed && fixed >= target * 0.4) {
                fixedNote = 'Colazione e spuntini fissi valgono già ' + Math.round(fixed) + ' g (' +
                    Math.round(fixed / target * 100) + '% dei grassi del giorno): alleggerire uno di questi conta ogni giorno, senza pensarci.';
            }
            return { over, headline, sources, fixedNote };
        },
        customValid() {
            return (this.customForm.components || [])
                .some(c => (c.name || '').trim() && c.grams > 0);
        },
        formattedDate() {
            const d = new Date(this.today + 'T12:00:00');
            return d.toLocaleDateString('it-IT', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        },
        profileA() { return this.profiles[0] || null; },
        profileB() { return this.profiles[1] || null; },
        displayPlan() {
            // Mostra SEMPRE pranzo e cena: gli slot non generati (es. pranzo in
            // mensa nei feriali) restano vuoti ma inseribili. Così non "sparisce"
            // il pranzo quando il piano del giorno contiene la sola cena.
            if (!this.profiles.length || this.loading || this.error) return null;
            const byType = {};
            for (const m of (this.todayPlan && this.todayPlan.meals) || []) byType[m.meal_type] = m;
            return {
                date: this.today,
                meals: ['pranzo', 'cena'].map(t => byType[t] || { meal_type: t, items: [] }),
            };
        },
        filteredCatalogRecipes() {
            const q = this.recipeSearchQuery.trim().toLowerCase();
            const list = q
                ? this.allRecipes.filter(r => (r.name || '').toLowerCase().includes(q))
                : this.allRecipes;
            return list.slice(0, 30);
        },
        canMarkDay() {
            if (this.todayStatus && this.todayStatus.unlogged_count === 0) return false;
            return (this.todayPlan?.meals || []).some(m =>
                m.items?.[0]?.recipe_id && !['free_meal', 'not_eaten'].includes(m.items[0].food_group));
        },
        freeMealMessage() {
            if (!this.adherence) return '';
            const used = this.adherence.free_meals || 0;
            const quota = this.adherence.free_meal_quota;
            if (quota == null) return used === 0 ? '🌟 Nessun pasto libero questa settimana!' : '';
            const remaining = quota - used;
            if (used === 0) return '🌟 Ottimo, nessun pasto libero!';
            if (remaining > 1) return `💪 Hai ancora ${remaining} pasti liberi`;
            if (remaining === 1) return '⚠️ Ultimo pasto libero disponibile';
            if (remaining === 0) return '😊 Raggiunto il limite settimanale';
            return `⚠️ Superato il limite di ${Math.abs(remaining)} pasti`;
        },
    },
    mounted() {
        this.loadData();
    },
    methods: {
        changeDay(delta) {
            const d = new Date(this.today + 'T12:00:00');
            d.setDate(d.getDate() + delta);
            this.today = localISO(d);
            this.refreshDay();
        },
        goToday() {
            this.today = localISO();
            this.refreshDay();
        },
        async refreshDay() {
            this.todayPlan = null;
            this.recipeDetails = {};
            if (this.profileA && this.profileB) {
                await this.loadWeeklyPlan();
                await this.loadAdherence();
            }
        },
        async fetchDaySummary() {
            if (!this.profileA) return;
            try {
                const params = new URLSearchParams({
                    profile_id: this.profileA.id, start_date: this.today, end_date: this.today,
                    meal_detail: 'true' });
                const resp = await window.apiFetch('/integration/summary?' + params);
                if (!resp.ok) { this.daySummary = null; return; }
                const j = await resp.json();
                const day = (j.days || [])[0] || {};
                // target del giorno: periodizzato (day.target_kcal) o piatto
                const targets = Object.assign({}, j.targets || {});
                if (day.target_kcal) targets.kcal = day.target_kcal;
                this.daySummary = { nutrition: day.nutrition, targets, meals: day.meals || {},
                                    training_note: day.training_note || null,
                                    produce: day.produce || null,
                                    fat_sources: day.fat_sources || [],
                                    routine_fat_g: day.routine_fat_g || 0 };
            } catch (_) { this.daySummary = null; }
            this.fetchWeekStats();
        },
        async fetchWeekStats() {
            // i 7 giorni prima di quello mostrato: kcal e grassi nel target?
            if (!this.profileA) return;
            const end = new Date(this.today + 'T12:00:00');
            end.setDate(end.getDate() - 1);
            const start = new Date(end);
            start.setDate(start.getDate() - 6);
            try {
                const params = new URLSearchParams({ profile_id: this.profileA.id,
                    start_date: localISO(start), end_date: localISO(end) });
                const resp = await window.apiFetch('/integration/summary?' + params);
                if (!resp.ok) { this.weekStats = null; return; }
                const j = await resp.json();
                const tg = j.targets || {};
                if (!tg.kcal && !tg.fat_g) { this.weekStats = null; return; }
                const days = (j.days || []).map(d => {
                    const n = d.complete ? d.nutrition : null;
                    const kT = d.target_kcal || tg.kcal, fT = tg.fat_g;
                    const label = new Date(d.date + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric' });
                    return {
                        date: d.date, label,
                        kcalOk: n && kT ? n.kcal <= kT * 1.05 : null,
                        fatOk: n && fT ? n.fat_g <= fT * 1.1 : null,
                        kcalText: n && kT ? Math.round(n.kcal) + ' / ' + Math.round(kT) + ' kcal' : 'nessun dato',
                        fatText: n && fT ? Math.round(n.fat_g) + ' / ' + Math.round(fT) + ' g grassi' : 'nessun dato',
                    };
                });
                const known = days.filter(d => d.fatOk !== null);
                if (!known.length) { this.weekStats = null; return; }
                const fatOk = known.filter(d => d.fatOk).length;
                const kcalOk = days.filter(d => d.kcalOk).length;
                let streak = 0;
                for (const d of known.slice().reverse()) { if (d.fatOk) streak++; else break; }
                let message;
                if (streak >= 2) message = '🔥 ' + streak + ' giorni di fila con i grassi nel verde: non spezzare la serie!';
                else if (fatOk === known.length) message = '🏆 Grassi nel verde tutta la settimana!';
                else if (fatOk === 0) message = 'Primo traguardo: un giorno con i grassi nel verde. Oggi è il giorno buono.';
                else message = 'Grassi nel verde ' + fatOk + ' giorni su ' + known.length + ': prossimo traguardo ' + (fatOk + 1) + '.';
                this.weekStats = { days, n: known.length, fatOk, kcalOk, message };
            } catch (_) { this.weekStats = null; }
        },
        async loadData() {
            this.loading = true;
            this.error = null;
            try {
                const resp = await window.apiFetch('/profiles/');
                this.profiles = await resp.json();
                if (this.profiles.length >= 2) {
                    await this.loadWeeklyPlan();
                    await this.loadAdherence();
                }
            } catch (e) {
                this.error = 'Errore nel caricamento dei profili: ' + e.message;
            } finally {
                this.loading = false;
            }
        },
        async loadWeeklyPlan() {
            // kcal/macro del giorno e dei pasti: si aggiornano a ogni ricarica del piano
            this.fetchDaySummary();
            // Use plan-for-date to find any saved plan covering today (rolling, any start_date)
            const params = new URLSearchParams({
                profile_id_A: this.profileA.id,
                profile_id_B: this.profileB.id,
                target_date: this.today,
            });
            const resp = await window.apiFetch('/planner/plan-for-date?' + params);
            if (!resp.ok || resp.status === 204) {
                this.dailyPlans = [];
                this.todayPlan = null;
                return;
            }
            const result = await resp.json();
            if (!result) {
                this.dailyPlans = [];
                this.todayPlan = null;
                return;
            }
            this.dailyPlans = result.daily_plans || [];
            this.todayPlan = this.dailyPlans.find(d => d.date === this.today) || null;
            this.recipeDetails = {};
            await this.fetchRecipeDetails();
        },
        async fetchRecipeDetails() {
            if (!this.todayPlan) return;
            for (const meal of this.todayPlan.meals) {
                const recipeId = meal.items?.[0]?.recipe_id;
                if (!recipeId) continue;
                try {
                    const resp = await window.apiFetch(`/recipes/detail/${recipeId}`);
                    if (resp.ok) {
                        this.recipeDetails[meal.meal_type] = await resp.json();
                    }
                } catch (_) { /* non bloccare il caricamento principale */ }
            }
        },
        async loadAdherence() {
            if (!this.profileA) return;
            try {
                const params = new URLSearchParams({ profile_id_A: this.profileA.id });
                const resp = await window.apiFetch('/planner/adherence?' + params);
                if (resp.ok) this.adherence = await resp.json();
            } catch (_) { /* non bloccare */ }
            try {
                const statusParams = new URLSearchParams({
                    profile_id: this.profileA.id, target_date: this.today });
                const resp = await window.apiFetch('/integration/today-status?' + statusParams);
                if (resp.ok) this.todayStatus = await resp.json();
            } catch (_) { /* non bloccare */ }
        },
        isLogged(mealType) {
            const m = (this.todayStatus?.meals || []).find(x => x.meal_type === mealType);
            return !!m?.logged;
        },
        async generateWeek() {
            this.generating = true;
            this.error = null;
            try {
                const params = new URLSearchParams({
                    profile_id_A: this.profileA.id,
                    profile_id_B: this.profileB.id,
                    current_date: this.today,
                });
                const resp = await window.apiFetch('/planner/generate-week?' + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                const allDays = await resp.json();
                this.dailyPlans = allDays;
                this.todayPlan = allDays.find(d => d.date === this.today) || null;
                this.recipeDetails = {};
                await this.fetchRecipeDetails();
                await this.loadAdherence();
            } catch (e) {
                this.error = 'Errore nella generazione del piano: ' + e.message;
            } finally {
                this.generating = false;
            }
        },
        async openChangeModal(mealType) {
            this.currentMealType = mealType;
            this.recipeOptions = [];
            this.modalError = null;
            this.loadingOptions = true;
            this.showModal = true;
            try {
                // Solo catalogo (le tue ricette): veloce, nessuna chiamata AI.
                // L'AI parte solo su richiesta esplicita (bottone "Proponi con AI")
                // o in automatico solo se il catalogo non ha nessuna opzione.
                const params = new URLSearchParams({
                    profile_id_A: this.profileA.id,
                    profile_id_B: this.profileB.id,
                    meal_type: mealType,
                    current_date: this.today,
                });
                const resp = await window.apiFetch('/planner/change-recipe?' + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                this.recipeOptions = await resp.json();
            } catch (e) {
                this.modalError = 'Errore nel caricamento opzioni: ' + e.message;
            } finally {
                this.loadingOptions = false;
            }
        },
        async requestAiOptions() {
            this.loadingAiOptions = true;
            this.modalError = null;
            try {
                const params = new URLSearchParams({
                    profile_id_A: this.profileA.id,
                    profile_id_B: this.profileB.id,
                    meal_type: this.currentMealType,
                    current_date: this.today,
                    use_llm_fill: 'true',
                    target_count: this.recipeOptions.length + 3,
                });
                const resp = await window.apiFetch('/planner/change-recipe?' + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                const all = await resp.json();
                const known = new Set(this.recipeOptions.map(o => o.recipe_id));
                const fresh = all.filter(o => o.divergence_strategy === 'llm_generated' && !known.has(o.recipe_id));
                this.recipeOptions = [...this.recipeOptions, ...fresh];
                if (!fresh.length) this.toast.add('Nessuna nuova proposta AI.', 'info');
            } catch (e) {
                this.modalError = 'Errore nella generazione AI: ' + e.message;
            } finally {
                this.loadingAiOptions = false;
            }
        },
        async applyRecipe(recipeId) {
            try {
                const params = new URLSearchParams({
                    profile_id_A: this.profileA.id,
                    profile_id_B: this.profileB.id,
                    meal_type: this.currentMealType,
                    current_date: this.today,
                    recipe_id: recipeId,
                });
                const resp = await window.apiFetch('/planner/apply-recipe-option?' + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                this.closeModal();
                await this.loadWeeklyPlan();
            } catch (e) {
                this.modalError = "Errore nell'applicazione della ricetta: " + e.message;
            }
        },
        async markConsumed(mealType) {
            if (!this.profileA) return;
            try {
                const meal = this.todayPlan?.meals.find(m => m.meal_type === mealType);
                const recipeId = meal?.items?.[0]?.recipe_id || null;
                const body = {
                    profile_id: this.profileA.id,
                    date: this.today,
                    meal_type: mealType,
                    type: 'planned',
                    consumed_recipe_id: recipeId,
                };
                const resp = await window.apiFetch('/consumed-entries/', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body),
                });
                if (!resp.ok) throw new Error('Errore nel salvataggio.');
                this.toast.add('Pasto registrato!', 'success');
                await this.loadAdherence();
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },
        async markDayConsumed() {
            if (!this.profileA) return;
            this.markingDay = true;
            try {
                const params = new URLSearchParams({ profile_id: this.profileA.id, day: this.today });
                const resp = await window.apiFetch('/consumed-entries/mark-day?' + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                const result = await resp.json();
                this.toast.add(result.marked > 0
                    ? `Registrati ${result.marked} pasti di oggi!`
                    : 'Nessun pasto da registrare (già segnati o senza ricetta).',
                    result.marked > 0 ? 'success' : 'info');
                await this.loadAdherence();
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.markingDay = false;
            }
        },
        toggleDetail(mealType) {
            this.expandedMeal = this.expandedMeal === mealType ? null : mealType;
        },
        async openComponentModal(mealType, recipeId, component) {
            this.currentMealType = mealType;
            this.currentComponent = component;
            this.currentRecipeId = recipeId;
            this.customComponentName = '';
            this.customComponentGrams = null;
            this.recipeOptions = [];
            this.modalError = null;
            this.loadingOptions = true;
            this.showModal = true;
            try {
                const params = new URLSearchParams({
                    profile_id_A: this.profileA.id,
                    profile_id_B: this.profileB.id,
                    meal_type: mealType,
                    current_date: this.today,
                    recipe_id: recipeId,
                    component,
                });
                const resp = await window.apiFetch('/planner/change-component?' + params, { method: 'POST' });
                if (!resp.ok) throw new Error(await resp.text());
                this.recipeOptions = await resp.json();
            } catch (e) {
                this.modalError = 'Errore nel caricamento alternative: ' + e.message;
            } finally {
                this.loadingOptions = false;
            }
        },
        async applyCustomComponent() {
            const nome = this.customComponentName.trim();
            if (!nome || !this.currentComponent || !this.currentRecipeId) return;
            this.applyingCustomComponent = true;
            this.modalError = null;
            try {
                const params = new URLSearchParams({
                    profile_id_A: this.profileA.id,
                    profile_id_B: this.profileB.id,
                    meal_type: this.currentMealType,
                    recipe_id: this.currentRecipeId,
                    component: this.currentComponent,
                });
                const resp = await window.apiFetch('/planner/custom-component?' + params, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: nome, grams: this.customComponentGrams || null }),
                });
                if (!resp.ok) throw new Error(await resp.text());
                const option = await resp.json();
                await this.applyRecipe(option.recipe_id);
            } catch (e) {
                this.modalError = 'Errore: ' + e.message;
            } finally {
                this.applyingCustomComponent = false;
            }
        },
        closeModal() {
            this.showModal = false;
            this.currentMealType = null;
            this.currentComponent = null;
            this.currentRecipeId = null;
            this.customComponentName = '';
            this.customComponentGrams = null;
            this.recipeOptions = [];
            this.modalError = null;
            this.showRecipeSearch = false;
            this.recipeSearchQuery = '';
        },
        async toggleRecipeSearch() {
            this.showRecipeSearch = !this.showRecipeSearch;
            if (this.showRecipeSearch && !this.allRecipes.length) {
                this.loadingAllRecipes = true;
                try {
                    const resp = await window.apiFetch('/recipes/');
                    const data = resp.ok ? await resp.json() : [];
                    this.allRecipes = [...data].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
                } catch (_) {
                    this.allRecipes = [];
                } finally {
                    this.loadingAllRecipes = false;
                }
            }
        },

        // --- Free meal ---
        isFree(meal) {
            return meal.items?.[0]?.food_group === 'free_meal';
        },
        openFreeMealPrompt(mealType) {
            this.showFreeMealPrompt = mealType;
            this.freeMealTitle = '';
        },
        async submitFreeMeal(mealType) {
            if (!this.freeMealTitle.trim()) return;
            try {
                const params = new URLSearchParams({
                    profile_id_A: this.profileA.id,
                    profile_id_B: this.profileB.id,
                    meal_type: mealType,
                    current_date: this.today,
                });
                const resp = await window.apiFetch('/planner/free-meal?' + params, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ title: this.freeMealTitle, notes: '' }),
                });
                if (!resp.ok) throw new Error(await resp.text());
                this.showFreeMealPrompt = null;
                this.freeMealTitle = '';
                await this.loadWeeklyPlan();
                await this.loadAdherence();
                this.toast.add('Pasto libero impostato!', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },
        async cancelFreeMeal(mealType) {
            try {
                const params = new URLSearchParams({
                    profile_id_A: this.profileA.id,
                    profile_id_B: this.profileB.id,
                    meal_type: mealType,
                    current_date: this.today,
                });
                const resp = await window.apiFetch('/planner/free-meal?' + params, { method: 'DELETE' });
                if (!resp.ok) throw new Error(await resp.text());
                await this.loadWeeklyPlan();
                await this.loadAdherence();
                this.toast.add('Pasto libero annullato.', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },

        openSimulate(mealType) {
            this.simulateMealType = mealType;
        },
        // --- Mensa / foto pasto ---
        openMensaModal(mealType) {
            this.mensaMealType = mealType;
            this.showMensaModal = true;
        },
        closeMensaModal() {
            this.showMensaModal = false;
            this.mensaMealType = null;
        },
        async onMensaSaved() {
            // il backend ha sostituito lo slot del piano col pasto mensa: ricarica
            await this.loadWeeklyPlan();
            await this.loadAdherence();
            if (this.$refs.routineStrip?.load) await this.$refs.routineStrip.load();   // dispensa scalata
        },
        async onRoutineChanged(ev) {
            // un extra spostato a pranzo/cena cambia anche il piano
            if (ev?.mealMoved) await this.loadWeeklyPlan();
            await this.loadAdherence();
        },
        async undoLogged(mealType) {
            const label = mealType === 'pranzo' ? 'il pranzo' : 'la cena';
            if (!confirm(`Annullare la registrazione del${mealType === 'pranzo' ? ' pranzo' : 'la cena'}? `
                         + 'I prodotti della dispensa usati tornano al loro posto.')) return;
            this.undoing = mealType;
            try {
                const params = new URLSearchParams({ profile_id: this.profileA.id, meal_date: this.today, meal_type: mealType });
                const resp = await window.apiFetch('/consumed-entries/slot?' + params, { method: 'DELETE' });
                if (!resp.ok) throw new Error(await resp.text());
                const r = await resp.json();
                await this.onMensaSaved();
                this.toast.add(r.plan_restored ? `Registrazione annullata: ${label} torna quella del piano.`
                                               : 'Registrazione annullata.', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.undoing = null;
            }
        },

        // --- Custom meal ---
        addCustomComp(group = 'proteina') {
            const defaults = { proteina: 150, carboidrati: 80, verdure: 150, condimenti: 10 };
            this.customForm.components.push({ name: '', food_group: group, grams: defaults[group] ?? 100 });
        },
        openCustomModal(mealType) {
            this.customMealType = mealType;
            this.customForm = {
                title: '', notes: '',
                components: [
                    { name: '', food_group: 'proteina', grams: 150 },
                    { name: '', food_group: 'carboidrati', grams: 80 },
                ],
            };
            this.showCustomModal = true;
        },
        openEditMeal(mealType) {
            // Precompila il compositore dalla ricetta corrente: stesso titolo →
            // set-custom-meal AGGIORNA la ricetta e la riapplica allo slot.
            // Così puoi correggere le dosi o aggiungere extra (maionese, coca…).
            const det = this.recipeDetails[mealType];
            const pid = this.profileA?.id;
            const components = (det?.content || []).map(ing => {
                const q = (ing.quantities || {})[pid] || {};
                return {
                    name: ing.name,
                    food_group: ing.food_group || 'altro',
                    grams: Math.round(q.grams_equiv ?? q.qty ?? 0),
                };
            });
            this.customMealType = mealType;
            this.customForm = {
                title: det?.name || '',
                notes: det?.description || '',
                components: components.length ? components : [{ name: '', food_group: 'proteina', grams: 150 }],
            };
            this.showCustomModal = true;
        },
        async submitCustomMeal() {
            const components = this.customForm.components
                .filter(c => (c.name || '').trim() && c.grams > 0);
            if (!this.customForm.title || !components.length) return;
            try {
                const params = new URLSearchParams({
                    profile_id_A: this.profileA.id,
                    profile_id_B: this.profileB.id,
                    meal_type: this.customMealType,
                    current_date: this.today,
                });
                const resp = await window.apiFetch('/planner/set-custom-meal?' + params, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        title: this.customForm.title,
                        notes: this.customForm.notes,
                        components,
                    }),
                });
                if (!resp.ok) throw new Error(await resp.text());
                this.showCustomModal = false;
                await this.loadWeeklyPlan();
                await this.loadAdherence();
                this.toast.add('Pasto personalizzato applicato!', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            }
        },

        // --- Helper per i componenti del pasto ---
        mealNut(mealType) {
            return this.daySummary?.meals?.[mealType] || null;
        },
        // Il blocco "proteine" con i bottoni d'azione resta sotto: qui si
        // nasconde il suggerimento proteico per non dirlo due volte.
        mealNutForCard(meal) {
            const info = this.mealNut(meal.meal_type);
            if (!info || !this.proteinWarnings(meal).length) return info;
            const tips = (info.tips || []).filter(t => t.type !== 'protein');
            return { ...info, tips, ok: info.ok || !tips.length };
        },
        proteinWarnings(meal) {
            // con porzioni adattate il bilancio della ricetta base non vale per oggi
            if (meal?.items?.[0]?.portions) return [];
            const b = this.mealBalance(meal);
            return b ? (b.warnings || []).filter(w => w.type === 'low_protein') : [];
        },
        mealBalance(meal) {
            const d = this.recipeDetails[meal.meal_type];
            return d ? d.balance : null;
        },
        async applyProteinToMeal(meal) {
            const rid = meal.items?.[0]?.recipe_id;
            if (!rid) return;
            this.balanceBusy = true;
            try {
                const resp = await window.apiFetch(`/recipes/${rid}/apply-protein-target`, { method: 'POST' });
                if (!resp.ok) throw new Error((await resp.json()).detail || await resp.text());
                // ricarica i dettagli ricetta (grammi + balance aggiornati) e il giorno
                this.recipeDetails = {};
                await this.fetchRecipeDetails();
                await this.fetchDaySummary();
                this.toast.add('Proteine portate a target ✓', 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.balanceBusy = false;
            }
        },
        async addSnackExtra(extra) {
            this.balanceBusy = true;
            try {
                const params = new URLSearchParams({ profile_id: this.profileA.id, meal_date: this.today });
                const resp = await window.apiFetch('/routine/extra?' + params, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        name: extra.name,
                        ingredients: [{ name: extra.name, food_group: extra.food_group || 'altro', grams: extra.grams }],
                    }),
                });
                if (!resp.ok) throw new Error(await resp.text());
                await this.fetchDaySummary();
                if (this.$refs.routineStrip) await this.$refs.routineStrip.fetchExtras();
                this.toast.add(`Merenda aggiunta: ${extra.name} ${extra.grams}g`, 'success');
            } catch (e) {
                this.toast.add('Errore: ' + e.message, 'error');
            } finally {
                this.balanceBusy = false;
            }
        },
        getProteins(mealType) {
            const d = this.recipeDetails[mealType];
            if (!d) return [];
            const PROT = ['proteina', 'proteine', 'pollo', 'carne_bianca', 'carne_rossa', 'pesce',
                          'legumi', 'uova', 'latticini', 'formaggio'];
            return d.content.filter(i => PROT.includes((i.food_group || '').toLowerCase()));
        },
        getCarbs(mealType) {
            const d = this.recipeDetails[mealType];
            if (!d) return [];
            return d.content.filter(i => ['carboidrati', 'carboidrato'].includes((i.food_group || '').toLowerCase()));
        },
        getVegetables(mealType) {
            const d = this.recipeDetails[mealType];
            if (!d) return [];
            return d.content.filter(i => i.food_group === 'verdure');
        },
        _qtyFor(ingredient, profileId) {
            // Ricette vecchie/importate usano le chiavi persona_a/persona_b invece
            // dell'id profilo reale: stesso fallback del backend, così i grammi non
            // diventano "?".
            const q = ingredient.quantities || {};
            return q[profileId] || q.persona_a || q.persona_b || q[Object.keys(q)[0]] || null;
        },
        // fattore delle porzioni di oggi per l'ingrediente (adattamento / scale)
        _factor(mealType, ingredient) {
            const meal = (this.todayPlan?.meals || []).find(m => m.meal_type === mealType);
            return portionFactor(meal?.items?.[0], meal, ingredient);
        },
        getGrams(mealType, ingredient) {
            if (!ingredient || !this.profileA) return '?';
            const qty = this._qtyFor(ingredient, this.profileA.id);
            const g = qty ? (qty.grams_equiv ?? qty.qty ?? null) : null;
            return g !== null && g !== undefined ? Math.round(g * this._factor(mealType, ingredient)) : '?';
        },
        formatQty(ingredient, profileId, mealType) {
            const qty = this._qtyFor(ingredient, profileId);
            if (!qty) return '—';
            const g = (qty.grams_equiv ?? qty.qty) * (mealType ? this._factor(mealType, ingredient) : 1);
            return `${Math.round(g)}${qty.unit !== 'g' ? ' ' + qty.unit : 'g'}`;
        },
        getCookingMethod(mealType) {
            const d = this.recipeDetails[mealType];
            if (!d) return null;
            return d.tags?.cooking_methods?.[0] || null;
        },
    },
});

export default TodayView;
