import React, { useState, useEffect } from 'react';
import { VolunteerForm, VolunteerRegistration, Question } from '../types';
import { dbService, formatShortUrl } from '../services/db';
import { BrandLogo } from './BrandLogo';
import {
  CheckCircle2,
  ExternalLink,
  Mail,
  AlertCircle,
  Copy,
  Check,
  MessageCircle,
  Send,
  Users,
} from 'lucide-react';

interface PublicVolunteerFormProps {
  slugOrId: string;
}

export const PublicVolunteerForm: React.FC<PublicVolunteerFormProps> = ({ slugOrId }) => {
  const [form, setForm] = useState<VolunteerForm | null>(() =>
    dbService.getCachedPublicVolunteerForm(slugOrId)
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(
    () => !dbService.getCachedPublicVolunteerForm(slugOrId)
  );
  const [headerImgFailed, setHeaderImgFailed] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [category, setCategory] = useState('');
  const [answers, setAnswers] = useState<Record<string, any>>({});

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [submittedResult, setSubmittedResult] = useState<{
    registration: VolunteerRegistration;
    whatsappLink: string;
    whatsappShortCode?: string;
    emailDelivery?: { status: 'SENT' | 'FAILED' | 'SKIPPED'; error?: string; provider?: string };
  } | null>(null);
  const [copiedWhatsapp, setCopiedWhatsapp] = useState(false);

  useEffect(() => {
    let active = true;
    const cached = dbService.getCachedPublicVolunteerForm(slugOrId);
    setForm(cached);
    setLoading(!cached);
    setLoadError(null);
    setSubmittedResult(null);
    setHeaderImgFailed(false);
    if (cached && Array.isArray(cached.categories) && cached.categories.length > 0) {
      setCategory(cached.categories[0]);
    }

    dbService
      .getPublicVolunteerForm(slugOrId)
      .then(({ form: fetched, error }) => {
        if (!active) return;
        if (!fetched) {
          setForm(null);
          setLoadError(error || 'Volunteer registration form not found.');
          return;
        }
        setForm(fetched);
        setHeaderImgFailed(false);
        const cats = Array.isArray(fetched.categories) ? fetched.categories : [];
        if (cats.length > 0) {
          setCategory((prev) => prev || cats[0]);
        }
      })
      .catch((err: any) => {
        if (!active) return;
        if (!cached) {
          setForm(null);
          setLoadError(err?.message || 'Unable to load volunteer registration form.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slugOrId]);

  const handleCheckboxToggle = (questionId: string, option: string) => {
    setAnswers((prev) => {
      const current = Array.isArray(prev[questionId]) ? [...prev[questionId]] : [];
      const exists = current.includes(option);
      return {
        ...prev,
        [questionId]: exists ? current.filter((item) => item !== option) : [...current, option],
      };
    });
  };

  const renderBrandFooter = () => (
    <div className="pt-4 pb-6 flex flex-col items-center justify-center gap-2 text-xs text-[#E8E8E8]/60">
      <BrandLogo variant="dark" size="sm" />
      <p className="text-[#E8E8E8]/55">Event Form powered by Forgex Network</p>
    </div>
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSubmitError(null);

    const formQuestions = Array.isArray(form.questions) ? form.questions : [];
    const usesCustomOnly = Boolean(
      form.customQuestionsOnly || formQuestions.some((q) => Boolean(q?.systemRole))
    );

    let cleanName = fullName.trim();
    let cleanEmail = email.trim().toLowerCase();
    let cleanPhone = phone.trim();
    let cleanCategory = category.trim();

    if (usesCustomOnly) {
      const valAsString = (val: any): string =>
        Array.isArray(val) ? val.map(String).join(', ').trim() : String(val ?? '').trim();

      const nameQ = formQuestions.find((q) => q.systemRole === 'full_name');
      const emailQ =
        formQuestions.find((q) => q.systemRole === 'email') ||
        formQuestions.find((q) => q.type === 'email');
      const phoneQ =
        formQuestions.find((q) => q.systemRole === 'phone') ||
        formQuestions.find((q) => q.type === 'phone');
      const catQ = formQuestions.find((q) => q.systemRole === 'category');

      cleanName = nameQ ? valAsString(answers[nameQ.id]) : '';
      cleanEmail = emailQ ? valAsString(answers[emailQ.id]).toLowerCase() : '';
      cleanPhone = phoneQ ? valAsString(answers[phoneQ.id]) : '';
      cleanCategory = catQ ? valAsString(answers[catQ.id]) : '';

      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setSubmitError('Please enter a valid email address.');
        return;
      }

      if (!cleanName) {
        const firstTextQ = formQuestions.find(
          (q) => q.type !== 'section_header' && q.id !== emailQ?.id && q.id !== phoneQ?.id && q.id !== catQ?.id
        );
        const fallbackName = firstTextQ ? valAsString(answers[firstTextQ.id]) : '';
        cleanName = fallbackName || 'Volunteer';
      }
      if (!cleanCategory) {
        cleanCategory = (Array.isArray(form.categories) && form.categories[0]) || 'General';
      }
    } else {
      if (!cleanName) {
        setSubmitError('Please enter your full name.');
        return;
      }
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setSubmitError('Please enter a valid email address.');
        return;
      }
      if (!cleanCategory) {
        setSubmitError('Please choose a volunteer category or team.');
        return;
      }
    }

    for (const q of formQuestions) {
      if (!q || q.type === 'section_header' || !q.required) continue;
      const val = answers[q.id];
      const empty =
        val === undefined ||
        val === null ||
        (typeof val === 'string' && !val.trim()) ||
        (Array.isArray(val) && val.length === 0);
      if (empty) {
        setSubmitError(`Please complete required field: "${q.title}"`);
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await dbService.submitVolunteerRegistration({
        formId: form.id,
        fullName: cleanName,
        email: cleanEmail,
        phone: cleanPhone || undefined,
        category: cleanCategory,
        answers,
      });
      setSubmittedResult(res);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      setSubmitError(err?.message || 'Unable to submit volunteer registration. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderQuestionField = (q: Question) => {
    if (q.type === 'section_header') {
      return (
        <div key={q.id} className="pt-4 pb-1 border-b border-white/10">
          <h3 className="text-base font-black text-white">{q.title}</h3>
          {q.description && <p className="text-xs text-[#E8E8E8]/65 mt-1">{q.description}</p>}
        </div>
      );
    }

    const val = answers[q.id];

    return (
      <div key={q.id} className="space-y-2">
        <label className="block text-xs font-bold text-[#E8E8E8]">
          {q.title}
          {q.required && <span className="text-[#C0FD02] ml-1">*</span>}
        </label>
        {q.description && <p className="text-[11px] text-[#E8E8E8]/60">{q.description}</p>}

        {(q.type === 'short_answer' ||
          q.type === 'email' ||
          q.type === 'phone' ||
          q.type === 'number' ||
          q.type === 'date') && (
          <input
            type={
              q.type === 'email'
                ? 'email'
                : q.type === 'phone'
                ? 'tel'
                : q.type === 'number'
                ? 'number'
                : q.type === 'date'
                ? 'date'
                : 'text'
            }
            required={q.required}
            value={typeof val === 'string' || typeof val === 'number' ? String(val) : ''}
            onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
            placeholder={q.placeholder || 'Enter your response...'}
            className="w-full min-h-[44px] bg-[#0A140F] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 transition"
          />
        )}

        {q.type === 'paragraph' && (
          <textarea
            required={q.required}
            rows={4}
            value={typeof val === 'string' ? val : ''}
            onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
            placeholder={q.placeholder || 'Share details...'}
            className="w-full bg-[#0A140F] border border-white/15 rounded-xl px-4 py-3 text-sm text-white placeholder-white/30 focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 transition resize-y"
          />
        )}

        {q.type === 'dropdown' && (
          <select
            required={q.required}
            value={typeof val === 'string' ? val : ''}
            onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
            className="w-full min-h-[44px] bg-[#0A140F] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 transition"
          >
            <option value="">Select an option...</option>
            {(q.options || []).map((opt, idx) => (
              <option key={idx} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        )}

        {(q.type === 'multiple_choice' || q.type === 'yes_no') && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(q.type === 'yes_no' ? ['Yes', 'No'] : q.options || []).map((opt, idx) => {
              const selected = val === opt;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                  className={`text-left px-4 py-3 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center justify-between ${
                    selected
                      ? 'bg-[#C0FD02]/15 border-[#C0FD02] text-[#C0FD02]'
                      : 'bg-[#0A140F] border-white/15 text-[#E8E8E8] hover:border-white/35'
                  }`}
                >
                  <span>{opt}</span>
                  {selected && <Check className="w-4 h-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        )}

        {q.type === 'checkboxes' && (
          <div className="space-y-2">
            {(q.options || []).map((opt, idx) => {
              const current = Array.isArray(val) ? val : [];
              const checked = current.includes(opt);
              return (
                <label
                  key={idx}
                  className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                    checked
                      ? 'bg-[#C0FD02]/15 border-[#C0FD02] text-white'
                      : 'bg-[#0A140F] border-white/15 text-[#E8E8E8]/85 hover:border-white/35'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleCheckboxToggle(q.id, opt)}
                    className="w-4 h-4 accent-[#C0FD02] rounded cursor-pointer"
                  />
                  <span>{opt}</span>
                </label>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex flex-col items-center justify-center p-6 gap-4">
        <div className="w-8 h-8 border-[3px] border-[#C0FD02]/30 border-t-[#C0FD02] rounded-full animate-spin" />
        <p className="text-xs font-black uppercase tracking-widest text-[#C0FD02]">
          Loading Volunteer Registration...
        </p>
      </div>
    );
  }

  if (!form || loadError) {
    return (
      <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[#0F1B15] border border-white/10 rounded-[28px] p-8 text-center shadow-2xl space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-amber-300 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-black text-white">Volunteer Form Unavailable</h1>
          <p className="text-sm text-[#E8E8E8]/70 leading-relaxed">
            {loadError || 'This volunteer registration link is either closed or unavailable.'}
          </p>
          <button
            type="button"
            onClick={() => {
              window.location.hash = '';
              if (window.location.pathname.startsWith('/v/')) {
                window.history.replaceState({}, '', '/');
              }
              window.location.reload();
            }}
            className="px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer transition"
          >
            Return to Home
          </button>
        </div>
      </div>
    );
  }

  if (submittedResult) {
    const safeWhatsapp = dbService.sanitizeVolunteerHttpUrl(submittedResult.whatsappLink);
    const displayWhatsappUrl = submittedResult.whatsappShortCode
      ? formatShortUrl(submittedResult.whatsappShortCode)
      : safeWhatsapp;
    const emailStatus = submittedResult.emailDelivery?.status;
    const regEmail = submittedResult.registration.email;

    return (
      <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] py-10 px-4 sm:px-6 flex flex-col items-center justify-center gap-4">
        <div className="max-w-xl w-full bg-[#0F1B15] border border-[#C0FD02]/35 rounded-[32px] p-6 sm:p-10 shadow-2xl space-y-6">
          <div className="text-center space-y-3">
            <div className="w-16 h-16 rounded-full bg-[#C0FD02]/15 border-2 border-[#C0FD02] text-[#C0FD02] flex items-center justify-center mx-auto shadow-[0_0_30px_rgba(192,253,2,0.3)]">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div className="text-[11px] font-black uppercase tracking-widest text-[#C0FD02]">
              Volunteer Registration Complete
            </div>

            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Welcome aboard, {submittedResult.registration.fullName}!
            </h1>

            <p className="text-sm text-[#E8E8E8]/80 leading-relaxed">
              {form.confirmationMessage?.trim() ||
                `Thank you for registering to serve under ${submittedResult.registration.category}. Join the volunteer WhatsApp group below right away for coordination and updates.`}
            </p>
          </div>

          <div className="bg-[#0A140F] rounded-2xl border border-white/10 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[#E8E8E8]/55">Form</span>
              <span className="font-bold text-white text-right">{form.title}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[#E8E8E8]/55">Team / Category</span>
              <span className="font-bold text-[#C0FD02] text-right">{submittedResult.registration.category}</span>
            </div>
            {regEmail && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#E8E8E8]/55">Email</span>
                <span className="font-mono text-[#E8E8E8] text-right truncate">{regEmail}</span>
              </div>
            )}
          </div>

          {safeWhatsapp ? (
            <div className="space-y-3">
              <a
                href={displayWhatsappUrl || safeWhatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[56px] py-4 px-6 bg-[#25D366] hover:bg-[#20BD5A] text-[#052E16] rounded-2xl text-sm sm:text-base font-black tracking-wide uppercase flex items-center justify-center gap-2.5 shadow-xl shadow-[#25D366]/20 transition active:scale-[0.99]"
              >
                <MessageCircle className="w-5 h-5 stroke-[2.5]" />
                <span>Join Volunteer WhatsApp Group</span>
                <ExternalLink className="w-4 h-4 stroke-[2.5]" />
              </a>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(displayWhatsappUrl || safeWhatsapp);
                  setCopiedWhatsapp(true);
                  setTimeout(() => setCopiedWhatsapp(false), 2500);
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-[#E8E8E8] flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {copiedWhatsapp ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#C0FD02]" />
                    <span className="text-[#C0FD02]">WhatsApp Group Link Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy WhatsApp Invite Link</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/30 text-xs text-amber-200 text-center">
              Your registration is recorded! The organizer has not attached a WhatsApp group invitation link to this form yet.
            </div>
          )}

          {regEmail && (
            <div className="p-3.5 rounded-2xl bg-[#0A140F] border border-white/10 flex items-start gap-2.5 text-xs">
              <Mail className="w-4 h-4 text-[#C0FD02] shrink-0 mt-0.5" />
              <div className="text-[#E8E8E8]/80 leading-relaxed">
                {emailStatus === 'SENT' ? (
                  <span>
                    A confirmation email containing the WhatsApp group invitation link has been sent to{' '}
                    <strong className="text-white">{regEmail}</strong>.
                  </span>
                ) : (
                  <span>
                    Your volunteer record has been saved for{' '}
                    <strong className="text-white">{regEmail}</strong>.
                    {submittedResult.emailDelivery?.error
                      ? ` Automatic confirmation email note: ${submittedResult.emailDelivery.error}`
                      : ''}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="text-center pt-1">
            <button
              type="button"
              onClick={() => {
                setSubmittedResult(null);
                setFullName('');
                setEmail('');
                setPhone('');
                setAnswers({});
              }}
              className="text-xs font-bold text-[#E8E8E8]/60 hover:text-[#C0FD02] transition cursor-pointer"
            >
              Register another volunteer
            </button>
          </div>
        </div>

        {renderBrandFooter()}
      </div>
    );
  }

  const categories = Array.isArray(form.categories) && form.categories.length > 0 ? form.categories : ['General Volunteer'];
  const formQuestions = Array.isArray(form.questions) ? form.questions : [];
  const usesCustomQuestionsOnly = Boolean(
    form.customQuestionsOnly || formQuestions.some((q) => Boolean(q?.systemRole))
  );

  return (
    <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] py-8 sm:py-12 px-4 sm:px-6 flex flex-col justify-between">
      <div className="max-w-2xl mx-auto w-full space-y-6">
        <div className="bg-[#0F1B15] border border-white/10 rounded-[28px] overflow-hidden shadow-2xl">
          {form.headerImage && !headerImgFailed && (
            <div className="w-full h-48 sm:h-64 bg-black/40 overflow-hidden relative border-b border-white/10">
              <img
                src={form.headerImage}
                alt={form.title}
                className="w-full h-full object-cover"
                onError={() => setHeaderImgFailed(true)}
              />
            </div>
          )}
          <div className="p-6 sm:p-8 space-y-4">
            <div className="text-[11px] font-black uppercase tracking-widest text-[#C0FD02] flex items-center gap-2">
              <Users className="w-3.5 h-3.5" />
              <span>Volunteer Registration</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-tight">
              {form.title}
            </h1>
            {form.description && (
              <p className="text-sm text-[#E8E8E8]/75 leading-relaxed whitespace-pre-line">
                {form.description}
              </p>
            )}
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-[#0F1B15] border border-white/10 rounded-[28px] p-6 sm:p-8 shadow-2xl space-y-5"
        >
          {submitError && (
            <div className="p-3.5 rounded-2xl bg-red-500/15 border border-red-400/35 text-red-200 text-xs font-semibold flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {!usesCustomQuestionsOnly && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2 sm:col-span-2">
                  <label className="block text-xs font-bold text-[#E8E8E8]">
                    Full Name <span className="text-[#C0FD02]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="w-full min-h-[44px] bg-[#0A140F] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 transition"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-[#E8E8E8]">
                    Email Address <span className="text-[#C0FD02]">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full min-h-[44px] bg-[#0A140F] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 transition"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-bold text-[#E8E8E8]">
                    Phone / WhatsApp Number
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555 000 0000"
                    className="w-full min-h-[44px] bg-[#0A140F] border border-white/15 rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 transition"
                  />
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="block text-xs font-bold text-[#E8E8E8]">
                  Select Volunteer Category / Team <span className="text-[#C0FD02]">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {categories.map((cat) => {
                    const selected = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`text-left px-4 py-3 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center justify-between gap-2 ${
                          selected
                            ? 'bg-[#C0FD02]/15 border-[#C0FD02] text-[#C0FD02]'
                            : 'bg-[#0A140F] border-white/15 text-[#E8E8E8] hover:border-white/35'
                        }`}
                      >
                        <span className="truncate">{cat}</span>
                        {selected && <Check className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {formQuestions.length > 0 && (
            <div className={`space-y-5 ${!usesCustomQuestionsOnly ? 'pt-3 border-t border-white/10' : ''}`}>
              {formQuestions.map((q) => renderQuestionField(q))}
            </div>
          )}

          <div className="pt-3">
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[50px] py-3.5 px-6 bg-[#C0FD02] hover:brightness-95 disabled:opacity-50 text-[#0A140F] rounded-2xl text-sm font-black tracking-wide transition flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-[#C0FD02]/15"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Completing Registration...' : 'Complete Volunteer Registration'}</span>
            </button>
          </div>
        </form>

        {renderBrandFooter()}
      </div>
    </div>
  );
};

