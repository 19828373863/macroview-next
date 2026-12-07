"""Adapter registry mapping upstream.adapter names to fetch callables."""
from typing import Any, Callable, Dict, List, Tuple

from .bis import fetch_bis
from .cfets import fetch_cfets
from .chinabond import fetch_chinabond
from .dbnomics import fetch_dbnomics
from .eastmoney import fetch_eastmoney
from .eastmoney_kline import fetch_eastmoney_kline
from .fred import fetch_fred
from .pboc import fetch_pboc
from .us_treasury import fetch_us_treasury

AdapterFn = Callable[[Dict[str, Any]], List[Tuple[Any, Any]]]

ADAPTERS: Dict[str, AdapterFn] = {
    "bis": fetch_bis,
    "cfets": fetch_cfets,
    "chinabond": fetch_chinabond,
    "eastmoney": fetch_eastmoney,
    "eastmoney_kline": fetch_eastmoney_kline,
    "dbnomics": fetch_dbnomics,
    "pboc": fetch_pboc,
    "us_treasury": fetch_us_treasury,
    "fred": fetch_fred,
}
