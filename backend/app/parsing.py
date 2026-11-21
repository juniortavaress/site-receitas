"""Pure helpers: text normalisation and recipe payload validation."""
import re
import unicodedata

_FRACTIONS = {"½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125}
_QTY_RE = re.compile(
    r"""^\s*(?:
        (?P<mixed>\d+)\s+(?P<num>\d+)/(?P<den>\d+)      # 1 1/2
      | (?P<frac_only>\d+)/(?P<frac_den>\d+)            # 1/2
      | (?P<whole>\d+)\s*(?P<uni>[½¼¾⅓⅔⅛])?             # 2  |  1½
      | (?P<uni_only>[½¼¾⅓⅔⅛])                          # ½
      | (?P<dec>\d+[.,]\d+)                             # 1,5
    )(?=\s|$|[a-zA-ZÀ-ÿ])\s*""",
    re.X,
)

MAX_NAME = 120
MAX_TEXT = 500
MAX_STEP = 2000
MAX_SECTIONS = 20
MAX_ITEMS = 100
MAX_STEPS = 100
NUTRITION_KEYS = ("kcal", "carb", "prot", "gord", "fibra", "sodio")


class ValidationError(ValueError):
    pass


def strip_accents(text: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn"
    )


def normalize(text: str) -> str:
    return strip_accents(text).lower().strip()


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", normalize(text)).strip("-")


def parse_line(line: str) -> dict:
    """'1 1/2 xícara de leite' -> {'q': 1.5, 't': 'xícara de leite'}."""
    line = " ".join(line.split())
    m = _QTY_RE.match(line)
    if not m:
        return {"q": None, "t": line}
    g = m.groupdict()
    if g["mixed"]:
        q = int(g["mixed"]) + int(g["num"]) / int(g["den"]) if int(g["den"]) else None
    elif g["frac_only"]:
        q = int(g["frac_only"]) / int(g["frac_den"]) if int(g["frac_den"]) else None
    elif g["whole"]:
        q = int(g["whole"]) + (_FRACTIONS[g["uni"]] if g["uni"] else 0)
    elif g["uni_only"]:
        q = _FRACTIONS[g["uni_only"]]
    else:
        q = float(g["dec"].replace(",", "."))
    if q is None:
        return {"q": None, "t": line}
    rest = line[m.end():].strip()
    return {"q": round(q, 3), "t": rest}


def parse_serves(text: str) -> tuple[int, str]:
    """'10 fatias' -> (10, 'fatias'); '' -> (1, 'porções')."""
    parsed = parse_line(text or "")
    n = int(parsed["q"]) if parsed["q"] and parsed["q"] >= 1 else 1
    unit = parsed["t"] if parsed["q"] is not None else (text or "").strip()
    return n, (unit or "porção")[:40]  # unknown yield reads "1 porção", not "1 porções"


def _text(value, field: str, limit: int) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValidationError(f"{field} must be text")
    value = value.strip()
    if len(value) > limit:
        raise ValidationError(f"{field} is too long")
    return value


def _clean_sections(raw) -> list[dict]:
    if raw is None:
        return []
    if not isinstance(raw, list) or len(raw) > MAX_SECTIONS:
        raise ValidationError("sections must be a list")
    sections = []
    total = 0
    for sec in raw:
        if not isinstance(sec, dict):
            raise ValidationError("invalid section")
        title = _text(sec.get("title"), "section title", 80)
        items = []
        for it in sec.get("items") or []:
            if isinstance(it, str):
                parsed = parse_line(_text(it, "ingredient", MAX_TEXT))
            elif isinstance(it, dict):
                if "line" in it:  # free text ("1 massa de pizza"), split into quantity and text like a plain string
                    parsed = parse_line(_text(it["line"], "ingredient", MAX_TEXT))
                else:
                    q = it.get("q")
                    if q is not None and (isinstance(q, bool) or not isinstance(q, (int, float)) or q < 0):
                        raise ValidationError("invalid ingredient quantity")
                    parsed = {"q": q, "t": _text(it.get("t"), "ingredient", MAX_TEXT)}
                rid = it.get("rid")  # the ingredient is itself a recipe on the site (e.g. the pizza dough)
                if rid is not None:
                    if isinstance(rid, bool) or not isinstance(rid, int) or rid < 1:
                        raise ValidationError("invalid linked recipe")
                    parsed["rid"] = rid
            else:
                raise ValidationError("invalid ingredient")
            if parsed["t"] or parsed["q"] is not None:
                items.append(parsed)
        total += len(items)
        if total > MAX_ITEMS:
            raise ValidationError("too many ingredients")
        if items:
            sections.append({"title": title, "items": items})
    return sections


def step_sections(raw) -> list[dict]:
    """Normalise the method to [{'title', 'items': [str]}].

    Accepts the sectioned shape or the older flat list of strings (one untitled section).
    Blank steps and empty sections are dropped.
    """
    if raw is None:
        return []
    if not isinstance(raw, list) or len(raw) > MAX_SECTIONS + MAX_STEPS:
        raise ValidationError("steps must be a list")
    if all(isinstance(x, str) for x in raw):
        raw = [{"title": "", "items": raw}]
    sections = []
    total = 0
    for sec in raw:
        if not isinstance(sec, dict) or not isinstance(sec.get("items") or [], list):
            raise ValidationError("invalid step section")
        title = _text(sec.get("title"), "step section title", 80)
        items = [s for s in (_text(x, "step", MAX_STEP) for x in sec.get("items") or []) if s]
        total += len(items)
        if total > MAX_STEPS:
            raise ValidationError("too many steps")
        if items:
            sections.append({"title": title, "items": items})
    if len(sections) > MAX_SECTIONS:
        raise ValidationError("too many step sections")
    return sections


def _clean_nutrition(raw):
    if not raw:
        return None
    if not isinstance(raw, dict):
        raise ValidationError("invalid nutrition")
    values = {}
    for key in NUTRITION_KEYS:
        v = (raw.get("values") or {}).get(key)
        if v in (None, ""):
            continue
        v = _text(str(v), key, 20).replace(",", ".")
        try:
            float(v)
        except ValueError:
            raise ValidationError(f"nutrition {key} must be a number")
        values[key] = v
    if not values:
        return None
    return {"serving": _text(raw.get("serving"), "serving", 60), "values": values}


def clean_recipe(data, partial: bool = False) -> dict:
    """Validate/normalise a recipe payload. Returns only the fields present when partial."""
    if not isinstance(data, dict):
        raise ValidationError("invalid body")
    out = {}
    if not partial or "name" in data:
        name = _text(data.get("name"), "name", MAX_NAME)
        if not name:
            raise ValidationError("name is required")
        out["name"] = name
    if not partial or "category" in data:
        cat = _text(data.get("category"), "category", 60)
        if not cat:
            raise ValidationError("category is required")
        out["category"] = cat
    if not partial or "time" in data:
        out["time"] = _text(data.get("time"), "time", 30)
    if not partial or "serves" in data:
        n, unit = parse_serves(_text(data.get("serves"), "serves", 40))
        out["serves_n"], out["serves_unit"] = n, unit
    if not partial or "difficulty" in data:
        out["difficulty"] = _text(data.get("difficulty"), "difficulty", 20) or "Fácil"
    if not partial or "sections" in data:
        out["sections"] = _clean_sections(data.get("sections"))
    if not partial or "steps" in data:
        out["steps"] = step_sections(data.get("steps"))
    if not partial or "nutrition" in data:
        out["nutrition"] = _clean_nutrition(data.get("nutrition"))
    return out


def build_search(name: str, sections: list[dict]) -> str:
    parts = [name] + [it["t"] for s in sections for it in s["items"]]
    return normalize(" ".join(parts))
