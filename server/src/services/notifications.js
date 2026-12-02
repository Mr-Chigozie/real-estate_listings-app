import { config } from '../config.js';
import { query } from '../db.js';
import { naira } from '../utils.js';
import { background } from './background.js';
import { sendMail } from './mail.js';
import { getSettings } from './settings.js';

// Every notification is fire-and-forget: an email failure must never fail the request.
function fireAndForget(fn) {
  return (...args) => {
    background(fn(...args), 'notify');
  };
}

const link = (path) => `${config.clientUrl}${path}`;
const firstName = (name) => name.split(' ')[0];

function compose(name, lines) {
  return [`Hi ${firstName(name)},`, '', ...lines, '', '— 9jaListings', 'Never pay before you inspect. Report anyone who asks.'].join('\n');
}

async function getUser(id) {
  const [user] = await query('SELECT id, name, email FROM users WHERE id = ?', [id]);
  return user;
}

export const notifyNewMessage = fireAndForget(async ({ listingId, senderId, recipientId }) => {
  // Email only for the first unread message in a thread, so a chat doesn't flood the inbox.
  const [{ unread }] = await query(
    'SELECT COUNT(*) AS unread FROM messages WHERE listing_id = ? AND sender_id = ? AND recipient_id = ? AND read_at IS NULL',
    [listingId, senderId, recipientId],
  );
  if (Number(unread) > 1) return;
  const [recipient, sender] = await Promise.all([getUser(recipientId), getUser(senderId)]);
  const [listing] = await query('SELECT title FROM listings WHERE id = ?', [listingId]);
  await sendMail({
    to: recipient.email,
    subject: `New message about "${listing.title}"`,
    text: compose(recipient.name, [
      `${sender.name} sent you a message about "${listing.title}".`,
      '',
      `Read and reply: ${link(`/messages?listing=${listingId}&with=${senderId}`)}`,
    ]),
  });
});

const TIME_LABELS = { morning: 'morning (9am–12pm)', afternoon: 'afternoon (12pm–4pm)', evening: 'evening (4pm–6pm)' };

async function loadInspection(id) {
  const [row] = await query(
    `SELECT i.*, l.title, l.address, l.area, l.city, l.owner_id FROM inspections i
     JOIN listings l ON l.id = i.listing_id WHERE i.id = ?`,
    [id],
  );
  return row;
}

export const notifyInspectionRequested = fireAndForget(async (inspectionId) => {
  const insp = await loadInspection(inspectionId);
  const [owner, requester] = await Promise.all([getUser(insp.owner_id), getUser(insp.requester_id)]);
  await sendMail({
    to: owner.email,
    subject: `${insp.mode === 'video' ? 'Video tour' : 'Inspection'} request: ${insp.title}`,
    text: compose(owner.name, [
      insp.mode === 'video'
        ? `${requester.name} would like a live video tour of "${insp.title}" on ${insp.preferred_date}, ${TIME_LABELS[insp.preferred_time]}. You would video-call them from the property.`
        : `${requester.name} would like to inspect "${insp.title}" on ${insp.preferred_date}, ${TIME_LABELS[insp.preferred_time]}.`,
      ...(insp.message ? [`Their note: "${insp.message}"`] : []),
      '',
      `Confirm or decline: ${link('/dashboard?tab=inspections')}`,
    ]),
  });
});

const STATUS_MESSAGES = {
  confirmed: (i) => (i.mode === 'video'
    ? [
      `Your video tour of "${i.title}" on ${i.preferred_date}, ${TIME_LABELS[i.preferred_time]}, is confirmed.`,
      'The advertiser will video-call you from the property at that time. Ask them to show the street, the meter and every room.',
      `Address: ${i.address}, ${i.area}, ${i.city}`,
    ]
    : [
      `Your inspection of "${i.title}" on ${i.preferred_date}, ${TIME_LABELS[i.preferred_time]}, is confirmed.`,
      `Address: ${i.address}, ${i.area}, ${i.city}`,
    ]),
  declined: (i) => [`Your inspection request for "${i.title}" was declined.`],
  completed: (i) => [
    `Your inspection of "${i.title}" is marked as completed.`,
    `You can now leave a review of the advertiser: ${link(`/agents/${i.owner_id}`)}`,
  ],
  no_show: (i) => [`The advertiser marked you as a no-show for the inspection of "${i.title}".`],
};

