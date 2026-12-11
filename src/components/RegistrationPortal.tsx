import React, { useState, useEffect } from 'react';
import { FormResponse, EventForm } from '../types';
import { dbService, formatShortUrl } from '../services/db';
import { TicketPass } from './TicketPass';
import {
  KeyRound,
  Users,
  UserPlus,
  ArrowRight,
  ShieldAlert,
  CheckCircle2,
  Calendar,
  MapPin,
  Trash2,
  RefreshCw,
  QrCode,
  ArrowLeft,
  Share2
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { BrandLogo } from './BrandLogo';
import confetti from 'canvas-confetti';

interface RegistrationPortalProps {
  onBackToHome?: () => void;
}

export const RegistrationPortal: React.FC<RegistrationPortalProps> = ({
  onBackToHome,
}) => {
  const { showToast } = useToast();
  const [accessCode, setAccessCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [mainRegistrant, setMainRegistrant] = useState<FormResponse | null>(null);
  const [dependents, setDependents] = useState<FormResponse[]>([]);
  const [eventForm, setEventForm] = useState<EventForm | null>(null);

  const [showAddDependentModal, setShowAddDependentModal] = useState(false);
  const [depName, setDepName] = useState('');
  const [depEmail, setDepEmail] = useState('');
  const [depPhone, setDepPhone] = useState('');
  const [depChurch, setDepChurch] = useState('');
  const [isSubmittingDep, setIsSubmittingDep] = useState(false);
  const [showShareLinkModal, setShowShareLinkModal] = useState(false);
  const [childShortUrl, setChildShortUrl] = useState<string | null>(null);
  const [loadingChildShortUrl, setLoadingChildShortUrl] = useState(false);

  const [viewingTicketResponse, setViewingTicketResponse] = useState<FormResponse | null>(null);
  const [depToDelete, setDepToDelete] = useState<FormResponse | null>(null);

  useEffect(() => {
    const quickCode = sessionStorage.getItem('eventform_quick_code');
    if (quickCode) {
      sessionStorage.removeItem('eventform_quick_code');
      setAccessCode(quickCode);
      performLogin(quickCode);
    }
  }, []);

  useEffect(() => {
    if (!showShareLinkModal || !mainRegistrant) {
      setChildShortUrl(null);
      return;
    }
    const targetSlug = eventForm?.slug || mainRegistrant.formSlug || mainRegistrant.formId || '';
    if (!targetSlug || !mainRegistrant.reference) return;

    let cancelled = false;
    setLoadingChildShortUrl(true);
    dbService
      .createChildShortLink({
        formSlug: targetSlug,
        parentRef: mainRegistrant.reference,
        formTitle: eventForm?.title || mainRegistrant.formTitle,
      })
      .then((sl) => {
        if (!cancelled && sl?.code) {
          setChildShortUrl(formatShortUrl(sl.code));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingChildShortUrl(false);
      });

    return () => {
      cancelled = true;
    };
  }, [showShareLinkModal, mainRegistrant, eventForm]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = accessCode.trim().toUpperCase();
    if (!code) {
      showToast('Please enter your unique Registration Code.', 'error');
      return;
    }
    await performLogin(code);
  };

  const performLogin = async (code: string) => {
    setLoading(true);
    try {
      const lookup = await dbService.getPassLookupByReference(code);
      const registrant = await dbService.getResponseByReference(code);
      if (!registrant) {
        showToast('Invalid Registration Code. Please check your ticket pass or email.', 'error');
        setLoading(false);
        return;
      }

      let main = registrant;
      let mainLookup = lookup;
      if (registrant.parent_registration_id) {
        const parentLookup = await dbService.getPassLookupByReference(registrant.parent_registration_id);
        const parent = await dbService.getResponseByReference(registrant.parent_registration_id);
        if (parent) main = parent;
        if (parentLookup) mainLookup = parentLookup;
      }

      setMainRegistrant(main);

      const form = await dbService.getFormBySlug(main.formSlug || main.formId);
      setEventForm(form);

      if (mainLookup && Array.isArray(mainLookup.childReferences) && mainLookup.childReferences.length > 0) {
        const deps = await dbService.getChildPassesByParent(mainLookup);
        setDependents(deps);
      } else {
        setDependents([]);
      }

      showToast(`Welcome back, ${main.fullName}!`, 'success');
    } catch (err) {
      console.error('Portal login error:', err);
      showToast('Failed to verify registration code.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleAddDependentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mainRegistrant || !eventForm) return;

    if (!depName.trim() || !depEmail.trim()) {
      showToast('Please enter at least a Full Name and Email for the child.', 'error');
      return;
    }

    setIsSubmittingDep(true);
    try {
      const churchVal = depChurch.trim() || mainRegistrant.answers?.['Church / Ministry'] || '';

      const depAnswers: Record<string, any> = {
        'Full Name': depName.trim(),
        'Email': depEmail.trim(),
        'Phone': depPhone.trim(),
        'Church / Ministry': churchVal,
        'Main Registrant Parent': mainRegistrant.reference,
        'Registration Type': 'Child / Dependent',
      };

      const churchQuestion = eventForm.questions.find(
        (q) => q.title.toLowerCase().includes('church') || q.title.toLowerCase().includes('ministry')
      );
      if (churchQuestion) {
        depAnswers[churchQuestion.id] = churchVal;
      }

      const { response: newDep } = await dbService.submitResponse(eventForm, depAnswers, {
        parent_registration_id: mainRegistrant.reference,
      });
      newDep.parent_registration_id = mainRegistrant.reference;

      setDependents((prev) => [...prev, newDep]);
      setShowAddDependentModal(false);
      setDepName('');
      setDepEmail('');
      setDepPhone('');
      setDepChurch('');

      confetti({
        particleCount: 75,
        spread: 60,
      });

      showToast(`Successfully registered child ${newDep.fullName} under your account!`, 'success');
    } catch (err) {
      console.error('Failed to add child:', err);
      showToast('Failed to register child.', 'error');
    } finally {
      setIsSubmittingDep(false);
    }
  };

  const handleDeleteDependent = (depId: string) => {
    const target = dependents.find((d) => d.id === depId) || null;
    if (target) setDepToDelete(target);
  };

  const confirmDeleteDependent = async () => {
    if (!depToDelete) return;
    const id = depToDelete.id;
    setDepToDelete(null);
    await dbService.deleteResponse(id, undefined, { parentReference: mainRegistrant?.reference });
    setDependents((prev) => prev.filter((d) => d.id !== id));
    showToast('Additional attendee removed successfully.', 'info');
  };

  if (mainRegistrant) {
    const totalAttendeesCount = 1 + dependents.length;

    return (
      <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] font-sans p-4 sm:p-8 relative overflow-x-hidden selection:bg-[#C0FD02] selection:text-[#0A140F]">
        <div className="max-w-4xl mx-auto space-y-6 relative z-10">
          {/* Top Brand Strip */}
          <div className="flex items-center justify-between gap-4 pb-2 border-b border-white/10">
            <BrandLogo variant="dark" size="sm" />
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setMainRegistrant(null);
                  setDependents([]);
                  setAccessCode('');
                }}
                className="px-4 py-2 bg-[#0F1B15] hover:bg-white/10 border border-white/15 text-[#E8E8E8] rounded-full text-xs font-bold transition cursor-pointer"
              >
                Log Out
              </button>
              {onBackToHome && (
                <button
                  onClick={onBackToHome}
                  className="px-4 py-2 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-full text-xs font-extrabold transition cursor-pointer"
                >
                  Home
                </button>
              )}
            </div>
          </div>

          {/* Portal Header */}
          <div className="bg-[#0F1B15] rounded-3xl p-6 sm:p-8 border border-[#C0FD02]/25 shadow-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[#C0FD02] text-xs font-bold uppercase tracking-wider mb-2">
                <KeyRound className="w-3.5 h-3.5" />
                <span>Registrant Dashboard</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-black text-[#E8E8E8] tracking-tight">
                {mainRegistrant.formTitle}
              </h1>
              <p className="text-xs text-[#E8E8E8]/65 mt-1">
                Manage your registration pass and additional family/group attendees linked to your account.
              </p>
            </div>
          </div>

          {/* Main Registrant Pass Summary Card */}
          <div className="bg-[#0F1B15] rounded-3xl p-6 sm:p-7 border border-white/10 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-white/10">
              <div>
                <span className="text-[11px] font-mono font-bold text-[#C0FD02] bg-[#C0FD02]/10 px-2.5 py-1 rounded-lg border border-[#C0FD02]/35">
                  Main Pass: {mainRegistrant.reference}
                </span>
                <h2 className="text-xl font-black text-[#E8E8E8] mt-2">
                  {mainRegistrant.fullName} (Primary Registrant)
                </h2>
                <p className="text-xs text-[#E8E8E8]/65">
                  {mainRegistrant.email || 'Protected Pass Record'}
                  {mainRegistrant.phone ? ` · ${mainRegistrant.phone}` : ''}
                </p>
              </div>

              <button
                onClick={() => setViewingTicketResponse(mainRegistrant)}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-full text-xs font-extrabold shadow-lg shadow-[#C0FD02]/15 transition cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                View Main QR Pass
              </button>
            </div>

            {eventForm && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[#E8E8E8]/85 pt-1">
                {eventForm.eventDate && (
                  <div className="flex items-center gap-2 bg-[#16231C] p-3 rounded-2xl border border-white/10">
                    <Calendar className="w-4 h-4 text-[#C0FD02] shrink-0" />
                    <span>{new Date(eventForm.eventDate).toLocaleString()}</span>
                  </div>
                )}
                {eventForm.eventLocation && (
                  <div className="flex items-center gap-2 bg-[#16231C] p-3 rounded-2xl border border-white/10">
                    <MapPin className="w-4 h-4 text-[#C0FD02] shrink-0" />
                    <span className="line-clamp-1">{eventForm.eventLocation}</span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dependents & Additional Attendees Section */}
          <div className="bg-[#0F1B15] rounded-3xl p-6 sm:p-7 border border-white/10 shadow-xl space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/10">
              <div>
                <h3 className="text-lg font-black text-[#E8E8E8] flex items-center gap-2">
                  <Users className="w-5 h-5 text-[#C0FD02]" />
                  <span>Additional Attendees ({totalAttendeesCount} Total)</span>
                </h3>
                <p className="text-xs text-[#E8E8E8]/65 mt-0.5">
                  Family members or guests registered under your primary account.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setShowShareLinkModal(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#16231C] hover:bg-white/10 text-[#C0FD02] border border-[#C0FD02]/40 rounded-full text-xs font-bold transition cursor-pointer"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Send Child Registration Link</span>
                </button>

                <button
                  onClick={() => setShowAddDependentModal(true)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-full text-xs font-extrabold transition cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  Add Child
                </button>
              </div>
            </div>

            {dependents.length === 0 ? (
              <div className="text-center py-10 bg-[#16231C] rounded-2xl border border-dashed border-white/15">
                <Users className="w-10 h-10 text-[#E8E8E8]/35 mx-auto mb-2" />
                <h4 className="text-sm font-bold text-[#E8E8E8]">No children registered yet</h4>
                <p className="text-xs text-[#E8E8E8]/65 mt-1 max-w-xs mx-auto">
                  Click the &ldquo;Add Child&rdquo; button above to register children under your account.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {dependents.map((dep, index) => {
                  const childChurch =
                    dep.answers?.['Church / Ministry'] ||
                    dep.answers?.['q-ministry'] ||
                    mainRegistrant.answers?.['Church / Ministry'] ||
                    mainRegistrant.answers?.['q-ministry'] ||
                    '';

                  return (
                    <div
                      key={dep.id}
                      className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-2xl bg-[#16231C] border border-white/10 hover:border-[#C0FD02]/40 transition"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-mono font-bold text-[#C0FD02] bg-[#C0FD02]/10 px-2 py-0.5 rounded border border-[#C0FD02]/30">
                            {dep.reference}
                          </span>
                          <span className="text-xs font-bold text-[#E8E8E8]">
                            Child #{index + 1}: {dep.fullName}
                          </span>
                          {dep.checkedIn ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#C0FD02] bg-[#C0FD02]/10 px-2 py-0.5 rounded-full border border-[#C0FD02]/30">
                              <CheckCircle2 className="w-3 h-3 text-[#C0FD02]" /> Checked In
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#E8E8E8]/75 bg-[#0A140F] px-2 py-0.5 rounded-full border border-white/15">
                              Pending Arrival
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#E8E8E8]/65 flex flex-wrap gap-x-2">
                          <span>{dep.email || 'Confirmed Child Pass'}</span>
                          {dep.phone && <span>· {dep.phone}</span>}
                          {childChurch && (
                            <span className="text-[#C0FD02] font-medium">· Church: {childChurch}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                        <button
                          onClick={() => setViewingTicketResponse(dep)}
                          className="px-3.5 py-1.5 bg-[#C0FD02]/15 hover:bg-[#C0FD02]/25 text-[#C0FD02] border border-[#C0FD02]/35 rounded-xl text-xs font-bold transition cursor-pointer"
                        >
                          View Pass
                        </button>
                        <button
                          onClick={() => handleDeleteDependent(dep.id)}
                          className="p-1.5 text-[#E8E8E8]/55 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition cursor-pointer"
                          title="Remove child"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Add Dependent Modal */}
        {showAddDependentModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A140F]/85 backdrop-blur-md">
            <div className="bg-[#0F1B15] rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-[#C0FD02]/35 space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-2 text-[#C0FD02]">
                  <UserPlus className="w-5 h-5" />
                  <h3 className="text-lg font-black text-[#E8E8E8]">Add Child</h3>
                </div>
                <button
                  onClick={() => setShowAddDependentModal(false)}
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-[#E8E8E8]/80 cursor-pointer font-bold text-xs"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleAddDependentSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#E8E8E8]/80 uppercase tracking-wider mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Sarah Williams"
                    value={depName}
                    onChange={(e) => setDepName(e.target.value)}
                    className="w-full px-4 py-2.5 text-xs bg-[#16231C] border border-white/10 rounded-xl focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 font-medium text-[#E8E8E8] placeholder-[#E8E8E8]/45"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#E8E8E8]/80 uppercase tracking-wider mb-1">
                    Email Address *
                  </label>
                  <input
                    type="email"
                    placeholder="sarah@example.com"
                    value={depEmail}
                    onChange={(e) => setDepEmail(e.target.value)}
                    className="w-full px-4 py-2.5 text-xs bg-[#16231C] border border-white/10 rounded-xl focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 font-medium text-[#E8E8E8] placeholder-[#E8E8E8]/45"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#E8E8E8]/80 uppercase tracking-wider mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    placeholder="+44 7911 123456"
                    value={depPhone}
                    onChange={(e) => setDepPhone(e.target.value)}
                    className="w-full px-4 py-2.5 text-xs bg-[#16231C] border border-white/10 rounded-xl focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 font-medium text-[#E8E8E8] placeholder-[#E8E8E8]/45"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#E8E8E8]/80 uppercase tracking-wider mb-1">
                    Church / Ministry Affiliation
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Grace Chapel (defaults to parent)"
                    value={depChurch}
                    onChange={(e) => setDepChurch(e.target.value)}
                    className="w-full px-4 py-2.5 text-xs bg-[#16231C] border border-white/10 rounded-xl focus:outline-none focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 font-medium text-[#E8E8E8] placeholder-[#E8E8E8]/45"
                  />
                </div>

                <div className="pt-2 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setShowAddDependentModal(false)}
                    className="flex-1 py-3 bg-[#16231C] hover:bg-white/10 border border-white/10 text-[#E8E8E8] rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingDep}
                    className="flex-1 py-3 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-xl text-xs font-extrabold transition cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isSubmittingDep ? <RefreshCw className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                    <span>Register Attendee</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Share Child Registration Link Modal */}
        {showShareLinkModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A140F]/85 backdrop-blur-md">
            <div className="bg-[#0F1B15] rounded-3xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-[#C0FD02]/35 space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div className="flex items-center gap-2 text-[#C0FD02]">
                  <Share2 className="w-5 h-5" />
                  <h3 className="text-lg font-black text-[#E8E8E8]">Child Registration Link</h3>
                </div>
                <button
                  onClick={() => setShowShareLinkModal(false)}
                  className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-[#E8E8E8]/80 cursor-pointer font-bold text-xs"
                >
                  ✕
                </button>
              </div>

              {(() => {
                const targetSlug = eventForm?.slug || mainRegistrant.formSlug || mainRegistrant.formId || '';
                const fallbackDirectLink = `${window.location.origin}/#f=${targetSlug}&parent=${mainRegistrant.reference}`;
                const childDirectLink = childShortUrl || fallbackDirectLink;

                return (
                  <div className="space-y-4 text-xs text-[#E8E8E8]/85">
                    <div className="p-3 bg-[#C0FD02]/10 rounded-2xl border border-[#C0FD02]/30 text-[#E8E8E8] text-xs leading-relaxed">
                      <strong className="text-[#C0FD02]">Direct Short Link:</strong> When your child or family member clicks this link, the event registration form renders <strong>immediately without needing to enter your registration code</strong>.
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="font-bold text-[#E8E8E8]/80 uppercase tracking-wider">
                          {childShortUrl ? 'Short Child Registration Link' : 'Child Registration Form Link'}
                        </label>
                        {loadingChildShortUrl && (
                          <span className="text-[10px] text-[#C0FD02] font-semibold">Generating short link...</span>
                        )}
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          readOnly
                          value={childDirectLink}
                          className="flex-1 px-3 py-2.5 bg-[#16231C] border border-white/10 rounded-xl font-mono text-[11px] text-[#C0FD02] select-all"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            let urlToCopy = childDirectLink;
                            if (!childShortUrl && targetSlug) {
                              try {
                                const sl = await dbService.createChildShortLink({
                                  formSlug: targetSlug,
                                  parentRef: mainRegistrant.reference,
                                  formTitle: eventForm?.title || mainRegistrant.formTitle,
                                });
                                urlToCopy = formatShortUrl(sl.code);
                                setChildShortUrl(urlToCopy);
                              } catch {
                                // fallback cleanly
                              }
                            }
                            navigator.clipboard.writeText(urlToCopy);
                            showToast(
                              urlToCopy.includes('/s/')
                                ? `Short child link copied: ${urlToCopy}`
                                : 'Direct child registration link copied to clipboard!',
                              'success'
                            );
                          }}
                          className="px-4 py-2.5 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] font-extrabold rounded-xl transition cursor-pointer shrink-0 flex items-center justify-center gap-1.5"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Copy Short Link</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          window.location.hash = `f=${targetSlug}&parent=${mainRegistrant.reference}`;
                          setShowShareLinkModal(false);
                        }}
                        className="flex-1 py-2.5 px-3 bg-[#16231C] hover:bg-white/10 text-[#C0FD02] border border-[#C0FD02]/35 rounded-xl font-bold transition text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                        <span>Open &amp; Test Child Form</span>
                      </button>

                      {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.share({
                                title: `Register for ${mainRegistrant.formTitle}`,
                                text: `Please register for ${mainRegistrant.formTitle} under my family account. Click here:`,
                                url: childDirectLink,
                              });
                            } catch {
                              navigator.clipboard.writeText(childDirectLink);
                              showToast('Link copied to clipboard!', 'info');
                            }
                          }}
                          className="py-2.5 px-4 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-xl font-extrabold transition text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Share</span>
                        </button>
                      )}
                    </div>

                    <div className="p-3 bg-[#16231C] rounded-2xl border border-white/10 text-[#E8E8E8]/80 text-[11px] leading-relaxed">
                      Tip: Your parent reference code is <strong className="font-mono text-[#C0FD02]">{mainRegistrant.reference}</strong>. Your affiliation (<strong className="text-[#E8E8E8]">{mainRegistrant.answers?.['Church / Ministry'] || mainRegistrant.answers?.['q-ministry'] || 'General'}</strong>) will be pre-filled on the child form.
                    </div>
                  </div>
                );
              })()}

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setShowShareLinkModal(false)}
                  className="w-full py-3 bg-[#16231C] hover:bg-white/10 border border-white/10 text-[#E8E8E8] rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* View QR Pass Modal */}
        {viewingTicketResponse && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A140F]/85 backdrop-blur-md overflow-y-auto">
            <div className="bg-[#0F1B15] border border-[#C0FD02]/35 rounded-3xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 relative shadow-2xl">
              <div className="flex justify-end pb-2">
                <button
                  onClick={() => setViewingTicketResponse(null)}
                  className="w-8 h-8 rounded-full bg-[#16231C] hover:bg-white/10 flex items-center justify-center text-[#E8E8E8] cursor-pointer font-bold text-xs"
                >
                  ✕
                </button>
              </div>
              <TicketPass
                response={viewingTicketResponse}
                form={eventForm}
                onClose={() => setViewingTicketResponse(null)}
              />
            </div>
          </div>
        )}

        {/* Confirm Remove Dependent Modal */}
        {depToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A140F]/85 backdrop-blur-md">
            <div className="bg-[#0F1B15] text-[#E8E8E8] rounded-3xl max-w-md w-full p-6 shadow-2xl border border-[#C0FD02]/35 space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/35 text-red-400 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div className="text-center space-y-1.5">
                <h3 className="text-lg font-black text-[#E8E8E8]">Remove Additional Attendee?</h3>
                <p className="text-xs text-[#E8E8E8]/70 leading-relaxed">
                  Are you sure you want to remove{' '}
                  <strong className="text-[#C0FD02]">&ldquo;{depToDelete.fullName}&rdquo;</strong> ({depToDelete.reference}) from your group?
                </p>
              </div>
              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setDepToDelete(null)}
                  className="flex-1 py-2.5 bg-[#16231C] hover:bg-white/10 border border-white/15 text-[#E8E8E8] rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteDependent}
                  className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  Yes, Remove
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Login Portal Screen
  return (
    <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex flex-col items-center justify-between p-4 sm:p-6 relative overflow-x-hidden font-sans selection:bg-[#C0FD02] selection:text-[#0A140F]">
      <header className="w-full max-w-5xl mx-auto py-2 flex items-center justify-between gap-4 z-10 border-b border-white/10 pb-4">
        <BrandLogo variant="dark" size="sm" />
        {onBackToHome && (
          <button
            type="button"
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F1B15] hover:bg-white/10 border border-white/15 text-[#E8E8E8] rounded-full text-xs font-bold transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#C0FD02]" />
            <span>Back to Home</span>
          </button>
        )}
      </header>

      <div className="max-w-md w-full my-8 bg-[#0F1B15] border border-[#C0FD02]/30 rounded-[28px] p-6 sm:p-8 shadow-2xl relative overflow-hidden z-10">
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-[#C0FD02]" />

        <div className="text-center space-y-3 pt-2 mb-6">
          <div className="w-16 h-16 rounded-2xl bg-[#C0FD02]/15 border border-[#C0FD02]/40 text-[#C0FD02] flex items-center justify-center mx-auto">
            <KeyRound className="w-8 h-8" />
          </div>

          <div>
            <p className="text-[11px] font-mono font-bold uppercase tracking-[0.2em] text-[#C0FD02] mb-1.5">
              Attendee Portal
            </p>
            <h1 className="text-2xl font-extrabold text-[#E8E8E8] tracking-tight">
              Access Your Registration
            </h1>
            <p className="text-xs text-[#E8E8E8]/65 mt-1.5 max-w-xs mx-auto leading-relaxed">
              Enter your unique Registration Code (e.g. EVT-2026-XXXX) found on your confirmation ticket pass or email.
            </p>
          </div>
        </div>

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-[11px] font-bold text-[#E8E8E8]/80 uppercase tracking-wider mb-1.5">
              Registration Code
            </label>
            <input
              type="text"
              value={accessCode}
              onChange={(e) => setAccessCode(e.target.value)}
              placeholder="e.g. EVT-2026-X7K9"
              autoFocus
              className="w-full min-h-[46px] px-4 py-3 bg-[#16231C] border border-white/10 rounded-xl text-sm font-mono tracking-widest text-[#E8E8E8] focus:border-[#C0FD02] focus:ring-2 focus:ring-[#C0FD02]/25 focus:outline-none uppercase placeholder:text-[#E8E8E8]/40"
              required
            />
          </div>

          <button
            type="submit"
            disabled={loading || !accessCode.trim()}
            className="w-full min-h-[46px] py-3 px-4 bg-[#C0FD02] hover:brightness-95 text-[#0A140F] rounded-full text-sm font-extrabold shadow-lg shadow-[#C0FD02]/15 transition cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {loading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <span>Access Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-white/10 text-center">
          <p className="text-xs text-[#E8E8E8]/65 mb-2.5">Need to register for an event first?</p>
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#16231C] hover:bg-white/10 border border-white/15 text-[#E8E8E8] rounded-full text-xs font-bold transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#C0FD02]" />
              <span>Return to Home</span>
            </button>
          )}
        </div>
      </div>

      <p className="text-xs text-[#E8E8E8]/50 py-3 font-medium z-10 text-center">
        EventForm · Official Attendee Portal
      </p>
    </div>
  );
};
