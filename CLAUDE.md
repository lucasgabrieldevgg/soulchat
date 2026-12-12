# SoulChat — design rules

Identity: a candlelit manuscript. Ink-brown `#16110d`, paper `#f1e7d7`,
candle amber `#d9a441`, sage `#9db89a`. Display type: Fraunces (Georgia
fallback). The logo is the flame-in-arch mark in `logo.svg` (SVG only).

Rules:
1. Solid surfaces only — no purple/blue gradients, no gradient text,
   no glassmorphism (`backdrop-filter`).
2. Never touch proxy endpoints, key handling or the AI queue in a
   visual commit. The three modes stay functionally identical.
3. UI language stays pt-BR (local audience); README is English-first.
4. Motion is purposeful (message rise, card reveal via
   IntersectionObserver, flame glow) and respects
   `prefers-reduced-motion`.
5. Light theme is warm paper, not lavender — keep both themes in sync.