export const notifyInspectionUpdated = fireAndForget(async (inspectionId, status) => {
  const insp = await loadInspection(inspectionId);
  if (status === 'cancelled') {
    const [owner, requester] = await Promise.all([getUser(insp.owner_id), getUser(insp.requester_id)]);
    return sendMail({
      to: owner.email,
      subject: `Inspection cancelled: ${insp.title}`,
      text: compose(owner.name, [`${requester.name} cancelled their inspection of "${insp.title}" on ${insp.preferred_date}.`]),
    });
  }
  const requester = await getUser(insp.requester_id);
  await sendMail({
    to: requester.email,
    subject: `Inspection ${status.replace('_', '-')}: ${insp.title}`,
    text: compose(requester.name, [
      ...STATUS_MESSAGES[status](insp),
      insp.advertiser_note ? `Note from the advertiser: "${insp.advertiser_note}"` : '',
      '',
      `Your inspections: ${link('/dashboard?tab=inspections')}`,
    ]),
  });
});

export const notifyTransactionRecorded = fireAndForget(async (transactionId) => {
  const [tx] = await query(
    'SELECT t.*, l.title FROM transactions t LEFT JOIN listings l ON l.id = t.listing_id WHERE t.id = ?',
    [transactionId],
  );
  const [agent, client] = await Promise.all([getUser(tx.agent_id), getUser(tx.client_id)]);
  await sendMail({
    to: client.email,
    subject: `Please confirm your deal with ${agent.name}`,
    text: compose(client.name, [
      `${agent.name} recorded a ${tx.kind} deal with you for "${tx.title}" (${naira(tx.amount)}).`,
      'If this is correct, please confirm it. If not, dispute it so we can look into it.',
      '',
      `Confirm or dispute: ${link('/dashboard?tab=deals')}`,
    ]),
  });
});

export const notifyIdentityDecision = fireAndForget(async (userId, decision, note) => {
  const user = await getUser(userId);
  const lines = decision === 'verified'
    ? ['Your identity has been verified. Any listings waiting for this check are now live.', '', `Dashboard: ${link('/dashboard')}`]
    : ['We could not verify your identity document.', note ? `Reason: ${note}` : '', '', `Please resubmit: ${link('/account')}`];
  await sendMail({
    to: user.email,
    subject: decision === 'verified' ? 'Your identity is verified' : 'Identity check unsuccessful',
    text: compose(user.name, lines),
  });
});

export const notifyAuthorityDecision = fireAndForget(async (listingId, decision, note) => {
  const [listing] = await query('SELECT id, title, owner_id FROM listings WHERE id = ?', [listingId]);
  const owner = await getUser(listing.owner_id);
  const lines = decision === 'verified'
    ? [`Your authority to advertise "${listing.title}" is verified. The listing now shows the "Authority verified" badge.`]
    : [`We could not verify your authority to advertise "${listing.title}".`, note ? `Reason: ${note}` : '', '',
      `Resubmit a document: ${link(`/listings/${listing.id}/edit`)}`];
  await sendMail({
    to: owner.email,
    subject: decision === 'verified' ? `Authority verified: ${listing.title}` : `Authority check unsuccessful: ${listing.title}`,
    text: compose(owner.name, lines),
  });
});

export const notifyReportResolved = fireAndForget(async (reportId) => {
  const [report] = await query(
    'SELECT r.*, l.title FROM reports r LEFT JOIN listings l ON l.id = r.listing_id WHERE r.id = ?',
    [reportId],
  );
  const reporter = await getUser(report.reporter_id);
  await sendMail({
    to: reporter.email,
    subject: 'Update on your report',
    text: compose(reporter.name, [
      `Thank you for your report${report.title ? ` about "${report.title}"` : ''}.`,
      report.status === 'upheld'
        ? 'Our team reviewed it and took action.'
        : 'Our team reviewed it and did not find enough evidence to act this time.',
      report.resolution_note ? `Note: ${report.resolution_note}` : '',
    ]),
  });
});

