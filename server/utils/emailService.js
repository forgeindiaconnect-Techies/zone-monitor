const nodemailer = require('nodemailer');

const normalizeEnvValue = (value, fallback = '') => {
  if (value === undefined || value === null) return fallback;
  return String(value).replace(/^['"]|['"]$/g, '').trim() || fallback;
};

const toPlainText = (htmlBody = '') =>
  String(htmlBody)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const getEmailConfig = () => {
  const senderEmail = normalizeEnvValue(
    process.env.BREVO_SENDER_EMAIL || process.env.SMTP_USER,
    'forgeindiaconnectfic@gmail.com'
  );
  const senderName = normalizeEnvValue(process.env.BREVO_SENDER_NAME, 'ForgeIndiaConnect');
  const brevoApiKey = normalizeEnvValue(process.env.BREVO_API_KEY, '');
  const smtpHost = normalizeEnvValue(process.env.SMTP_HOST, 'smtp.gmail.com');
  const smtpPort = parseInt(normalizeEnvValue(process.env.SMTP_PORT, '465'), 10) || 465;
  const smtpUser = normalizeEnvValue(process.env.SMTP_USER, 'forgeindiaconnectfic@gmail.com');
  const smtpPass = normalizeEnvValue(process.env.SMTP_PASS, '').replace(/\s+/g, '');

  return {
    senderEmail,
    senderName,
    brevoApiKey,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
  };
};

const trySendViaBrevo = async ({ to, subject, htmlBody, textBody, config }) => {
  if (!config.brevoApiKey) {
    return { sent: false, skipped: true, error: 'BREVO_API_KEY is not configured.' };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': config.brevoApiKey,
      },
      body: JSON.stringify({
        sender: { name: config.senderName, email: config.senderEmail },
        to: [{ email: to }],
        subject,
        htmlContent: htmlBody,
        textContent: textBody,
        replyTo: { name: config.senderName, email: config.senderEmail },
      }),
    });

    const resData = await response.json().catch(() => ({}));
    if (response.ok) {
      console.log(
        `⚡ Brevo API accepted email to ${to} (${subject}). MessageId: ${resData.messageId || 'OK'}`
      );
      return {
        sent: true,
        provider: 'brevo',
        messageId: resData.messageId || null,
      };
    }

    const reason = resData?.message || resData?.code || `HTTP ${response.status}`;
    console.warn(`⚠️ Brevo API rejected email (${response.status}):`, resData);
    const ipHint =
      response.status === 401 && /ip/i.test(String(reason))
        ? ' Authorize the backend server outbound IP in Brevo (Security -> Authorized IPs), or disable IP restriction if using dynamic IPs.'
        : '';
    return {
      sent: false,
      provider: 'brevo',
      status: response.status,
      error: `Brevo (${response.status}): ${reason}.${ipHint}`.trim(),
    };
  } catch (brevoErr) {
    const reason = brevoErr?.name === 'AbortError' ? 'Request timed out' : brevoErr.message;
    console.warn(`⚠️ Brevo API delivery error (${reason}). Falling back to SMTP...`);
    return {
      sent: false,
      provider: 'brevo',
      error: `Brevo network error: ${reason}`,
    };
  } finally {
    clearTimeout(timeoutId);
  }
};

