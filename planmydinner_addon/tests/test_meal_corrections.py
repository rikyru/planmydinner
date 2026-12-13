"""Correggere i pasti registrati: dispensa riconosciuta nelle stime AI, annulla
registrazione (piano e dispensa tornano com'erano), registrare di nuovo sostituisce,
extra spostato a pranzo/cena."""
import copy
from datetime import date

from planmydinner_addon.api.consumption import PhotoIngredient, match_pantry

FIOCCHI = {"kcal": 67.1, "protein_g": 11.9, "carbs_g": 2.8, "fat_g": 0.9}
PIZZA = {"kcal": 194, "protein_g": 8.2, "carbs_g": 23, "fat_g": 7.3}


def _today():
    """Dentro i test la data è bloccata (conftest): va letta lì, non all'import."""
    return date.today().isoformat()


def _prod(pid, name, per=None, expires=None):
    return {"pantry_id": pid, "name": name, "label": per is not None, "per_100g": per, "expires": expires}


def test_ai_ingredient_takes_label_values_of_pantry_product():
    products = [_prod("f1", "Fiocchi di latte Milk Pro", FIOCCHI),
                _prod("c1", "Cioccolato al latte", {"kcal": 535, "protein_g": 7, "carbs_g": 55, "fat_g": 31}),
                _prod("z1", "Zucchine")]                       # senza etichetta: non si abbina
    out = match_pantry([PhotoIngredient(name="fiocchi di latte", food_group="formaggi", grams=200),
                        PhotoIngredient(name="latte", grams=100),
                        PhotoIngredient(name="zucchine", grams=150)], products)
    f, latte, zucc = out
    assert f.pantry_id == "f1" and f.per_100g == FIOCCHI and f.name == "Fiocchi di latte Milk Pro"
    assert f.matched_from == "fiocchi di latte" and f.grams == 200 and f.food_group == "formaggi"
    assert latte.pantry_id is None and latte.per_100g is None      # non è il cioccolato al latte
    assert zucc.pantry_id is None


def test_match_prefers_closest_name_then_earliest_expiry():
    products = [_prod("y1", "Yogurt greco Delta", FIOCCHI, "2026-12-30"),
                _prod("y2", "Yogurt greco Delta bianco", FIOCCHI, "2026-12-14"),
                _prod("y3", "Yogurt alla fragola", FIOCCHI, "2026-12-13")]
    (y,) = match_pantry([PhotoIngredient(name="yogurt greco", grams=150)], products)
    assert y.pantry_id == "y2"          # "greco" in comune con y1 e y2; y2 scade prima


def _db():
    from planmydinner_addon.tests.conftest import TestingSessionLocal
    return TestingSessionLocal()


def _put_planned_recipe_in_slot(meal_type="cena"):
    """Il piano di oggi con una ricetta nello slot (come dopo la generazione)."""
    from planmydinner_addon.api.planner import _set_day_slot, ensure_plan_for_date
    db = _db()
    try:
        plan = ensure_plan_for_date(db, "persona_a", date.today())
        upd = copy.deepcopy(plan.daily_plans)
        _set_day_slot(upd, _today(), meal_type, {"item_name": "Pasta al pomodoro", "food_group": "carboidrati",
                                             "quantity": 1, "unit": "recipe", "is_estimated_unit": False,
                                             "alternatives": [], "recipe_id": "r-pasta"})
        plan.daily_plans = upd
        db.add(plan)
        db.commit()
    finally:
        db.close()


def _slot_item(meal_type="cena"):
    from planmydinner_addon.api.planner import _find_plan_covering_date
    db = _db()
    try:
        plan = _find_plan_covering_date(db, "persona_a", date.today())
        for d in plan.daily_plans:
            if d["date"] == _today():
                for m in d["meals"]:
                    if m["meal_type"] == meal_type:
                        return (m.get("items") or [None])[0]
    finally:
        db.close()


def _pizza_qty():
    from planmydinner_addon.database import PantryItem
    db = _db()
    try:
        row = db.query(PantryItem).filter(PantryItem.id == "pz").first()
        return row.quantity if row else 0
    finally:
        db.close()