// Inspection fee released to the advertiser or refunded to the visitor: tell whoever gets the money.
// Deal escrow emails. 'paid' doubles as the receipt for both sides.
export const notifyDealEvent = fireAndForget(async (dealId, event) => {
  const [d] = await query(
    `SELECT d.*, l.title FROM deals d JOIN listings l ON l.id = d.listing_id WHERE d.id = ?`,
    [dealId],
  );
  if (!d) return;
  const [payer, payee] = await Promise.all([getUser(d.payer_id), getUser(d.payee_id)]);
  const days = getSettings().payments.dealEscrow.autoReleaseDays;
  const ref = `Reference: ${d.reference}`;
  const page = link('/dashboard?tab=deals-escrow');
  const send = (user, subject, lines) => sendMail({ to: user.email, subject, text: compose(user.name, lines) });

  if (event === 'paid') {
    await send(payer, `Receipt: ${naira(Number(d.amount) + d.processing_fee)} received for "${d.title}"`, [
      `We've received your payment of ${naira(Number(d.amount) + d.processing_fee)} for "${d.title}" (${naira(d.amount)} plus a ${naira(d.processing_fee)} processing charge).`,
      'We are holding it safely. The advertiser does not receive it until you confirm you have moved in.',
      ref,
      '',
      `Receipt and next steps: ${link(`/deals/${d.id}/receipt`)}`,
    ]);
    await send(payee, `Payment received and held: ${naira(d.amount)} for "${d.title}"`, [
      `${payer.name} has paid ${naira(d.amount)} for "${d.title}". We are holding it until the handover is done.`,
      'Hand over the keys, then confirm the handover in your dashboard. The money is released once the tenant confirms,',
      `or automatically ${days} day${days === 1 ? '' : 's'} after your confirmation if they raise no problem.`,
      ref,
      '',
      `Confirm handover: ${page}`,
    ]);
  } else if (event === 'handed_over') {
    await send(payer, `Did you get the keys to "${d.title}"?`, [
      `${payee.name} says the handover of "${d.title}" is done.`,
      `Please confirm you've moved in, or raise a problem within ${days} day${days === 1 ? '' : 's'}. If we don't hear from you, the payment is released to them.`,
      ref,
      '',
      `Confirm or raise a problem: ${page}`,
    ]);
  } else if (event === 'released') {
    await send(payee, `Payment released: ${naira(Number(d.amount) - d.commission)} for "${d.title}"`, [
      `The payment for "${d.title}" has been added to your earnings.`,
      `Amount: ${naira(Number(d.amount) - d.commission)}${d.commission ? ` (after the ${naira(d.commission)} commission)` : ''}`,
      `Reason: ${d.outcome}`,
      ref,
      '',
      `Withdraw to your bank account: ${link('/dashboard?tab=earnings')}`,
    ]);
    await send(payer, `Payment released to ${payee.name}`, [
      `Your payment for "${d.title}" has been released to ${payee.name}. Enjoy your new home!`,
      ref,
    ]);
  } else if (event === 'refunded') {
    await send(payer, `Refund: ${naira(d.amount)} for "${d.title}"`, [
      `We've refunded ${naira(d.amount)} for "${d.title}".`,
      `Reason: ${d.outcome}`,
      'Card refunds usually reach your account within 3–10 working days. The processing charge is not refundable.',
      ref,
    ]);
    await send(payee, `Payment refunded to ${payer.name}`, [
      `The payment for "${d.title}" has been refunded to ${payer.name}.`,
      `Reason: ${d.outcome}`,
      ref,
    ]);
  } else if (event === 'disputed') {
    const by = d.dispute_by === d.payer_id ? payer.name : payee.name;
    for (const user of [payer, payee]) {
      await send(user, `A problem was raised about "${d.title}"`, [
        `${by} raised a problem with the payment for "${d.title}": "${d.dispute_note}"`,
        'The money stays held while our team reviews it. We may contact you for details or evidence.',
        ref,
      ]);
    }
  }
});

export const notifyInspectionFeeSettled = fireAndForget(async (inspectionId) => {
  const [f] = await query(
    `SELECT f.*, l.title FROM inspection_fees f JOIN inspections i ON i.id = f.inspection_id
     JOIN listings l ON l.id = i.listing_id WHERE f.inspection_id = ?`,
    [inspectionId],
  );
  if (!f || !['released', 'refunded'].includes(f.status)) return;
  if (f.status === 'released') {
    const payee = await getUser(f.payee_id);
    await sendMail({
      to: payee.email,
      subject: `Inspection fee released: ${naira(f.amount - f.platform_fee)}`,
      text: compose(payee.name, [
        `The inspection fee for "${f.title}" has been added to your earnings.`,
        `Amount: ${naira(f.amount - f.platform_fee)}${f.platform_fee ? ` (after the ${naira(f.platform_fee)} platform fee)` : ''}`,
        `Reason: ${f.outcome}`,
        '',
        `Withdraw to your bank account: ${link('/dashboard?tab=earnings')}`,
      ]),
    });
  } else {
    const payer = await getUser(f.payer_id);
    await sendMail({
      to: payer.email,
      subject: `Inspection fee refunded: ${naira(f.amount)}`,
      text: compose(payer.name, [
        `We've refunded the ${naira(f.amount)} inspection fee for "${f.title}".`,
        `Reason: ${f.outcome}`,
        'Card refunds usually reach your account within 3–10 working days.',
      ]),
    });
  }
});