const trySendViaSmtpPort = async ({ to, subject, htmlBody, textBody, config, port }) => {
  const transporter = nodemailer.createTransport({
    host: config.smtpHost,
    port,
    secure: port === 465,
    auth: {
      user: config.smtpUser,
      pass: config.smtpPass,
    },
    tls: {
      rejectUnauthorized: false,
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
  });

  const info = await transporter.sendMail({
    from: `"${config.senderName}" <${config.senderEmail || config.smtpUser}>`,
    to,
    replyTo: `"${config.senderName}" <${config.senderEmail}>`,
    subject,
    text: textBody,
    html: htmlBody,
  });

  return info;
};

const sendEmailWithDetails = async (to, subject, htmlBody) => {
  const recipient = String(to || '').trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return {
      sent: false,
      provider: null,
      error: 'Invalid or missing recipient email address.',
      details: [],
    };
  }

  const config = getEmailConfig();
  const textBody = toPlainText(htmlBody);
  const errors = [];

  // 1. Primary Attempt: Direct Brevo REST API
  const brevoResult = await trySendViaBrevo({
    to: recipient,
    subject,
    htmlBody,
    textBody,
    config,
  });
  if (brevoResult.sent) {
    return brevoResult;
  }
  if (!brevoResult.skipped && brevoResult.error) {
    errors.push(brevoResult.error);
  }

  // 2. Fallback Attempt: Nodemailer SMTP (configured port, plus 587 STARTTLS fallback if 465 is blocked)
  if (config.smtpUser && config.smtpPass) {
    const candidatePorts =
      config.smtpHost.includes('gmail.com') && config.smtpPort !== 587
        ? [config.smtpPort, 587]
        : [config.smtpPort];

    for (const port of candidatePorts) {
      try {
        const info = await trySendViaSmtpPort({
          to: recipient,
          subject,
          htmlBody,
          textBody,
          config,
          port,
        });
        console.log(`📧 SMTP (${config.smtpHost}:${port}) accepted email to ${recipient}. MessageId: ${info.messageId}`);
        return {
          sent: true,
          provider: `smtp:${port}`,
          messageId: info.messageId || null,
        };
      } catch (smtpErr) {
        const msg = smtpErr?.response || smtpErr?.message || 'SMTP error';
        errors.push(`SMTP(${config.smtpHost}:${port}): ${msg}`);
        console.warn(`⚠️ SMTP(${config.smtpHost}:${port}) failed: ${msg}`);
      }
    }
  } else {
    errors.push('SMTP credentials are not configured.');
  }

  console.error(`❌ Email delivery failed for ${recipient}:`, errors.join(' | '));
  return {
    sent: false,
    provider: null,
    error: errors.join(' | ') || 'All email delivery providers failed.',
    details: errors,
  };
};

const sendEmail = async (to, subject, htmlBody) => {
  const result = await sendEmailWithDetails(to, subject, htmlBody);
  return Boolean(result.sent);
};

const checkEmailServiceHealth = async () => {
  const config = getEmailConfig();
  const senderDomain = config.senderEmail.includes('@') ? config.senderEmail.split('@')[1].toLowerCase() : '';
  const isFreeWebmailSender = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com'].includes(senderDomain);

  const report = {
    senderEmail: config.senderEmail,
    senderName: config.senderName,
    isFreeWebmailSender,
    outboundIp: null,
    brevoConfigured: Boolean(config.brevoApiKey),
    brevoAccountValid: null,
    brevoSenderVerified: null,
    brevoError: null,
    smtpConfigured: Boolean(config.smtpUser && config.smtpPass),
    smtpHost: config.smtpHost,
    smtpPort: config.smtpPort,
    smtpVerified: null,
    smtpError: null,
    warnings: [],
  };

  try {
    const ipCtrl = new AbortController();
    const ipTimer = setTimeout(() => ipCtrl.abort(), 3000);
    const ipRes = await fetch('https://api.ipify.org?format=json', { signal: ipCtrl.signal });
    clearTimeout(ipTimer);
    if (ipRes.ok) {
      const ipJson = await ipRes.json().catch(() => ({}));
      report.outboundIp = ipJson.ip || null;
    }
  } catch (e) {}

  if (isFreeWebmailSender) {
    report.warnings.push(
      `Sender address uses a public domain (${senderDomain}). Third-party API relays like Brevo cannot pass ${senderDomain} DMARC/SPF alignment; verify a custom domain with SPF/DKIM/DMARC or ensure direct Gmail SMTP succeeds.`
    );
  }

  if (config.brevoApiKey) {
    try {
      const [acctRes, sendersRes] = await Promise.all([
        fetch('https://api.brevo.com/v3/account', {
          headers: { accept: 'application/json', 'api-key': config.brevoApiKey },
        }),
        fetch('https://api.brevo.com/v3/senders', {
          headers: { accept: 'application/json', 'api-key': config.brevoApiKey },
        }),
      ]);

      if (acctRes.ok) {
        report.brevoAccountValid = true;
      } else {
        const acctErr = await acctRes.json().catch(() => ({}));
        report.brevoAccountValid = false;
        report.brevoError = `Brevo (${acctRes.status}): ${acctErr?.message || acctErr?.code || 'Unauthorized'}`;
      }

      if (sendersRes.ok) {
        const sendersData = await sendersRes.json().catch(() => ({}));
        const senders = Array.isArray(sendersData.senders) ? sendersData.senders : [];
        const match = senders.find(
          (s) => String(s.email || '').toLowerCase() === config.senderEmail.toLowerCase()
        );
        report.brevoSenderVerified = Boolean(match && match.active !== false);
        if (!match) {
          report.warnings.push(`Sender ${config.senderEmail} was not found in Brevo verified senders.`);
        }
      }
    } catch (err) {
      report.brevoAccountValid = false;
      report.brevoError = err.message;
    }
  }

  if (config.smtpUser && config.smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: config.smtpPort === 465,
        auth: { user: config.smtpUser, pass: config.smtpPass },
        tls: { rejectUnauthorized: false },
        connectionTimeout: 8000,
      });
      await transporter.verify();
      report.smtpVerified = true;
    } catch (err) {
      report.smtpVerified = false;
      report.smtpError = err?.response || err?.message || 'SMTP verification failed';
    }
  }

  return report;
};

