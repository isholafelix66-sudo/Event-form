import React, { useState, useEffect, useRef } from 'react';
import { EventForm, Question, FormResponse } from '../types';
import { dbService } from '../services/db';
import { TicketPass } from './TicketPass';
import { DaysToEventCounter } from './DaysToEventCounter';
import { BrandLogo } from './BrandLogo';
import confetti from 'canvas-confetti';
import {
  Calendar,
  MapPin,
  AlertCircle,
  Send,
  Lock,
  Sparkles,
  CheckCircle2,
  Mail,
  Camera,
  Upload,
  FolderOpen,
  Check,
  ChevronDown,
  Clock,
  ShieldCheck,
  Building,
  RefreshCw,
  Users,
  Crop
} from 'lucide-react';
import { ImageCropperModal } from './ImageCropperModal';
import { useToast } from '../context/ToastContext';

interface PublicFormProps {
  slugOrId: string;
  initialForm?: EventForm | null;
  isPreview?: boolean;
  parentCode?: string | null;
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

export const PublicForm: React.FC<PublicFormProps> = ({
  slugOrId,
  initialForm = null,
  isPreview = false,
  parentCode = null,
}) => {
  const { showToast } = useToast();
  const [form, setForm] = useState<EventForm | null>(() => {
    return initialForm || dbService.getCachedForm(slugOrId);
  });
  const [loading, setLoading] = useState<boolean>(() => {
    return !(initialForm || dbService.getCachedForm(slugOrId));
  });
  const [submitting, setSubmitting] = useState(false);
  const [answers, setAnswers] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submissionResult, setSubmissionResult] = useState<{
    response: FormResponse;
    isDuplicate: boolean;
  } | null>(null);
  const [cropTarget, setCropTarget] = useState<{ qId: string; src: string } | null>(null);

  // Resolved parent registration code (from prop or URL query/hash param)
  const resolvedParentCode = parentCode || (() => {
    if (typeof window === 'undefined') return null;
    const match = window.location.hash.match(/[?&]parent=([^&]+)/i) || window.location.search.match(/[?&]parent=([^&]+)/i);
    return match ? decodeURIComponent(match[1]).trim().toUpperCase() : null;
  })();

  const [parentRecord, setParentRecord] = useState<FormResponse | null>(null);

