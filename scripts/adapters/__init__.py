"""Adapter registry mapping upstream.adapter names to fetch callables."""
from typing import Any, Callable, Dict, List, Tuple

from .bis import fetch_bis
from .dbnomics import fetch_dbnomics
from .eastmoney import fetch_eastmoney
from .eastmoney_kline import fetch_eastmoney_kline
from .fred import fetch_fred
from .us_treasury import fetch_us_treasury

AdapterFn = Callable[[Dict[str, Any]], List[Tuple[Any, Any]]]

ADAPTERS: Dict[str, AdapterFn] = {
    "bis": fetch_bis,
    "eastmoney": fetch_eastmoney,
    "eastmoney_kline": fetch_eastmoney_kline,
    "dbnomics": fetch_dbnomics,
    "us_treasury": fetch_us_treasury,
    "fred": fetch_fred,
}
