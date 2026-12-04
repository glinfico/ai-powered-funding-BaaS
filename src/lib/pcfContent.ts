// Single source for the PCF wording (consent page, AI Comms preview, follow-up reminders).
// Owner-approved wording — change only with the owner's approval.
export const PCF_AUTHS = [
  "Securely connect to my business bank account(s) through our data provider to review my account and transaction data.",
  "Obtain my credit information through a soft inquiry, which will not affect my credit score.",
  "Share my application and this information with lenders, brokers and investors in GLINFICO\u2019s network to find funding offers for me.",
  "Contact me about this request by phone, text and email.",
];
export const PCF_MONITORING = { id: "m3149", price: "$31.49/mo", note: "Includes AI-powered credit repair \u00b7 buy down to a lower plan or cancel anytime" };
export const PCF_CARD = { title: "Corporate / business spending card", note: "No fee" };

// Follow-up rule (owner): reminder every 72h after a delivered, unsigned PCF — max 3 (72/144/216h), then automatic monthly follow-up, then auto-close.
export const REMINDER_TITLE = "Reminder: your funding request is waiting";
export const REMINDER_MAX = 3;
export const REMINDER_EVERY_HOURS = 72;
// After those: fully automatic slow follow-up (no staff) — one reminder every 30 days, up to 3 times, then it closes itself.
export const REMINDER_SLOW_DAYS = 30;
export const REMINDER_SLOW_MAX = 3;
export function reminderSms(firstName: string, url: string): string {
  return `GLINFICO \u2014 ${REMINDER_TITLE}. Hi ${firstName}, your funding request still needs your confirmation. It takes one tap: ${url} Reply STOP to opt out.`;
}
export function reminderEmail(firstName: string, url: string): string {
  return `Subject: ${REMINDER_TITLE}\n\nHi ${firstName},\n\nYour request for business funding is ready for review and only needs your confirmation.\n\nConfirm in one tap: ${url}\n\nYou can withdraw at any time. To stop texts, reply STOP.\n\n\u2014 GLINFICO`;
}
