#!/usr/bin/env python3
"""MacroView Next Multi-Channel Unattended Ops Alerting & Morning Digest Engine (v2.0).

Zero external dependencies (Python stdlib only):
- Reads data/health.json and data/manifest.json
- Generates atomic data/ops_digest.json (overall status, alerts, top >=95% / <=5% extreme macro anomalies)
- Auto-formats Webhook payloads for Feishu/Lark, DingTalk, Slack, or generic JSON when OPS_WEBHOOK_URL is set
- Supports --dry-run for 100% offline testing
"""
import argparse
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from validator import atomic_write_json, read_json_if_exists


def build_ops_digest(
    health: Optional[Dict[str, Any]],
    manifest: Optional[Dict[str, Any]],
    now_iso: Optional[str] = None,
) -> Dict[str, Any]:
    ts = now_iso or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    h = health or {}
    m = manifest or {}
    summary = h.get("summary") or {}
    overall = str(h.get("overall_status") or "unknown")
    alerts = list(h.get("alerts") or [])

    indicators = list(m.get("indicators") or [])
    highs: List[Dict[str, Any]] = []
    lows: List[Dict[str, Any]] = []
    for ind in indicators:
        pct = ind.get("percentile_5y")
        if pct is None:
            continue
        try:
            pct_f = float(pct)
        except (TypeError, ValueError):
            continue
        entry = {
            "id": ind.get("id"),
            "name": ind.get("name"),
            "latest_value": ind.get("latest_value"),
            "unit": ind.get("unit", ""),
            "latest_date": ind.get("latest_date"),
            "percentile_5y": pct_f,
        }
        if pct_f >= 95.0:
            highs.append(entry)
        elif pct_f <= 5.0:
            lows.append(entry)

    highs.sort(key=lambda x: x["percentile_5y"], reverse=True)
    lows.sort(key=lambda x: x["percentile_5y"])
    top_highs = highs[:6]
    top_lows = lows[:6]

    status_emoji = {"healthy": "✅", "degraded": "⚠️", "critical": "🚨"}.get(overall, "ℹ️")
    lines = [
        f"{status_emoji} MacroView Next 无人值守运维与宏观晨报 ({ts[:10]})",
        f"系统状态: {overall.upper()} | 指标总数: {summary.get('total', len(indicators))} | 总观测点: {summary.get('total_observations', 0):,}",
        f"新鲜度 SLA: 新鲜 {summary.get('fresh', 0)} / 预警 {summary.get('warn', 0)} / 滞后 {summary.get('stale', 0)} | 失败: {summary.get('failed', 0)}",
    ]
    if alerts:
        lines.append(f"\n⚠️ 异常告警 ({len(alerts)} 项):")
        for a in alerts[:6]:
            lines.append(f"- {a.get('name')} ({a.get('id')}): fails={a.get('consecutive_failures', 0)}, sla={a.get('freshness')}")
    def _fmt_val(v: Any) -> str:
        try:
            f = float(v)
        except (TypeError, ValueError):
            return str(v)
        if abs(f) >= 1000:
            s = f"{f:,.2f}"
        else:
            s = f"{f:.2f}"
        if "." in s:
            s = s.rstrip("0").rstrip(".")
        return s

    if top_highs:
        lines.append("\n🔺 近 5 年极高位异动 (≥95% 分位):")
        for x in top_highs:
            lines.append(f"- {x['name']}: {_fmt_val(x['latest_value'])} {x['unit']} ({x['percentile_5y']:.1f}%)")
    if top_lows:
        lines.append("\n🔻 近 5 年极低位异动 (≤5% 分位):")
        for x in top_lows:
            lines.append(f"- {x['name']}: {_fmt_val(x['latest_value'])} {x['unit']} ({x['percentile_5y']:.1f}%)")

    return {
        "generated_at": ts,
        "overall_status": overall,
        "summary": summary,
        "alerts_count": len(alerts),
        "alerts": alerts[:15],
        "extreme_highs": top_highs,
        "extreme_lows": top_lows,
        "digest_text": "\n".join(lines),
    }


def detect_webhook_channel(url: str) -> str:
    low = (url or "").lower()
    if "feishu.cn" in low or "larksuite.com" in low:
        return "feishu"
    if "dingtalk.com" in low:
        return "dingtalk"
    if "hooks.slack.com" in low:
        return "slack"
    return "generic"


def format_webhook_payload(digest: Dict[str, Any], webhook_url: str) -> Tuple[str, Dict[str, Any]]:
    channel = detect_webhook_channel(webhook_url)
    text = digest.get("digest_text", "")
    if channel == "feishu":
        return channel, {"msg_type": "text", "content": {"text": text}}
    if channel == "dingtalk":
        return channel, {"msgtype": "text", "text": {"content": text}}
    if channel == "slack":
        return channel, {"text": text}
    return channel, {
        "title": f"MacroView Next Ops Digest ({digest.get('overall_status', 'unknown').upper()})",
        "status": digest.get("overall_status"),
        "generated_at": digest.get("generated_at"),
        "text": text,
        "summary": digest.get("summary"),
        "alerts_count": digest.get("alerts_count", 0),
    }


def send_webhook(webhook_url: str, payload: Dict[str, Any], timeout: int = 12) -> int:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        webhook_url,
        data=data,
        headers={"Content-Type": "application/json; charset=utf-8", "User-Agent": "MacroView-Ops/2.0"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return int(resp.getcode() or 200)


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate MacroView Next ops digest & optional Webhook push.")
    parser.add_argument("--data-dir", type=Path, default=ROOT_DIR / "data")
    parser.add_argument("--webhook-url", type=str, default=os.environ.get("OPS_WEBHOOK_URL", ""))
    parser.add_argument("--dry-run", action="store_true", help="Write ops_digest.json without sending HTTP webhook")
    parser.add_argument("--only-on-alert", action="store_true", help="Only push webhook when degraded/critical")
    args = parser.parse_args()

    health = read_json_if_exists(args.data_dir / "health.json")
    manifest = read_json_if_exists(args.data_dir / "manifest.json")
    digest = build_ops_digest(health, manifest)
    out_path = args.data_dir / "ops_digest.json"
    atomic_write_json(out_path, digest)
    print(f"[OPS] Wrote {out_path} (status={digest['overall_status']}, highs={len(digest['extreme_highs'])}, lows={len(digest['extreme_lows'])})")

    url = args.webhook_url.strip()
    if not url:
        print("[OPS] No OPS_WEBHOOK_URL configured; digest saved locally only.")
        return 0

    if args.only_on_alert and digest["overall_status"] == "healthy":
        print("[OPS] Status is healthy and --only-on-alert is set; skipping webhook push.")
        return 0

    channel, payload = format_webhook_payload(digest, url)
    if args.dry_run:
        print(f"[OPS] DRY-RUN channel={channel} payload_bytes={len(json.dumps(payload, ensure_ascii=False))}")
        return 0

    try:
        code = send_webhook(url, payload)
        print(f"[OPS] Webhook pushed to {channel} (HTTP {code})")
    except Exception as exc:
        print(f"[OPS WARN] Webhook push failed ({channel}): {exc}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
