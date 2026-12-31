# -*- coding: utf-8 -*-
"""
Exact financial arithmetic and Algerian DZD / fiscal helpers for HSE ERP.
Uses Decimal with ROUND_HALF_UP to guarantee centime-level accuracy across
invoices, cash, bank reconciliation, BDL loan schedules, payroll, and SCF journals.
"""
from __future__ import annotations

import math
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP

CENTIME = Decimal("0.01")


def to_decimal(val: object, default: str = "0.00") -> Decimal:
    if val is None or val == "":
        return Decimal(default)
    if isinstance(val, Decimal):
        return val.quantize(CENTIME, rounding=ROUND_HALF_UP)
    try:
        cleaned = str(val).strip().replace("\u00a0", "").replace(" ", "")
        if "," in cleaned and "." not in cleaned:
            cleaned = cleaned.replace(",", ".")
        elif "," in cleaned and "." in cleaned:
            cleaned = cleaned.replace(",", "")
        return Decimal(cleaned).quantize(CENTIME, rounding=ROUND_HALF_UP)
    except Exception:
        return Decimal(default)


def round_dzd(val: object) -> float:
    """Round any numeric input to exact 2-decimal DZD float."""
    return float(to_decimal(val))


def compute_stamp_duty_dz(
    base_ttc: float,
    payment_method: str,
    enabled: bool = True,
    cap: float = 10000.0,
) -> float:
    """
    Algerian Stamp Duty (Droit de Timbre — Code du Timbre Algérie) for Cash payments:
      - Exempt if payment_method not in ('CASH', 'Espèces', 'ESPECES') or base_ttc <= 300 DZD
      - <= 30,000 DZD         : 1.0 DZD per 100 DZD bracket (1.0%), min 5 DZD
      - 30,001 to 100,000 DZD : 1.5 DZD per 100 DZD bracket (1.5%)
      - > 100,000 DZD         : 2.0 DZD per 100 DZD bracket (2.0%)
      - Optional statutory cap (default 10,000 DZD when cap > 0)
    """
    if not enabled:
        return 0.0
    pm = (payment_method or "").strip().upper()
    if pm not in ("CASH", "ESPÈCES", "ESPECES", "نقدا"):
        return 0.0
    base = round_dzd(base_ttc)
    if base <= 300.0:
        return 0.0
    brackets = math.ceil(base / 100.0)
    if base <= 30_000.0:
        duty = brackets * 1.0
    elif base <= 100_000.0:
        duty = brackets * 1.5
    else:
        duty = brackets * 2.0
    duty = max(5.0, round_dzd(duty))
    if cap and cap > 0:
        duty = min(duty, round_dzd(cap))
    return round_dzd(duty)


def compute_tourist_tax_dz(
    is_accommodation: bool,
    persons: int,
    nights: int,
    rate_per_night_person: float = 500.0,
) -> float:
    """4-Star Hotel Tourist Tax (Taxe de séjour): 500 DZD / person / night (outside VAT base)."""
    if not is_accommodation:
        return 0.0
    p = max(0, int(persons or 0))
    n = max(0, int(nights or 0))
    return round_dzd(Decimal(p) * Decimal(n) * to_decimal(rate_per_night_person))


_UNITS_FR = [
    "", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf",
    "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize",
    "dix-sept", "dix-huit", "dix-neuf",
]
_TENS_FR = ["", "dix", "vingt", "trente", "quarante", "cinquante", "soixante", "soixante", "quatre-vingt", "quatre-vingt"]


def _fr_under_100(n: int) -> str:
    if n < 20:
        return _UNITS_FR[n]
    d, u = divmod(n, 10)
    if d in (7, 9):
        sub = 10 + u
        if d == 7 and sub == 11:
            return "soixante et onze"
        return f"{_TENS_FR[d]}-{_UNITS_FR[sub]}"
    if u == 0:
        return "quatre-vingts" if d == 8 else _TENS_FR[d]
    if u == 1 and d != 8:
        return f"{_TENS_FR[d]} et un"
    return f"{_TENS_FR[d]}-{_UNITS_FR[u]}"


def _fr_under_1000(n: int) -> str:
    if n < 100:
        return _fr_under_100(n)
    c, r = divmod(n, 100)
    prefix = "cent" if c == 1 else (f"{_UNITS_FR[c]} cents" if r == 0 else f"{_UNITS_FR[c]} cent")
    return prefix if r == 0 else f"{prefix} {_fr_under_100(r)}"


def _fr_int(n: int) -> str:
    if n == 0:
        return "zéro"
    parts: list[str] = []
    billions, n = divmod(n, 1_000_000_000)
    if billions:
        parts.append(f"{_fr_under_1000(billions)} {'milliard' if billions == 1 else 'milliards'}")
    millions, n = divmod(n, 1_000_000)
    if millions:
        parts.append(f"{_fr_under_1000(millions)} {'million' if millions == 1 else 'millions'}")
    thousands, rem = divmod(n, 1_000)
    if thousands:
        if thousands == 1:
            parts.append("mille")
        else:
            txt = _fr_under_1000(thousands)
            if txt.endswith("quatre-vingts"):
                txt = txt[:-1]
            if txt.endswith(" cents"):
                txt = txt[:-1]
            parts.append(f"{txt} mille")
    if rem:
        parts.append(_fr_under_1000(rem))
    return " ".join(parts).strip()


def amount_in_words_dzd(amount: float) -> str:
    dec = abs(to_decimal(amount))
    dinars = int(dec)
    centimes = int((dec - Decimal(dinars)) * 100)
    txt = _fr_int(dinars).capitalize()
    cur = "Dinar Algérien" if dinars <= 1 else "Dinars Algériens"
    out = f"{txt} {cur}"
    if centimes > 0:
        c_lbl = "Centime" if centimes == 1 else "Centimes"
        out += f" et {_fr_int(centimes)} {c_lbl}"
    return out


def today_iso() -> str:
    return date.today().isoformat()


def now_iso() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def month_key(dt_str: str | None = None) -> str:
    s = (dt_str or "").strip()
    if len(s) >= 7 and s[4] == "-":
        return s[:7]
    return date.today().strftime("%Y-%m")
