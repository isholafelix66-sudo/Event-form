import React, { useState, useEffect } from 'react';
import { EventForm, FormResponse, EmailLog, SMTPSettings } from '../types';
import { dbService, DEFAULT_SMTP_SETTINGS, getAuthHeaders, parseApiJson } from '../services/db';
import { useToast } from '../context/ToastContext';
import {
  Mail,
  Send,
  Settings,
  CheckCircle2,
  AlertCircle,
  Clock,
  Sparkles,
  ShieldCheck,
  FileText,
  Users,
  Eye,
  EyeOff,
  Smartphone,
  Monitor,
  Calendar,
  MapPin,
  User,
  Flame,
  Zap,
  RefreshCw,
  Trash2,
  Download,
} from 'lucide-react';

const SMTP_ACCEPTANCE_NOTE =
  'Accepted by outgoing SMTP server for delivery (final inbox placement depends on recipient mail provider).';

type CanonicalEmailStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED' | 'PARTIALLY SENT';

const normalizeEmailStatus = (raw?: string): CanonicalEmailStatus => {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'SENT') return 'SENT';
  if (s === 'PARTIALLY SENT') return 'PARTIALLY SENT';
  if (s === 'PROCESSING') return 'PROCESSING';
  if (s === 'PENDING' || s === 'QUEUED') return 'PENDING';
  return 'FAILED';
};

