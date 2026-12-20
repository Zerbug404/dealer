# 0004 Orders are saved before WhatsApp opens

Date: 2026-12-20 · Status: accepted

**Decision:** checkout creates the order (status `pending`, random link token) in DEALER first, then opens a WhatsApp click-to-chat link with a pre-filled message containing the order number, total and order link.

**Why:** every order exists in the order inbox and in analytics whether or not the buyer presses send in WhatsApp. No WhatsApp API or approval is needed.

**Consequences:** some pending orders will never be followed by a WhatsApp message; the inbox treats them like any other pending order. The WhatsApp Business API can later be added as a notification channel without changing the order model.