const buildPreBookingInvitationPayload = ({
  visitorName,
  email,
  registrationLink,
  expiryDate,
  companyName,
  purpose,
  visitDate,
  visitTime,
  branch,
}) => {
  const appName = companyName || 'FIC Visitor Management';
  const subject = `Complete Your Registration - ${appName}`;
  const detailRows = [
    visitDate ? `<p style="margin: 4px 0; font-size: 13px; color: #334155;"><strong>Visit Date:</strong> ${visitDate}${visitTime ? ` (${visitTime})` : ''}</p>` : '',
    purpose ? `<p style="margin: 4px 0; font-size: 13px; color: #334155;"><strong>Purpose:</strong> ${purpose}</p>` : '',
    branch ? `<p style="margin: 4px 0; font-size: 13px; color: #334155;"><strong>Branch / Location:</strong> ${branch}</p>` : '',
  ].filter(Boolean).join('');

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
      <div style="background-color: #0f172a; color: white; padding: 16px 24px; border-radius: 8px 8px 0 0; text-align: center;">
        <h2 style="margin: 0; font-size: 20px;">${appName}</h2>
      </div>
      <div style="padding: 24px; background-color: #ffffff;">
        <p style="font-size: 16px; color: #1e293b;">Hello <strong>${visitorName || 'Valued Visitor'}</strong>,</p>
        <p style="font-size: 14px; color: #475569; line-height: 1.6;">Your pre-booking invitation has been created. Please complete your registration using the secure link below.</p>
        ${detailRows ? `<div style="background-color: #f8fafc; border: 1px solid #e2e8f0; padding: 12px 16px; border-radius: 8px; margin: 16px 0;">${detailRows}</div>` : ''}
        
        <div style="text-align: center; margin: 30px 0;">
          <a href="${registrationLink}" target="_blank" style="background-color: #4f46e5; color: #ffffff; padding: 12px 28px; text-decoration: none; font-weight: bold; border-radius: 6px; display: inline-block; font-size: 14px;">Complete Registration</a>
        </div>
        
        <p style="font-size: 12px; color: #64748b;">Or copy and paste this link into your browser:</p>
        <p style="font-size: 12px; color: #4f46e5; word-break: break-all;"><a href="${registrationLink}">${registrationLink}</a></p>

        <p style="font-size: 13px; color: #b45309; background-color: #fef3c7; padding: 10px 14px; border-radius: 6px; border-left: 4px solid #f59e0b;">
          ⏳ This registration link is valid until <strong>${expiryDate}</strong>.
        </p>
        <p style="font-size: 14px; color: #475569;">After completing your registration, your Visitor Pass will be generated automatically.</p>
        
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="font-size: 14px; color: #1e293b; margin: 0;">Thank You,<br/><strong>${appName}</strong></p>
      </div>
    </div>
  `;

  return { email, subject, htmlBody };
};

const sendPreBookingInvitationWithDetails = async (params) => {
  if (!params?.email || !params?.registrationLink) {
    return {
      sent: false,
      provider: null,
      error: 'Visitor email address or registration link is missing.',
      details: [],
    };
  }
  const { email, subject, htmlBody } = buildPreBookingInvitationPayload(params);
  return await sendEmailWithDetails(email, subject, htmlBody);
};

const sendPreBookingInvitation = async (params) => {
  const result = await sendPreBookingInvitationWithDetails(params);
  return Boolean(result.sent);
};

const sendRegistrationConfirmation = async ({ visitorName, email, passUrl, bookingId, companyName }) => {
  const appName = companyName || 'FIC Visitor Management';
  const subject = `Your Visit Has Been Approved - Booking ID: ${bookingId}`;
  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
      <div style="background-color: #16a34a; color: white; padding: 16px 24px; border-radius: 8px 8px 0 0; text-align: center;">
        <h2 style="margin: 0; font-size: 20px;">✅ Registration Complete</h2>
      </div>
      <div style="padding: 24px; background-color: #ffffff;">
        <p style="font-size: 16px; color: #1e293b;">Hello <strong>${visitorName}</strong>,</p>
        <p style="font-size: 14px; color: #475569;">Your registration has been completed successfully and your Visitor Pass has been generated.</p>
        <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 16px; border-radius: 8px; margin: 20px 0;">
          <p style="margin: 4px 0; font-size: 14px;"><strong>Booking ID:</strong> ${bookingId}</p>
        </div>
        <div style="text-align: center; margin: 24px 0;">
          <a href="${passUrl}" target="_blank" style="background-color: #0f172a; color: #ffffff; padding: 12px 24px; text-decoration: none; font-weight: bold; border-radius: 6px; display: inline-block;">View Visitor Pass & QR Code</a>
        </div>
        <p style="font-size: 13px; color: #64748b;">Please show your QR Pass at the security gate upon arrival.</p>
        <p style="font-size: 14px; color: #1e293b; margin-top: 24px;">Thank You,<br/><strong>${appName}</strong></p>
      </div>
    </div>
  `;
  return await sendEmail(email, subject, htmlBody);
};

