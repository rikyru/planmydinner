from pydantic import BaseModel, Field
from typing import List, Optional, Union, Dict, Any
from datetime import date

# Pydantic models for UserProfile (already defined)
class UserProfileBase(BaseModel):
    name: str
    allergies: Optional[List[str]] = []
    excluded_foods: Optional[List[str]] = []
    preferences: Optional[List[str]] = []
    max_cook_time_default: Optional[int] = None
    cleanup_tolerance: Optional[str] = None
    equipment: Optional[List[str]] = []

class UserProfileCreate(UserProfileBase):
    id: str

class UserProfile(UserProfileBase):
    id: str
    class Config:
        from_attributes = True

# Pydantic models for PantryItem (already defined)
class PantryItemBase(BaseModel):
    name: str
    quantity: float
    unit: str
    category: Optional[str] = None
    expiration_date: Optional[str] = None
    synonyms: Optional[List[str]] = []
    barcode: Optional[str] = None                 # EAN/UPC del prodotto scansionato
    nutrition: Optional[Dict[str, Any]] = None    # {kcal, protein_g, carbs_g, fat_g} per 100g
    min_quantity: Optional[float] = None          # soglia: sotto questa va in lista spesa

class PantryItemCreate(PantryItemBase):
    pass

class PantryItem(PantryItemBase):
    id: str
    class Config:
        from_attributes = True

# Pydantic models for ConsumedEntry (already defined)
class OverrideIngredient(BaseModel):
    name: str
    qty: float
    unit: str

class OverrideConsumedDetails(BaseModel):
    free_text_name: str
    ingredients: Optional[List[OverrideIngredient]] = None
    notes: Optional[str] = None

class ConsumedEntryBase(BaseModel):
    profile_id: str
    date: str
    meal_type: str
    type: str
    consumed_recipe_id: Optional[str] = None
    override_details: Optional[OverrideConsumedDetails] = None

class ConsumedEntryCreate(ConsumedEntryBase):
    pass

class ConsumedEntry(ConsumedEntryBase):
    id: str
    class Config:
        from_attributes = True

# Pydantic models for UnitConversion
class UnitConversionBase(BaseModel):
    unit: str
    grams_equivalent: Optional[float] = None
    ml_equivalent: Optional[float] = None

class UnitConversion(UnitConversionBase):
    class Config:
        from_attributes = True

# Pydantic models for RotationRule
class RotationRuleBase(BaseModel):
    profile_id: Optional[str] = None # Can be global if None
    food_group_or_item: str
    max_per_week: Optional[int] = None
    min_per_week: Optional[int] = None
    is_hard_constraint: bool = True

class RotationRuleCreate(RotationRuleBase):
    id: Optional[str] = None # ID can be provided or generated

class RotationRule(RotationRuleBase):
    id: str
    class Config:
        from_attributes = True

# Pydantic models for SeasonalityItem
class SeasonalityItemBase(BaseModel):
    ingredient_name: str
    months_in_season: List[int]

class SeasonalityItem(SeasonalityItemBase):
    class Config:
        from_attributes = True

# Pydantic models for Meal Planning Core
class PlannedItem(BaseModel):
    item_name: str
    food_group: str
    quantity: float
    unit: str
    is_estimated_unit: bool = False
    alternatives: List['PlannedItem'] = []
    shopping_list_quantity: Optional[float] = None
    recipe_id: Optional[str] = None
    # Porzioni di questo pasto per quel giorno: {nome ingrediente minuscolo:
    # fattore sui grammi della ricetta}. La ricetta base resta intatta.
    portions: Optional[Dict[str, float]] = None
    adapt_note: Optional[List[str]] = None   # es. ["quota 812 kcal", "Pasta 100 → 85 g"]
    # pasto registrato (mensa/foto) che ha preso il posto di questa ricetta: la ricetta
    # di prima, rimessa se si annulla la registrazione
    previous: Optional[Dict[str, Any]] = None

PlannedItem.model_rebuild()

class PlannedMeal(BaseModel):
    meal_type: str = Field(..., pattern="^(pranzo|cena)$")
    items: List[PlannedItem]
    # Portion multiplier applied to this meal to hit a daily kcal/macro target
    # (set by the nutrition-scaling pass from PlanRules.nutrition_targets). 1.0 =
    # unscaled (the historical behaviour). Honoured by the nutrition computation
    # and the shopping list so portions and groceries stay consistent.
    scale: float = 1.0

class DailyPlannedMeals(BaseModel):
    date: str
    meals: List[PlannedMeal]

class StructuredMealPlanBase(BaseModel):
    profile_id: str
    start_date: str
    rotation_rules: Optional[List[RotationRuleCreate]] = [] # Using Create to allow optional ID
    allowed_cooking_methods: Optional[List[str]] = []
    daily_plans: List[DailyPlannedMeals]

class StructuredMealPlanCreate(StructuredMealPlanBase):
    id: Optional[str] = None # ID can be provided or generated

class StructuredMealPlan(StructuredMealPlanBase):
    id: str
    class Config:
        from_attributes = True

# Pydantic models for Recipe Core
class QuantityPerProfile(BaseModel):
    qty: float
    unit: str
    grams_equiv: Optional[float] = None # Equivalent in grams

