---
name: Global and restaurant tracking snippets
description: The tracking system supports both built-in IDs and admin-provided Meta/Google header snippets at global and restaurant scope.
---

Global tracking and restaurant tracking intentionally run together. Built-in Facebook/GA/GTM IDs power standard events, while each scope can also provide complete header snippets for provider-specific tags. Restaurant snippets must be loaded from the safe public restaurant view on every customer-facing menu, checkout, order, review, and tracking page.

**Why:** A platform-wide property needs aggregate data while each restaurant needs its own attribution; supporting only IDs prevents customers from using provider-generated custom code.

**How to apply:** Keep global settings and restaurant settings separate, inject both snippets into `<head>` without duplicating them during SPA navigation, and preserve the restaurant ID in online-order queries so standard events reach the correct property.