"""Adapter registry mapping upstream.adapter names to fetch callables."""
from typing import Any, Callable, Dict, List, Tuple

from .bis import fetch_bis
from .cfets import fetch_cfets
from .cftc_cot import fetch_cftc_cot
from .chinabond import fetch_chinabond
from .cn_housing import fetch_cn_housing
from .dbnomics import fetch_dbnomics
from .eastmoney import fetch_eastmoney
from .eastmoney_kline import fetch_eastmoney_kline
from .ecb_sdmx import fetch_ecb_sdmx
from .eurostat import fetch_eurostat
from .fred import fetch_fred
from .nyfed_markets import fetch_nyfed_markets
from .oecd_sdmx import fetch_oecd_sdmx
from .pboc import fetch_pboc
from .us_treasury import fetch_us_treasury

AdapterFn = Callable[[Dict[str, Any]], List[Tuple[Any, Any]]]

ADAPTERS: Dict[str, AdapterFn] = {
    "bis": fetch_bis,
    "cfets": fetch_cfets,
    "cftc_cot": fetch_cftc_cot,
    "chinabond": fetch_chinabond,
    "cn_housing": fetch_cn_housing,
    "eastmoney": fetch_eastmoney,
    "eastmoney_kline": fetch_eastmoney_kline,
    "ecb_sdmx": fetch_ecb_sdmx,
    "eurostat": fetch_eurostat,
    "dbnomics": fetch_dbnomics,
    "nyfed_markets": fetch_nyfed_markets,
    "oecd_sdmx": fetch_oecd_sdmx,
    "pboc": fetch_pboc,
    "us_treasury": fetch_us_treasury,
    "fred": fetch_fred,
}
