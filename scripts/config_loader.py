"""Load config/indicators.yaml with PyYAML if available, else a minimal parser."""
from pathlib import Path
from typing import Any, Dict, List


def _parse_scalar(raw: str) -> Any:
    val = raw.strip()
    if not val or val in ("null", "~"):
        return None
    if val == "true":
        return True
    if val == "false":
        return False
    if (val.startswith('"') and val.endswith('"')) or (
        val.startswith("'") and val.endswith("'")
    ):
        return val[1:-1]
    try:
        if any(c in val for c in (".", "e", "E")):
            return float(val)
        return int(val)
    except ValueError:
        return val


def _fallback_parse_indicators_yaml(text: str) -> Dict[str, Any]:
    indicators: List[Dict[str, Any]] = []
    current: Dict[str, Any] = {}
    nested_key: str = ""

    for raw_line in text.splitlines():
        line = raw_line.rstrip()
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(line) - len(line.lstrip(" "))

        if indent == 0 and stripped == "indicators:":
            continue
        if indent == 2 and stripped.startswith("- "):
            if current:
                indicators.append(current)
            current = {}
            nested_key = ""
            k, _, v = stripped[2:].partition(":")
            current[k.strip()] = _parse_scalar(v)
        elif indent == 4 and ":" in stripped:
            k, _, v = stripped.partition(":")
            key = k.strip()
            if not v.strip():
                current[key] = {}
                nested_key = key
            else:
                current[key] = _parse_scalar(v)
                nested_key = ""
        elif indent == 6 and nested_key:
            if stripped.startswith("- "):
                if not isinstance(current.get(nested_key), list):
                    current[nested_key] = []
                item: Dict[str, Any] = {}
                k, _, v = stripped[2:].partition(":")
                if k.strip():
                    item[k.strip()] = _parse_scalar(v)
                current[nested_key].append(item)
            elif ":" in stripped and isinstance(current.get(nested_key), dict):
                k, _, v = stripped.partition(":")
                current[nested_key][k.strip()] = _parse_scalar(v)
        elif indent == 8 and nested_key and ":" in stripped:
            container = current.get(nested_key)
            if isinstance(container, list) and container:
                k, _, v = stripped.partition(":")
                container[-1][k.strip()] = _parse_scalar(v)

    if current:
        indicators.append(current)
    return {"indicators": indicators}


def load_indicators_config(path: Path) -> List[Dict[str, Any]]:
    text = path.read_text(encoding="utf-8")
    try:
        import yaml  # type: ignore

        data = yaml.safe_load(text)
    except ImportError:
        data = _fallback_parse_indicators_yaml(text)

    if not isinstance(data, dict) or not isinstance(data.get("indicators"), list):
        raise ValueError(f"Invalid indicators config structure in {path}")
    return data["indicators"]