def _entries(meal_type="cena", types=None):
    from planmydinner_addon.database import ConsumedEntry
    db = _db()
    try:
        q = db.query(ConsumedEntry).filter(ConsumedEntry.profile_id == "persona_a",
                                           ConsumedEntry.date == _today(), ConsumedEntry.meal_type == meal_type)
        return [(e.type, e.consumed_recipe_id) for e in q.all()]
    finally:
        db.close()


def _add_pizza():
    from planmydinner_addon.database import PantryItem
    db = _db()
    db.add(PantryItem(id="pz", name="26x38 verdure · Italpizza", quantity=310, unit="g", nutrition=PIZZA,
                      synonyms=[], barcode="8000000000017"))
    db.commit()
    db.close()


def _sync():
    from planmydinner_addon.api.routine import sync_routine_pantry
    db = _db()
    try:
        sync_routine_pantry(db, "persona_a")
    finally:
        db.close()


def _save_meal(name, ingredients):
    return {"profile_id": "persona_a", "date": _today(), "meal_type": "cena", "name": name,
            "ingredients": ingredients}


def test_undo_restores_plan_recipe_and_pantry(client, setup_database):
    _add_pizza()
    _put_planned_recipe_in_slot()
    body = _save_meal("½ pizza", [{"name": "26x38 verdure · Italpizza", "grams": 155, "pantry_id": "pz"}])
    assert client.post("/consumed-entries/mensa", json=body).status_code == 200
    _sync()
    assert _pizza_qty() == 155
    item = _slot_item()
    assert item["food_group"] == "mensa" and item["previous"]["recipe_id"] == "r-pasta"

    r = client.delete(f"/consumed-entries/slot?profile_id=persona_a&meal_date={_today()}&meal_type=cena")
    assert r.status_code == 200, r.text
    assert r.json() == {"removed": 1, "plan_restored": True}
    assert _entries() == []
    assert _slot_item()["recipe_id"] == "r-pasta"
    assert _pizza_qty() == 310


def test_registering_again_replaces_previous_meal(client, setup_database):
    _add_pizza()
    _put_planned_recipe_in_slot()
    first = _save_meal("½ pizza", [{"name": "26x38 verdure · Italpizza", "grams": 155, "pantry_id": "pz"}])
    client.post("/consumed-entries/mensa", json=first)
    _sync()
    second = _save_meal("Insalata", [{"name": "lattuga", "food_group": "verdure", "grams": 150}])
    rid = client.post("/consumed-entries/mensa", json=second).json()["recipe_id"]
    _sync()
    assert _entries() == [("override", rid)]          # una sola registrazione
    assert _pizza_qty() == 310                         # la pizza non è stata mangiata: torna
    # la ricetta di prima del piano resta ricordata anche dopo due registrazioni
    assert _slot_item()["previous"]["recipe_id"] == "r-pasta"


def test_product_by_barcode_prefers_pantry_row(client, setup_database):
    _add_pizza()
    r = client.get("/consumed-entries/product/8000000000017")
    assert r.status_code == 200
    p = r.json()
    assert p["found"] and p["in_pantry"] and p["pantry_id"] == "pz" and p["per_100g"]["kcal"] == 194


def test_nutrition_preview_uses_label_values(client, setup_database):
    body = {"profile_id": "persona_a", "ingredients": [
        {"name": "Fiocchi di latte Milk Pro", "grams": 210, "per_100g": FIOCCHI}]}
    r = client.post("/consumed-entries/nutrition-preview", json=body)
    assert r.status_code == 200, r.text
    assert round(r.json()["kcal"]) == 141


