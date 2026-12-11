"""Simula pasto > Dalla dispensa: prodotti, combinazioni, valori da etichetta,
niente olio di cottura sui cibi pronti e dispensa scalata a pasto mangiato."""
from types import SimpleNamespace as NS

from planmydinner_addon.api.simulate import pantry_combos, pantry_products
from planmydinner_addon.nutrition import compute_recipe_nutrition

PIZZA = {"kcal": 194, "protein_g": 8.2, "carbs_g": 23, "fat_g": 7.3}
FIOCCHI = {"kcal": 70, "protein_g": 12, "carbs_g": 3, "fat_g": 1}


def _row(id, name, qty, unit="g", nutrition=None, category=None, barcode=None):
    return NS(id=id, name=name, quantity=qty, unit=unit, nutrition=nutrition, category=category,
              expiration_date=None, barcode=barcode)


def _products():
    return pantry_products([
        _row("p1", "26x38 verdure · Italpizza", 310, nutrition=PIZZA),
        _row("f1", "Fiocchi di latte Milk Pro", 200, nutrition=FIOCCHI),
        _row("f2", "Fiocchi di latte Milk Pro", 200, nutrition=FIOCCHI),
        _row("c1", "Cioccolato al latte", 100, nutrition={"kcal": 535, "protein_g": 7, "carbs_g": 55, "fat_g": 31}),
        _row("z1", "Zucchine", 750, category="verdure"),
    ], lookup=lambda n: {"kcal": 17, "protein_g": 1.3, "carbs_g": 1.4, "fat_g": 0.1} if n == "Zucchine" else None)


def test_products_one_entry_per_name_with_pack_and_label():
    prods = {p["name"]: p for p in _products()}
    f = prods["Fiocchi di latte Milk Pro"]
    assert f["available_g"] == 400 and f["pack_g"] == 200 and f["label"] and f["per_100g"]["kcal"] == 70
    z = prods["Zucchine"]
    assert not z["label"] and z["per_100g"]["kcal"] == 17      # dalla tabella


def test_combos_include_half_pizza_with_cottage_cheese_and_skip_sweets():
    combos = pantry_combos(_products(), room=450, protein_quota=33, limit=20)
    names = [c["name"] for c in combos]
    assert "½ 26x38 verdure + Fiocchi di latte Milk Pro" in names
    assert not any("Cioccolato" in n for n in names)
    assert not any(n.startswith("Zucchine") and "+" not in n for n in names)   # sole verdure: no
    half = next(c for c in combos if c["name"] == "½ 26x38 verdure + Fiocchi di latte Milk Pro")
    assert half["nutrition"]["kcal"] == round(1.55 * 194 + 2 * 70, 1)
    pizza_ing = next(i for i in half["ingredients"] if i["pantry_id"] == "p1")
    assert pizza_ing["grams"] == 155 and pizza_ing["per_100g"] == {k: float(v) for k, v in PIZZA.items()}
    # la combinazione migliore sta nella quota
    assert combos[0]["nutrition"]["kcal"] <= 450 * 1.1


def test_no_cooking_oil_on_label_products_or_cottage_cheese():
    pid = "riccardo"
    q = {pid: {"qty": 210, "unit": "g", "grams_equiv": 210}}
    from planmydinner_addon.nutrition import _skip_cooking_fat
    assert _skip_cooking_fat([{"name": "Fiocchi di latte Milk Pro"}])
    assert not _skip_cooking_fat([{"name": "melanzane"}])
    ricotta = [{"name": "ricotta", "food_group": "formaggi", "quantities": q}]
    assert not compute_recipe_nutrition(ricotta, pid, add_cooking_fat_g=8)["cooking_fat_added"]
    pizza = [{"name": "26x38 verdure · Italpizza", "food_group": "altro", "quantities": q,
              "nutrition": {**PIZZA, "source": "pantry"}}]
    n = compute_recipe_nutrition(pizza, pid, add_cooking_fat_g=8)
    assert not n["cooking_fat_added"] and n["kcal"] == round(2.1 * 194, 1)
    pollo = [{"name": "petto di pollo", "food_group": "carne_bianca", "quantities": q}]
    assert compute_recipe_nutrition(pollo, pid, add_cooking_fat_g=8)["cooking_fat_added"]