export const notifyPaymentReceived = fireAndForget(async (paymentId) => {
  const [payment] = await query(
    'SELECT p.*, l.title FROM payments p LEFT JOIN listings l ON l.id = p.listing_id WHERE p.id = ?',
    [paymentId],
  );
  const user = await getUser(payment.user_id);
  const days = getSettings().payments.subscriptionDays;
  const item = payment.purpose === 'promotion'
    ? `featuring "${payment.title}"`
    : payment.purpose === 'inspection_fee'
      ? `the inspection fee for "${payment.title}". We hold it until your inspection happens and refund it if it doesn't`
      : `the ${payment.plan} plan (${days} days)`;
  await sendMail({
    to: user.email,
    subject: `Payment received: ${naira(payment.amount)}`,
    text: compose(user.name, [
      `We received ${naira(payment.amount)} for ${item}.`,
      `Reference: ${payment.reference}`,
      '',
      `Billing history: ${link('/dashboard?tab=billing')}`,
    ]),
  });
});

export async function sendFreshnessReminder(listing) {
  await sendMail({
    to: listing.email,
    subject: `Is "${listing.title}" still available?`,
    text: compose(listing.name, [
      `Your listing "${listing.title}" will be hidden from search in ${getSettings().listings.freshnessReminderDays} days unless you confirm it is still available.`,
      '',
      `Confirm with one click: ${link('/dashboard?tab=listings')}`,
      'If it has been let or sold, please close the listing from the same page.',
    ]),
  });
}

export async function sendStaleNotice(listing) {
  await sendMail({
    to: listing.email,
    subject: `"${listing.title}" is now hidden from search`,
    text: compose(listing.name, [
      `We hid "${listing.title}" because its availability hasn't been confirmed for ${getSettings().listings.freshnessDays} days.`,
      '',
      `If it's still available, confirm it to put it back in search: ${link('/dashboard?tab=listings')}`,
    ]),
  });
}

const PERIODS = { year: '/year', month: '/month', night: '/night', total: '' };

export async function sendListingAlert(user, listings) {
  const lines = listings.flatMap((l) => [
    `• ${l.title}`,
    `  ${naira(l.price)}${PERIODS[l.price_period]} · ${l.area}, ${l.city}${l.authority_status === 'verified' ? ' · ✓ Authority verified' : ''}`,
    `  ${link(`/listings/${l.id}`)}`,
    '',
  ]);
  await sendMail({
    to: user.email,
    subject: `${listings.length} new ${listings.length === 1 ? 'property matches' : 'properties match'} what you're looking for`,
    text: compose(user.name, [
      'New listings matching your preferences:',
      '',
      ...lines,
      `Change what you're looking for or turn off alerts: ${link('/welcome')}`,
    ]),
  });
}

export const notifyAccountSuspended = fireAndForget(async (userId, reason) => {
  const user = await getUser(userId);
  const { supportEmail } = getSettings().site;
  await sendMail({
    to: user.email,
    subject: 'Your 9jaListings account has been suspended',
    text: compose(user.name, [
      'Your account has been suspended, and your listings are hidden from search.',
      `Reason: ${reason}`,
      '',
      supportEmail ? `If you think this is a mistake, reply to ${supportEmail}.` : 'If you think this is a mistake, please contact support.',
    ]),
  });
});

export async function sendPasswordReset(user, token) {
  await sendMail({
    to: user.email,
    subject: 'Reset your 9jaListings password',
    text: compose(user.name, [
      'We received a request to reset your password. This link works once and expires in 1 hour:',
      '',
      link(`/reset-password?token=${token}`),
      '',
      "If you didn't ask for this, you can ignore this email; your password won't change.",
    ]),
  });
}

// Security notices for two-step sign-in changes, so an account owner notices if someone else did it.
const TWO_FACTOR_NOTICES = {
  enabled: ['Two-step sign-in is now on', 'Two-step sign-in is now turned on for your account. Signing in will ask for a code from your authenticator app.'],
  disabled: ['Two-step sign-in was turned off', 'Two-step sign-in was turned off for your account. Signing in now needs only your password.'],
  reset: ['Two-step sign-in was reset by support', 'Our support team reset two-step sign-in on your account, as requested. You can set it up again from your account page.'],
  recovery_used: ['A backup code was used to sign in', 'Someone signed in to your account with one of your two-step backup codes.'],
};

export const notifyTwoFactorChange = fireAndForget(async (userId, kind, extra = '') => {
  const user = await getUser(userId);
  const [subject, text] = TWO_FACTOR_NOTICES[kind];
  await sendMail({
    to: user.email,
    subject,
    text: compose(user.name, [
      text, extra, '',
      "If this wasn't you, reset your password straight away and contact support.",
      `Account settings: ${link('/account')}`,
    ].filter((l) => l !== undefined)),
  });
});