def test_big_extra_moved_to_dinner(client, setup_database):
    _add_pizza()
    r = client.post(f"/routine/extra?profile_id=persona_a&meal_date={_today()}", json={
        "name": "Pizza", "ingredients": [{"name": "26x38 verdure · Italpizza", "grams": 250, "pantry_id": "pz"}]})
    assert r.status_code == 200, r.text
    xid = r.json()["id"]
    assert _pizza_qty() == 60

    r = client.post(f"/routine/extra/{xid}/to-meal?meal_type=cena")
    assert r.status_code == 200, r.text
    extras = client.get(f"/routine/extras?profile_id=persona_a&meal_date={_today()}").json()["extras"]
    assert extras == []
    assert _entries() == [("override", r.json()["recipe_id"])]
    assert _slot_item()["food_group"] == "mensa"
    assert _pizza_qty() == 60                          # scalata una volta sola


def test_breakfast_logged_differently_uses_pantry(client, setup_database):
    """Colazione "diversa dal solito" con un prodotto della dispensa: si scala, e torna se si toglie."""
    from planmydinner_addon.database import ConsumedEntry
    _add_pizza()
    body = {"profile_id": "persona_a", "date": _today(), "meal_type": "colazione", "name": "Pizza fredda",
            "ingredients": [{"name": "26x38 verdure · Italpizza", "grams": 100, "pantry_id": "pz"}]}
    assert client.post("/consumed-entries/mensa", json=body).status_code == 200
    _sync()
    assert _pizza_qty() == 210
    db = _db()
    db.query(ConsumedEntry).filter(ConsumedEntry.meal_type == "colazione").delete()
    db.commit()
    db.close()
    _sync()
    assert _pizza_qty() == 310


def test_no_cooking_oil_on_ready_meals():
    from planmydinner_addon.nutrition import _skip_cooking_fat
    assert _skip_cooking_fat([{"name": "pizza margherita"}])
    assert _skip_cooking_fat([{"name": "tramezzini tonno e maionese"}, {"name": "panino al prosciutto"}])
    assert not _skip_cooking_fat([{"name": "pizzoccheri"}])     # da cucinare
    assert not _skip_cooking_fat([{"name": "petto di pollo"}])


def test_composite_dishes_are_not_counted_as_their_side_ingredient():
    from planmydinner_addon.nutrition import _match_table_key as key
    assert key("lasagna con ragù bianco e zucca") is None     # non è zucca
    assert key("insalata russa") is None                      # non è insalata
    assert key("uova ripiene") is None
    assert key("pasta al pomodoro") == "pasta"
    assert key("patate al forno") == "patate"
    assert key("yogurt greco al caffè") == "yogurt greco"
    assert key("zucchine") == "zucchine"


def test_nutrition_preview_totals_by_course(client, setup_database):
    body = {"profile_id": "persona_a", "ingredients": [
        {"name": "Fiocchi di latte", "grams": 100, "per_100g": FIOCCHI, "course": "antipasto"},
        {"name": "Pizza", "grams": 100, "per_100g": PIZZA, "course": "primo"},
        {"name": "Altra pizza", "grams": 50, "per_100g": PIZZA, "course": "primo"}]}
    r = client.post("/consumed-entries/nutrition-preview", json=body)
    assert r.status_code == 200, r.text
    n = r.json()
    assert list(n["by_course"]) == ["antipasto", "primo"]
    assert round(n["by_course"]["antipasto"]["kcal"]) == 67 and round(n["by_course"]["primo"]["kcal"]) == 291
    assert round(n["kcal"]) == 358


def test_free_meal_with_courses_replaces_logged_meal(client, setup_database):
    _put_planned_recipe_in_slot()
    client.post("/consumed-entries/mensa", json=_save_meal(
        "Insalata", [{"name": "lattuga", "food_group": "verdure", "grams": 150}]))
    assert len(_entries()) == 1
    r = client.post(f"/simulate/choose?profile_id=persona_a&meal_type=cena&target_date={_today()}", json={
        "name": "Cena di Natale", "as_free_meal": True, "ingredients": [
            {"name": "Pizza", "grams": 200, "per_100g": PIZZA, "course": "primo"}]})
    assert r.status_code == 200, r.text
    assert _entries() == []                        # sostituita, non sommata
    item = _slot_item()
    assert item["food_group"] == "free_meal" and item["item_name"] == "Cena di Natale"