const upsertEmailLogList = (prev: EmailLog[], incoming: EmailLog): EmailLog[] => {
  const filtered = prev.filter((item) => item.id !== incoming.id);
  return [incoming, ...filtered].sort(
    (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
  );
};

export interface EmailCentreProps {
  initialFormId?: string | null;
  initialTemplate?: string | null;
  ownerId?: string;
  ownerEmail?: string;
  isUniversalAdmin?: boolean;
}

const isLightHex = (hex?: string): boolean => {
  if (!hex) return false;
  const cleaned = hex.replace('#', '').trim();
  if (cleaned.length !== 6) return false;
  const r = parseInt(cleaned.substring(0, 2), 16);
  const g = parseInt(cleaned.substring(2, 4), 16);
  const b = parseInt(cleaned.substring(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.65;
};

const formatEventDateLabel = (eventDate?: string): string => {
  if (!eventDate) return 'Schedule to be announced';
  const d = new Date(eventDate);
  if (isNaN(d.getTime())) return eventDate;
  return d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
};

const summarizeEventDescription = (description?: string): string => {
  if (!description || !description.trim()) return '';
  const clean = description.replace(/\s+/g, ' ').trim();
  if (clean.length <= 220) return clean;
  return `${clean.slice(0, 217).trim()}...`;
};

const buildEventTemplateContent = (
  type: string,
  targetForm?: EventForm | null
): { subject: string; body: string } => {
  const eventName = targetForm?.title?.trim() || '{{event_title}}';
  const descExcerpt = summarizeEventDescription(targetForm?.description);
  const confirmationNote = targetForm?.confirmationMessage?.trim();

  if (type === 'reminder_2days') {
    return {
      subject: `2 Days Left: ${eventName} – Arrival & Check-In Details`,
      body: `Dear {{name}},\n\nYour event, {{event_title}}, is two days away. We are looking forward to welcoming you.\n\nEvent Schedule & Location:\n- Date & Time: {{event_date}}\n- Venue: {{event_location}}\n- Your Pass Reference: {{reference}}\n\nArrival & Check-In Checklist:\n1. Fast-Track Check-In: Please have your Reference Code ({{reference}}) or Digital QR Pass ready on your phone at the entrance desk.\n2. Family & Dependent Passes: If children or dependents are registered under your code, please ensure they arrive with you or have their pass codes ready.\n3. Arrive Early: Doors open 45 minutes prior to the start time.\n4. Venue & Parking: On-site stewards at {{event_location}} will direct parking and seating.\n\nWe look forward to seeing you there.\n\nWarm regards,\n${eventName} Organizing Team`,
    };
  }

  if (type === 'reminder_1day') {
    return {
      subject: `Tomorrow: Final Details for ${eventName}`,
      body: `Dear {{name}},\n\nThis is a reminder that {{event_title}} begins tomorrow. Your registration is confirmed and your pass is active.\n\nEvent Details:\n- Date & Time: {{event_date}}\n- Venue: {{event_location}}\n- Your Pass Reference: {{reference}}\n\nChecklist for Tomorrow:\n- Keep your Pass Reference ({{reference}}) handy for quick check-in at the desk.\n- Doors open 45 minutes prior to start time so you can get seated comfortably.\n- Dedicated family check-in desks will be open when doors open.\n- On-site parking is available at {{event_location}}.\n\nSee you tomorrow at {{event_location}}.\n\nBest regards,\n${eventName} Organizing Team`,
    };
  }

  if (type === 'reminder_dday') {
    return {
      subject: `Today: Welcome to ${eventName}`,
      body: `Dear {{name}},\n\n{{event_title}} takes place today, and our check-in desks are ready to welcome you.\n\nYour Access Pass:\n- Reference Code: {{reference}}\n- Venue: {{event_location}}\n- Schedule: {{event_date}}\n\nArrival Instructions:\n- Arrive a few minutes early for smooth check-in.\n- Present your Reference Code ({{reference}}) or QR code to a check-in officer at the main desk.\n- Our welcoming team is available on-site if you need any assistance.\n\nTravel safely and enjoy the event.\n\nWarm regards,\n${eventName} Team`,
    };
  }

  if (type === 'reminder') {
    return {
      subject: `Event Reminder: ${eventName} is Coming Up`,
      body: [
        `Hello {{name}},`,
        ``,
        `This is a reminder that {{event_title}} is scheduled for {{event_date}} at {{event_location}}.`,
        descExcerpt ? `\nAbout this event:\n${descExcerpt}` : '',
        ``,
        `Your Pass Reference: {{reference}}`,
        ``,
        `Please have your reference code or digital QR ticket ready at check-in for smooth entry.`,
        ``,
        `Warm regards,`,
        `${eventName} Organizing Team`,
      ]
        .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
        .join('\n'),
    };
  }

  if (type === 'directions') {
    return {
      subject: `Venue & Check-In Guide: ${eventName}`,
      body: [
        `Dear {{name}},`,
        ``,
        `Here are your arrival and venue details for {{event_title}}.`,
        ``,
        `📅 Schedule: {{event_date}}`,
        `📍 Venue: {{event_location}}`,
        `🎟️ Reference Code: {{reference}}`,
        descExcerpt ? `\nEvent Notes:\n${descExcerpt}` : '',
        ``,
        `Upon arrival at {{event_location}}, follow the check-in signage and present your QR pass or reference code at the registration desk.`,
        ``,
        `We look forward to seeing you there!`,
        `${eventName} Team`,
      ]
        .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
        .join('\n'),
    };
  }

  if (type === 'thankyou') {
    return {
      subject: `Thank You for Attending ${eventName}`,
      body: [
        `Dear {{name}},`,
        ``,
        `Thank you for joining us at {{event_title}} (${targetForm?.eventLocation ? targetForm.eventLocation : '{{event_location}}'})!`,
        ``,
        `Your registered pass reference was {{reference}}. We appreciate your participation and hope the experience was valuable.`,
        ``,
        `Stay connected for upcoming events and announcements.`,
        ``,
        `Best regards,`,
        `${eventName} Organizing Team`,
      ].join('\n'),
    };
  }

  // Default: Event-tailored Registration Confirmation & Pass
  return {
    subject: `Registration Confirmed: ${eventName}`,
    body: [
      `Dear {{name}},`,
      ``,
      confirmationNote ||
        `Your registration for {{event_title}} is confirmed! Your pass reference is {{reference}}.`,
      ``,
      `📅 Date & Time: {{event_date}}`,
      `📍 Venue: {{event_location}}`,
      `🎟️ Pass Reference: {{reference}}`,
      descExcerpt ? `\nEvent Overview:\n${descExcerpt}` : '',
      ``,
      `Please present your reference code or digital QR ticket at the check-in desk upon arrival.`,
      ``,
      `Best regards,`,
      `${eventName} Organizing Team`,
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n'),
  };
};

export const EmailCentre: React.FC<EmailCentreProps> = ({
  initialFormId = null,
  initialTemplate = null,
  ownerId,
  ownerEmail = '',
  isUniversalAdmin = false,
}) => {
  const { showToast } = useToast();
  const smtpOwnerId = isUniversalAdmin ? 'admin-1' : ownerId;
  const [forms, setForms] = useState<EventForm[]>([]);
  const [responses, setResponses] = useState<FormResponse[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);
  const [smtpSettings, setSmtpSettings] = useState<SMTPSettings>({
    ...DEFAULT_SMTP_SETTINGS,
  });

  // Composer state
  const [recipientAudience, setRecipientAudience] = useState<'all' | 'form_specific' | 'unattended'>('form_specific');
  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string>('confirmation');
  const [subject, setSubject] = useState('Registration Confirmed: {{event_title}}');
  const [body, setBody] = useState(
    'Dear {{name}},\n\nYour registration for {{event_title}} is confirmed! Your pass reference is {{reference}}.\n\n📅 Date & Time: {{event_date}}\n📍 Venue: {{event_location}}\n\nPlease present your digital QR pass at the check-in desk upon arrival.\n\nBest regards,\nEvent Organizing Team'
  );
  const [sending, setSending] = useState(false);
  const [testEmailSending, setTestEmailSending] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<'verified' | 'unverified' | 'failed' | 'testing'>('unverified');
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Settings & Preview tab state
  const [activeTab, setActiveTab] = useState<'compose' | 'logs' | 'smtp'>('compose');
  const [smtpSaved, setSmtpSaved] = useState(false);
  const [smtpSaving, setSmtpSaving] = useState(false);
  const [smtpRemoving, setSmtpRemoving] = useState(false);
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [smtpFeedback, setSmtpFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showPreview, setShowPreview] = useState(true);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [autoSending, setAutoSending] = useState(false);
  const [autoMonitorActive, setAutoMonitorActive] = useState(true);
  const [logFilter, setLogFilter] = useState<'all' | 'sent' | 'pending' | 'failed'>('all');

  const predictReminderStage = (eventDateStr?: string): 'reminder_2days' | 'reminder_1day' | 'reminder_dday' => {
    if (!eventDateStr) return 'reminder_2days';
    const target = new Date(eventDateStr).getTime();
    if (isNaN(target)) return 'reminder_2days';
    const now = Date.now();
    const diffHours = (target - now) / (1000 * 60 * 60);

    if (diffHours > 36) {
      return 'reminder_2days';
    } else if (diffHours > 12) {
      return 'reminder_1day';
    } else {
      return 'reminder_dday';
    }
  };

  const applyTemplateToComposer = (
    type: string,
    overrideFormId?: string | null,
    overrideForms?: EventForm[]
  ) => {
    const formsSource = overrideForms || forms;
    const activeFormId = overrideFormId !== undefined ? overrideFormId : selectedFormId;
    const currentForm = formsSource.find((f) => f.id === activeFormId) || formsSource[0] || null;
    const generated = buildEventTemplateContent(type, currentForm);
    setSelectedTemplateKey(type);
    setSubject(generated.subject);
    setBody(generated.body);
  };

  const handleSelectedFormChange = (newFormId: string) => {
    setSelectedFormId(newFormId);
    if (selectedTemplateKey !== 'custom') {
      applyTemplateToComposer(selectedTemplateKey, newFormId, forms);
    }
  };

  const handleAutoPredictAndSend = async (targetFormIdParam?: string) => {
    if (!isUniversalAdmin) return;
    const formIdToUse = targetFormIdParam || selectedFormId || forms[0]?.id;
    const targetForm = forms.find((f) => f.id === formIdToUse) || forms[0];
    if (!targetForm) {
      showToast('No active event form found to dispatch reminders for.', 'error');
      return;
    }

    const predictedStage = predictReminderStage(targetForm.eventDate);
    setSelectedFormId(targetForm.id);
    setRecipientAudience('form_specific');
    applyTemplateToComposer(predictedStage, targetForm.id, forms);

    const stageLabel =
      predictedStage === 'reminder_2days'
        ? '⏳ 2 Days to Go'
        : predictedStage === 'reminder_1day'
        ? '🔥 1 Day to Go'
        : '🎉 D-Day (Today)';

    const targetList = responses.filter((r) => r.formId === targetForm.id);
    if (targetList.length === 0) {
      showToast(`No registered attendees found for "${targetForm.title}".`, 'error');
      return;
    }

    setAutoSending(true);
    setStatusMessage(null);

    try {
      const formDateStr = formatEventDateLabel(targetForm.eventDate);
      const formLocationStr = targetForm.eventLocation || 'Venue details to follow';
      const formTitleStr = targetForm.title || 'Event';
      const templateContent = buildEventTemplateContent(predictedStage, targetForm);

      let successCount = 0;
      let queuedCount = 0;
      let skippedDuplicateCount = 0;
      let failedCount = 0;
      let lastError = '';
      const sentInBatch = new Set<string>();

      const isDuplicateSent = (recipientEmail: string, subjectToCheck: string, formIdToCheck?: string): boolean => {
        if (!recipientEmail || !subjectToCheck) return false;
        const cleanEmail = recipientEmail.trim().toLowerCase();
        const cleanSubject = subjectToCheck.trim().toLowerCase();
        const batchKey = `${cleanEmail}::${cleanSubject}`;
        if (sentInBatch.has(batchKey)) return true;

        return emailLogs.some((log) => {
          if (normalizeEmailStatus(log.status) !== 'SENT') return false;
          const sameEmail = log.recipientEmail ? log.recipientEmail.trim().toLowerCase() === cleanEmail : false;
          const sameSubject = log.subject ? log.subject.trim().toLowerCase() === cleanSubject : false;
          const sameForm = !formIdToCheck || !log.formId || log.formId === formIdToCheck;
          return sameEmail && sameSubject && sameForm;
        });
      };

      for (let i = 0; i < targetList.length; i++) {
        const resp = targetList[i];
        if (!resp.email) continue;

        const personalizedSubject = templateContent.subject
          .replace(/{{name}}/g, resp.fullName || 'Delegate')
          .replace(/{{event_title}}/g, resp.formTitle || formTitleStr)
          .replace(/{{reference}}/g, resp.reference || '')
          .replace(/{{event_date}}/g, formDateStr)
          .replace(/{{event_location}}/g, formLocationStr);

        if (isDuplicateSent(resp.email, personalizedSubject, targetForm.id)) {
          skippedDuplicateCount++;
          continue;
        }

        if (i > 0) {
          await new Promise((r) => setTimeout(r, 200));
        }

        const personalizedBody = templateContent.body
          .replace(/{{name}}/g, resp.fullName || 'Delegate')
          .replace(/{{event_title}}/g, resp.formTitle || formTitleStr)
          .replace(/{{reference}}/g, resp.reference || '')
          .replace(/{{event_date}}/g, formDateStr)
          .replace(/{{event_location}}/g, formLocationStr);

        const htmlContent = `
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f8fafc;padding:20px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
            <tr>
              <td align="center">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                  <tr>
                    <td style="padding:20px 24px;border-bottom:3px solid #65a30d;background-color:#f8faf6;">
                      <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#4d7c0f;">Event Update &bull; ${stageLabel}</p>
                      <h2 style="margin:0;color:#0f172a;font-size:19px;line-height:1.35;">${personalizedSubject}</h2>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:24px;">
                      <p style="white-space:pre-line;color:#334155;font-size:14px;line-height:1.65;margin:0 0 20px 0;">${personalizedBody}</p>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f7fee7;border:1px solid #d9f99d;border-radius:10px;margin:0 0 20px 0;">
                        <tr>
                          <td style="padding:14px 16px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4d7c0f;margin-bottom:3px;">Check-In Pass Reference</div>
                            <div style="font-family:monospace;font-size:18px;font-weight:800;color:#365314;letter-spacing:1px;">${resp.reference}</div>
                            <div style="font-size:11px;color:#4d7c0f;margin-top:3px;">Present this reference code or your digital pass at the check-in desk.</div>
                          </td>
                        </tr>
                      </table>
                      <hr style="border:none;border-top:1px solid #e2e8f0;margin:18px 0 12px 0;" />
                      <p style="font-size:11px;color:#64748b;margin:0;text-align:center;">
                        You received this update because you are registered for ${resp.formTitle || formTitleStr} &bull; Reference: ${resp.reference}
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        `;

        try {
          const authHeaders = await getAuthHeaders();
          const resolvedAutoOwner = isUniversalAdmin
            ? targetForm.ownerId || smtpOwnerId || 'admin-1'
            : ownerId || targetForm.ownerId || 'admin-1';
          const canUseComposerCredentials =
            !isUniversalAdmin || resolvedAutoOwner === smtpOwnerId;

          const res = await fetch('/api/send-email', {
            method: 'POST',
            headers: authHeaders,
            credentials: 'include',
            body: JSON.stringify({
              formId: targetForm.id,
              formTitle: targetForm.title,
              ownerId: resolvedAutoOwner,
              recipientType: 'single',
              allowBackgroundRetry: true,
              ...(canUseComposerCredentials && smtpSettings.user
                ? {
                    host: smtpSettings.host,
                    port: smtpSettings.port,
                    user: smtpSettings.user,
                    ...(smtpSettings.pass ? { pass: smtpSettings.pass } : {}),
                    fromEmail: smtpSettings.fromEmail,
                    fromName: smtpSettings.fromName,
                  }
                : {}),
              to: resp.email,
              subject: personalizedSubject,
              text: `${personalizedBody}\n\nCheck-In Pass Reference: ${resp.reference}`,
              html: htmlContent,
            }),
          });

          const data = await parseApiJson(res);
          const serverStatus = normalizeEmailStatus(data?.status);

          if ((res.ok || res.status === 202) && data?.success) {
            if (serverStatus === 'PENDING' || serverStatus === 'PROCESSING') {
              queuedCount++;
            } else if (serverStatus === 'PARTIALLY SENT') {
              successCount++;
              failedCount++;
            } else {
              successCount++;
              sentInBatch.add(`${resp.email.trim().toLowerCase()}::${personalizedSubject.trim().toLowerCase()}`);
            }

            if (data.logId) {
              const mirroredLog = await dbService.addEmailLog(
                {
                  id: data.logId,
                  ownerId: resolvedAutoOwner,
                  subject: personalizedSubject,
                  recipientsCount: 1,
                  successCount: serverStatus === 'PENDING' ? 0 : 1,
                  failedCount: serverStatus === 'PARTIALLY SENT' ? 1 : 0,
                  formId: targetForm.id,
                  formTitle: targetForm.title,
                  status: serverStatus,
                  recipientType: 'single',
                  recipientEmail: resp.email,
                  acceptedRecipients: Array.isArray(data.accepted) ? data.accepted : [resp.email],
                  rejectedRecipients: Array.isArray(data.rejected) ? data.rejected : [],
                  messageId: data.messageId,
                  smtpResponse: data.smtpResponse,
                  acceptanceNote: data.acceptanceNote || SMTP_ACCEPTANCE_NOTE,
                  queueId: data.queueId,
                  sentAt: data.sentAt,
                  sender:
                    (canUseComposerCredentials ? smtpSettings.fromEmail || smtpSettings.user : '') ||
                    ownerEmail ||
                    'Configured Owner SMTP',
                },
                resolvedAutoOwner
              );
              setEmailLogs((prev) => upsertEmailLogList(prev, mirroredLog));
            }
          } else {
            failedCount++;
            lastError = data?.error || `SMTP delivery rejected (HTTP ${res.status})`;
            if (data?.logId) {
              const failedLog = await dbService.addEmailLog(
                {
                  id: data.logId,
                  ownerId: resolvedAutoOwner,
                  subject: personalizedSubject,
                  recipientsCount: 1,
                  failedCount: 1,
                  formId: targetForm.id,
                  formTitle: targetForm.title,
                  status: 'FAILED',
                  recipientType: 'single',
                  recipientEmail: resp.email,
                  rejectedRecipients: Array.isArray(data.rejected) ? data.rejected : [resp.email],
                  smtpResponse: data.smtpResponse,
                  errorMessage: lastError,
                  queueId: data.queueId,
                  sender:
                    (canUseComposerCredentials ? smtpSettings.fromEmail || smtpSettings.user : '') ||
                    ownerEmail ||
                    'Configured Owner SMTP',
                },
                resolvedAutoOwner
              );
              setEmailLogs((prev) => upsertEmailLogList(prev, failedLog));
            }
          }
        } catch (err: any) {
          failedCount++;
          lastError = err?.message || 'Network error';
        }
      }

      const refreshedLogs = await dbService.getEmailLogs(isUniversalAdmin ? undefined : ownerId).catch(() => null);
      if (refreshedLogs) setEmailLogs(refreshedLogs);

      if (failedCount === 0 && (successCount > 0 || queuedCount > 0 || skippedDuplicateCount > 0)) {
        const msg = `Dispatch Complete: ${successCount} accepted${queuedCount > 0 ? `, ${queuedCount} queued (PENDING)` : ''}${skippedDuplicateCount > 0 ? `, ${skippedDuplicateCount} duplicate(s) skipped` : ''}.`;
        setStatusMessage({ type: 'success', text: msg });
        showToast(msg, 'success');
      } else if (successCount > 0 || queuedCount > 0) {
        const msg = `Partial Dispatch: ${successCount} accepted${queuedCount > 0 ? `, ${queuedCount} queued` : ''}, ${failedCount} failed (${lastError || 'check delivery logs'}).`;
        setStatusMessage({ type: 'error', text: msg });
        showToast(msg, 'error');
      } else {
        throw new Error(lastError || 'Failed to deliver emails.');
      }
    } catch (err: any) {
      const errorMsg = err?.message || 'Failed to deliver automated email batch.';
      setStatusMessage({ type: 'error', text: errorMsg });
      showToast(errorMsg, 'error');
    } finally {
      setAutoSending(false);
    }
  };

  useEffect(() => {
    let initializedComposer = false;

    const unsubForms = dbService.subscribeForms((f) => {
      setForms(f);

      let targetFormId = initialFormId;
      const hash = window.location.hash;
      if (!targetFormId && hash.includes('form=')) {
        const match = hash.match(/form=([^&]+)/);
        if (match) targetFormId = decodeURIComponent(match[1]);
      }

      if (!targetFormId || !f.some((item) => item.id === targetFormId)) {
        if (isUniversalAdmin) {
          const worshipForm = f.find(
            (item) =>
              item.title?.toLowerCase().includes('worship') ||
              item.title?.toLowerCase().includes('encounter') ||
              item.slug?.toLowerCase().includes('worship') ||
              item.slug === 'event-5917'
          );
          targetFormId = worshipForm ? worshipForm.id : f[0]?.id || '';
        } else {
          targetFormId = f[0]?.id || '';
        }
      }

      setSelectedFormId((prev) =>
        prev && f.some((item) => item.id === prev) ? prev : targetFormId || ''
      );

      if (!initializedComposer && f.length > 0) {
        initializedComposer = true;
        let targetTemplate = initialTemplate;
        if (!targetTemplate && hash.includes('template=')) {
          const match = hash.match(/template=([^&]+)/);
          if (match) targetTemplate = decodeURIComponent(match[1]);
        }

        if (
          !isUniversalAdmin &&
          targetTemplate &&
          ['reminder_2days', 'reminder_1day', 'reminder_dday'].includes(targetTemplate)
        ) {
          targetTemplate = 'reminder';
        }

        applyTemplateToComposer(targetTemplate || 'confirmation', targetFormId || '', f);
      }
    }, ownerId);

    const unsubResponses = dbService.subscribeResponses((r) => {
      setResponses(r);
    }, undefined, ownerId);

    const unsubLogs = dbService.subscribeEmailLogs((l) => {
      setEmailLogs(l);
    }, isUniversalAdmin ? undefined : ownerId);

    Promise.all([
      dbService.getEmailLogs(isUniversalAdmin ? undefined : ownerId),
      dbService.getSMTPSettings(smtpOwnerId),
    ]).then(([l, smtp]) => {
      setEmailLogs(l);
      setSmtpSettings(smtp);
      if (smtp.user && (smtp.pass || smtp.hasPassword)) {
        setVerificationStatus('verified');
      } else {
        setVerificationStatus('unverified');
      }
    });

    return () => {
      unsubForms();
      unsubResponses();
      unsubLogs();
    };
  }, [initialFormId, initialTemplate, ownerId, smtpOwnerId, isUniversalAdmin]);

  const calculateTargetCount = (): number => {
    if (recipientAudience === 'all') {
      return responses.length;
    }
    if (recipientAudience === 'form_specific') {
      return responses.filter((r) => r.formId === selectedFormId).length;
    }
    if (recipientAudience === 'unattended') {
      return responses.filter((r) => !r.checkedIn).length;
    }
    return 0;
  };

  const handleSelectCountdownReminder = (
    type: 'reminder_2days' | 'reminder_1day' | 'reminder_dday'
  ) => {
    if (!isUniversalAdmin) return;
    const worshipForm = forms.find(
      (f) =>
        f.title?.toLowerCase().includes('worship') ||
        f.title?.toLowerCase().includes('encounter') ||
        f.slug?.toLowerCase().includes('worship')
    );
    const targetFormId = worshipForm ? worshipForm.id : selectedFormId || forms[0]?.id || '';
    if (targetFormId) {
      setSelectedFormId(targetFormId);
    }
    setRecipientAudience('form_specific');
    setActiveTab('compose');
    applyTemplateToComposer(type, targetFormId, forms);
    const label =
      type === 'reminder_2days'
        ? '⏳ 2 Days to Go'
        : type === 'reminder_1day'
        ? '🔥 1 Day to Go'
        : '🎉 D-Day (Today)';
    const formTitle = forms.find((f) => f.id === targetFormId)?.title || 'Event';
    showToast(`Loaded ${label} reminder preset for "${formTitle}"`, 'success');
  };

  const handleTemplateSelect = (type: string) => {
    applyTemplateToComposer(type, selectedFormId, forms);
    const activeForm = forms.find((f) => f.id === selectedFormId);
    if (activeForm) {
      showToast(`Tailored template loaded for "${activeForm.title}"`, 'info');
    }
  };

  // Resolve sample placeholder values for live preview
  const getSampleData = () => {
    const selectedForm = forms.find((f) => f.id === selectedFormId) || forms[0];
    const sampleResp =
      responses.find((r) => (selectedForm ? r.formId === selectedForm.id : true)) ||
      responses[0];

    return {
      name: sampleResp?.fullName || 'Jordan Taylor',
      email: sampleResp?.email || ownerEmail || 'attendee@example.com',
      event_title: selectedForm?.title || 'Your Event',
      reference: sampleResp?.reference || 'EVT-2026-0001',
      event_date: formatEventDateLabel(selectedForm?.eventDate),
      event_location: selectedForm?.eventLocation || 'Venue details to follow',
      themeColor: selectedForm?.themeColor || '#A3E635',
    };
  };

  const renderPreviewSubject = (subjText: string) => {
    const sample = getSampleData();
    return subjText
      .replace(/{{name}}/g, sample.name)
      .replace(/{{event_title}}/g, sample.event_title)
      .replace(/{{reference}}/g, sample.reference)
      .replace(/{{event_date}}/g, sample.event_date)
      .replace(/{{event_location}}/g, sample.event_location);
  };

  const renderPreviewBody = (bodyText: string) => {
    const sample = getSampleData();
    return bodyText
      .replace(/{{name}}/g, sample.name)
      .replace(/{{event_title}}/g, sample.event_title)
      .replace(/{{reference}}/g, sample.reference)
      .replace(/{{event_date}}/g, sample.event_date)
      .replace(/{{event_location}}/g, sample.event_location);
  };

  const getTargetResponses = (): FormResponse[] => {
    if (recipientAudience === 'all') return responses;
    if (recipientAudience === 'form_specific') return responses.filter((r) => r.formId === selectedFormId);
    if (recipientAudience === 'unattended') return responses.filter((r) => !r.checkedIn);
    return [];
  };

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetList = getTargetResponses();
    const count = targetList.length;

    if (count === 0) {
      showToast('No recipients match the selected audience filter.', 'error');
      return;
    }

    setSending(true);
    setStatusMessage(null);

    try {
      const selectedForm = forms.find((f) => f.id === selectedFormId);
      let successCount = 0;
      let queuedCount = 0;
      let skippedDuplicateCount = 0;
      let failedCount = 0;
      let lastError = '';
      const sentInBatch = new Set<string>();

      const isDuplicateSent = (recipientEmail: string, subjectToCheck: string, formIdToCheck?: string): boolean => {
        if (!recipientEmail || !subjectToCheck) return false;
        const cleanEmail = recipientEmail.trim().toLowerCase();
        const cleanSubject = subjectToCheck.trim().toLowerCase();
        const batchKey = `${cleanEmail}::${cleanSubject}`;
        if (sentInBatch.has(batchKey)) return true;

        return emailLogs.some((log) => {
          if (normalizeEmailStatus(log.status) !== 'SENT') return false;
          const sameEmail = log.recipientEmail ? log.recipientEmail.trim().toLowerCase() === cleanEmail : false;
          const sameSubject = log.subject ? log.subject.trim().toLowerCase() === cleanSubject : false;
          const sameForm = !formIdToCheck || !log.formId || log.formId === formIdToCheck;
          return sameEmail && sameSubject && sameForm;
        });
      };

      for (let i = 0; i < targetList.length; i++) {
        const resp = targetList[i];
        if (!resp.email) continue;

        const respForm = forms.find((f) => f.id === resp.formId) || selectedForm;
        const formDateStr = formatEventDateLabel(respForm?.eventDate);
        const formLocationStr = respForm?.eventLocation || 'Venue details to follow';
        const formTitleStr = resp.formTitle || respForm?.title || 'Event';
        const formColor = respForm?.themeColor || '#A3E635';
        const emailAccentColor = isLightHex(formColor) ? '#4d7c0f' : formColor;

        const personalizedSubject = subject
          .replace(/{{name}}/g, resp.fullName || 'Attendee')
          .replace(/{{event_title}}/g, formTitleStr)
          .replace(/{{reference}}/g, resp.reference || '')
          .replace(/{{event_date}}/g, formDateStr)
          .replace(/{{event_location}}/g, formLocationStr);

        if (isDuplicateSent(resp.email, personalizedSubject, respForm?.id || selectedFormId)) {
          skippedDuplicateCount++;
          continue;
        }

        if (i > 0) {
          await new Promise((r) => setTimeout(r, 200));
        }

        const personalizedBody = body
          .replace(/{{name}}/g, resp.fullName || 'Attendee')
          .replace(/{{event_title}}/g, formTitleStr)
          .replace(/{{reference}}/g, resp.reference || '')
          .replace(/{{event_date}}/g, formDateStr)
          .replace(/{{event_location}}/g, formLocationStr);

        const htmlContent = `
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f8fafc;padding:20px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
            <tr>
              <td align="center">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                  <tr>
                    <td style="padding:20px 24px;border-bottom:3px solid ${formColor};background-color:#f8faf6;">
                      <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:${emailAccentColor};">${formTitleStr}</p>
                      <h2 style="margin:0;color:#0f172a;font-size:19px;line-height:1.35;">${personalizedSubject}</h2>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:24px;">
                      <p style="white-space:pre-line;color:#334155;font-size:14px;line-height:1.65;margin:0 0 20px 0;">${personalizedBody}</p>
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f7fee7;border:1px solid #d9f99d;border-radius:10px;margin:0 0 20px 0;">
                        <tr>
                          <td style="padding:14px 16px;">
                            <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4d7c0f;margin-bottom:3px;">Check-In Pass Reference</div>
                            <div style="font-family:monospace;font-size:18px;font-weight:800;color:#365314;letter-spacing:1px;">${resp.reference}</div>
                            <div style="font-size:11px;color:#4d7c0f;margin-top:3px;">Present this reference code or your digital pass at the check-in desk.</div>
                          </td>
                        </tr>
                      </table>
                      <hr style="border:none;border-top:1px solid #e2e8f0;margin:18px 0 12px 0;" />
                      <p style="font-size:11px;color:#64748b;margin:0;text-align:center;">
                        You received this message because you registered for ${formTitleStr} &bull; Reference: ${resp.reference}
                      </p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        `;

        try {
          const authHeaders = await getAuthHeaders();
          const resolvedOwner = isUniversalAdmin
            ? respForm?.ownerId || smtpOwnerId || 'admin-1'
            : ownerId || respForm?.ownerId;
          const canUseComposerCredentials =
            !isUniversalAdmin || resolvedOwner === smtpOwnerId;

          const res = await fetch('/api/send-email', {
            method: 'POST',
            headers: authHeaders,
            credentials: 'include',
            body: JSON.stringify({
              formId: respForm?.id || selectedFormId || undefined,
              formTitle: formTitleStr,
              ...(resolvedOwner ? { ownerId: resolvedOwner } : {}),
              recipientType: 'single',
              allowBackgroundRetry: true,
              ...(canUseComposerCredentials && smtpSettings.user
                ? {
                    host: smtpSettings.host,
                    port: smtpSettings.port,
                    user: smtpSettings.user,
                    ...(smtpSettings.pass ? { pass: smtpSettings.pass } : {}),
                    fromEmail: smtpSettings.fromEmail,
                    fromName: smtpSettings.fromName,
                  }
                : {}),
              to: resp.email,
              subject: personalizedSubject,
              text: `${personalizedBody}\n\nCheck-In Pass Reference: ${resp.reference}`,
              html: htmlContent,
            }),
          });

          const data = await parseApiJson(res);
          const serverStatus = normalizeEmailStatus(data?.status);

          if ((res.ok || res.status === 202) && data?.success) {
            if (serverStatus === 'PENDING' || serverStatus === 'PROCESSING') {
              queuedCount++;
            } else if (serverStatus === 'PARTIALLY SENT') {
              successCount++;
              failedCount++;
            } else {
              successCount++;
              sentInBatch.add(`${resp.email.trim().toLowerCase()}::${personalizedSubject.trim().toLowerCase()}`);
            }

            if (data.logId) {
              const mirroredLog = await dbService.addEmailLog(
                {
                  id: data.logId,
                  ownerId: resolvedOwner || ownerId,
                  subject: personalizedSubject,
                  recipientsCount: 1,
                  successCount: serverStatus === 'PENDING' ? 0 : 1,
                  failedCount: serverStatus === 'PARTIALLY SENT' ? 1 : 0,
                  formId: respForm?.id || selectedFormId,
                  formTitle: formTitleStr,
                  status: serverStatus,
                  recipientType: 'single',
                  recipientEmail: resp.email,
                  acceptedRecipients: Array.isArray(data.accepted) ? data.accepted : [resp.email],
                  rejectedRecipients: Array.isArray(data.rejected) ? data.rejected : [],
                  messageId: data.messageId,
                  smtpResponse: data.smtpResponse,
                  acceptanceNote: data.acceptanceNote || SMTP_ACCEPTANCE_NOTE,
                  queueId: data.queueId,
                  sentAt: data.sentAt,
                  sender:
                    (canUseComposerCredentials ? smtpSettings.fromEmail || smtpSettings.user : '') ||
                    ownerEmail ||
                    'Configured Owner SMTP',
                },
                resolvedOwner || ownerId
              );
              setEmailLogs((prev) => upsertEmailLogList(prev, mirroredLog));
            }
          } else {
            failedCount++;
            lastError = data?.error || `SMTP delivery failed (HTTP ${res.status})`;
            if (data?.logId) {
              const failedLog = await dbService.addEmailLog(
                {
                  id: data.logId,
                  ownerId: resolvedOwner || ownerId,
                  subject: personalizedSubject,
                  recipientsCount: 1,
                  failedCount: 1,
                  formId: respForm?.id || selectedFormId,
                  formTitle: formTitleStr,
                  status: 'FAILED',
                  recipientType: 'single',
                  recipientEmail: resp.email,
                  rejectedRecipients: Array.isArray(data.rejected) ? data.rejected : [resp.email],
                  smtpResponse: data.smtpResponse,
                  errorMessage: lastError,
                  queueId: data.queueId,
                  sender:
                    (canUseComposerCredentials ? smtpSettings.fromEmail || smtpSettings.user : '') ||
                    ownerEmail ||
                    'Configured Owner SMTP',
                },
                resolvedOwner || ownerId
              );
              setEmailLogs((prev) => upsertEmailLogList(prev, failedLog));
            }
          }
        } catch (err: any) {
          failedCount++;
          lastError = err?.message || 'Network error';
        }
      }

      const refreshedLogs = await dbService.getEmailLogs(ownerId).catch(() => null);
      if (refreshedLogs) setEmailLogs(refreshedLogs);

      if (failedCount === 0 && (successCount > 0 || queuedCount > 0 || skippedDuplicateCount > 0)) {
        const successText = `Dispatch complete: ${successCount} accepted by SMTP${queuedCount > 0 ? `, ${queuedCount} queued (PENDING)` : ''}${skippedDuplicateCount > 0 ? `, ${skippedDuplicateCount} duplicate(s) skipped` : ''}.`;
        setStatusMessage({ type: 'success', text: successText });
        showToast(successText, 'success');
      } else if (successCount > 0 || queuedCount > 0) {
        const partialText = `Partially dispatched: ${successCount} accepted${queuedCount > 0 ? `, ${queuedCount} queued` : ''}, ${failedCount} failed (${lastError || 'review Delivery Logs'}).`;
        setStatusMessage({ type: 'error', text: partialText });
        showToast(partialText, 'error');
      } else {
        throw new Error(lastError || 'Failed to dispatch emails. Please verify your SMTP settings.');
      }
    } catch (err: any) {
      const errorMsg = err?.message || 'Failed to deliver emails. Please check your email settings.';
      setStatusMessage({ type: 'error', text: errorMsg });
      showToast(errorMsg, 'error');
    } finally {
      setSending(false);
    }
  };

  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);

  const handleRetryFailedEmails = async () => {
    const failedLogs = emailLogs.filter((l) => normalizeEmailStatus(l.status) === 'FAILED');
    if (failedLogs.length === 0) {
      showToast('No failed email transmissions to retry.', 'info');
      return;
    }

    setAutoSending(true);
    setStatusMessage(null);
    showToast(`Retrying ${failedLogs.length} failed email(s) with complete original details...`, 'info');

    try {
      const res = await dbService.retryFailedEmails({
        retryAllFailed: true,
        ownerId,
      });

      const refreshed = await dbService.getEmailLogs(ownerId).catch(() => []);
      setEmailLogs(refreshed);

      if (res.succeededCount > 0 && res.failedCount === 0) {
        showToast(`Successfully retried and delivered ${res.succeededCount} failed email(s)!`, 'success');
      } else if (res.succeededCount > 0) {
        showToast(`Retried: ${res.succeededCount} succeeded, ${res.failedCount} still failed.`, 'info');
      } else {
        const firstErr = res.results?.find((r: any) => r.error)?.error || 'SMTP delivery rejected.';
        showToast(`Retry attempt failed: ${firstErr}`, 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Retry attempt failed. Please check your SMTP credentials in Settings.', 'error');
    } finally {
      setAutoSending(false);
    }
  };

  const handleRetrySingleEmail = async (log: EmailLog) => {
    if (!log?.id) return;
    setRetryingLogId(log.id);
    try {
      showToast(`Retrying email to ${log.recipientEmail || 'recipient'}...`, 'info');
      const res = await dbService.retryFailedEmails({
        logId: log.id,
        queueId: log.queueId,
        ownerId: log.ownerId || ownerId,
      });
      const refreshed = await dbService.getEmailLogs(ownerId).catch(() => []);
      setEmailLogs(refreshed);

      if (res?.succeededCount > 0) {
        showToast('Email successfully delivered and accepted by SMTP server!', 'success');
      } else {
        const errDetail = res?.results?.[0]?.error || 'Delivery rejected by SMTP server.';
        showToast(`Retry failed: ${errDetail}`, 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to retry email delivery.', 'error');
    } finally {
      setRetryingLogId(null);
    }
  };

  const handleDismissFailedEmails = async () => {
    try {
      await dbService.dismissFailedNotifications({
        dismissAllFailed: true,
        ownerId,
      });
      const refreshed = await dbService.getEmailLogs(ownerId).catch(() => []);
      setEmailLogs(refreshed);
      showToast('Failed transmission notifications cleared.', 'success');
    } catch {
      const remaining = emailLogs.filter((l) => normalizeEmailStatus(l.status) !== 'FAILED');
      setEmailLogs(remaining);
      showToast('Failed transmission notifications cleared.', 'success');
    }
  };

  const handleDismissSingleEmail = async (logId: string) => {
    try {
      await dbService.dismissFailedNotifications({
        logId,
        ownerId,
      });
      const refreshed = await dbService.getEmailLogs(ownerId).catch(() => []);
      setEmailLogs(refreshed);
      showToast('Notification dismissed.', 'success');
    } catch {
      setEmailLogs((prev) => prev.filter((l) => l.id !== logId));
    }
  };

  const handleDownloadLogsReport = () => {
    if (emailLogs.length === 0) {
      showToast('No logs available to export.', 'info');
      return;
    }
    const headers = ['Timestamp', 'Subject', 'Recipient', 'Sender', 'Status', 'Event', 'SMTP Response', 'Error'];
    const rows = emailLogs.map((l) => [
      `"${new Date(l.sentAt || l.timestamp).toISOString()}"`,
      `"${String(l.subject || '').replace(/"/g, '""')}"`,
      `"${String(l.recipientEmail || '').replace(/"/g, '""')}"`,
      `"${String(l.sender || '').replace(/"/g, '""')}"`,
      `"${String(l.status || '').replace(/"/g, '""')}"`,
      `"${String(l.formTitle || 'Global').replace(/"/g, '""')}"`,
      `"${String(l.smtpResponse || '').replace(/"/g, '""')}"`,
      `"${String(l.errorMessage || '').replace(/"/g, '""')}"`,
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `email_delivery_report_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Delivery report downloaded successfully.', 'success');
  };

  const handleSendTestEmail = async () => {
    setTestEmailSending(true);
    setVerificationStatus('testing');
    setStatusMessage(null);
    try {
      const recipient = smtpSettings.fromEmail || smtpSettings.user || ownerEmail;
      if (!recipient) {
        setVerificationStatus('failed');
        throw new Error('Please enter a Sender Email Address or Account Email to receive test messages.');
      }

      const resolvedOwner = smtpOwnerId || ownerId || 'admin-1';
      const data = await dbService.testSMTPConnection(
        {
          ...smtpSettings,
          fromEmail: smtpSettings.fromEmail || smtpSettings.user,
        },
        recipient,
        resolvedOwner
      );

      if (!data?.success) {
        setVerificationStatus('failed');
        throw new Error(data?.error || data?.message || 'Failed to deliver test email.');
      }

      setVerificationStatus('verified');
      const testMsg = `Test message accepted by SMTP server for ${recipient}${
        (data as any)?.messageId ? ` (ID: ${(data as any).messageId})` : ''
      }.`;
      setStatusMessage({ type: 'success', text: testMsg });
      setSmtpFeedback({ type: 'success', text: testMsg });
      showToast(testMsg, 'success');
    } catch (err: any) {
      setVerificationStatus('failed');
      const errorMsg = err?.message || 'Failed to deliver test email. Please check your credentials.';
      setStatusMessage({ type: 'error', text: errorMsg });
      setSmtpFeedback({ type: 'error', text: errorMsg });
      showToast(errorMsg, 'error');
    } finally {
      setTestEmailSending(false);
    }
  };

  const handleSaveSMTP = async (e: React.FormEvent) => {
    e.preventDefault();
    setSmtpSaving(true);
    setSmtpFeedback(null);
    try {
      const saved = await dbService.saveSMTPSettings(smtpSettings, smtpOwnerId);
      setSmtpSettings(saved);
      if (saved.enabled !== false && saved.user && (saved.pass || saved.hasPassword)) {
        setVerificationStatus('verified');
      } else {
        setVerificationStatus('unverified');
      }
      setSmtpSaved(true);
      setSmtpFeedback({
        type: 'success',
        text: 'Email delivery credentials encrypted and saved for your account!',
      });
      showToast('Email settings saved successfully', 'success');
      setTimeout(() => setSmtpSaved(false), 2500);
    } catch (err: any) {
      setVerificationStatus('failed');
      const errMsg = err?.message || 'Failed to save SMTP settings';
      setSmtpFeedback({ type: 'error', text: errMsg });
      showToast(errMsg, 'error');
    } finally {
      setSmtpSaving(false);
    }
  };

  const handleRemoveSMTP = async () => {
    setSmtpRemoving(true);
    setSmtpFeedback(null);
    try {
      const reset = await dbService.removeSMTPSettings(smtpOwnerId);
      setSmtpSettings(reset);
      setVerificationStatus('unverified');
      setSmtpSaved(false);
      setSmtpFeedback({
        type: 'success',
        text: 'SMTP configuration removed for this account.',
      });
      showToast('SMTP settings removed successfully', 'info');
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to remove SMTP settings';
      setSmtpFeedback({ type: 'error', text: errMsg });
      showToast(errMsg, 'error');
    } finally {
      setSmtpRemoving(false);
    }
  };

  const sampleData = getSampleData();
  const activeEventObj = forms.find((f) => f.id === selectedFormId) || forms[0] || null;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Top Banner */}
      <div className="bg-[#0D110E] rounded-3xl p-6 border border-lime-500/30 text-white shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-[#A3E635]" />
        <div>
          <div className="flex items-center gap-2 text-[#A3E635] font-bold text-xs uppercase tracking-wider mb-1">
            <Mail className="w-4 h-4" />
            Communication & Announcement Hub
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Email Centre & Notifications
          </h1>
          <p className="text-xs text-zinc-300 mt-1">
            Send passes, event announcements, and tailored updates to your registered participants.
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-1 bg-black/40 border border-white/15 p-1 rounded-xl">
          <button
            onClick={() => setActiveTab('compose')}
            className={`px-3 py-1.5 rounded-lg text-xs transition cursor-pointer ${
              activeTab === 'compose' ? 'bg-[#A3E635] text-[#050706] font-extrabold shadow-xs' : 'text-zinc-300 font-semibold hover:text-white'
            }`}
          >
            Compose & Live Preview
          </button>
          <button
            onClick={() => setActiveTab('logs')}
            className={`px-3 py-1.5 rounded-lg text-xs transition cursor-pointer ${
              activeTab === 'logs' ? 'bg-[#A3E635] text-[#050706] font-extrabold shadow-xs' : 'text-zinc-300 font-semibold hover:text-white'
            }`}
          >
            Delivery Logs ({emailLogs.length})
          </button>
          <button
            onClick={() => setActiveTab('smtp')}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs transition cursor-pointer ${
              activeTab === 'smtp' ? 'bg-[#A3E635] text-[#050706] font-extrabold shadow-xs' : 'text-zinc-300 font-semibold hover:text-white'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            Email Settings
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`p-4 rounded-2xl border text-xs flex items-center gap-2.5 ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold'
              : 'bg-rose-50 border-rose-200 text-rose-900 font-semibold'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* VIEW: COMPOSE & LIVE PREVIEW */}
      {activeTab === 'compose' && (
        <div className="space-y-5">
          {/* Universal Admin Only: Countdown Reminder Auto-Predictor & Dispatch Engine (Obsidian + Electric Lime) */}
          {isUniversalAdmin && (
            <div className="bg-[#0D110E] text-white rounded-3xl p-5 sm:p-6 shadow-md border border-lime-500/40">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/10">
                <div className="flex items-start sm:items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-lime-400/15 border border-lime-400/35 flex items-center justify-center text-[#A3E635] shrink-0 mt-0.5 sm:mt-0">
                    <Zap className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#A3E635]">
                        Time Counter Auto-Predictor & Dispatch Engine
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#A3E635] text-[#050706]">
                        Auto-Trigger Armed
                      </span>
                    </div>
                    <h2 className="text-base font-black text-white tracking-tight">
                      Automatic Countdown Reminder Dispatcher
                    </h2>
                  </div>
                </div>

                {/* Instant Auto-Predict & Send Button */}
                <div className="flex items-center gap-2 w-full lg:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => handleAutoPredictAndSend()}
                    disabled={autoSending}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] font-black rounded-2xl text-xs shadow-md transition cursor-pointer active:scale-95 disabled:opacity-50"
                    title="Predict stage from time counter and automatically send emails to all registrants"
                  >
                    {autoSending ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-[#050706] border-t-transparent rounded-full animate-spin" />
                        <span>Dispatching Auto-Batch...</span>
                      </>
                    ) : (
                      <>
                        <Zap className="w-4 h-4 fill-[#050706]" />
                        <span>⚡ Predict Stage & Auto-Send Email Now</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {(() => {
                const activeForm = forms.find((f) => f.id === selectedFormId) || forms[0];
                const predictedStage = predictReminderStage(activeForm?.eventDate);
                const predictedLabel =
                  predictedStage === 'reminder_2days'
                    ? '⏳ 2 Days to Go (48h Out)'
                    : predictedStage === 'reminder_1day'
                    ? '🔥 1 Day to Go (24h Out)'
                    : '🎉 D-Day (Happening Today!)';

                return (
                  <div className="mt-4 p-3.5 bg-[#050706] border border-white/10 rounded-2xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-zinc-300 font-bold">
                        Predicted Stage for "{activeForm?.title || 'Event'}":
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[#A3E635] bg-lime-400/15 font-black font-mono border border-lime-400/35">
                        {predictedLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-zinc-300">
                      <span>
                        Target Audience: <strong>{responses.filter((r) => r.formId === selectedFormId).length} delegate(s)</strong>
                      </span>
                      <span className="text-[#A3E635] font-medium hidden sm:inline">•</span>
                      <span className="text-[#A3E635] font-semibold bg-lime-400/10 px-2 py-0.5 rounded-md border border-lime-400/30">
                        ⚡ Fully Automatic: No manual button click needed
                      </span>
                      <button
                        type="button"
                        onClick={() => setAutoMonitorActive(!autoMonitorActive)}
                        className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                          autoMonitorActive
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-white/10 text-zinc-300 border-white/20'
                        }`}
                      >
                        {autoMonitorActive ? '● Background Auto-Monitor: ACTIVE' : '○ Background Auto-Monitor: PAUSED'}
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-4">
                <button
                  type="button"
                  onClick={() => handleSelectCountdownReminder('reminder_2days')}
                  className="text-left bg-white/5 hover:bg-white/10 active:bg-white/15 border border-white/10 hover:border-lime-400/50 rounded-2xl p-4 transition cursor-pointer group flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-400/20 text-amber-300 border border-amber-400/30">
                        <Clock className="w-3 h-3" />
                        48h to Go
                      </span>
                      <span className="text-xs text-[#A3E635] group-hover:translate-x-0.5 transition font-bold">Load &rarr;</span>
                    </div>
                    <h4 className="text-sm font-bold text-white group-hover:text-[#A3E635] transition">
                      ⏳ 2 Days to Go
                    </h4>
                    <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                      Gate entry prep, pass readiness (reference code), arrival schedule & venue instructions.
                    </p>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-white/10 text-[10px] text-amber-300 font-semibold flex items-center justify-between">
                    <span>Pre-filled Subject & Checklist</span>
                    <span className="underline font-bold">Apply Preset</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectCountdownReminder('reminder_1day')}
                  className="text-left bg-white/5 hover:bg-white/10 active:bg-white/15 border border-white/10 hover:border-lime-400/50 rounded-2xl p-4 transition cursor-pointer group flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-orange-400/20 text-orange-300 border border-orange-400/30">
                        <Flame className="w-3 h-3" />
                        Tomorrow / 24h
                      </span>
                      <span className="text-xs text-[#A3E635] group-hover:translate-x-0.5 transition font-bold">Load &rarr;</span>
                    </div>
                    <h4 className="text-sm font-bold text-white group-hover:text-[#A3E635] transition">
                      🔥 1 Day to Go
                    </h4>
                    <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                      Doors-open alert, parking marshals, seating advice, and family check-in verification.
                    </p>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-white/10 text-[10px] text-orange-300 font-semibold flex items-center justify-between">
                    <span>Tomorrow Countdown</span>
                    <span className="underline font-bold">Apply Preset</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectCountdownReminder('reminder_dday')}
                  className="text-left bg-white/5 hover:bg-white/10 active:bg-white/15 border border-white/10 hover:border-[#A3E635]/60 rounded-2xl p-4 transition cursor-pointer group flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-lime-400/20 text-[#A3E635] border border-lime-400/35">
                        <Sparkles className="w-3 h-3" />
                        Happening Today
                      </span>
                      <span className="text-xs text-[#A3E635] group-hover:translate-x-0.5 transition font-bold">Load &rarr;</span>
                    </div>
                    <h4 className="text-sm font-bold text-white group-hover:text-[#A3E635] transition">
                      🎉 D-Day (Today!)
                    </h4>
                    <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                      Live doors-open announcement, on-site welcome greeting, and check-in desk scanner pass.
                    </p>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-white/10 text-[10px] text-[#A3E635] font-semibold flex items-center justify-between">
                    <span>Event Day Live Dispatch</span>
                    <span className="underline font-bold">Apply Preset</span>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* Top Bar with Event-Tailored Template Controls & Preview Toggle */}
          <div className="bg-white rounded-3xl p-5 border border-gray-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                  Event-Tailored Email Templates
                </span>
                {activeEventObj && (
                  <span className="text-[11px] font-semibold text-lime-800 bg-lime-50 px-2.5 py-0.5 rounded-lg border border-lime-200">
                    Tailored to: {activeEventObj.title}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {isUniversalAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleTemplateSelect('reminder_2days')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 shadow-2xs ${
                        selectedTemplateKey === 'reminder_2days'
                          ? 'bg-amber-100 text-amber-900 border-amber-400'
                          : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5 text-amber-600" />
                      <span>⏳ 2 Days to Go</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTemplateSelect('reminder_1day')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 shadow-2xs ${
                        selectedTemplateKey === 'reminder_1day'
                          ? 'bg-orange-100 text-orange-900 border-orange-400'
                          : 'bg-orange-50 hover:bg-orange-100 text-orange-800 border-orange-200'
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5 text-orange-600" />
                      <span>🔥 1 Day to Go</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTemplateSelect('reminder_dday')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 shadow-2xs ${
                        selectedTemplateKey === 'reminder_dday'
                          ? 'bg-emerald-100 text-emerald-900 border-emerald-400'
                          : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                      <span>🎉 D-Day (Today)</span>
                    </button>
                  </>
                )}

                {[
                  { id: 'confirmation', label: 'Confirmation & Pass' },
                  { id: 'reminder', label: 'Event Reminder' },
                  { id: 'directions', label: 'Venue & Check-In Info' },
                  { id: 'thankyou', label: 'Thank You & Follow-Up' },
                ].map((tpl) => {
                  const isActive = selectedTemplateKey === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleTemplateSelect(tpl.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs border transition cursor-pointer ${
                        isActive
                          ? 'bg-[#A3E635] text-[#050706] font-extrabold border-lime-500 shadow-xs'
                          : 'bg-gray-50 hover:bg-lime-50 hover:text-lime-800 text-gray-700 font-semibold border-gray-200'
                      }`}
                    >
                      {tpl.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end md:self-auto">
              {selectedTemplateKey === 'custom' && activeEventObj && (
                <button
                  type="button"
                  onClick={() => applyTemplateToComposer('confirmation', selectedFormId, forms)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-gray-50 hover:bg-lime-50 text-gray-700 border border-gray-200 transition cursor-pointer"
                  title="Rebuild message from the selected event details"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-lime-700" />
                  Sync Event Template
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowPreview(!showPreview)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition border cursor-pointer ${
                  showPreview
                    ? 'bg-lime-50 text-lime-800 border-lime-300 shadow-2xs'
                    : 'bg-gray-50 text-gray-700 hover:bg-gray-100 border-gray-200'
                }`}
              >
                {showPreview ? <Eye className="w-4 h-4 text-lime-700" /> : <EyeOff className="w-4 h-4 text-gray-500" />}
                {showPreview ? 'Hide Live Preview' : 'Show Live Preview'}
              </button>
            </div>
          </div>

          {forms.length === 0 && (
            <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-2xl p-4 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>No event forms created yet.</strong> Create your first event in <strong>Create Form</strong> and your email templates will automatically adapt to your event title, schedule, venue, and description.
              </div>
            </div>
          )}

          <div className={`grid grid-cols-1 ${showPreview ? 'lg:grid-cols-2' : ''} gap-6`}>
            {/* Editor Form */}
            <form onSubmit={handleSendAnnouncement} className="bg-white rounded-3xl p-6 border border-gray-200 shadow-xs space-y-4 text-gray-900">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-lime-700" />
                  Email Editor
                </h3>
                <span className="text-[11px] text-gray-400 font-semibold">
                  {activeEventObj ? activeEventObj.title : 'Draft Composer'}
                </span>
              </div>

              {/* Audience Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Recipient Audience
                  </label>
                  <select
                    value={recipientAudience}
                    onChange={(e) => setRecipientAudience(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs font-semibold bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-lime-500"
                  >
                    <option value="form_specific">Registrants of a Specific Event</option>
                    <option value="all">All Registrants Across All Events</option>
                    <option value="unattended">Unattended / Not Yet Checked-in</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Event for Template & Targeting
                  </label>
                  <select
                    value={selectedFormId}
                    onChange={(e) => handleSelectedFormChange(e.target.value)}
                    disabled={forms.length === 0}
                    className="w-full px-3 py-2 text-xs font-semibold bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-lime-500 disabled:opacity-60"
                  >
                    {forms.length === 0 ? (
                      <option value="">No events created yet</option>
                    ) : (
                      forms.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.title}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {/* Recipient Count Pill */}
              <div className="flex items-center gap-2 text-xs text-lime-800 bg-lime-50 px-3 py-1.5 rounded-xl border border-lime-200 font-semibold w-fit">
                <Users className="w-3.5 h-3.5 text-lime-700" />
                Target Audience: {calculateTargetCount()} registrant(s) will receive this email.
              </div>

              {/* Subject */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Email Subject
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => {
                    setSelectedTemplateKey('custom');
                    setSubject(e.target.value);
                  }}
                  className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-medium"
                  required
                />
              </div>

              {/* Message Body */}
              <div>
                <div className="flex flex-col gap-1.5 mb-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-gray-700">
                      Message Content
                    </label>
                    <span className="text-[10px] text-gray-400">Click placeholder to append:</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { code: '{{name}}' },
                      { code: '{{event_title}}' },
                      { code: '{{reference}}' },
                      { code: '{{event_date}}' },
                      { code: '{{event_location}}' },
                    ].map((item) => (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => {
                          setSelectedTemplateKey('custom');
                          setBody((prev) => `${prev} ${item.code}`);
                        }}
                        className="px-2 py-0.5 bg-lime-50 hover:bg-lime-100 text-lime-800 border border-lime-200 rounded-lg text-[11px] font-mono font-bold transition cursor-pointer"
                        title={`Append ${item.code} to message`}
                      >
                        + {item.code}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={9}
                  value={body}
                  onChange={(e) => {
                    setSelectedTemplateKey('custom');
                    setBody(e.target.value);
                  }}
                  className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-sans leading-relaxed"
                  required
                />
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleSendTestEmail}
                  disabled={testEmailSending}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-white hover:bg-lime-50 text-gray-700 border border-gray-300 rounded-xl text-xs font-bold shadow-2xs transition cursor-pointer disabled:opacity-50"
                >
                  {testEmailSending ? 'Sending Test...' : 'Send Test Email'}
                </button>

                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 rounded-xl text-xs font-extrabold shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  {sending ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-[#050706] border-t-transparent rounded-full animate-spin" />
                      Sending Batch...
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      Send to {calculateTargetCount()} Registrants
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Live Interactive Email Preview Card */}
            {showPreview && (
              <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-xs space-y-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-lime-700" />
                      <h3 className="text-sm font-bold text-gray-900">Live Email Render Preview</h3>
                    </div>

                    <div className="flex items-center gap-1 bg-lime-50 border border-lime-200/80 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('desktop')}
                        className={`p-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                          previewDevice === 'desktop' ? 'bg-[#A3E635] text-[#050706] shadow-2xs' : 'text-gray-600'
                        }`}
                        title="Desktop view"
                      >
                        <Monitor className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('mobile')}
                        className={`p-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                          previewDevice === 'mobile' ? 'bg-[#A3E635] text-[#050706] shadow-2xs' : 'text-gray-600'
                        }`}
                        title="Mobile view"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Sample Recipient Indicator */}
                  <div className="mb-3 bg-lime-50/80 border border-lime-200 rounded-2xl p-2.5 text-[11px] text-lime-950 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <User className="w-3.5 h-3.5 text-lime-700 shrink-0" />
                      <span className="truncate">
                        Preview Recipient: <strong>{sampleData.name}</strong> ({sampleData.email})
                      </span>
                    </div>
                    <span className="font-mono text-lime-800 font-bold shrink-0">{sampleData.reference}</span>
                  </div>

                  {/* Simulated Mail Client Window Frame */}
                  <div
                    className={`mx-auto transition-all ${
                      previewDevice === 'mobile' ? 'max-w-xs' : 'w-full'
                    } bg-[#F8FAF6] p-3 rounded-2xl border border-lime-200/80 shadow-inner font-sans`}
                  >
                    <div className="bg-white rounded-xl p-3 border border-gray-200 shadow-2xs mb-3 space-y-1 text-xs">
                      <div className="flex items-center gap-2 text-gray-600">
                        <span className="font-bold text-gray-400 w-12 shrink-0">From:</span>
                        <span className="truncate font-semibold text-gray-800">
                          {smtpSettings.fromName || 'Event Notifications'} &lt;{smtpSettings.fromEmail || smtpSettings.user || ownerEmail || 'not-configured@example.com'}&gt;
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-gray-600 border-t border-gray-100 pt-1">
                        <span className="font-bold text-gray-400 w-12 shrink-0">To:</span>
                        <span className="truncate text-gray-800">{sampleData.name} &lt;{sampleData.email}&gt;</span>
                      </div>
                      <div className="flex items-start gap-2 border-t border-gray-100 pt-1">
                        <span className="font-bold text-gray-400 w-12 shrink-0">Subject:</span>
                        <span className="font-bold text-gray-900 leading-snug">
                          {renderPreviewSubject(subject)}
                        </span>
                      </div>
                    </div>

                    <div className="bg-white rounded-xl p-5 border border-gray-200 shadow-xs space-y-4">
                      <div
                        className="p-4 rounded-xl text-center shadow-2xs"
                        style={{
                          backgroundColor: sampleData.themeColor,
                          color: isLightHex(sampleData.themeColor) ? '#050706' : '#ffffff',
                        }}
                      >
                        <h4 className="font-bold text-base m-0 leading-snug">{sampleData.event_title}</h4>
                        <p className="text-[11px] opacity-90 m-0 mt-1">Official Event Pass & Information</p>
                      </div>

                      <div className="text-xs text-gray-800 leading-relaxed whitespace-pre-line font-normal">
                        {renderPreviewBody(body)}
                      </div>

                      <div className="p-3 bg-lime-50/70 border border-lime-200 rounded-xl text-center space-y-1">
                        <span className="text-[10px] font-bold text-lime-800 uppercase tracking-wider block">
                          Registration Reference
                        </span>
                        <span className="font-mono text-lg font-bold text-lime-900 tracking-wider block">
                          {sampleData.reference}
                        </span>
                      </div>

                      <div className="pt-2 border-t border-gray-100 flex flex-wrap gap-2 text-[11px] text-gray-600">
                        <span className="inline-flex items-center gap-1 bg-[#F8FAF6] border border-gray-200 px-2.5 py-1 rounded-lg">
                          <Calendar className="w-3 h-3 text-lime-700" />
                          {sampleData.event_date}
                        </span>
                        <span className="inline-flex items-center gap-1 bg-[#F8FAF6] border border-gray-200 px-2.5 py-1 rounded-lg truncate">
                          <MapPin className="w-3 h-3 text-rose-500 shrink-0" />
                          <span className="truncate">{sampleData.event_location}</span>
                        </span>
                      </div>

                      <div className="pt-3 border-t border-gray-100 text-center text-[10px] text-gray-400">
                        Powered by Forgex Network • Official Delegate Communication
                      </div>
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-gray-400 text-center pt-2">
                  All placeholders (<code className="font-mono text-lime-800 font-bold">{'{{name}}'}</code>, <code className="font-mono text-lime-800 font-bold">{'{{reference}}'}</code>) are resolved dynamically for each recipient.
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* VIEW: LOGS */}
      {activeTab === 'logs' && (() => {
        const failedLogs = emailLogs.filter((l) => normalizeEmailStatus(l.status) === 'FAILED');
        const pendingLogs = emailLogs.filter((l) => {
          const st = normalizeEmailStatus(l.status);
          return st === 'PENDING' || st === 'PROCESSING';
        });
        const sentLogs = emailLogs.filter((l) => {
          const st = normalizeEmailStatus(l.status);
          return st === 'SENT' || st === 'PARTIALLY SENT';
        });
        const filteredLogs = logFilter === 'sent'
          ? sentLogs
          : logFilter === 'pending'
          ? pendingLogs
          : logFilter === 'failed'
          ? failedLogs
          : emailLogs;

        return (
          <div className="space-y-4">
            <div className="bg-white rounded-3xl p-5 border border-gray-200 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-lime-700" />
                  Delivery & Transmission Logs ({emailLogs.length})
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Verified SMTP acceptance, pending/retrying queue entries, rejected recipients, and failure diagnostics. Accepted emails indicate server handoff; inbox placement depends on the recipient provider.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadLogsReport}
                  className="px-3 py-1.5 bg-white hover:bg-gray-50 text-gray-700 border border-gray-300 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  title="Download email logs report as CSV to mobile or desktop"
                >
                  <Download className="w-3.5 h-3.5 text-gray-600" />
                  <span className="hidden sm:inline">Download</span> Report
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dbService.getEmailLogs(isUniversalAdmin ? undefined : ownerId).then((logs) => setEmailLogs(logs)).catch(() => {});
                  }}
                  className="px-3 py-1.5 bg-lime-50 hover:bg-lime-100 text-lime-900 border border-lime-200 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </button>
                <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl shrink-0">
                  <button
                    type="button"
                    onClick={() => setLogFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      logFilter === 'all' ? 'bg-white text-gray-900 shadow-2xs font-bold' : 'text-gray-600'
                    }`}
                  >
                    All ({emailLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogFilter('sent')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      logFilter === 'sent' ? 'bg-emerald-500 text-white shadow-2xs font-bold' : 'text-gray-600'
                    }`}
                  >
                    Sent ({sentLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogFilter('pending')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      logFilter === 'pending' ? 'bg-amber-500 text-white shadow-2xs font-bold' : 'text-gray-600'
                    }`}
                  >
                    Pending ({pendingLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLogFilter('failed')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      logFilter === 'failed' ? 'bg-rose-600 text-white shadow-2xs font-bold' : 'text-gray-600'
                    }`}
                  >
                    Failed ({failedLogs.length})
                  </button>
                </div>
              </div>
            </div>

            {failedLogs.length > 0 && (
              <div className="bg-rose-50 border border-rose-200 p-4 sm:p-5 rounded-3xl flex flex-col gap-4 text-rose-950 text-xs shadow-sm">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-black text-sm block text-rose-900 tracking-tight">
                      {failedLogs.length} Failed Transmission(s) Detected
                    </strong>
                    <span className="opacity-90 leading-relaxed mt-0.5 block">
                      Some messages were rejected by recipient mail servers or encountered SMTP errors. Retry failed emails or cancel/dismiss notifications.
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-rose-200/60">
                  <button
                    type="button"
                    onClick={handleRetryFailedEmails}
                    disabled={autoSending}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-black text-xs rounded-xl shadow-xs transition cursor-pointer"
                  >
                    {autoSending ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Retrying...
                      </>
                    ) : (
                      <>⚡ Retry Failed Emails</>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleDismissFailedEmails}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
                  >
                    Cancel / Dismiss
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadLogsReport}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-white hover:bg-gray-100 text-gray-800 border border-gray-300 font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-gray-700" />
                    Download to Mobile
                  </button>
                </div>
              </div>
            )}

            <div className="bg-white rounded-3xl border border-gray-200 shadow-xs overflow-hidden">
              {filteredLogs.length === 0 ? (
                <div className="p-12 text-center text-xs text-gray-400">
                  {logFilter === 'failed'
                    ? 'No failed email transmissions recorded.'
                    : logFilter === 'pending'
                    ? 'No pending or processing emails in the queue.'
                    : 'No email transmissions recorded yet.'}
                </div>
              ) : (
                <>
                  {/* MOBILE CARDS VIEW (Clean responsive stacked cards on mobile) */}
                  <div className="block sm:hidden divide-y divide-gray-100">
                    {filteredLogs.map((log) => {
                      const status = normalizeEmailStatus(log.status);
                      const isRetrying = retryingLogId === log.id || autoSending;
                      return (
                        <div
                          key={log.id}
                          className={`p-4 space-y-2.5 ${
                            status === 'FAILED' ? 'bg-rose-50/35' : 'hover:bg-gray-50/50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-gray-500 font-medium">
                              {new Date(log.sentAt || log.timestamp).toLocaleString()}
                            </span>
                            {status === 'FAILED' ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                                <AlertCircle className="w-3 h-3 text-rose-600" />
                                FAILED
                              </span>
                            ) : status === 'PARTIALLY SENT' ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                                <AlertCircle className="w-3 h-3 text-amber-600" />
                                PARTIAL
                              </span>
                            ) : status === 'PENDING' || status === 'PROCESSING' ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                <Clock className="w-3 h-3 text-amber-600" />
                                {status}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                SENT
                              </span>
                            )}
                          </div>

                          <div>
                            <div className="font-bold text-gray-900 text-xs">{log.subject}</div>
                            {log.recipientEmail && (
                              <div className="text-[11px] text-gray-600 font-mono mt-0.5 break-all">
                                To: {log.recipientEmail}
                              </div>
                            )}
                            {log.sender && (
                              <div className="text-[10px] text-gray-400 font-mono mt-0.5 truncate">
                                From: {log.sender}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-gray-600 pt-1 border-t border-gray-100">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 rounded-md text-[10px] font-semibold text-gray-700">
                              {log.formTitle || 'Global'}
                            </span>
                            <span className="text-[10px] font-medium text-lime-800">
                              {log.recipientsCount || 1} recipient(s)
                            </span>
                          </div>

                          {status === 'FAILED' && (
                            <div className="bg-rose-100/70 border border-rose-200 rounded-xl p-2.5 space-y-1">
                              {log.errorMessage && (
                                <div className="text-[11px] text-rose-800 font-medium leading-snug">
                                  <strong>Error:</strong> {log.errorMessage}
                                </div>
                              )}
                              {log.smtpResponse && (
                                <div className="text-[10px] text-rose-900/80 font-mono truncate">
                                  SMTP: {log.smtpResponse}
                                </div>
                              )}
                              <div className="flex items-center gap-2 pt-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleRetrySingleEmail(log)}
                                  disabled={isRetrying}
                                  className="flex-1 py-1.5 px-3 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg font-black text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                                >
                                  {isRetrying ? (
                                    <>
                                      <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                      Retrying...
                                    </>
                                  ) : (
                                    <>⚡ Retry Email</>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDismissSingleEmail(log.id)}
                                  className="py-1.5 px-3 bg-white hover:bg-rose-50 text-rose-800 border border-rose-300 rounded-lg font-bold text-xs cursor-pointer"
                                >
                                  Dismiss
                                </button>
                              </div>
                            </div>
                          )}

                          {status === 'SENT' && log.smtpResponse && (
                            <div className="text-[10px] text-gray-400 font-mono truncate">
                              SMTP: {log.smtpResponse}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* DESKTOP TABLE VIEW */}
                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-50 text-gray-500 uppercase font-semibold text-[10px] border-b border-gray-100">
                        <tr>
                          <th className="px-4 py-3">Timestamp</th>
                          <th className="px-4 py-3">Subject / Recipient</th>
                          <th className="px-4 py-3">Target Event</th>
                          <th className="px-4 py-3">Recipients</th>
                          <th className="px-4 py-3">Delivery Status & SMTP Response</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {filteredLogs.map((log) => {
                          const status = normalizeEmailStatus(log.status);
                          const isRetrying = retryingLogId === log.id || autoSending;
                          return (
                            <tr
                              key={log.id}
                              className={`hover:bg-lime-50/40 ${
                                status === 'FAILED' ? 'bg-rose-50/30' : ''
                              }`}
                            >
                              <td className="px-4 py-3 text-gray-500 whitespace-nowrap align-top">
                                <div>{new Date(log.sentAt || log.timestamp).toLocaleString()}</div>
                                {log.sender && (
                                  <div className="text-[10px] text-gray-400 font-mono truncate max-w-[170px]">
                                    From: {log.sender}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 font-bold text-gray-900 max-w-xs align-top">
                                <div className="truncate">{log.subject}</div>
                                {log.recipientEmail && (
                                  <div className="text-[11px] text-gray-500 font-normal font-mono">
                                    To: {log.recipientEmail}
                                  </div>
                                )}
                                {log.messageId && (
                                  <div className="text-[10px] text-gray-400 font-mono truncate">
                                    ID: {log.messageId}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 text-gray-700 align-top">{log.formTitle || 'Global'}</td>
                              <td className="px-4 py-3 font-semibold text-lime-800 align-top">
                                <div>{log.recipientsCount} recipient(s)</div>
                                {log.rejectedRecipients && log.rejectedRecipients.length > 0 && (
                                  <div className="text-[10px] text-rose-600 font-normal font-mono">
                                    Rejected: {log.rejectedRecipients.join(', ')}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 align-top">
                                {status === 'FAILED' ? (
                                  <div>
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                                      <AlertCircle className="w-3 h-3 text-rose-600" />
                                      FAILED
                                    </span>
                                    {log.errorMessage && (
                                      <div className="text-[10px] text-rose-600 font-medium mt-1 max-w-xs leading-tight">
                                        Error: {log.errorMessage}
                                      </div>
                                    )}
                                    {log.smtpResponse && (
                                      <div className="text-[10px] text-gray-500 font-mono mt-0.5 max-w-xs truncate">
                                        SMTP: {log.smtpResponse}
                                      </div>
                                    )}
                                  </div>
                                ) : status === 'PARTIALLY SENT' ? (
                                  <div>
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                                      <AlertCircle className="w-3 h-3 text-amber-600" />
                                      PARTIALLY SENT
                                    </span>
                                    {log.errorMessage && (
                                      <div className="text-[10px] text-amber-800 font-medium mt-1 max-w-xs leading-tight">
                                        {log.errorMessage}
                                      </div>
                                    )}
                                  </div>
                                ) : status === 'PENDING' || status === 'PROCESSING' ? (
                                  <div>
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                      <Clock className="w-3 h-3 text-amber-600" />
                                      {status}
                                    </span>
                                    {log.errorMessage && (
                                      <div className="text-[10px] text-amber-700 font-medium mt-1 max-w-xs leading-tight">
                                        {log.errorMessage}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div>
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                      SENT
                                    </span>
                                    {log.smtpResponse && (
                                      <div className="text-[10px] text-gray-500 font-mono mt-1 max-w-xs truncate">
                                        SMTP: {log.smtpResponse}
                                      </div>
                                    )}
                                    <div className="text-[10px] text-gray-400 mt-0.5 max-w-xs leading-tight">
                                      {log.acceptanceNote || 'Accepted by SMTP server (inbox delivery depends on recipient provider)'}
                                    </div>
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right align-top whitespace-nowrap">
                                {status === 'FAILED' ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleRetrySingleEmail(log)}
                                      disabled={isRetrying}
                                      className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-[10px] rounded-lg shadow-2xs inline-flex items-center gap-1 cursor-pointer"
                                      title="Retry delivering this email with complete details"
                                    >
                                      {isRetrying ? (
                                        <div className="w-2.5 h-2.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                      ) : (
                                        '⚡ Retry'
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDismissSingleEmail(log.id)}
                                      className="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-[10px] rounded-lg cursor-pointer"
                                      title="Dismiss this notification"
                                    >
                                      ✕
                                    </button>
                                  </div>
                                ) : status === 'SENT' ? (
                                  <span className="text-[10px] text-emerald-700 font-medium">Delivered</span>
                                ) : (
                                  <span className="text-[10px] text-amber-700 font-medium">Queued</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* VIEW: SMTP CONFIGURATION */}
      {activeTab === 'smtp' && (
        <form onSubmit={handleSaveSMTP} className="bg-white rounded-3xl p-6 border border-gray-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Email Delivery Settings
                </h3>
                {verificationStatus === 'verified' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full text-[11px] font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    SMTP Active & Verified
                  </span>
                )}
                {verificationStatus === 'failed' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-50 text-rose-700 border border-rose-200 rounded-full text-[11px] font-bold">
                    <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                    Connection Error
                  </span>
                )}
                {verificationStatus === 'testing' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-lime-50 text-lime-800 border border-lime-200 rounded-full text-[11px] font-bold">
                    <div className="w-3 h-3 border-2 border-lime-700 border-t-transparent rounded-full animate-spin" />
                    Verifying...
                  </span>
                )}
                {verificationStatus === 'unverified' && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-50 text-amber-700 border border-amber-200 rounded-full text-[11px] font-bold">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                    Setup Required
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500">
                Configure your own sender account credentials for automated attendee passes and announcements.
              </p>
            </div>
          </div>

          {smtpFeedback && (
            <div
              className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2.5 ${
                smtpFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900 font-semibold'
                  : 'bg-rose-50 border-rose-200 text-rose-900 font-semibold'
              }`}
            >
              {smtpFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{smtpFeedback.text}</span>
            </div>
          )}

          <div className="bg-lime-50/80 border border-lime-200 rounded-2xl p-4 text-xs text-lime-950 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold flex items-center gap-1.5 text-lime-900">
                <Sparkles className="w-4 h-4 text-lime-700 shrink-0" />
                Gmail & Outgoing Mail Guide
              </div>
              <button
                type="button"
                onClick={() =>
                  setSmtpSettings((prev) => ({
                    ...prev,
                    host: 'smtp.gmail.com',
                    port: 587,
                    user: prev.user || ownerEmail || '',
                    fromEmail: prev.fromEmail || prev.user || ownerEmail || '',
                  }))
                }
                className="px-2.5 py-1 bg-white hover:bg-lime-100 text-lime-900 border border-lime-300 rounded-lg text-[11px] font-bold transition cursor-pointer"
              >
                Apply Gmail Preset (smtp.gmail.com:587)
              </button>
            </div>
            <p className="text-lime-900/90 leading-relaxed">
              If using <strong>Gmail</strong>: Set Host to <code className="bg-lime-100/90 px-1.5 py-0.5 rounded font-mono font-bold text-lime-950">smtp.gmail.com</code> and Port to <code className="bg-lime-100/90 px-1.5 py-0.5 rounded font-mono font-bold text-lime-950">587</code>. For Account Password, enter a <strong>16-character Google App Password</strong> (spaces are trimmed automatically).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Outgoing Server (Host)
              </label>
              <input
                type="text"
                placeholder="smtp.gmail.com"
                value={smtpSettings.host}
                onChange={(e) => setSmtpSettings({ ...smtpSettings, host: e.target.value })}
                className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Server Port
              </label>
              <input
                type="number"
                placeholder="587"
                value={smtpSettings.port}
                onChange={(e) => setSmtpSettings({ ...smtpSettings, port: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Account Email
              </label>
              <input
                type="email"
                placeholder="you@gmail.com"
                value={smtpSettings.user}
                onChange={(e) => setSmtpSettings({ ...smtpSettings, user: e.target.value, fromEmail: smtpSettings.fromEmail || e.target.value })}
                className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Account Password (or App Password)
              </label>
              <div className="relative">
                <input
                  type={showSmtpPass ? 'text' : 'password'}
                  placeholder={
                    smtpSettings.hasPassword
                      ? '•••••••••••• (Saved securely — leave blank to keep)'
                      : '16-character App Password'
                  }
                  value={smtpSettings.pass}
                  onChange={(e) => setSmtpSettings({ ...smtpSettings, pass: e.target.value })}
                  className="w-full pl-3 pr-9 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 font-mono"
                  required={!smtpSettings.hasPassword}
                />
                <button
                  type="button"
                  onClick={() => setShowSmtpPass((v) => !v)}
                  aria-label={showSmtpPass ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 cursor-pointer"
                >
                  {showSmtpPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Sender Display Name
              </label>
              <input
                type="text"
                placeholder="Event Notifications"
                value={smtpSettings.fromName}
                onChange={(e) => setSmtpSettings({ ...smtpSettings, fromName: e.target.value })}
                className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Sender Email Address
              </label>
              <input
                type="email"
                placeholder="you@gmail.com"
                value={smtpSettings.fromEmail}
                onChange={(e) => setSmtpSettings({ ...smtpSettings, fromEmail: e.target.value })}
                className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500"
                required
              />
            </div>
          </div>

          <div className="pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSendTestEmail}
                disabled={testEmailSending || smtpSaving || smtpRemoving}
                className="px-4 py-2.5 bg-[#F8FAF6] hover:bg-lime-50 text-gray-800 border border-lime-200 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                {testEmailSending ? 'Testing Connection...' : 'Test Connection & Send Test Email'}
              </button>

              {(smtpSettings.user || smtpSettings.hasPassword) && (
                <button
                  type="button"
                  onClick={handleRemoveSMTP}
                  disabled={smtpRemoving || smtpSaving || testEmailSending}
                  className="px-3.5 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {smtpRemoving ? 'Removing...' : 'Remove SMTP'}
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={smtpSaving || testEmailSending || smtpRemoving}
              className="px-5 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] border border-lime-500/40 rounded-xl text-xs font-extrabold transition cursor-pointer shadow-xs disabled:opacity-50"
            >
              {smtpSaving ? 'Saving...' : smtpSaved ? 'Settings Saved!' : 'Save Email Settings'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
