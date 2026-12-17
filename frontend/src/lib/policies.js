// Store policies shown on the Shipping, Returns and Privacy pages and on every product page.
// Keep the wording here in one place so the product page and the policy pages always agree.

export const CONTACT_EMAIL = "contact@morroofficial.com";

export const NO_RETURNS =
  "All sales are final. MORRO OFFICIAL does not accept returns or offer refunds, so please check your size before you order.";

export const SHIPPING_SUMMARY =
  "Exact USPS shipping to your address: Standard, Priority or Express, chosen at checkout. Orders ship from the US and tracking is emailed the moment your order leaves. All sales are final: no returns or refunds.";

// Model sizes, shown next to the size picker as a fit guide.
export const MODELS = [
  { name: "Dawda", height: "6'2\"", size: "L" },
  { name: "Shahaad", height: "5'8\"", size: "L" },
];

export const FIT_NOTES =
  "The MORRO Archive Hoodie has a slightly oversized fit with a cropped feel. Not sure about your size? Email us before you order.";

export const PAGES = {
  shipping: {
    title: "SHIPPING",
    sections: [
      ["PROCESSING", "Every order is packed by hand. Orders ship within 2–4 business days (Monday to Friday, excluding US holidays)."],
      ["DELIVERY", "We currently ship within the United States. You pay the exact USPS price to your address, shown at checkout once you enter it. Choose Standard (USPS Ground Advantage, 5–7 business days), Priority (USPS Priority Mail, 3–5 business days) or Express (USPS Priority Mail Express, 1–3 business days)."],
      ["TRACKING", "You'll receive an email with your tracking number as soon as your order ships. If it hasn't moved in 5 business days, write to us and we'll chase it."],
      ["ADDRESS CHANGES", "Need to change your address? Email us within 12 hours of ordering with your order number. Once a parcel has shipped we can't redirect it."],
      ["LOST OR DAMAGED", "If your parcel arrives damaged or is marked delivered but never reached you, contact us within 7 days of the delivery date and we'll make it right."],
    ],
  },
  returns: {
    title: "RETURNS & REFUNDS",
    sections: [
      ["ALL SALES ARE FINAL", "MORRO OFFICIAL does not accept returns or exchanges and does not offer refunds. Please check the fit notes and your size before you order."],
      ["FIT", "The MORRO Archive Hoodie has a slightly oversized fit with a cropped feel."],
      ["DAMAGED OR WRONG ITEM", "If your order arrives damaged or we sent the wrong item, email us within 7 days of delivery with your order number and a photo, and we'll make it right."],
      ["QUESTIONS", `Need help with an order? Email ${CONTACT_EMAIL} or use the form on our Client Services page.`],
    ],
  },
  sms: {
    title: "SMS TERMS",
    pageTitle: "SMS terms",
    sections: [
      ["PROGRAM", "MORRO OFFICIAL Alerts. Recurring automated marketing texts about restocks and news."],
      ["HOW TO JOIN", "Enter your mobile number in a MORRO signup form and agree to the terms shown next to it. Consent is not a condition of purchase."],
      ["FREQUENCY", "Message frequency varies, usually a few messages a month."],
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
      ["WHAT WE COLLECT", "When you order, we collect your name, email, phone number and shipping address so we can deliver your order and contact you about it. If you join our list, we store your email (and phone number, if you opt in to texts) to send you restock alerts and news."],
      ["PAYMENTS", "Payments are processed securely by Stripe. Your card details go directly to Stripe and never touch our servers."],
      ["HOW WE USE IT", "We use your information only to fulfil orders, provide customer support and — if you've opted in — send restock alerts and news. We never sell your data or share it with third parties for their own marketing."],
      ["WHO WE SHARE IT WITH", "Only the services that run the store: Stripe (payments), our hosting and email providers, and the carrier delivering your parcel."],
      ["TEXT MESSAGES", "If you opt in to texts, we use your mobile number only to send restock alerts and news. No mobile information will be shared with third parties or affiliates for marketing or promotional purposes. Text messaging opt-in data and consent will not be shared with any third parties. See our SMS Terms for details."],
      ["YOUR CHOICES", `Unsubscribe from emails any time with the link at the bottom of every email. Reply STOP to any text to stop texts. To get a copy of your data, or to have it deleted, email ${CONTACT_EMAIL}.`],
      ["RECORDS", "When you join our list we keep a record of what you agreed to, when, and the page you signed up on. This is how we prove consent and honour unsubscribes."],
      ["COOKIES", "We use essential storage to keep your bag and session working and to remember whether you've already joined our list. We don't use advertising cookies."],
      ["CONTACT", `Questions about this policy? Email ${CONTACT_EMAIL}.`],
    ],
  },
};