class IngredientNutrition(BaseModel):
    """Valori nutrizionali PER 100 g (peso a crudo/secco per cereali e legumi)."""
    kcal: Optional[float] = None
    protein_g: Optional[float] = None
    carbs_g: Optional[float] = None
    fat_g: Optional[float] = None
    # table_cooked: valore di tabella riportato al peso da cotto (vedi _COOKED_YIELD)
    # anche pantry/etichetta/barcode/stima (pasti da foto e dalla dispensa): è solo
    # un'etichetta, niente elenco chiuso — un valore nuovo rompeva la lettura dei pasti
    source: Optional[str] = None

class RecipeIngredient(BaseModel):
    name: str
    food_group: str
    quantities: Dict[str, QuantityPerProfile] = Field(..., description="Keys are profile_ids (e.g., 'persona_a', 'persona_b')")
    nutrition: Optional[IngredientNutrition] = None  # per 100 g, opzionale

class ComposedDishContent(BaseModel):
    dish_name: str
    components: List[RecipeIngredient]

class RecipeBase(BaseModel):
    name: str
    description: Optional[str] = None
    is_composed_dish: bool = False
    content: Union[List[RecipeIngredient], ComposedDishContent] # This field contains the actual ingredients/components
    steps: List[str]
    total_time_minutes: int
    difficulty: str = Field(..., pattern="^(facile|media|difficile|sconosciuto)$")
    tags: Optional[Dict[str, List[str]]] = None # mood, cleanup, cooking_methods, other

class RecipeCreate(RecipeBase):
    id: Optional[str] = None # ID can be provided or generated

class Recipe(RecipeBase):
    id: str
    llm_generated_metadata: Optional[Dict[str, Any]] = None # Metadata if LLM generated/enriched
    # Macro per porzione calcolati on-the-fly (chiave = profile_id), non persistiti.
    # {"<profile_id>": {"kcal": .., "protein_g": .., "carbs_g": .., "fat_g": .., "coverage": .., "sources": {...}}}
    nutrition_per_portion: Optional[Dict[str, Any]] = None
    # Bilanciamento del pasto (proteine vs target, macro): calcolato on-the-fly.
    # {"protein_g":.., "protein_target_g":.., "warnings":[{type,text,adapt?}], "ok":bool}
    balance: Optional[Dict[str, Any]] = None
    class Config:
        from_attributes = True

# Pydantic models for CandidateRecipe
class CandidateRecipeBase(BaseModel):
    status: str = Field(..., pattern="^(draft_free_text|draft_structured|approved)$")
    usage_count: int = 0
    origin_override_id: Optional[str] = None
    recipe_data: RecipeCreate # Store the full recipe data

class CandidateRecipeCreate(CandidateRecipeBase):
    id: Optional[str] = None # ID can be provided or generated

class CandidateRecipe(CandidateRecipeBase):
    id: str
    class Config:
        from_attributes = True

# Pydantic models for API Responses (e.g., ChangeRecipeOption)
class ChangeRecipeOption(BaseModel):
    option_id: str
    recipe_id: str
    name: str
    total_time_minutes: int
    difficulty: str
    cleanup_score: str
    key_ingredients: List[str]
    divergence_strategy: str
    divergence_details: Optional[str] = None

class ShoppingListItem(BaseModel):
    name: str
    quantity: float
    unit: str
    category: str
    notes: Optional[str] = None

class AggregatedShoppingList(BaseModel):
    generated_at: date
    items_by_category: Dict[str, List[ShoppingListItem]]


class GeneratedWeeklyPlan(BaseModel):
    id: str
    profile_id_A: str
    profile_id_B: Optional[str] = None
    week_start_date: str
    generated_at: str
    daily_plans: List[DailyPlannedMeals]

    class Config:
        from_attributes = True


class PlanRules(BaseModel):
    id: str
    profile_id: str
    imported_at: str
    carb_target: Optional[Dict[str, float]] = None
    protein_target: Optional[Dict[str, float]] = None
    carb_options: Optional[Dict[str, Any]] = None   # List[str] (legacy) or List[{name,quantity,unit,portion_text}]
    protein_options: Optional[Dict[str, Any]] = None # same
    frequency_targets: Optional[Dict[str, Dict[str, Any]]] = None
    veg_target: Optional[Dict[str, Any]] = None
    free_meal_quota: Optional[int] = None
    meal_slots: Optional[Dict[str, Any]] = None      # colazione, spuntino_mattina, pranzo, merenda, cena, idratazione
    nutrition_targets: Optional[Dict[str, float]] = None  # obiettivi giornalieri kcal/protein_g/carbs_g/fat_g
    generation_slots: Optional[Dict[str, Any]] = None  # meal_type -> weekday (0=lun) da generare

    class Config:
        from_attributes = True


class AppSettings(BaseModel):
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_vision_model: Optional[str] = None  # modello per analisi foto pasti (vuoto = usa llm_model)
    llm_api_key: Optional[str] = None      # None on GET (masked), value on PUT
    llm_base_url: Optional[str] = None
    llm_temperature: Optional[float] = None
    llm_custom_rules: Optional[str] = None
    llm_generation_mode: Optional[str] = "per_slot"  # "off" | "per_slot" | "full_week"
    has_api_key: bool = False               # True if api_key is stored in DB