const sendVisitorInvitationEmail = async ({ visitorName, email, companyName, purposeOfVisit, visitDate, visitTime, branch, numberOfVisitors, qrUrl, invitationUrl }) => {
  const subject = "Visitor Invitation";
  const htmlContent = `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
    <h2 style="text-align: center;">FIC VMS</h2>
    <h3>Visitor Invitation</h3>
    <p>Hello <strong>${visitorName}</strong>,</p>
    <p>Your visitor invitation has been created successfully.</p>
    <div style="background: #f5f5f5; padding: 20px; border-radius: 10px;">
      <p><strong>Visitor Name:</strong> ${visitorName}</p>
      <p><strong>Company:</strong> ${companyName || "Not provided"}</p>
      <p><strong>Purpose:</strong> ${purposeOfVisit || "Not provided"}</p>
      <p><strong>Date:</strong> ${visitDate}</p>
      <p><strong>Time:</strong> ${visitTime}</p>
      <p><strong>Branch:</strong> ${branch}</p>
      <p><strong>Visitors:</strong> ${numberOfVisitors || 1}</p>
    </div>
    <div style="text-align: center; margin: 30px 0;">
      <p><strong>Scan this QR code to view your invitation</strong></p>
      <img src="${qrUrl}" alt="Visitor Invitation QR Code" width="250" style="display: block; margin: 20px auto;" />
      <a href="${invitationUrl}" style="display: inline-block; padding: 12px 24px; background: #2563eb; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold;">
        View Invitation
      </a>
    </div>
    <p style="text-align: center; color: #777;">This invitation is valid for 24 hours.</p>
  </div>
  `;
  return await sendEmail(email, subject, htmlContent);
};

