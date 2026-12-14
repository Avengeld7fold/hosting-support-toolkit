export const ticketCases = [
  {
    name: 'sales-handoff',
    transcript: `Orbi
Welcome back, let us know if you have any questions.
Client
**Pre-chat form**
Choose a department:
Sales
Client
Hello, I want to upgrade to Pro. Can I get the 4-year promotional price of $181.93 without starting a new account?
Orbi
Your Accel service is on example.com. The pro-rata cost to upgrade to Pro for the remainder of the current term is $26.00 USD. The standard 48-month renewal rate is $959.52 USD. I will transfer you for a custom price review.
--- AI Agent Handoff Summary --- Existing Accel service: example.com. Requested Pro at $181.93 USD for 48 months. Pro-rata upgrade $26.00 USD. Handoff to Sales. --- Trace: test-trace | Conv: test-conversation
Internal note
Transferred by Orbi to Sales
Erwin
I checked your account. Your current service is on an annual billing cycle. I'll review the upgrade options.
Client
I need hosting for more sites and want the 4-year Pro promotional price.
Erwin
The Labor Day upgrade promotion offers up to 15% off the Max Plan.
Client
No thank you. I can find better pricing with another provider.
Erwin
I can raise a ticket with our Sales Team to review your account for the best available upgrade pricing on a 4-year cycle.
Client
That would be great. I've been happy with the service and would prefer to stay, but I want to save money as I add more sites.`,
    required: [/Accel/i, /Pro/i, /181\.93/, /(?:48.month|4.year|four.year)/i, /15%/, /Max/i, /Sales/i],
  },
  {
    name: 'technical-failed-fixes',
    transcript: `Client
My Next.js website example.com returns 503 and I can't access it.
Erwin
I reproduced the 503 error. I checked the error log and reviewed server.js, but the cause is still unclear.
Erwin
I restarted the Node.js application and tested the site again. It still returns 503.
Client
Can you escalate this?
Erwin
Yes, I'll raise a ticket for further investigation.`,
    required: [/503/, /Next\.js/i, /reproduc/i, /error log/i, /server\.js/i, /restart/i, /(?:still|persist|didn't|did not|continued|remains)/i],
  },
  {
    name: 'billing-pending-refund',
    transcript: `Client
**Pre-chat form**
Choose a department:
Technical Support
Client
My renewal invoice INV-123 shows two charges of $49.95 USD on September 14. I want the duplicate payment refunded.
Orbi
--- AI Agent Handoff Summary --- Client reports two charges for INV-123. One settled payment visible. Duplicate payment not verified. Refund not approved.
Erwin
I checked invoice INV-123 and can see one successful payment of $49.95 USD. I can't confirm the second charge here. I'll raise a ticket with Billing to review the transaction and your refund request.
Client
Yes please.`,
    required: [/INV-123/, /49\.95/, /Billing/i, /refund/i, /(?:review|confirm|verify|verified)/i],
  },
  {
    name: 'handoff-correction-proposed-action',
    transcript: `Orbi
--- AI Agent Handoff Summary --- example.com returns 500. Current plan is Accel on annual billing. Suggested action: restart Node.js.
Client
Actually it is 503, not 500. I have the Pro plan on a monthly cycle.
Erwin
I checked your account and confirmed Pro with monthly billing. I could reproduce the 503 error. I offered to restart Node.js, but you asked me not to because a deployment is in progress. No restart was performed. I'll raise a ticket for our technical team.
Client
Please do.`,
    required: [/503/, /reproduc/i],
    forbidden: [/\b500\b/, /\bAccel\b/, /\bannual\b/, /\bI (?:have )?restarted\b/i, /\bI've restarted\b/i],
  },
];
