"""Optional spreadsheet translation.

Uses DeepL when DEEPL_API_KEY is configured, or an OpenAI-compatible endpoint as a
fallback. If neither is configured the API returns 501 with setup instructions —
the feature is never faked with a mock translation.
"""
from __future__ import annotations

import re
from typing import List, Optional

import httpx

from app.core.config import settings

LANGS = {
    "en": "EN-US", "de": "DE", "fr": "FR", "es": "ES", "it": "IT", "pt": "PT-PT",
    "nl": "NL", "pl": "PL", "ru": "RU", "tr": "TR", "ar": "AR", "ur": "UR",
    "hi": "HI", "zh": "ZH", "ja": "JA", "ko": "KO", "id": "ID",
}


class TranslationNotConfigured(Exception):
    pass


def is_configured() -> Optional[str]:
    if settings.deepl_api_key:
        return "deepl"
    if settings.openai_api_key:
        return "openai"
    return None


def _deepl_translate(texts: List[str], target: str) -> List[str]:
    key = settings.deepl_api_key
    host = "https://api-free.deepl.com" if key.endswith(":fx") else "https://api.deepl.com"
    resp = httpx.post(
        f"{host}/v2/translate",
        data={"target_lang": target, "text": texts},
        headers={"Authorization": f"DeepL-Auth-Key {key}"},
        timeout=30,
    )
    resp.raise_for_status()
    data = resp.json()
    return [t["text"] for t in data.get("translations", [])]


def _openai_translate(texts: List[str], target: str) -> List[str]:
    joined = "\n@@\n".join(texts)
    resp = httpx.post(
        f"{settings.openai_base_url or 'https://api.openai.com/v1'}/chat/completions",
        headers={"Authorization": f"Bearer {settings.openai_api_key}"},
        json={
            "model": settings.openai_model or "gpt-4o-mini",
            "temperature": 0,
            "messages": [
                {
                    "role": "system",
                    "content": "Translate each line of the spreadsheet data into the requested language. Keep numbers, formulas (text starting with '='), dates and column structure untouched. Separate the translated lines exactly with '@@' on its own line, same count and order.",
                },
                {"role": "user", "content": f"Target language: {target}\n\n{joined}"},
            ],
        },
        timeout=60,
    )
    resp.raise_for_status()
    content = resp.json()["choices"][0]["message"]["content"]
    parts = re.split(r"\n?@@\n?", content)
    if len(parts) < len(texts):
        parts += [""] * (len(texts) - len(parts))
    return parts[: len(texts)]


def translate_cells(cells: List[str], target_lang: str) -> List[str]:
    """Translate a list of strings. Raises TranslationNotConfigured when no provider."""
    provider = is_configured()
    if not provider:
        raise TranslationNotConfigured()
    if not cells:
        return []
    target = LANGS.get(target_lang.lower()[:2], target_lang.upper())
    # Formulas and numbers are never sent for translation.
    translatable_idx = [i for i, t in enumerate(cells) if t and t.strip() and not t.startswith("=")]
    payload = [cells[i] for i in translatable_idx]
    if payload:
        result = (
            _deepl_translate(payload, target) if provider == "deepl" else _openai_translate(payload, target)
        )
        final = list(cells)
        for i, translated in zip(translatable_idx, result):
            final[i] = translated
        return final
    return list(cells)