const EmailTemplates = {
  welcome: (companyName, adminName) => ({
    subject: 'Welcome to Zone Monitor Visitor Management System',
    body: `<h2>Welcome, ${adminName}!</h2>`
  })
};

const sendPreBookingRequestReceived = async ({ visitorName, email }) => {
  const subject = "Pre-Booking Request Received";
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
      <p style="font-size: 16px;">Hello <strong>${visitorName}</strong>,</p>
      <p style="font-size: 14px; color: #475569;">Your pre-booking request has been received and is currently waiting for approval.</p>
    </div>
  `;
  return await sendEmail(email, subject, htmlContent);
};

const sendApprovalEmail = async (preBooking) => {
  try {
    const rawFrontendUrl = process.env.FRONTEND_URL || 'https://zone-monitor.vercel.app';
    const frontendUrl = String(rawFrontendUrl).replace(/[\r\n\t]/g, '').trim().replace(/\/+$/, '');
    const passUrl = `${frontendUrl}/pass/${preBooking.visitorId || preBooking.visitId || preBooking._id}`;

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
        <h2>Visitor Booking Approved</h2>
        <p>Hello <strong>${preBooking.fullName || preBooking.visitorName}</strong>,</p>
        <p>Your visitor booking has been approved.</p>
        
        <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 16px; border-radius: 8px; margin: 20px 0;">
          <p>
            <strong>Visitor ID:</strong>
            ${preBooking.visitorId || preBooking.visitId}
          </p>
          <p>
            <strong>Visit Date:</strong>
            ${new Date(preBooking.visitDate).toLocaleDateString()}
          </p>
          <p>
            <strong>Expected Time:</strong>
            ${preBooking.expectedTime || preBooking.expectedArrivalTime}
          </p>
          <p>
            <strong>Host:</strong>
            ${preBooking.hostEmployee || preBooking.hostName || "N/A"}
          </p>
          <p>
            <strong>Purpose:</strong>
            ${preBooking.visitPurpose || preBooking.purpose || "N/A"}
          </p>
          <p>
            <strong>Status:</strong>
            <span style="color:#16a34a;font-weight:bold;">
              APPROVED
            </span>
          </p>
        </div>

        <p>
          Your visitor pass is now ready.
          Click the button below to view your pass.
        </p>

        <div style="text-align:center;margin:30px 0;">
          <a
            href="${passUrl}"
            style="
              display:inline-block;
              background:#312e81;
              color:white;
              padding:14px 28px;
              text-decoration:none;
              border-radius:8px;
              font-weight:bold;
            "
          >
            VIEW VISITOR PASS
          </a>
        </div>

        <p style="
          color:#64748b;
          font-size:13px;
        ">
          Please show your visitor pass to Security when
          you arrive at the office.
        </p>
      </div>
    `;

    const subject = "Your FIC VMS Visit Has Been Approved";
    return await sendEmail(preBooking.email, subject, htmlContent);
  } catch (error) {
    console.error("Approval email error:", error);
    return false;
  }
};

const sendRejectionEmail = async ({ visitorName, email }) => {
  const subject = "Your pre-booking request has been rejected";
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
      <p style="font-size: 16px;">Hello <strong>${visitorName}</strong>,</p>
      <p style="font-size: 14px; color: #475569;">Your pre-booking request has been rejected.</p>
    </div>
  `;
  return await sendEmail(email, subject, htmlContent);
};

module.exports = {
  sendEmail,
  sendEmailWithDetails,
  checkEmailServiceHealth,
  sendPreBookingInvitation,
  sendPreBookingInvitationWithDetails,
  sendRegistrationConfirmation,
  sendVisitorInvitationEmail,
  sendPreBookingRequestReceived,
  sendApprovalEmail,
  sendRejectionEmail,
  EmailTemplates
};