def test_pantry_dinner_uses_label_values_and_is_deducted_when_eaten(client, setup_database):
    from planmydinner_addon.database import ConsumedEntry, PantryItem, PantryUse
    from planmydinner_addon.tests.conftest import TestingSessionLocal
    db = TestingSessionLocal()
    db.add(PantryItem(id="pz", name="26x38 verdure · Italpizza", quantity=310, unit="g", nutrition=PIZZA, synonyms=[]))
    db.commit()
    db.close()

    r = client.post("/simulate/pantry?profile_id=persona_a&meal_type=cena&target_date=2026-02-24")
    assert r.status_code == 200, r.text
    assert any(p["pantry_id"] == "pz" and p["pack_g"] == 310 for p in r.json()["products"])

    body = {"name": "½ 26x38 verdure", "ingredients": [
        {"name": "26x38 verdure · Italpizza", "food_group": "altro", "grams": 155, "pantry_id": "pz"}]}
    r = client.post("/simulate/meal?profile_id=persona_a&meal_type=cena&target_date=2026-02-24", json=body)
    assert r.status_code == 200, r.text
    assert r.json()["meal"]["kcal"] == round(1.55 * 194)

    r = client.post("/simulate/choose?profile_id=persona_a&meal_type=cena&target_date=2026-02-24", json=body)
    assert r.status_code == 200, r.text
    rid = r.json()["recipe_id"]

    db = TestingSessionLocal()
    try:
        db.add(ConsumedEntry(id="e1", profile_id="persona_a", date="2026-02-24", meal_type="cena",
                             type="planned", consumed_recipe_id=rid))
        db.commit()
        from datetime import date
        from planmydinner_addon.api.routine import sync_routine_pantry
        sync_routine_pantry(db, "persona_a", date(2026, 2, 24))
        assert db.query(PantryItem).filter(PantryItem.id == "pz").one().quantity == 155
        sync_routine_pantry(db, "persona_a", date(2026, 2, 24))          # idempotente
        assert db.query(PantryItem).filter(PantryItem.id == "pz").one().quantity == 155
        db.delete(db.query(ConsumedEntry).filter(ConsumedEntry.id == "e1").one())
        db.commit()
        sync_routine_pantry(db, "persona_a", date(2026, 2, 24))          # non più mangiato: torna
        assert db.query(PantryItem).filter(PantryItem.id == "pz").one().quantity == 310
        assert db.query(PantryUse).count() == 0
    finally:
        db.close()


def test_editing_saved_meal_keeps_label_values(client, setup_database):
    body = {"profile_id": "persona_a", "date": "2026-02-24", "meal_type": "cena", "name": "Fiocchi Milk Pro",
            "register_consumption": False,
            "ingredients": [{"name": "fiocchi di latte", "food_group": "formaggi", "grams": 210}]}
    rid = client.post("/consumed-entries/mensa", json=body).json()["recipe_id"]
    upd = {"name": "Fiocchi Milk Pro", "ingredients": [
        {"name": "Fiocchi di Latte Milk Pro", "food_group": "formaggi", "grams": 210,
         "per_100g": {"kcal": 67.1, "protein_g": 11.9, "carbs_g": 2.8, "fat_g": 0.9}}]}
    assert client.put(f"/consumed-entries/mensa/{rid}", json=upd).status_code == 200
    r = client.post("/simulate/meal?profile_id=persona_a&meal_type=cena&target_date=2026-02-24",
                    json={"candidate_id": rid})
    assert r.status_code == 200, r.text
    assert r.json()["meal"]["kcal"] == 141 and r.json()["meal"]["protein_g"] == 25
