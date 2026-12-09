#!/usr/bin/env python3
"""Unsubscribe the retired Netlify callback from Blogger WebSub.

This is a one-time retirement action; the direct sitemap monitor is now primary.
"""
from __future__ import annotations

import sys
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

from subscribe_websub import CALLBACK, discover


def main() -> int:
    try:
        hub, topic = discover()
        payload = urlencode({
            "hub.callback": CALLBACK,
            "hub.mode": "unsubscribe",
            "hub.topic": topic,
        }).encode()
        request = Request(
            hub,
            data=payload,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": "CareerLiftGlobal-WebSub-Unsubscriber/1.0",
            },
            method="POST",
        )
        with urlopen(request, timeout=30) as response:
            if not 200 <= response.status < 300:
                raise RuntimeError(f"WebSub hub returned HTTP {response.status}")
            print(f"Unsubscribe request accepted by Blogger's WebSub hub (HTTP {response.status}).")
            print(f"Topic: {topic}")
            print(f"Retired callback: {CALLBACK}")
            print("The hub should verify the unsubscribe challenge at the existing callback.")
        return 0
    except (HTTPError, URLError, TimeoutError, RuntimeError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