  // File input refs for image upload questions
  const imageInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (initialForm) {
      setForm(initialForm);
      setLoading(false);
      return;
    }
    let isMounted = true;
    async function loadForm() {
      if (!dbService.getCachedForm(slugOrId)) {
        setLoading(true);
      }
      const fetched = await dbService.getFormBySlug(slugOrId);
      if (isMounted) {
        if (fetched) {
          setForm(fetched);
          document.title = `${fetched.title} – Official Event Registration`;
        }
        setLoading(false);
      }
    }
    loadForm();
    return () => {
      isMounted = false;
    };
  }, [slugOrId, initialForm]);

  // Fetch parent record if resolvedParentCode exists and prefill Church/Ministry
  useEffect(() => {
    if (!resolvedParentCode) return;
    let isMounted = true;
    dbService.getResponseByReference(resolvedParentCode).then((parent) => {
      if (isMounted && parent) {
        setParentRecord(parent);
        const parentChurch =
          parent.answers?.['Church / Ministry'] ||
          parent.answers?.['q-ministry'] ||
          Object.entries(parent.answers || {}).find(
            ([k, v]) => (k.toLowerCase().includes('church') || k.toLowerCase().includes('ministry')) && typeof v === 'string'
          )?.[1] ||
          '';

        if (parentChurch) {
          setAnswers((prev) => {
            const updated = { ...prev };
            if (!updated['Church / Ministry']) {
              updated['Church / Ministry'] = parentChurch;
            }
            if (form) {
              const churchQ = form.questions.find(
                (q) => q.title.toLowerCase().includes('church') || q.title.toLowerCase().includes('ministry')
              );
              if (churchQ && !updated[churchQ.id]) {
                updated[churchQ.id] = parentChurch;
              }
            }
            return updated;
          });
        }
      }
    });
    return () => {
      isMounted = false;
    };
  }, [resolvedParentCode, form]);

  const handleInputChange = (questionId: string, value: any) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
    if (errors[questionId]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[questionId];
        return next;
      });
    }
  };

  const handleCheckboxChange = (questionId: string, option: string) => {
    const current = (answers[questionId] as string[]) || [];
    const next = current.includes(option)
      ? current.filter((item) => item !== option)
      : [...current, option];
    handleInputChange(questionId, next);
  };

  const handlePhotoUploadForQuestion = (qId: string, file: File) => {
    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (JPG, PNG)', 'error');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      showToast('Photo is too large (max 8MB)', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_DIM = 800;
        let w = img.width;
        let h = img.height;
        if (w > h) {
          if (w > MAX_DIM) {
            h = Math.round((h * MAX_DIM) / w);
            w = MAX_DIM;
          }
        } else {
          if (h > MAX_DIM) {
            w = Math.round((w * MAX_DIM) / h);
            h = MAX_DIM;
          }
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          handleInputChange(qId, dataUrl);
          showToast('Photo attached successfully', 'success');
        }
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const validate = (): boolean => {
    if (!form) return false;
    const newErrors: Record<string, string> = {};

    form.questions.forEach((q) => {
      if (q.type === 'section_header') return;

      const val = answers[q.id];
      if (q.required) {
        if (
          val === undefined ||
          val === null ||
          val === '' ||
          (Array.isArray(val) && val.length === 0)
        ) {
          newErrors[q.id] = 'This question requires an answer';
          return;
        }
      }

      if (val && q.type === 'email') {
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(String(val))) {
          newErrors[q.id] = 'Please enter a valid email address';
        }
      }

      if (val && q.type === 'phone') {
        if (String(val).replace(/\D/g, '').length < 6) {
          newErrors[q.id] = 'Please enter a valid phone number';
        }
      }

      if (val && q.type === 'number') {
        if (isNaN(Number(val))) {
          newErrors[q.id] = 'Please enter a valid number';
        }
      }
    });

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;

    if (!validate()) {
      showToast('Please complete all required fields.', 'error');
      const firstErrorEl = document.querySelector('.has-form-error');
      firstErrorEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setSubmitting(true);
    try {
      const options: { agentId?: string; agentName?: string; parent_registration_id?: string } = {};
      if (resolvedParentCode) {
        options.parent_registration_id = resolvedParentCode;
      }

      const res = await dbService.submitResponse(form, answers, options);
      setSubmissionResult(res);

      if (!res.isDuplicate) {
        confetti({
          particleCount: 120,
          spread: 80,
          origin: { y: 0.55 },
        });
        showToast(
          resolvedParentCode
            ? 'Child registration confirmed! Please check email for individual registration updates.'
            : 'Registration confirmed! Official pass generated. Please check email for updates.',
          'success'
        );

        // Automatically dispatch official registration pass email using the event owner's encrypted SMTP configuration
        if (res.response.email && !isPreview) {
          try {
            const eventDateText = form.eventDate ? new Date(form.eventDate).toLocaleString() : '';
            const plainTextBody = [
              `Hello ${res.response.fullName},`,
              ``,
              `Thank you for registering for ${form.title}. Your registration pass has been confirmed.`,
              ``,
              `Registration Reference: ${res.response.reference}`,
              eventDateText ? `Date & Time: ${eventDateText}` : '',
              form.eventLocation ? `Location: ${form.eventLocation}` : '',
              ``,
              `Please keep your reference code handy to present at the event check-in desk upon arrival.`,
              ``,
              `You received this confirmation email because you registered for ${form.title}.`,
              `${form.title} Organizing Team`,
            ]
              .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
              .join('\n');

            const escapeHtml = (val: string) =>
              String(val || '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;');

            const safeTitle = escapeHtml(form.title);
            const safeName = escapeHtml(res.response.fullName);
            const safeRef = escapeHtml(res.response.reference);
            const safeDate = eventDateText ? escapeHtml(eventDateText) : '';
            const safeLocation = form.eventLocation ? escapeHtml(form.eventLocation) : '';

            const emailRes = await fetch('/api/send-email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                formId: form.id,
                formTitle: form.title,
                ...(form.ownerId ? { ownerId: form.ownerId } : {}),
                isRegistrationConfirmation: true,
                allowBackgroundRetry: true,
                recipientType: 'single',
                idempotencyKey: `reg-${res.response.id}`,
                to: res.response.email,
                subject: `Registration Confirmation: ${form.title}`,
                text: plainTextBody,
                html: `
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f8fafc;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                    <tr>
                      <td align="center">
                        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
                          <tr>
                            <td style="padding:22px 24px;border-bottom:3px solid #65a30d;background-color:#f8faf6;">
                              <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#4d7c0f;">Event Registration Confirmation</p>
                              <h2 style="margin:0;font-size:20px;line-height:1.3;font-weight:700;color:#0f172a;">${safeTitle}</h2>
                            </td>
                          </tr>
                          <tr>
                            <td style="padding:24px;">
                              <p style="margin:0 0 12px 0;font-size:14px;color:#1e293b;">Hello <strong>${safeName}</strong>,</p>
                              <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#334155;">
                                Thank you for registering for ${safeTitle}. Your registration pass is confirmed and active. Please present your reference code below at the check-in desk when you arrive.
                              </p>
                              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f7fee7;border:1px solid #d9f99d;border-radius:10px;margin:0 0 18px 0;">
                                <tr>
                                  <td align="center" style="padding:16px;">
                                    <p style="margin:0 0 4px 0;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#4d7c0f;">Registration Reference Code</p>
                                    <p style="margin:0;font-size:22px;font-family:monospace;font-weight:700;color:#365314;letter-spacing:2px;">${safeRef}</p>
                                  </td>
                                </tr>
                              </table>
                              ${safeDate ? `<p style="margin:0 0 6px 0;font-size:13px;color:#334155;"><strong>Date &amp; Time:</strong> ${safeDate}</p>` : ''}
                              ${safeLocation ? `<p style="margin:0 0 16px 0;font-size:13px;color:#334155;"><strong>Venue:</strong> ${safeLocation}</p>` : ''}
                              <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0 14px 0;" />
                              <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
                                You received this transactional confirmation because you submitted a registration for ${safeTitle}.
                              </p>
                            </td>
                          </tr>
                        </table>
                      </td>
                    </tr>
                  </table>
                `,
              }),
            });
            const emailData = await emailRes.json().catch(() => ({}));
            const resolvedStatus =
              emailData?.status || (emailRes.ok ? 'SENT' : 'FAILED');
            await dbService
              .addEmailLog(
                {
                  id: emailData?.logId || `log-reg-${res.response.id}`,
                  ownerId: form.ownerId || 'admin-1',
                  subject: `Registration Confirmation: ${form.title}`,
                  recipientsCount: 1,
                  successCount: resolvedStatus === 'SENT' ? 1 : 0,
                  failedCount: resolvedStatus === 'FAILED' ? 1 : 0,
                  formId: form.id,
                  formTitle: form.title,
                  status: resolvedStatus,
                  recipientType: 'single',
                  recipientEmail: res.response.email,
                  acceptedRecipients:
                    emailData?.accepted ||
                    (resolvedStatus === 'SENT' ? [res.response.email] : []),
                  rejectedRecipients:
                    emailData?.rejected ||
                    (resolvedStatus === 'FAILED' ? [res.response.email] : []),
                  messageId: emailData?.messageId,
                  smtpResponse: emailData?.smtpResponse,
                  errorMessage:
                    emailData?.error ||
                    (!emailRes.ok
                      ? `Confirmation dispatch failed (HTTP ${emailRes.status})`
                      : undefined),
                  queueId: emailData?.queueId,
                  sentAt: emailData?.sentAt,
                  sender: form.ownerEmail || 'Event Organizer SMTP',
                },
                form.ownerId || 'admin-1'
              )
              .catch(() => {});
            if (!emailRes.ok || emailData?.status === 'FAILED') {
              console.warn(
                'Confirmation email failed (recorded as FAILED for organizer):',
                emailData?.error || emailRes.status
              );
            }
          } catch (emailErr: any) {
            await dbService
              .addEmailLog(
                {
                  id: `log-reg-${res.response.id}`,
                  ownerId: form.ownerId || 'admin-1',
                  subject: `Registration Confirmation: ${form.title}`,
                  recipientsCount: 1,
                  successCount: 0,
                  failedCount: 1,
                  formId: form.id,
                  formTitle: form.title,
                  status: 'FAILED',
                  recipientType: 'single',
                  recipientEmail: res.response.email,
                  acceptedRecipients: [],
                  rejectedRecipients: [res.response.email],
                  errorMessage:
                    emailErr?.message || 'Unable to reach email delivery service.',
                  sender: form.ownerEmail || 'Event Organizer SMTP',
                },
                form.ownerId || 'admin-1'
              )
              .catch(() => {});
            console.warn('Automated pass email notice:', emailErr);
          }
        }
      } else {
        showToast('Found your existing registration pass.', 'info');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.error('Failed to submit form', err);
      showToast('An error occurred during registration. Please try again.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetForAnother = () => {
    setAnswers({});
    setErrors({});
    setSubmissionResult(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Clean, unified loading screen for public event registration
  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F8F3] py-12 px-4 font-sans text-[#141B16] flex flex-col justify-center items-center">
        <div className="max-w-md w-full bg-white rounded-3xl border border-[#DDE6D5] p-8 shadow-xs text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-lime-50 text-lime-700 border border-lime-200/80 flex items-center justify-center mx-auto shadow-2xs">
            <div className="w-5 h-5 border-2 border-lime-700 border-t-transparent rounded-full animate-spin" />
          </div>
          <div>
            <h3 className="text-base font-black text-gray-900 tracking-tight">
              Loading Event Registration
            </h3>
            <p className="text-xs text-gray-500 mt-1 leading-relaxed">
              Preparing delegate pass form and event details...
            </p>
          </div>
          <div className="w-full bg-gray-100 h-1.5 rounded-full overflow-hidden">
            <div className="h-full bg-lime-500 rounded-full animate-pulse w-3/4 mx-auto" />
          </div>
        </div>
      </div>
    );
  }

  // Not found or closed state
  if (!form) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-200 text-center max-w-md w-full">
          <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center mx-auto mb-3">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-black text-gray-900 mb-2">Registration Form Not Found</h2>
          <p className="text-gray-600 text-xs sm:text-sm mb-4 leading-relaxed">
            The registration link <code className="bg-gray-100 px-2 py-0.5 rounded font-mono font-bold text-gray-800">/f/{slugOrId}</code> was not found or has been removed.
          </p>
        </div>
      </div>
    );
  }

  // Unpublished / Draft / Closed state (bypassed in admin preview mode)
  if (!isPreview && form.status !== 'published') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-200 text-center max-w-md w-full space-y-4">
          <div className="w-14 h-14 bg-amber-50 text-amber-600 rounded-3xl flex items-center justify-center mx-auto shadow-xs">
            <Lock className="w-7 h-7" />
          </div>
          <div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
              {form.status === 'draft' ? 'Unpublished / Draft' : form.status === 'closed' ? 'Registration Closed' : 'Archived'}
            </span>
            <h2 className="text-xl font-black text-gray-900 mt-2">{form.title}</h2>
            <p className="text-gray-500 text-xs sm:text-sm mt-2 leading-relaxed">
              This event registration form is currently <strong>unpublished</strong> and is not accepting delegate registrations. Please check back later or contact the event administrator.
            </p>
          </div>
          <div className="pt-2">
            <a
              href="#forms"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold rounded-xl transition"
            >
              Return to Events Directory
            </a>
          </div>
        </div>
      </div>
    );
  }

  // Submission success screen with ticket pass
  if (submissionResult) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 py-6 sm:py-12 px-3 sm:px-6">
        <div className="max-w-2xl mx-auto space-y-4">
          {submissionResult.isDuplicate && (
            <div className="bg-amber-500/10 border-2 border-amber-500/30 p-5 rounded-3xl space-y-3 text-amber-950 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs mt-0.5">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div>
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-900 text-[10px] font-black uppercase tracking-wider">
                    Registration Already Exists
                  </span>
                  <h3 className="text-base font-black text-amber-950 mt-1">
                    An account with "{submissionResult.response.email}" has already registered!
                  </h3>
                  <p className="text-xs text-amber-900/90 mt-1 leading-relaxed">
                    Re-registering with the same email is not permitted to prevent duplicate pass creation. Your existing confirmed registration pass code is <strong className="font-mono text-amber-950">{submissionResult.response.reference}</strong>.
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-amber-500/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-amber-800 font-semibold">Your confirmed event pass is ready below:</span>
                <button
                  type="button"
                  onClick={() => {
                    sessionStorage.setItem('eventform_quick_code', submissionResult.response.reference);
                    window.location.hash = 'portal';
                  }}
                  className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition shadow-2xs"
                >
                  Manage in Registrant Portal &rarr;
                </button>
              </div>
            </div>
          )}

          {submissionResult.response.parent_registration_id && (
            <div className="bg-lime-50 border border-lime-200 p-4 sm:p-5 rounded-3xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-lime-950 text-xs sm:text-sm font-medium shadow-xs">
              <div className="flex items-center gap-3">
                <Users className="w-5 h-5 text-lime-700 shrink-0" />
                <div>
                  <strong>Child Registration Confirmed!</strong> Linked to Parent Account (<span className="font-mono font-bold text-lime-800">{submissionResult.response.parent_registration_id}</span>).
                  <div className="text-xs text-lime-800 mt-0.5">Please check your email for individual updates. Your parent can view and manage this pass in their portal dashboard.</div>
                </div>
              </div>
              <button
                onClick={() => {
                  sessionStorage.setItem('eventform_quick_code', submissionResult.response.parent_registration_id!);
                  window.location.hash = 'portal';
                }}
                className="px-4 py-2 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold transition shrink-0 cursor-pointer shadow-xs border border-lime-500/40"
              >
                Open Parent Dashboard
              </button>
            </div>
          )}

          <TicketPass
            response={submissionResult.response}
            form={form}
            onRegisterAnother={handleResetForAnother}
          />
        </div>
      </div>
    );
  }

  const primaryColor = form.themeColor || '#A3E635';
  const primaryTextColor = isLightHex(primaryColor) ? '#050706' : '#ffffff';
  const isUniversalWorshipEvent =
    !form.ownerId || form.ownerId === 'admin-1' || form.slug?.toLowerCase().includes('worship');

  // Calculate question progress
  const countableQuestions = form.questions.filter((q) => q.type !== 'section_header');
  const totalQuestions = countableQuestions.length;
  const answeredCount = countableQuestions.filter((q) => {
    const val = answers[q.id];
    if (val === undefined || val === null || val === '') return false;
    if (Array.isArray(val) && val.length === 0) return false;
    return true;
  }).length;
  const progressPercent = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;

  return (
    <div className="min-h-screen bg-[#F8FAF6] py-4 sm:py-8 px-3 sm:px-6 font-sans">
      <div className="max-w-2xl mx-auto space-y-4">
        {/* Child Registration under Parent Account Indicator Banner */}
        {resolvedParentCode && (
          <div className="bg-lime-50 border-2 border-lime-400/60 rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-[#A3E635] text-[#050706] flex items-center justify-center shrink-0 shadow-xs border border-lime-500/40">
                <Users className="w-6 h-6" />
              </div>
              <div>
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-lime-200/80 text-lime-900 text-[10px] font-black uppercase tracking-wider mb-1">
                  Child / Dependent Direct Link
                </span>
                <h3 className="text-base font-black text-gray-900 leading-snug">
                  Registering under Parent: <span className="text-lime-800 font-extrabold">{parentRecord ? parentRecord.fullName : resolvedParentCode}</span>
                </h3>
                <p className="text-xs text-gray-600 mt-0.5">
                  Parent Reference: <strong className="font-mono text-lime-800">{resolvedParentCode}</strong>
                  {(parentRecord?.answers?.['Church / Ministry'] || answers['Church / Ministry']) && (
                    <> • Church / Ministry: <strong className="text-gray-800">{parentRecord?.answers?.['Church / Ministry'] || answers['Church / Ministry']}</strong></>
                  )}
                </p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-xl">
                <Check className="w-3.5 h-3.5" /> No Code Entry Required
              </span>
            </div>
          </div>
        )}

        {/* Form Cover Card */}
        <div className="bg-white rounded-3xl shadow-sm border border-gray-200/90 overflow-hidden">
          {/* Cover Banner */}
          {form.coverImage && (
            <div className="h-44 sm:h-64 w-full overflow-hidden relative">
              <img
                src={form.coverImage}
                alt={form.title}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
            </div>
          )}

          {/* Color accent line */}
          <div className="h-3 w-full" style={{ backgroundColor: primaryColor }} />

          <div className="p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span
                className="px-3.5 py-1 rounded-full text-[11px] font-black uppercase tracking-wider shadow-sm"
                style={{ backgroundColor: primaryColor, color: primaryTextColor }}
              >
                Official Event Registration
              </span>
              {form.eventDate && (
                <DaysToEventCounter eventDate={form.eventDate} variant="header" />
              )}
              <span className="text-xs text-gray-400 font-semibold flex items-center gap-1 ml-auto">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                Verified Pass
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-gray-900 tracking-tight leading-tight">
              {form.title}
            </h1>

            {/* Event Metadata: Date & Location - Highly Visible */}
            {(form.eventDate || form.eventLocation) && (
              <div className="mt-5 p-4 sm:p-5 rounded-2xl bg-[#050706] text-white border border-lime-400/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
                {form.eventDate && (
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-[#A3E635] text-[#050706] flex items-center justify-center shrink-0 font-bold shadow-xs">
                      <Calendar className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-[10px] font-black uppercase tracking-wider text-lime-400">Official Event Date & Time</div>
                      <div className="text-sm sm:text-base font-extrabold text-white tracking-tight mt-0.5">
                        {new Date(form.eventDate).toLocaleString('en-US', {
                          dateStyle: 'full',
                          timeStyle: 'short',
                        })}
                      </div>
                    </div>
                  </div>
                )}
                {form.eventLocation && (
                  <div className="flex items-center gap-3 pt-2 sm:pt-0 sm:border-l sm:border-white/15 sm:pl-4">
                    <div className="w-11 h-11 rounded-xl bg-[#A3E635]/20 text-[#A3E635] border border-[#A3E635]/40 flex items-center justify-center shrink-0">
                      <MapPin className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-[10px] font-black uppercase tracking-wider text-[#A3E635]">Venue / Location</div>
                      <div className="text-xs sm:text-sm font-bold text-zinc-200 mt-0.5">{form.eventLocation}</div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Description */}
            {form.description && (
              <p className="mt-4 text-gray-600 text-xs sm:text-sm leading-relaxed whitespace-pre-line">
                {form.description}
              </p>
            )}

            {/* Required field indicator & Progress */}
            <div className="mt-5 pt-4 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="text-lime-600 font-bold">* Indicates required question</span>
              {totalQuestions > 0 && (
                <div className="flex items-center gap-2 text-gray-500 font-medium">
                  <span>{answeredCount} of {totalQuestions} answered</span>
                  <div className="w-20 bg-gray-200 h-2 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${progressPercent}%`, backgroundColor: primaryColor }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Questions Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {form.questions.map((q, qIndex) => {
            const hasError = !!errors[q.id];

            // Section Header rendering
            if (q.type === 'section_header') {
              return (
                <div
                  key={q.id}
                  className="bg-white rounded-3xl p-6 border-l-6 shadow-sm border border-lime-200/80 my-6"
                  style={{ borderLeftColor: primaryColor }}
                >
                  <h3 className="text-lg font-black text-gray-900 tracking-tight">{q.title}</h3>
                  {q.description && (
                    <p className="mt-1 text-xs text-gray-500 leading-relaxed">{q.description}</p>
                  )}
                </div>
              );
            }

            return (
              <div
                key={q.id}
                className={`bg-white rounded-3xl p-6 sm:p-7 shadow-xs border transition-all ${
                  hasError
                    ? 'border-rose-400 ring-2 ring-rose-100 has-form-error'
                    : 'border-gray-200/90 hover:border-lime-300'
                }`}
              >
                {/* Question Header */}
                <div className="mb-3">
                  <div className="flex items-start justify-between gap-2">
                    <label className="block text-sm sm:text-base font-extrabold text-gray-900 leading-snug">
                      {q.title}
                      {q.required && <span className="text-lime-600 ml-1 font-black">*</span>}
                    </label>
                  </div>
                  {q.description && (
                    <p className="mt-1 text-xs text-gray-500 leading-relaxed">{q.description}</p>
                  )}
                </div>

                {/* Input Controls */}
                <div className="mt-3">
                  {/* Short Answer */}
                  {q.type === 'short_answer' && (
                    <input
                      type="text"
                      placeholder={q.placeholder || 'Your answer'}
                      value={answers[q.id] || ''}
                      onChange={(e) => handleInputChange(q.id, e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50/70 border border-gray-200 rounded-2xl text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 focus:border-lime-500 transition"
                    />
                  )}

                  {/* Paragraph */}
                  {q.type === 'paragraph' && (
                    <textarea
                      rows={3}
                      placeholder={q.placeholder || 'Your answer'}
                      value={answers[q.id] || ''}
                      onChange={(e) => handleInputChange(q.id, e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50/70 border border-gray-200 rounded-2xl text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 focus:border-lime-500 transition leading-relaxed"
                    />
                  )}

                  {/* Email */}
                  {q.type === 'email' && (
                    <div className="relative">
                      <input
                        type="email"
                        placeholder={q.placeholder || 'you@example.com'}
                        value={answers[q.id] || ''}
                        onChange={(e) => handleInputChange(q.id, e.target.value)}
                        className="w-full pl-11 pr-4 py-3 bg-slate-50/70 border border-gray-200 rounded-2xl text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 focus:border-lime-500 transition"
                      />
                      <Mail className="w-4 h-4 text-gray-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    </div>
                  )}

                  {/* Phone */}
                  {q.type === 'phone' && (
                    <input
                      type="tel"
                      placeholder={q.placeholder || '+1 (555) 000-0000'}
                      value={answers[q.id] || ''}
                      onChange={(e) => handleInputChange(q.id, e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50/70 border border-gray-200 rounded-2xl text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 focus:border-lime-500 transition"
                    />
                  )}

                  {/* Number */}
                  {q.type === 'number' && (
                    <input
                      type="number"
                      placeholder={q.placeholder || '0'}
                      value={answers[q.id] || ''}
                      onChange={(e) => handleInputChange(q.id, e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50/70 border border-gray-200 rounded-2xl text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 focus:border-lime-500 transition"
                    />
                  )}

                  {/* Date */}
                  {q.type === 'date' && (
                    <input
                      type="date"
                      value={answers[q.id] || ''}
                      onChange={(e) => handleInputChange(q.id, e.target.value)}
                      className="w-full px-4 py-3 bg-slate-50/70 border border-gray-200 rounded-2xl text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 focus:border-lime-500 transition"
                    />
                  )}

                  {/* Multiple Choice */}
                  {q.type === 'multiple_choice' && (
                    <div className="space-y-2">
                      {(q.options || []).map((opt, optIdx) => {
                        const isSelected = answers[q.id] === opt;
                        return (
                          <label
                            key={optIdx}
                            onClick={() => handleInputChange(q.id, opt)}
                            className={`flex items-center gap-3 p-3.5 rounded-2xl border transition cursor-pointer select-none ${
                              isSelected
                                ? 'bg-lime-50/80 border-lime-500 shadow-2xs'
                                : 'bg-slate-50/50 hover:bg-lime-50/30 border-gray-200'
                            }`}
                          >
                            <input
                              type="radio"
                              name={q.id}
                              value={opt}
                              checked={isSelected}
                              onChange={() => handleInputChange(q.id, opt)}
                              className="w-4 h-4 accent-[#65a30d] text-lime-700 focus:ring-lime-500"
                            />
                            <span className={`text-xs sm:text-sm font-semibold ${isSelected ? 'text-lime-950 font-bold' : 'text-gray-800'}`}>
                              {opt}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {/* Checkboxes */}
                  {q.type === 'checkboxes' && (
                    <div className="space-y-2">
                      {(q.options || []).map((opt, optIdx) => {
                        const currentArr = (answers[q.id] as string[]) || [];
                        const isChecked = currentArr.includes(opt);
                        return (
                          <label
                            key={optIdx}
                            onClick={() => handleCheckboxChange(q.id, opt)}
                            className={`flex items-center gap-3 p-3.5 rounded-2xl border transition cursor-pointer select-none ${
                              isChecked
                                ? 'bg-lime-50/80 border-lime-500 shadow-2xs'
                                : 'bg-slate-50/50 hover:bg-lime-50/30 border-gray-200'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleCheckboxChange(q.id, opt)}
                              className="w-4 h-4 accent-[#65a30d] text-lime-700 rounded focus:ring-lime-500"
                            />
                            <span className={`text-xs sm:text-sm font-semibold ${isChecked ? 'text-lime-950 font-bold' : 'text-gray-800'}`}>
                              {opt}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {/* Dropdown */}
                  {q.type === 'dropdown' && (
                    <div className="relative">
                      <select
                        value={answers[q.id] || ''}
                        onChange={(e) => handleInputChange(q.id, e.target.value)}
                        className="w-full px-4 py-3 bg-slate-50/70 border border-gray-200 rounded-2xl text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 focus:border-lime-500 transition appearance-none cursor-pointer"
                      >
                        <option value="">-- Select an option --</option>
                        {(q.options || []).map((opt, optIdx) => (
                          <option key={optIdx} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-gray-400 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  )}

                  {/* Yes / No */}
                  {q.type === 'yes_no' && (
                    <div className="grid grid-cols-2 gap-3">
                      {['Yes', 'No'].map((choice) => {
                        const isChosen = answers[q.id] === choice;
                        return (
                          <button
                            key={choice}
                            type="button"
                            onClick={() => handleInputChange(q.id, choice)}
                            className={`py-3 px-4 rounded-2xl text-sm font-extrabold border transition cursor-pointer flex items-center justify-center gap-2 ${
                              isChosen
                                ? 'bg-[#A3E635] text-[#050706] border-lime-500 shadow-sm'
                                : 'bg-slate-50 hover:bg-lime-50/50 text-gray-800 border-gray-200'
                            }`}
                          >
                            {isChosen && <Check className="w-4 h-4 text-[#050706]" />}
                            {choice}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Image Upload question */}
                  {q.type === 'image_upload' && (
                    <div>
                      <input
                        type="file"
                        ref={(el) => {
                          imageInputRefs.current[q.id] = el;
                        }}
                        accept="image/jpeg,image/png,image/webp,image/jpg"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handlePhotoUploadForQuestion(q.id, file);
                        }}
                        className="hidden"
                      />

                      {answers[q.id] ? (
                        <div className="flex items-center gap-4 p-3 bg-slate-50 border border-gray-200 rounded-2xl">
                          <img
                            src={answers[q.id]}
                            alt="Uploaded photo"
                            className="w-16 h-16 rounded-xl object-cover border border-gray-200 shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <span className="text-xs font-bold text-gray-800 block truncate">Photo attached</span>
                            <span className="text-[11px] text-emerald-600 font-semibold flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Ready for pass verification
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setCropTarget({ qId: q.id, src: String(answers[q.id]) })}
                              className="inline-flex items-center gap-1 text-xs text-lime-800 bg-lime-100 hover:bg-lime-200 font-bold px-2.5 py-1.5 rounded-xl transition cursor-pointer"
                            >
                              <Crop className="w-3 h-3" />
                              Crop
                            </button>
                            <button
                              type="button"
                              onClick={() => handleInputChange(q.id, undefined)}
                              className="text-xs text-rose-600 hover:text-rose-800 font-bold px-2 py-1.5 cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => imageInputRefs.current[q.id]?.click()}
                            className="flex-1 py-3 px-4 bg-slate-50 hover:bg-lime-50/60 border border-gray-200 hover:border-lime-300 text-gray-800 rounded-2xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <FolderOpen className="w-4 h-4 text-lime-700" />
                            Select Photo from Gallery
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Validation Error Message */}
                {hasError && (
                  <p className="mt-2 text-xs font-bold text-rose-600 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {errors[q.id]}
                  </p>
                )}
              </div>
            );
          })}

          {/* Universal Church / Ministry Question (Universal Admin / Worship Encounter only if omitted) */}
          {isUniversalWorshipEvent &&
            !form.questions.some(
              (q) => q.title.toLowerCase().includes('church') || q.title.toLowerCase().includes('ministry')
            ) && (
            <div className="bg-white rounded-3xl p-6 sm:p-7 shadow-xs border border-gray-200/90 hover:border-lime-300 transition-all">
              <div className="mb-3">
                <label className="block text-sm sm:text-base font-extrabold text-gray-900 leading-snug flex items-center gap-2">
                  <Building className="w-4 h-4 text-lime-700" />
                  <span>Church / Ministry Affiliation</span>
                </label>
                <p className="mt-1 text-xs text-gray-500 leading-relaxed">
                  {resolvedParentCode
                    ? 'Pre-filled from parent account (you may edit if different)'
                    : 'Home church, parish, or ministry denomination'}
                </p>
              </div>
              <div className="mt-3">
                <input
                  type="text"
                  placeholder="e.g. Grace Chapel"
                  value={answers['Church / Ministry'] || ''}
                  onChange={(e) => handleInputChange('Church / Ministry', e.target.value)}
                  className="w-full px-4 py-3 bg-slate-50/70 border border-gray-200 rounded-2xl text-sm text-gray-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-lime-500 focus:border-lime-500 transition"
                />
              </div>
            </div>
          )}

          {/* Form Bottom Submission Bar */}
          <div className="bg-white rounded-3xl p-6 sm:p-7 border border-lime-200/80 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-xs text-gray-500 text-center sm:text-left">
              <span className="font-semibold text-gray-700 block sm:inline">
                Instant digital QR ticket pass generated upon submission.
              </span>{' '}
              A confirmation email will be dispatched automatically.
            </div>

            <button
              type="submit"
              disabled={submitting}
              style={{ backgroundColor: primaryColor, color: primaryTextColor }}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-3.5 hover:brightness-95 font-extrabold text-sm rounded-2xl shadow-lg shadow-lime-400/35 transition cursor-pointer disabled:opacity-50 active:scale-95 shrink-0"
            >
              {submitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Generating Pass...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  Complete Registration
                </>
              )}
            </button>
          </div>
        </form>

        {/* Existing Registrant Portal Quick Access Box (Obsidian + Electric Lime) */}
        <div className="bg-[#0D110E] border border-lime-400/25 text-white rounded-3xl p-6 sm:p-7 shadow-xl space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="inline-block px-2.5 py-0.5 rounded-full bg-lime-400/15 border border-lime-400/30 text-[#A3E635] text-[10px] font-bold uppercase tracking-wider mb-1.5">
                Already Registered?
              </span>
              <h3 className="text-base font-black tracking-tight text-white">
                Register a Child or Manage Your Pass
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Enter your unique Registration Code (e.g. EVT-2026-XXXX) to open your dashboard and add a child.
              </p>
            </div>

            <button
              onClick={() => {
                window.location.hash = 'portal';
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-white border border-white/15 rounded-xl text-xs font-bold transition cursor-pointer shrink-0"
            >
              <span>Open Full Portal</span>
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const inputEl = (e.currentTarget.elements.namedItem('quickCode') as HTMLInputElement);
              const code = inputEl?.value?.trim().toUpperCase();
              if (code) {
                window.location.hash = `portal`;
                sessionStorage.setItem('eventform_quick_code', code);
              }
            }}
            className="flex flex-col sm:flex-row gap-2 pt-3 border-t border-white/10"
          >
            <input
              type="text"
              name="quickCode"
              placeholder="Enter Registration Code (e.g. EVT-2026-X7K9)"
              className="flex-1 px-4 py-2.5 text-xs bg-[#050706] border border-white/15 rounded-xl text-white placeholder:text-zinc-500 font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-[#A3E635]"
              required
            />
            <button
              type="submit"
              className="px-5 py-2.5 bg-[#A3E635] hover:bg-[#B4F71E] text-[#050706] rounded-xl text-xs font-extrabold transition cursor-pointer shadow-sm shrink-0"
            >
              Enter Dashboard
            </button>
          </form>
        </div>

        {/* Public Footer */}
        <div className="flex flex-col items-center justify-center gap-2 py-6 text-xs text-gray-500">
          <BrandLogo variant="light" size="sm" />
          <p className="text-gray-400">Powered by Forgex Network • Official Event Registration</p>
        </div>
      </div>

      <ImageCropperModal
        isOpen={Boolean(cropTarget)}
        imageSrc={cropTarget?.src || ''}
        title="Crop Uploaded Photo"
        defaultAspect="1:1"
        maxOutputWidth={800}
        onCancel={() => setCropTarget(null)}
        onError={(msg) => showToast(msg, 'error')}
        onApply={(croppedDataUrl) => {
          if (cropTarget) {
            handleInputChange(cropTarget.qId, croppedDataUrl);
            showToast('Cropped photo saved', 'success');
          }
          setCropTarget(null);
        }}
      />
    </div>
  );
};
