import pytest

from app.parsing import (ValidationError, build_search, clean_recipe, parse_line,
                         parse_serves, slugify)


@pytest.mark.parametrize("line,q,t", [
    ("3 ovos", 3, "ovos"),
    ("2 xícaras de farinha", 2, "xícaras de farinha"),
    ("1/2 xícara de óleo", 0.5, "xícara de óleo"),
    ("1 1/2 xícara de açúcar", 1.5, "xícara de açúcar"),
    ("1,5 kg de carne", 1.5, "kg de carne"),
    ("½ cebola", 0.5, "cebola"),
    ("1½ xícara de leite", 1.5, "xícara de leite"),
    ("300g de frutas", 300, "g de frutas"),
    ("sal a gosto", None, "sal a gosto"),
    ("  2   ovos  ", 2, "ovos"),
    ("1/0 de nada", None, "1/0 de nada"),
])
def test_parse_line(line, q, t):
    assert parse_line(line) == {"q": q, "t": t}


def test_parse_serves():
    assert parse_serves("10 fatias") == (10, "fatias")
    assert parse_serves("4 porções") == (4, "porções")
    assert parse_serves("") == (1, "porção")
    assert parse_serves("serve a família") == (1, "serve a família")


def test_slugify_strips_accents():
    assert slugify("Salmão & Peixes!") == "salmao-peixes"


def test_clean_recipe_drops_empty_lines_and_sections():
    out = clean_recipe({
        "name": " Bolo ", "category": "Doces",
        "sections": [{"title": "A", "items": ["", "2 ovos"]}, {"title": "vazia", "items": ["", " "]}],
        "steps": ["a", "", "  "],
    })
    assert out["name"] == "Bolo"
    assert out["sections"] == [{"title": "A", "items": [{"q": 2, "t": "ovos"}]}]
    assert out["steps"] == [{"title": "", "items": ["a"]}]
    assert out["difficulty"] == "Fácil"


def test_steps_accept_sections_and_drop_empty_ones():
    out = clean_recipe({
        "name": "x", "category": "d",
        "steps": [{"title": " Recheio ", "items": ["a", " "]}, {"title": "vazia", "items": [""]},
                  {"title": "Massa", "items": ["b", "c"]}],
    })
    assert out["steps"] == [{"title": "Recheio", "items": ["a"]}, {"title": "Massa", "items": ["b", "c"]}]


@pytest.mark.parametrize("bad", [
    None, [], {"category": "Doces"}, {"name": "x"}, {"name": "x" * 500, "category": "d"},
    {"name": "x", "category": "d", "steps": "nope"},
    {"name": "x", "category": "d", "steps": ["a", {"title": "b", "items": ["c"]}]},
    {"name": "x", "category": "d", "sections": [{"items": [{"q": -1, "t": "a"}]}]},
    {"name": "x", "category": "d", "nutrition": {"values": {"kcal": "abc"}}},
])
def test_clean_recipe_rejects_invalid(bad):
    with pytest.raises(ValidationError):
        clean_recipe(bad)


def test_nutrition_keeps_only_filled_known_keys():
    out = clean_recipe({"name": "x", "category": "d",
                        "nutrition": {"serving": "1 fatia", "values": {"kcal": "260", "carb": "", "zzz": "1"}}})
    assert out["nutrition"] == {"serving": "1 fatia", "values": {"kcal": "260"}}


def test_build_search_is_accent_insensitive():
    s = build_search("Salmão", [{"title": "", "items": [{"q": 1, "t": "Coco ralado"}]}])
    assert "salmao" in s and "coco ralado" in s


def test_ingredient_can_link_to_another_recipe():
    out = clean_recipe({"name": "x", "category": "d", "sections": [
        {"title": "", "items": [{"line": "1 massa de pizza", "rid": 7}, "sal", {"q": 2, "t": "ovos"}]}]})
    assert out["sections"][0]["items"] == [
        {"q": 1, "t": "massa de pizza", "rid": 7}, {"q": None, "t": "sal"}, {"q": 2, "t": "ovos"}]


@pytest.mark.parametrize("rid", [0, -1, "7", 1.5, True])
def test_invalid_recipe_link_is_rejected(rid):
    with pytest.raises(ValidationError):
        clean_recipe({"name": "x", "category": "d", "sections": [{"items": [{"line": "massa", "rid": rid}]}]})
