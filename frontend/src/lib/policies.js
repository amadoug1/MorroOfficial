// Store policies shown on the Shipping, Returns and Privacy pages and on every product page.
// Keep the wording here in one place so the product page and the policy pages always agree.

export const CONTACT_EMAIL = "support@morroofficial.com";

export const SHIPPING_SUMMARY =
  "Orders ship from the US within 2–4 business days and arrive 3–7 business days after that. Tracking is emailed the moment your order leaves. Returns are accepted within 14 days of delivery on unworn pieces with tags attached.";

export const FIT_NOTES =
  "Oversized fit with dropped shoulders. Take your usual size for the intended relaxed look, or size down for a closer fit. Between sizes? Write to us and we'll help.";

export const PAGES = {
  shipping: {
    title: "SHIPPING",
    sections: [
      ["PROCESSING", "Every order is packed by hand. Orders ship within 2–4 business days (Monday to Friday, excluding US holidays). Drop days can add 1–2 days while we work through the line."],
      ["DELIVERY", "We currently ship within the United States. Standard delivery takes 3–7 business days once your order has shipped. Shipping cost is shown at checkout before you pay."],
      ["TRACKING", "You'll receive an email with your tracking number as soon as your order ships. If it hasn't moved in 5 business days, write to us and we'll chase it."],
      ["ADDRESS CHANGES", "Need to change your address? Email us within 12 hours of ordering with your order number. Once a parcel has shipped we can't redirect it."],
      ["LOST OR DAMAGED", "If your parcel arrives damaged or is marked delivered but never reached you, contact us within 7 days of the delivery date and we'll make it right."],
    ],
  },
  returns: {
    title: "RETURNS",
    sections: [
      ["RETURN WINDOW", "You can return pieces within 14 days of delivery for a refund to your original payment method."],
      ["CONDITION", "Items must be unworn, unwashed and free of scent or marks, with all original tags attached. Returns that don't meet these conditions will be sent back to you."],
      ["HOW TO RETURN", `Email ${CONTACT_EMAIL} with your order number and the items you'd like to return. We'll reply with the return address and instructions within 2 business days.`],
      ["RETURN SHIPPING", "Return shipping is paid by the customer unless the item arrived damaged or we sent the wrong item. We recommend a tracked service — we can't refund parcels lost on the way back."],
      ["REFUNDS", "Refunds are issued within 5 business days of the return reaching us. Your bank may take a few more days to show it. Original shipping costs aren't refundable."],
      ["EXCHANGES", "Want a different size? Return the original and place a new order — limited drops sell through quickly, so this is the fastest way to secure your size."],
      ["FINAL SALE", "Items marked final sale, and orders placed with a discount of 30% or more, can't be returned."],
    ],
  },
  sms: {
    title: "SMS TERMS",
    pageTitle: "SMS terms",
    sections: [
      ["PROGRAM", "MORRO Drop Alerts. Recurring automated marketing texts about new drops, early access and restocks."],
      ["HOW TO JOIN", "Enter your mobile number in a MORRO signup form and agree to the terms shown next to it. Consent is not a condition of purchase."],
      ["FREQUENCY", "Message frequency varies, usually a few messages around each drop."],
      ["COST", "Message and data rates may apply, depending on your mobile plan."],
      ["STOP", "Reply STOP to any message to unsubscribe. You'll get one text confirming you've been removed, and no more after that. You can also opt out from the unsubscribe link in any MORRO email."],
      ["HELP", `Reply HELP to any message for help, or email ${CONTACT_EMAIL}.`],
      ["CARRIERS", "Carriers are not liable for delayed or undelivered messages."],
      ["PRIVACY", "We never sell or share your mobile number or consent with third parties for their marketing. See our Privacy Policy."],
    ],
  },
  privacy: {
    title: "LEGAL & PRIVACY",
    sections: [
      ["WHAT WE COLLECT", "When you order, we collect your name, email, phone number and shipping address so we can deliver your order and contact you about it. If you join our list, we store your email (and phone number, if you opt in to texts) to tell you about drops."],
      ["PAYMENTS", "Payments are processed securely by Stripe. Your card details go directly to Stripe and never touch our servers."],
      ["HOW WE USE IT", "We use your information only to fulfil orders, provide customer support and — if you've opted in — send drop announcements. We never sell your data or share it with third parties for their own marketing."],
      ["WHO WE SHARE IT WITH", "Only the services that run the store: Stripe (payments), our hosting and email providers, and the carrier delivering your parcel."],
      ["TEXT MESSAGES", "If you opt in to texts, we use your mobile number only to send drop alerts and restocks. No mobile information will be shared with third parties or affiliates for marketing or promotional purposes. Text messaging opt-in data and consent will not be shared with any third parties. See our SMS Terms for details."],
      ["YOUR CHOICES", `Unsubscribe from emails any time with the link at the bottom of every email. Reply STOP to any text to stop texts. To get a copy of your data, or to have it deleted, email ${CONTACT_EMAIL}.`],
      ["RECORDS", "When you join our list we keep a record of what you agreed to, when, and the page you signed up on. This is how we prove consent and honour unsubscribes."],
      ["COOKIES", "We use essential storage to keep your bag and session working and to remember whether you've already joined our list. We don't use advertising cookies."],
      ["CONTACT", `Questions about this policy? Email ${CONTACT_EMAIL}.`],
    ],
  },
};
