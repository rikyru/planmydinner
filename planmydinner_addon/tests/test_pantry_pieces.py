"""Prodotti "a pezzi" in dispensa (uova, mozzarelle): peso tipico per pezzo, così
entrano nelle proposte e si scalano in proporzione a quanto se ne mangia."""
from types import SimpleNamespace as NS

from planmydinner_addon import pantry_use
from planmydinner_addon.api.simulate import pantry_combos, pantry_products

UOVA = {"kcal": 128, "protein_g": 12.4, "carbs_g": 0.0, "fat_g": 8.7}


def test_piece_grams_by_main_food():
    assert pantry_use.piece_grams("Uova biologiche") == 55
    assert pantry_use.piece_grams("mozzarella di bufala") == 125
    assert pantry_use.piece_grams("Delta yogurt greco") == 125
    assert pantry_use.piece_grams("Cioccolato allo yogurt") is None      # gusto, non il cibo
    assert pantry_use.piece_grams("Biscotti") is None
    assert pantry_use.to_grams(4, "pz", "Uova biologiche") == 220
    assert pantry_use.to_grams(1.5, "kg") == 1500


def _row(id, name, qty, unit, nutrition=None):
    return NS(id=id, name=name, quantity=qty, unit=unit, nutrition=nutrition, category="proteine",
              expiration_date=None, barcode=None)


def test_eggs_in_pieces_become_pantry_proposals():
    prods = pantry_products([_row("u1", "Uova biologiche", 4, "pz", UOVA),
                             _row("u2", "Uova biologiche", 4, "pz", UOVA)], lookup=lambda n: None)
    (u,) = prods
    assert u["available_g"] == 440 and u["pack_g"] == 55 and u["piece_g"] == 55
    from planmydinner_addon.api.simulate import _portions
    assert [lbl for lbl, _ in _portions(u)] == ["1×", "2×", "3×"]      # mai mezzo uovo
    (best,) = pantry_combos(prods, room=300, protein_quota=15, limit=5)
    assert best["name"] == "3 × Uova biologiche" and best["ingredients"][0]["grams"] == 165


def test_eating_110g_of_eggs_takes_two_eggs(client, setup_database):
    from planmydinner_addon.database import PantryItem
    from planmydinner_addon.tests.conftest import TestingSessionLocal
    db = TestingSessionLocal()
    try:
        db.add(PantryItem(id="u1", name="Uova biologiche", quantity=4, unit="pz", nutrition=UOVA, synonyms=[]))
        db.commit()
        ded = pantry_use.take(db, "Uova biologiche", 110, "u1")
        db.commit()
        assert ded[0]["qty"] == 2
        assert db.query(PantryItem).filter(PantryItem.id == "u1").one().quantity == 2
        pantry_use.give_back(db, ded)
        db.commit()
        assert db.query(PantryItem).filter(PantryItem.id == "u1").one().quantity == 4
    finally:
        db.close()


def test_weight_rows_win_over_piece_rows_when_taking(client, setup_database):
    from planmydinner_addon.database import PantryItem
    from planmydinner_addon.tests.conftest import TestingSessionLocal
    db = TestingSessionLocal()
    try:
        db.add(PantryItem(id="m1", name="mozzarella di bufala", quantity=1, unit="pz", synonyms=[]))
        db.add(PantryItem(id="m2", name="mozzarella di bufala", quantity=125, unit="g", synonyms=[]))
        db.commit()
        ded = pantry_use.take(db, "mozzarella di bufala", 125, "m1")
        db.commit()
        assert [d["id"] for d in ded] == ["m2"]
        assert db.query(PantryItem).filter(PantryItem.id == "m1").one().quantity == 1
    finally:
        db.close()


def test_expired_products_are_not_proposed():
    from datetime import date, timedelta
    today = date(2026, 12, 12)
    fresh = _row("f", "Filetti di merluzzo", 400, "g", {"kcal": 80, "protein_g": 17, "carbs_g": 0, "fat_g": 1})
    old = _row("o", "Ricottine", 200, "g", {"kcal": 140, "protein_g": 9, "carbs_g": 3, "fat_g": 10})
    old.expiration_date = (today - timedelta(days=10)).isoformat()
    prods = pantry_products([fresh, old], lookup=lambda n: None)
    names = " ".join(c["name"] for c in pantry_combos(prods, room=400, protein_quota=25, today=today))
    assert "merluzzo" in names and "Ricottine" not in names
