import pytest
from planmydinner_addon import schemas


@pytest.mark.parametrize("src", ["table", "pantry", "etichetta", "barcode", "stima"])
def test_any_nutrition_source_is_readable(src):
    ing = schemas.RecipeIngredient(name="uova", food_group="uova",
                                   quantities={"riccardo": {"qty": 60, "unit": "g"}},
                                   nutrition={"kcal": 143, "source": src})
    assert ing.nutrition.source == src
