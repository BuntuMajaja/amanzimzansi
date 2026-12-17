/**
 * Citizen submission notify service.
 *
 * Sends confirmation on submission and status updates when a fault transitions.
 * Every attempt is audited in submission_notifications via db/submission-notifications.js.
 * Designed to run fire-and-forget — never blocks the calling request lifecycle.
 *
 * Provider integration stays as a thin fetch() branch driven by env vars so we
 * don't pull a SendGrid/WhatsApp SDK just for this scope.
 *
 * Does NOT own: HTTP routing, DB schema, ingestion timing.
 */

const { recordNotification, listBySubmissionId } = require('../db/submission-notifications');

const CONFIRM_CHANNELS = ['email', 'whatsapp'];
const STATUS_UPDATE_CHANNELS = ['email_status_update', 'whatsapp_status_update'];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function retryWithBackoff(fn, attempts, delays) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn(i);
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) await sleep(delays[i]);
    }
  }
  throw lastErr;
}

function isUsableEmail(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.includes('@');
}

function isUsableWhatsApp(value) {
  return typeof value === 'string' && value.trim().length >= 6;
}

async function sendEmail(address, payload) {
  if (process.env.SENDGRID_API_KEY) {
    const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: address }] }],
        from: { email: process.env.SENDGRID_FROM || 'no-reply@amanzimzansi.app' },
        subject: payload.subject,
        content: [{ type: 'text/plain', value: payload.body }],
      }),
    });
    if (!res.ok) throw new Error(`SendGrid ${res.status}`);
    return;
  }
  console.log('[notify] would send email', {
    to: address,
    subject: payload.subject,
    body: payload.body,
  });
}

async function sendWhatsApp(number, payload) {
  if (process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID) {
    const res = await fetch(
      `https://graph.facebook.com/v18.0/${process.env.WHATSAPP_PHONE_ID}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: number,
          type: 'text',
          text: { body: payload.body },
        }),
      }
    );
    if (!res.ok) throw new Error(`WhatsApp ${res.status}`);
    return;
  }
  console.log('[notify] would send whatsapp', {
    to: number,
    body: payload.body,
  });
}

async function deliverAndAudit({ submissionId, baseChannel, contact, payload }) {
  const isEmail = baseChannel === 'email' || baseChannel === 'email_status_update';
  try {
    await retryWithBackoff(
      () => (isEmail ? sendEmail(contact, payload) : sendWhatsApp(contact, payload)),
      3,
      [1000, 4000, 16000]
    );
    try {
      await recordNotification({
        submissionId,
        channel: baseChannel,
        contact,
        status: 'sent',
        sentAt: new Date().toISOString(),
        error: null,
      });
    } catch (auditErr) {
      console.warn('[notify] audit insert after sent delivery failed:', auditErr.message);
    }
    console.log(`[notify] ${baseChannel} sent`, { submissionId });
  } catch (err) {
    try {
      await recordNotification({
        submissionId,
        channel: baseChannel,
        contact,
        status: 'failed',
        sentAt: null,
        error: err.message,
      });
    } catch (auditErr) {
      console.warn('[notify] audit insert after failed delivery threw too:', auditErr.message);
    }
    console.warn(`[notify] ${baseChannel} failed after retries`, {
      submissionId,
      error: err.message,
    });
  }
}

async function notifySubmitter(submission, contact) {
  const submissionId = submission.external_id;
  const email = isUsableEmail(contact?.email) ? contact.email.trim() : null;
  const whatsapp = isUsableWhatsApp(contact?.whatsapp) ? contact.whatsapp.trim() : null;

  const subject = 'AmanziMzansi — fault report received';
  const confirmationLines = [
    `We received your fault report for ${submission.suburb || 'your suburb'}.`,
    `Reference: ${submissionId}`,
    'You will get an update if the fault status changes.',
  ];
  const body = confirmationLines.join('\n');

  if (!email && !whatsapp) {
    for (const channel of CONFIRM_CHANNELS) {
      try {
        await recordNotification({
          submissionId,
          channel,
          contact: null,
          status: 'skipped_no_channel',
          sentAt: null,
          error: null,
        });
      } catch (err) {
        console.warn('[notify] skipped audit insert failed:', err.message);
      }
    }
    console.log('[notify] no contact channels provided — audit row recorded as skipped_no_channel', {
      submissionId,
    });
    return;
  }

  const deliveries = [];
  if (email) {
    deliveries.push(
      deliverAndAudit({
        submissionId,
        baseChannel: 'email',
        contact: email,
        payload: { subject, body },
      })
    );
  }
  if (whatsapp) {
    deliveries.push(
      deliverAndAudit({
        submissionId,
        baseChannel: 'whatsapp',
        contact: whatsapp,
        payload: { body },
      })
    );
  }
  await Promise.all(deliveries);
}

async function notifyStatusUpdate(submissionIds, newStatus) {
  if (!Array.isArray(submissionIds) || submissionIds.length === 0) return;
  for (const submissionId of submissionIds) {
    let prior;
    try {
      prior = await listBySubmissionId(submissionId);
    } catch (err) {
      console.warn('[notify] listBySubmissionId failed:', err.message);
      continue;
    }
    if (!prior || prior.length === 0) {
      continue;
    }

    const priorEmail = prior.find((r) => r.channel === 'email' && r.contact && r.status === 'sent');
    const priorWhatsApp = prior.find((r) => r.channel === 'whatsapp' && r.contact && r.status === 'sent');
    if (!priorEmail && !priorWhatsApp) continue;

    const subject = `AmanziMzansi — fault ${newStatus}`;
    const updateLines = [
      `Your fault report (${submissionId}) is now marked ${newStatus}.`,
      'Thanks for reporting — this helps hold Johannesburg Water to account.',
    ];
    const body = updateLines.join('\n');

    const deliveries = [];
    if (priorEmail) {
      deliveries.push(
        deliverAndAudit({
          submissionId,
          baseChannel: STATUS_UPDATE_CHANNELS[0],
          contact: priorEmail.contact,
          payload: { subject, body },
        })
      );
    }
    if (priorWhatsApp) {
      deliveries.push(
        deliverAndAudit({
          submissionId,
          baseChannel: STATUS_UPDATE_CHANNELS[1],
          contact: priorWhatsApp.contact,
          payload: { body },
        })
      );
    }
    await Promise.all(deliveries);
  }
}

module.exports = { notifySubmitter, notifyStatusUpdate };
