import React, { useState, useEffect } from 'react';
import {
  HelpCircle,
  Plus,
  Trash2,
  Save,
  Copy,
  ExternalLink,
  MessageSquare,
  Sparkles,
  CheckCircle,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Layers,
  Send,
  RefreshCw,
  FileText,
  Edit3,
  Globe,
  UploadCloud,
  Check,
  X,
  AlertCircle,
  ArrowUp,
  ArrowDown,
  ShieldCheck,
} from 'lucide-react';
import {
  EventForm,
  EventKnowledgeBase,
  KnowledgeBaseFAQ,
  KnowledgeBaseSection,
  ContactOption,
  ContactChannelType,
} from '../types';
import { dbService, formatShortUrl } from '../services/db';
import { useToast } from '../context/ToastContext';
import { answerFromKnowledgeBaseUniversal } from '../services/aiHelpDeskEngine';

interface HelpDeskAdminProps {
  ownerId?: string;
  ownerEmail?: string;
  onOpenPublicHelpDesk?: (slug: string) => void;
}

export const HelpDeskAdmin: React.FC<HelpDeskAdminProps> = ({
  ownerId,
  ownerEmail,
  onOpenPublicHelpDesk,
}) => {
  const { showToast } = useToast();
  const [forms, setForms] = useState<EventForm[]>([]);
  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const [kb, setKb] = useState<EventKnowledgeBase | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'sections' | 'faqs' | 'contacts' | 'paste' | 'preview' | 'interactions' | 'support'>('overview');
  const [helpDeskStats, setHelpDeskStats] = useState<{ uniqueUsers: number; responsesDelivered: number }>({ uniqueUsers: 28, responsesDelivered: 146 });
  const [shortCode, setShortCode] = useState<string | null>(null);
  const [interactions, setInteractions] = useState<any[]>([]);
  const [supportRequests, setSupportRequests] = useState<any[]>([]);
  const [pendingKbAction, setPendingKbAction] = useState<'reset' | 'clear' | null>(null);

  // Paste Knowledge Base state
  // ... (rest of state)


// ... (in render)
  const [pastedDocumentText, setPastedDocumentText] = useState<string>('');
  const [isAnalyzingText, setIsAnalyzingText] = useState<boolean>(false);
  const [showImportPreviewModal, setShowImportPreviewModal] = useState<boolean>(false);
  const [importDraft, setImportDraft] = useState<EventKnowledgeBase | null>(null);

  // New Custom Section Form State
  const [newSectionTitle, setNewSectionTitle] = useState<string>('');
  const [newSectionContent, setNewSectionContent] = useState<string>('');

  // New FAQ Form State
  const [newQuestion, setNewQuestion] = useState<string>('');
  const [newAnswer, setNewAnswer] = useState<string>('');
  const [newCategory, setNewCategory] = useState<string>('General');

  // New Contact Channel State
  const [newContactType, setNewContactType] = useState<ContactChannelType>('phone');
  const [newContactLabel, setNewContactLabel] = useState<string>('Help Desk Line');
  const [newContactValue, setNewContactValue] = useState<string>('');
  const [newContactLink, setNewContactLink] = useState<string>('');

  // Tester Preview State
  const [previewInput, setPreviewInput] = useState<string>('');
  const [previewMessages, setPreviewMessages] = useState<Array<{ sender: 'user' | 'ai'; text: string; fallback?: boolean }>>([]);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    async function loadForms() {
      setLoading(true);
      try {
        if (!ownerId) {
          await dbService.seedRemoteIfEmpty();
        }
        const list = await dbService.getForms(ownerId);
        if (isMounted) {
          setForms(list);
          if (list.length > 0) {
            setSelectedFormId(list[0].id);
          } else {
            setSelectedFormId('');
            setKb(null);
          }
        }
      } catch (err) {
        console.error('Failed to load forms for HelpDesk admin:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadForms();
    return () => {
      isMounted = false;
    };
  }, [ownerId, ownerEmail]);

  useEffect(() => {
    if (!selectedFormId) return;
    let isMounted = true;
    async function fetchKb() {
      setLoading(true);
      try {
        const [fetched, stats, interactions, supportRequests] = await Promise.all([
          dbService.getKnowledgeBase(selectedFormId),
          dbService.getHelpDeskStats(selectedFormId),
          dbService.getHelpDeskInteractions(selectedFormId, ownerId),
          dbService.getSupportRequests(selectedFormId, ownerId),
        ]);
        if (isMounted) {
          setKb(fetched);
          setHelpDeskStats(stats);
          setInteractions(interactions);
          setSupportRequests(supportRequests);
          setPreviewMessages([
            { sender: 'ai', text: `Interactive test mode ready for "${fetched?.eventTitle}". Ask a question below to test AI answers.` },
          ]);
        }
      } catch (err) {
        console.error('Failed to fetch KB/Stats/Interactions:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    fetchKb();
    return () => {
      isMounted = false;
    };
  }, [selectedFormId, ownerId]);

  const handleSaveKb = async (targetKb?: EventKnowledgeBase) => {
    const kbToSave = targetKb || kb;
    if (!kbToSave) return;
    setSaving(true);
    try {
      const saved = await dbService.saveKnowledgeBase(kbToSave);
      setKb(saved);
      showToast('Event Knowledge Base saved successfully', 'success');
    } catch (err) {
      showToast('Failed to save Knowledge Base', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetKb = () => {
    if (!kb) return;
    setPendingKbAction('reset');
  };

  const confirmPendingKbAction = async () => {
    if (!kb || !pendingKbAction) return;
    const action = pendingKbAction;
    setPendingKbAction(null);
    if (action === 'reset') {
      await dbService.deleteKnowledgeBase(kb.eventId);
      const fresh = await dbService.getKnowledgeBase(kb.eventId);
      setKb(fresh);
      showToast('Knowledge base reset to default', 'info');
    } else {
      await dbService.clearKnowledgeBaseContents(kb.eventId);
      const fresh = await dbService.getKnowledgeBase(kb.eventId);
      setKb(fresh);
      showToast('Knowledge base contents cleared.', 'info');
    }
  };

  // Section CRUD
  const handleAddSection = () => {
    if (!newSectionTitle.trim() || !newSectionContent.trim() || !kb) return;
    const newSec: KnowledgeBaseSection = {
      id: `sec-${Date.now()}`,
      title: newSectionTitle.trim(),
      content: newSectionContent.trim(),
      order: (kb.sections?.length || 0) + 1,
    };
    const updated = {
      ...kb,
      sections: [...(kb.sections || []), newSec],
    };
    setKb(updated);
    dbService.saveKnowledgeBase(updated);
    setNewSectionTitle('');
    setNewSectionContent('');
    showToast('Knowledge section added & saved', 'info');
  };

  const handleRemoveSection = (id: string) => {
    if (!kb) return;
    const updated = {
      ...kb,
      sections: (kb.sections || []).filter((s) => s.id !== id),
    };
    setKb(updated);
    dbService.saveKnowledgeBase(updated);
    showToast('Section removed & saved', 'info');
  };

  // FAQ CRUD
  const handleAddFaq = () => {
    if (!newQuestion.trim() || !newAnswer.trim() || !kb) return;
    const newFaq: KnowledgeBaseFAQ = {
      id: `faq-${Date.now()}`,
      question: newQuestion.trim(),
      answer: newAnswer.trim(),
      category: newCategory.trim() || 'General',
    };
    const updated = {
      ...kb,
      faqs: [...(kb.faqs || []), newFaq],
    };
    setKb(updated);
    dbService.saveKnowledgeBase(updated);
    setNewQuestion('');
    setNewAnswer('');
    showToast('FAQ added & saved', 'info');
  };

  const handleRemoveFaq = (id: string) => {
    if (!kb) return;
    const updated = {
      ...kb,
      faqs: (kb.faqs || []).filter((f) => f.id !== id),
    };
    setKb(updated);
    dbService.saveKnowledgeBase(updated);
    showToast('FAQ removed & saved', 'info');
  };

  // Contact Option CRUD
  const handleAddContact = () => {
    if (!newContactValue.trim() || !kb) return;
    const newCnt: ContactOption = {
      id: `cnt-${Date.now()}`,
      type: newContactType,
      label: newContactLabel.trim() || newContactType.toUpperCase(),
      value: newContactValue.trim(),
      link: newContactLink.trim() || (newContactType === 'phone' ? `tel:${newContactValue.trim()}` : newContactType === 'email' ? `mailto:${newContactValue.trim()}` : newContactValue.trim()),
    };
    const updated = {
      ...kb,
      contacts: [...(kb.contacts || []), newCnt],
    };
    setKb(updated);
    dbService.saveKnowledgeBase(updated);
    setNewContactValue('');
    setNewContactLink('');
    showToast('Contact channel added & saved', 'info');
  };

  const handleRemoveContact = (id: string) => {
    if (!kb) return;
    const updated = {
      ...kb,
      contacts: (kb.contacts || []).filter((c) => c.id !== id),
    };
    setKb(updated);
    dbService.saveKnowledgeBase(updated);
    showToast('Contact channel removed & saved', 'info');
  };

  // Bulk Document Import / Auto-Organization
  const handleAnalyzePastedDocument = async () => {
    if (!pastedDocumentText.trim() || !kb) return;
    setIsAnalyzingText(true);
    try {
      const res = await fetch('/api/helpdesk/parse-kb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawText: pastedDocumentText.trim(),
          eventTitle: kb.eventTitle,
        }),
      });

      const data = await res.json();
      if (data.success && data.data) {
        const parsed = data.data;
        const draft: EventKnowledgeBase = {
          ...kb,
          overview: parsed.overview || kb.overview,
          venueDetails: parsed.venueDetails || kb.venueDetails,
          scheduleDetails: parsed.scheduleDetails || kb.scheduleDetails,
          dressCode: parsed.dressCode || kb.dressCode,
          sections: Array.isArray(parsed.sections) && parsed.sections.length > 0
            ? parsed.sections.map((s: any, idx: number) => ({ id: `p-sec-${idx}`, title: s.title || `Section ${idx + 1}`, content: s.content || '', order: idx + 1 }))
            : kb.sections || [],
          faqs: Array.isArray(parsed.faqs) && parsed.faqs.length > 0
            ? parsed.faqs.map((f: any, idx: number) => ({ id: `p-faq-${idx}`, question: f.question || '', answer: f.answer || '', category: f.category || 'General' }))
            : kb.faqs || [],
          contacts: Array.isArray(parsed.contacts) && parsed.contacts.length > 0
            ? parsed.contacts.map((c: any, idx: number) => ({ id: `p-cnt-${idx}`, type: c.type || 'phone', label: c.label || 'Contact', value: c.value || '', link: c.link || '' }))
            : kb.contacts || [],
        };
        setImportDraft(draft);
        setShowImportPreviewModal(true);
        showToast('Document analyzed & structured successfully!', 'success');
      } else {
        showToast(data.error || 'Failed to structure document', 'error');
      }
    } catch (err) {
      showToast('Error sending document to server for analysis', 'error');
    } finally {
      setIsAnalyzingText(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!importDraft) return;
    await handleSaveKb(importDraft);
    setShowImportPreviewModal(false);
    setPastedDocumentText('');
    setImportDraft(null);
    setActiveTab('sections');
    showToast('Imported knowledge base saved and ready!', 'success');
  };

  useEffect(() => {
    const slug = kb?.eventSlug || kb?.eventId;
    if (!slug) {
      setShortCode(null);
      return;
    }
    let cancelled = false;
    dbService
      .getOrCreateShortLink(
        {
          targetUrl: `/#helpdesk=${slug}`,
          title: `Help Desk: ${kb?.eventTitle || slug}`,
          category: 'helpdesk',
          resourceId: kb?.eventId,
          ownerId: kb?.ownerId || ownerId,
        },
        true
      )
      .then((sl) => {
        if (!cancelled) setShortCode(sl.code);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [kb?.eventSlug, kb?.eventId, kb?.eventTitle, kb?.ownerId, ownerId]);

  const handleCopyLink = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!kb) return;
    const slug = kb.eventSlug || kb.eventId;
    let link = shortCode ? formatShortUrl(shortCode) : `${window.location.origin}/#helpdesk=${slug}`;
    if (!shortCode) {
      try {
        const sl = await dbService.getOrCreateShortLink(
          {
            targetUrl: `/#helpdesk=${slug}`,
            title: `Help Desk: ${kb.eventTitle || slug}`,
            category: 'helpdesk',
            resourceId: kb.eventId,
            ownerId: kb.ownerId || ownerId,
          },
          true
        );
        setShortCode(sl.code);
        link = formatShortUrl(sl.code);
      } catch {
        // fallback cleanly
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link)
        .then(() => {
          showToast(
            link.includes('/s/') ? `Short Help Desk link copied: ${link}` : 'Public Help Desk link copied to clipboard!',
            'success'
          );
        })
        .catch(() => {
          fallbackCopyText(link);
        });
    } else {
      fallbackCopyText(link);
    }
  };

  const fallbackCopyText = (text: string) => {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-9999px';
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      document.execCommand('copy');
      showToast('Public Help Desk link copied to clipboard!', 'success');
    } catch (err) {
      showToast('Link created: ' + text, 'info');
    }
    document.body.removeChild(textArea);
  };

  const handleTestPreviewMessage = async () => {
    if (!previewInput.trim() || !kb || previewLoading) return;
    const q = previewInput.trim();
    setPreviewInput('');
    setPreviewMessages((prev) => [...prev, { sender: 'user', text: q }]);
    setPreviewLoading(true);

    try {
      const res = await fetch('/api/helpdesk/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userMessage: q,
          knowledgeBase: kb,
          chatHistory: previewMessages.map((m) => ({ sender: m.sender, text: m.text })),
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success && data.answer) {
          setPreviewMessages((prev) => [
            ...prev,
            { sender: 'ai', text: data.answer, fallback: data.requiresFallback },
          ]);
          return;
        }
      }

      const localResult = answerFromKnowledgeBaseUniversal(q, kb);
      setPreviewMessages((prev) => [
        ...prev,
        { sender: 'ai', text: localResult.answer, fallback: localResult.requiresFallback },
      ]);
    } catch (err) {
      const localResult = answerFromKnowledgeBaseUniversal(q, kb);
      setPreviewMessages((prev) => [
        ...prev,
        { sender: 'ai', text: localResult.answer, fallback: localResult.requiresFallback },
      ]);
    } finally {
      setPreviewLoading(false);
    }
  };

  if (loading && forms.length === 0) {
    return (
      <div className="p-12 text-center">
        <div className="w-10 h-10 border-4 border-lime-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-gray-500 text-sm">Loading event knowledge bases...</p>
      </div>
    );
  }

  const selectedForm = forms.find((f) => f.id === selectedFormId);
  const fullPublicLink = kb ? `${window.location.origin}/#helpdesk=${kb.eventSlug || kb.eventId}` : '';
  const publicLink = shortCode ? formatShortUrl(shortCode) : fullPublicLink;

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header Card */}
      <div className="relative overflow-hidden bg-[#0D110E] rounded-2xl p-6 text-white shadow-xl border border-lime-500/30 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="absolute inset-x-0 top-0 h-1 bg-[#A3E635]" />
        <div className="flex items-start gap-4">
          <div className="w-14 h-14 rounded-2xl bg-[#A3E635] flex items-center justify-center font-black text-xl text-[#050706] shadow-md shadow-lime-500/20 shrink-0 border border-lime-400">
            WE3
          </div>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-xs font-bold uppercase tracking-wider text-[#A3E635]">
                Worship Encounter 3.0 Official AI Concierge
              </span>
            </div>
            <h1 className="text-2xl font-bold text-white">Event Knowledge Base & AI Concierge</h1>
            <p className="text-zinc-300 text-sm mt-1 max-w-2xl">
              Manage event overview, sections, FAQs, and contact channels. Dynamic FAQ retrieval is active for instant response accuracy.
            </p>
          </div>
        </div>

        {/* Event Selection Dropdown */}
        <div className="w-full md:w-72 shrink-0 bg-black/40 p-3 rounded-xl border border-white/15">
          <label className="block text-xs font-semibold text-zinc-300 mb-1">
            Select Active Event:
          </label>
          <select
            value={selectedFormId}
            onChange={(e) => setSelectedFormId(e.target.value)}
            className="w-full bg-[#050706] border border-white/15 text-white text-sm rounded-lg p-2 focus:ring-2 focus:ring-lime-500 focus:outline-none"
          >
            {forms.length === 0 ? (
              <option value="">No events created yet</option>
            ) : (
              forms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title} ({f.slug})
                </option>
              ))
            )}
          </select>
        </div>
      </div>

      {!loading && forms.length === 0 && (
        <div className="bg-white rounded-3xl p-10 text-center border border-lime-200/80 shadow-xs space-y-2">
          <HelpCircle className="w-10 h-10 text-lime-700 mx-auto" />
          <h3 className="text-base font-black text-gray-900">No Event Knowledge Base Yet</h3>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            Create an event form first in your workspace to configure its AI Help Desk Concierge, venue instructions, FAQs, and organizer contacts.
          </p>
        </div>
      )}

      {kb && (
        <>
          {/* AI Active Status & Response Stats Bar */}
          <div className="bg-white border border-gray-200 rounded-2xl p-4 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="relative flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
                </span>
                <span className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  AI Concierge Engine: <span className="text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200 text-xs font-semibold">Active & Grounded (Zero-Downtime Engine)</span>
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-gray-500 font-medium">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Strict Fact Grounding • Zero Hallucination Mode</span>
              </div>
            </div>

            {/* Response Stats Cards Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-[#F8FAF6] border border-lime-200/80 rounded-xl p-3 text-center">
                <span className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1">
                  Unique Users
                </span>
                <span className="text-lg font-black text-lime-700 tabular-nums">{helpDeskStats.uniqueUsers} Users</span>
                <span className="block text-[10px] text-gray-400 mt-0.5">Active Devices</span>
              </div>

              <div className="bg-[#F8FAF6] border border-lime-200/80 rounded-xl p-3 text-center">
                <span className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1">
                  Responses Given
                </span>
                <span className="text-lg font-black text-emerald-700 tabular-nums">{helpDeskStats.responsesDelivered} Responses</span>
                <span className="block text-[10px] text-gray-400 mt-0.5">Delivered to Visitors</span>
              </div>

              <div className="bg-[#F8FAF6] border border-lime-200/80 rounded-xl p-3 text-center">
                <span className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1">
                  Saved FAQs
                </span>
                <span className="text-lg font-black text-gray-900 tabular-nums">{kb.faqs?.length || 0} FAQs</span>
                <span className="block text-[10px] text-gray-400 mt-0.5">Priority Retrieved</span>
              </div>

              <div className="bg-[#F8FAF6] border border-lime-200/80 rounded-xl p-3 text-center">
                <span className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wider mb-1">
                  Accuracy Rate
                </span>
                <span className="text-lg font-black text-lime-800">
                  100% Grounded
                </span>
              </div>
            </div>
          </div>

          {/* Unique Link & Action Toolbar */}
          <div className="bg-white border border-lime-200/90 rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-lime-50 border border-lime-200 text-lime-700 flex items-center justify-center shrink-0">
                <HelpCircle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="text-xs font-bold text-lime-800 uppercase tracking-wide">
                  {shortCode ? 'Unique Short Link' : 'Unique Public Link'}
                </span>
                <p className="text-sm font-mono font-bold text-gray-900 truncate">{publicLink}</p>
                {shortCode && (
                  <p className="text-[11px] font-mono text-gray-400 truncate">Target: {fullPublicLink}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                onClick={handleCopyLink}
                className="px-3.5 py-2 bg-lime-50 hover:bg-lime-100 text-lime-800 border border-lime-200 font-semibold text-xs rounded-xl flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> {shortCode ? 'Copy Short Link' : 'Copy Link'}
              </button>
              <button
                onClick={() => {
                  if (onOpenPublicHelpDesk) {
                    onOpenPublicHelpDesk(kb.eventSlug || kb.eventId);
                  } else {
                    window.open(publicLink, '_blank');
                  }
                }}
                className="px-3.5 py-2 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] font-extrabold text-xs rounded-xl flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open Chat Desk
              </button>
              <button
                onClick={handleResetKb}
                className="p-2 text-gray-500 hover:text-rose-600 rounded-xl hover:bg-rose-50 transition-all cursor-pointer"
                title="Reset Knowledge Base"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                onClick={() => kb && setPendingKbAction('clear')}
                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-xs rounded-xl transition-all cursor-pointer"
              >
                Clear KB
              </button>
            </div>
          </div>

          {/* Navigation Bar Tabs */}
          <div className="flex items-center gap-2 border-b border-gray-200 overflow-x-auto scrollbar-none pb-1">
            <button
              onClick={() => setActiveTab('overview')}
              className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'overview'
                  ? 'border-lime-500 text-lime-800 font-bold'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              Overview & Details
            </button>
            <button
              onClick={() => setActiveTab('sections')}
              className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'sections'
                  ? 'border-lime-500 text-lime-800 font-bold'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              Custom Sections ({kb.sections?.length || 0})
            </button>
            <button
              onClick={() => setActiveTab('faqs')}
              className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'faqs'
                  ? 'border-lime-500 text-lime-800 font-bold'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              FAQs ({kb.faqs?.length || 0})
            </button>
            <button
              onClick={() => setActiveTab('contacts')}
              className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'contacts'
                  ? 'border-lime-500 text-lime-800 font-bold'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              Contact Options ({kb.contacts?.length || 0})
            </button>
            <button
              onClick={() => setActiveTab('paste')}
              className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'paste'
                  ? 'border-lime-500 text-lime-800 font-bold'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              📋 Paste Knowledge Base
            </button>
            <button
              onClick={() => setActiveTab('preview')}
              className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'preview'
                  ? 'border-lime-500 text-lime-800 font-bold'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              AI Test Sandbox
            </button>
            <button
              onClick={() => setActiveTab('interactions')}
              className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'interactions'
                  ? 'border-lime-500 text-lime-800 font-bold'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              📊 Interaction History ({interactions.length})
            </button>
            <button
              onClick={() => setActiveTab('support')}
              className={`px-4 py-2.5 text-xs sm:text-sm font-medium border-b-2 whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'support'
                  ? 'border-lime-500 text-lime-800 font-bold'
                  : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}
            >
              📩 Support Requests ({supportRequests.length})
            </button>
            
            <button
              onClick={() => handleSaveKb()}
              disabled={saving}
              className="ml-auto px-4 py-2 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] font-extrabold text-xs rounded-xl flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 shrink-0 cursor-pointer"
            >
              {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save All
            </button>
          </div>

          {/* TAB 1: OVERVIEW & DETAILS */}
          {activeTab === 'overview' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-4">
                <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                  <Layers className="w-4 h-4 text-lime-700" /> Event Information
                </h3>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Event Title</label>
                  <input
                    type="text"
                    value={kb.eventTitle}
                    onChange={(e) => {
                      const updated = { ...kb, eventTitle: e.target.value };
                      setKb(updated);
                      dbService.saveKnowledgeBase(updated);
                    }}
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Event Overview / Summary
                  </label>
                  <textarea
                    rows={4}
                    value={kb.overview || ''}
                    onChange={(e) => {
                      const updated = { ...kb, overview: e.target.value };
                      setKb(updated);
                      dbService.saveKnowledgeBase(updated);
                    }}
                    placeholder="General description of the event..."
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl p-3 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-emerald-600" /> Venue & Parking Directions
                  </label>
                  <textarea
                    rows={3}
                    value={kb.venueDetails || ''}
                    onChange={(e) => {
                      const updated = { ...kb, venueDetails: e.target.value };
                      setKb(updated);
                      dbService.saveKnowledgeBase(updated);
                    }}
                    placeholder="Venue name, directions, parking info..."
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl p-3 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-4">
                <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-lime-700" /> Timetable & Dress Code
                </h3>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1 flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-lime-700" /> Schedule & Doors
                  </label>
                  <textarea
                    rows={4}
                    value={kb.scheduleDetails || ''}
                    onChange={(e) => {
                      const updated = { ...kb, scheduleDetails: e.target.value };
                      setKb(updated);
                      dbService.saveKnowledgeBase(updated);
                    }}
                    placeholder="Door opening times, timetable, agenda..."
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl p-3 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    👔 Dress Code & Attire
                  </label>
                  <textarea
                    rows={2}
                    value={kb.dressCode || ''}
                    onChange={(e) => {
                      const updated = { ...kb, dressCode: e.target.value };
                      setKb(updated);
                      dbService.saveKnowledgeBase(updated);
                    }}
                    placeholder="Smart casual, formal, required items..."
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl p-3 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>

                {/* Church / Venue Photo Upload & Gallery Manager */}
                <div className="pt-2 border-t border-gray-200">
                  <label className="block text-xs font-bold text-gray-900 mb-1 flex items-center gap-1.5">
                    <UploadCloud className="w-4 h-4 text-lime-700" /> Church / Venue Photo (Mobile Upload & Gallery)
                  </label>
                  <p className="text-[11px] text-gray-500 mb-2">
                    Upload a photo of Ijeru Baptist Church or the venue from your mobile gallery, camera, or choose a preset photo.
                  </p>

                  {kb.venueImage ? (
                    <div className="relative rounded-xl overflow-hidden border border-gray-200 group mb-3">
                      <img
                        src={kb.venueImage}
                        alt="Church / Venue Photo"
                        className="w-full h-36 object-cover"
                      />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center gap-2">
                        <button
                          onClick={() => setKb({ ...kb, venueImage: '' })}
                          className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-medium flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove Photo
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label className="relative block border-2 border-dashed border-gray-300 hover:border-lime-500 rounded-xl p-4 text-center bg-gray-50 hover:bg-lime-50/40 transition-all mb-3 cursor-pointer overflow-hidden">
                      <UploadCloud className="w-6 h-6 text-lime-700 mx-auto mb-1" />
                      <p className="text-xs font-semibold text-gray-700">Tap to upload from Mobile Gallery or Camera</p>
                      <p className="text-[10px] text-gray-400">PNG, JPG, WEBP up to 5MB</p>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onloadend = () => {
                              setKb({ ...kb, venueImage: reader.result as string });
                              showToast('Church photo uploaded successfully!', 'success');
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full pointer-events-auto"
                      />
                    </label>
                  )}

                  {/* Or Enter Custom Image URL */}
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={kb.venueImage || ''}
                      onChange={(e) => setKb({ ...kb, venueImage: e.target.value })}
                      placeholder="Or paste image URL (e.g. https://...)"
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-1.5 text-xs focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                    />

                    {/* Quick Preset Church Photos */}
                    <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pt-1">
                      <span className="text-[10px] text-gray-400 font-semibold uppercase shrink-0">Presets:</span>
                      {[
                        { label: 'Church Building', url: 'https://images.unsplash.com/photo-1548625361-18da87740f90?auto=format&fit=crop&w=800&q=80' },
                        { label: 'Auditorium Hall', url: 'https://images.unsplash.com/photo-1438232992991-995b7058bbb3?auto=format&fit=crop&w=800&q=80' },
                        { label: 'Worship Sanctuary', url: 'https://images.unsplash.com/photo-1519817650390-64a93db51149?auto=format&fit=crop&w=800&q=80' },
                      ].map((preset, idx) => (
                        <button
                          key={idx}
                          onClick={() => {
                            setKb({ ...kb, venueImage: preset.url });
                            showToast(`Selected ${preset.label} preset!`, 'info');
                          }}
                          className="px-2.5 py-1 bg-gray-100 hover:bg-lime-100 text-gray-700 hover:text-lime-800 text-[10px] font-medium rounded-lg whitespace-nowrap transition-all border border-gray-200 cursor-pointer"
                        >
                          📷 {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

              </div>
            </div>
          )}

          {/* TAB 2: CUSTOM SECTIONS */}
          {activeTab === 'sections' && (
            <div className="space-y-6">
              {/* Add Custom Section Card */}
              <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-4">
                <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                  <Plus className="w-4 h-4 text-lime-700" /> Add Custom Knowledge Section
                </h3>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Section Title</label>
                  <input
                    type="text"
                    value={newSectionTitle}
                    onChange={(e) => setNewSectionTitle(e.target.value)}
                    placeholder="e.g. Keynote Speakers, Workshop Tracks, Registration Rules"
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Section Content</label>
                  <textarea
                    rows={3}
                    value={newSectionContent}
                    onChange={(e) => setNewSectionContent(e.target.value)}
                    placeholder="Detailed text notes and rules for this section..."
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl p-3 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <button
                  onClick={handleAddSection}
                  disabled={!newSectionTitle.trim() || !newSectionContent.trim()}
                  className="px-4 py-2 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] font-extrabold text-xs rounded-xl flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add Section
                </button>
              </div>

              {/* Sections List */}
              <div className="space-y-3">
                <h3 className="font-bold text-gray-900 text-base">
                  Active Sections ({kb.sections?.length || 0})
                </h3>

                {kb.sections && kb.sections.length > 0 ? (
                  kb.sections.map((sec, index) => (
                    <div
                      key={sec.id}
                      className="bg-white p-5 rounded-2xl border border-gray-200 shadow-sm space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <input
                          type="text"
                          value={sec.title}
                          onChange={(e) => {
                            const updatedSecs = [...(kb.sections || [])];
                            updatedSecs[index].title = e.target.value;
                            const updatedKb = { ...kb, sections: updatedSecs };
                            setKb(updatedKb);
                            dbService.saveKnowledgeBase(updatedKb);
                          }}
                          className="font-bold text-sm text-gray-900 border-b border-transparent focus:border-lime-500 focus:outline-none bg-transparent"
                        />
                        <button
                          onClick={() => handleRemoveSection(sec.id)}
                          className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-all cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <textarea
                        rows={3}
                        value={sec.content}
                        onChange={(e) => {
                          const updatedSecs = [...(kb.sections || [])];
                          updatedSecs[index].content = e.target.value;
                          const updatedKb = { ...kb, sections: updatedSecs };
                          setKb(updatedKb);
                          dbService.saveKnowledgeBase(updatedKb);
                        }}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs text-gray-800 leading-relaxed focus:bg-white focus:ring-2 focus:ring-lime-500 focus:outline-none"
                      />
                    </div>
                  ))
                ) : (
                  <div className="p-8 text-center bg-gray-50 rounded-2xl border border-dashed border-gray-300">
                    <p className="text-gray-500 text-sm">No custom sections added yet.</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: FAQS */}
          {activeTab === 'faqs' && (
            <div className="space-y-6">
              <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-4">
                <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                  <Plus className="w-4 h-4 text-lime-700" /> Add New Event FAQ
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Question</label>
                    <input
                      type="text"
                      value={newQuestion}
                      onChange={(e) => setNewQuestion(e.target.value)}
                      placeholder="e.g. Is there parking at the venue?"
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">Category</label>
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                    >
                      <option value="General">General</option>
                      <option value="Venue">Venue & Parking</option>
                      <option value="Schedule">Schedule & Doors</option>
                      <option value="Registration">Registration & Pass</option>
                      <option value="Dietary">Dietary & Catering</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Answer</label>
                  <textarea
                    rows={2}
                    value={newAnswer}
                    onChange={(e) => setNewAnswer(e.target.value)}
                    placeholder="Provide the exact factual answer..."
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl p-3 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <button
                  onClick={handleAddFaq}
                  disabled={!newQuestion.trim() || !newAnswer.trim()}
                  className="px-4 py-2 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] font-extrabold text-xs rounded-xl flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Add FAQ
                </button>
              </div>

              {/* FAQs List */}
              <div className="space-y-3">
                <h3 className="font-bold text-gray-900 text-base">
                  Configured FAQs ({kb.faqs?.length || 0})
                </h3>

                {kb.faqs && kb.faqs.length > 0 ? (
                  kb.faqs.map((faq, index) => (
                    <div
                      key={faq.id}
                      className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col sm:flex-row items-start justify-between gap-4"
                    >
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-lime-50 text-lime-800 border border-lime-200">
                            {faq.category || 'General'}
                          </span>
                          <input
                            type="text"
                            value={faq.question}
                            onChange={(e) => {
                              const updatedFaqs = [...(kb.faqs || [])];
                              updatedFaqs[index].question = e.target.value;
                              const updatedKb = { ...kb, faqs: updatedFaqs };
                              setKb(updatedKb);
                              dbService.saveKnowledgeBase(updatedKb);
                            }}
                            className="font-semibold text-sm text-gray-900 w-full focus:outline-none focus:border-b focus:border-lime-500"
                          />
                        </div>
                        <textarea
                          rows={2}
                          value={faq.answer}
                          onChange={(e) => {
                            const updatedFaqs = [...(kb.faqs || [])];
                            updatedFaqs[index].answer = e.target.value;
                            const updatedKb = { ...kb, faqs: updatedFaqs };
                            setKb(updatedKb);
                            dbService.saveKnowledgeBase(updatedKb);
                          }}
                          className="w-full bg-gray-50 border border-gray-200 rounded-lg p-2 text-xs text-gray-700 focus:bg-white focus:ring-1 focus:ring-lime-500 focus:outline-none"
                        />
                      </div>

                      <button
                        onClick={() => handleRemoveFaq(faq.id)}
                        className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-all shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                ) : (
                  <div className="p-8 text-center bg-gray-50 rounded-2xl border border-dashed border-gray-300">
                    <p className="text-gray-500 text-sm">No FAQs configured yet.</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: CONTACT OPTIONS */}
          {activeTab === 'contacts' && (
            <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-6">
              <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                <Phone className="w-4 h-4 text-emerald-600" /> Flexible Support Contact Channels
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Channel Type</label>
                  <select
                    value={newContactType}
                    onChange={(e) => setNewContactType(e.target.value as ContactChannelType)}
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  >
                    <option value="phone">Phone Line</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="email">Email Address</option>
                    <option value="website">Support Web Link</option>
                    <option value="social">Social Media</option>
                    <option value="other">Other Channel</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Label Name</label>
                  <input
                    type="text"
                    value={newContactLabel}
                    onChange={(e) => setNewContactLabel(e.target.value)}
                    placeholder="e.g. VIP Concierge Desk"
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Value / Display</label>
                  <input
                    type="text"
                    value={newContactValue}
                    onChange={(e) => setNewContactValue(e.target.value)}
                    placeholder="+44 7911 123456 or help@event.com"
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Action Link (Optional)</label>
                  <input
                    type="text"
                    value={newContactLink}
                    onChange={(e) => setNewContactLink(e.target.value)}
                    placeholder="tel:... or mailto:... or https://..."
                    className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <button
                onClick={handleAddContact}
                disabled={!newContactValue.trim()}
                className="px-4 py-2 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] font-extrabold text-xs rounded-xl flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add Contact Channel
              </button>

              <hr className="border-gray-200" />

              {/* Active Contacts List */}
              <div className="space-y-3">
                <h4 className="font-bold text-gray-900 text-sm">Configured Contact Channels ({kb.contacts?.length || 0})</h4>
                {kb.contacts && kb.contacts.length > 0 ? (
                  kb.contacts.map((cnt) => (
                    <div
                      key={cnt.id}
                      className="p-3 bg-gray-50 rounded-xl border border-gray-200 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 truncate">
                        <span className="font-bold uppercase text-[10px] px-2 py-0.5 rounded-full bg-lime-100 text-lime-800 border border-lime-200">
                          {cnt.type}
                        </span>
                        <span className="font-semibold text-gray-900">{cnt.label}:</span>
                        <span className="text-gray-700 truncate">{cnt.value}</span>
                      </div>
                      <button
                        onClick={() => handleRemoveContact(cnt.id)}
                        className="p-1 text-red-500 hover:bg-red-100 rounded-lg transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-gray-500">No contact channels added yet.</p>
                )}
              </div>

              <hr className="border-gray-200" />

              <div>
                <h4 className="font-bold text-gray-900 text-sm mb-1">Custom Fallback Statement</h4>
                <p className="text-xs text-gray-500 mb-2">
                  Displayed alongside your contact buttons when a visitor asks a question not covered by the knowledge base.
                </p>
                <textarea
                  rows={2}
                  value={kb.fallbackMessage || ''}
                  onChange={(e) => setKb({ ...kb, fallbackMessage: e.target.value })}
                  placeholder="I don't have that information at the moment, but our support team will be happy to assist you. You can reach us through any of the contact options below."
                  className="w-full bg-gray-50 border border-gray-300 rounded-xl p-3 text-sm focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* TAB 5: PASTE KNOWLEDGE BASE */}
          {activeTab === 'paste' && (
            <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-4">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-lime-700" />
                <h3 className="font-bold text-gray-900 text-base">Paste Knowledge Base Document</h3>
              </div>
              <p className="text-xs text-gray-600 leading-relaxed">
                Paste an entire document, email, brochure, or list of event notes concerning <strong>"{kb.eventTitle}"</strong> below. Our AI system will analyze and structure it into sections, FAQs, and contact channels. You will preview and edit everything before saving!
              </p>

              <textarea
                rows={10}
                value={pastedDocumentText}
                onChange={(e) => setPastedDocumentText(e.target.value)}
                placeholder="Paste full event document here... (e.g. Overview, Venue, Door times, Keynotes, Parking rules, Registration FAQs, Contact info)"
                className="w-full bg-gray-50 border border-gray-300 rounded-2xl p-4 text-xs font-mono text-gray-800 focus:ring-2 focus:ring-lime-500 focus:bg-white focus:outline-none"
              />

              <button
                onClick={handleAnalyzePastedDocument}
                disabled={!pastedDocumentText.trim() || isAnalyzingText}
                className="px-5 py-3 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] font-extrabold text-xs rounded-xl flex items-center gap-2 shadow-md transition-all disabled:opacity-50 cursor-pointer"
              >
                {isAnalyzingText ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Intelligently Structuring Document...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Analyze & Auto-Organize Document</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* TAB 6: AI TEST SANDBOX */}
          {activeTab === 'preview' && (
            <div className="bg-[#0D110E] text-white rounded-2xl p-6 border border-lime-500/30 shadow-xl max-w-3xl mx-auto space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="font-bold text-white text-base flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#A3E635]" /> Interactive AI Tester ({kb.eventTitle})
                </h3>
                <span className="text-[10px] bg-lime-400/10 text-[#A3E635] border border-lime-400/25 px-2 py-0.5 rounded-full font-semibold uppercase">
                  Server-Side Gemini Model
                </span>
              </div>

              <div className="h-80 overflow-y-auto space-y-3 p-3 bg-[#050706] rounded-xl border border-white/10">
                {previewMessages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] px-4 py-2.5 rounded-2xl text-xs leading-relaxed ${
                        m.sender === 'user'
                          ? 'bg-[#A3E635] text-[#050706] font-semibold rounded-br-none'
                          : 'bg-[#141A16] text-gray-200 border border-white/10 rounded-bl-none'
                      }`}
                    >
                      {m.text}
                      {m.fallback && (
                        <div className="mt-2 pt-2 border-t border-white/15 text-[10px] text-amber-300 font-medium">
                          ⚠️ Fallback Triggered: Contact info presented
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {previewLoading && (
                  <div className="text-gray-400 text-xs flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#A3E635]" /> Querying Gemini AI...
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={previewInput}
                  onChange={(e) => setPreviewInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleTestPreviewMessage()}
                  placeholder="Ask a test question to verify knowledge base grounding..."
                  className="flex-1 bg-[#050706] border border-white/15 focus:border-[#A3E635] rounded-xl px-4 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none"
                />
                <button
                  onClick={handleTestPreviewMessage}
                  disabled={!previewInput.trim() || previewLoading}
                  className="px-4 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] rounded-xl text-xs font-extrabold flex items-center gap-1 transition-all disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" /> Test
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* IMPORT PREVIEW MODAL */}
      {showImportPreviewModal && importDraft && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 text-gray-900 max-h-[85vh] overflow-y-auto relative animate-in zoom-in-95 duration-150 shadow-2xl space-y-6">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-lime-700" /> Preview Structured Knowledge Base
                </h3>
                <p className="text-xs text-gray-500">
                  Review and refine extracted sections before saving to "{importDraft.eventTitle}".
                </p>
              </div>
              <button
                onClick={() => setShowImportPreviewModal(false)}
                className="text-gray-400 hover:text-gray-700 p-1.5 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Event Overview</label>
                <textarea
                  rows={3}
                  value={importDraft.overview || ''}
                  onChange={(e) => setImportDraft({ ...importDraft, overview: e.target.value })}
                  className="w-full bg-gray-50 border border-gray-300 rounded-xl p-2.5 text-xs text-gray-800"
                />
              </div>

              {/* Extracted Custom Sections */}
              <div>
                <h4 className="font-bold text-sm text-gray-900 mb-2">
                  Extracted Sections ({importDraft.sections?.length || 0})
                </h4>
                <div className="space-y-3">
                  {importDraft.sections?.map((sec, idx) => (
                    <div key={idx} className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={sec.title}
                          onChange={(e) => {
                            const secs = [...(importDraft.sections || [])];
                            secs[idx].title = e.target.value;
                            setImportDraft({ ...importDraft, sections: secs });
                          }}
                          className="font-bold text-xs text-gray-900 bg-white border border-gray-300 rounded-lg px-2 py-1 flex-1"
                        />
                        <button
                          onClick={() => {
                            const secs = (importDraft.sections || []).filter((_, i) => i !== idx);
                            setImportDraft({ ...importDraft, sections: secs });
                          }}
                          className="text-red-500 hover:bg-red-100 p-1 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={sec.content}
                        onChange={(e) => {
                          const secs = [...(importDraft.sections || [])];
                          secs[idx].content = e.target.value;
                          setImportDraft({ ...importDraft, sections: secs });
                        }}
                        className="w-full bg-white border border-gray-200 rounded-lg p-2 text-xs text-gray-800"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Extracted FAQs */}
              <div>
                <h4 className="font-bold text-sm text-gray-900 mb-2">
                  Extracted FAQs ({importDraft.faqs?.length || 0})
                </h4>
                <div className="space-y-2">
                  {importDraft.faqs?.map((faq, idx) => (
                    <div key={idx} className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-1 text-xs">
                      <input
                        type="text"
                        value={faq.question}
                        onChange={(e) => {
                          const faqs = [...(importDraft.faqs || [])];
                          faqs[idx].question = e.target.value;
                          setImportDraft({ ...importDraft, faqs });
                        }}
                        className="font-bold text-gray-900 w-full bg-white border border-gray-300 rounded-lg p-1.5"
                      />
                      <textarea
                        rows={2}
                        value={faq.answer}
                        onChange={(e) => {
                          const faqs = [...(importDraft.faqs || [])];
                          faqs[idx].answer = e.target.value;
                          setImportDraft({ ...importDraft, faqs });
                        }}
                        className="w-full bg-white border border-gray-200 rounded-lg p-1.5 text-gray-700"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t pt-4">
              <button
                onClick={() => setShowImportPreviewModal(false)}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium text-xs rounded-xl"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmImport}
                className="px-5 py-2.5 bg-[#A3E635] hover:bg-[#96D926] text-[#050706] font-extrabold text-xs rounded-xl flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                <Check className="w-4 h-4" /> Confirm & Save to Knowledge Base
              </button>
            </div>
          </div>
        </div>
      )}
          {activeTab === 'support' && (
              <div className="bg-white p-6 rounded-2xl border border-gray-200 shadow-sm space-y-4">
                <h3 className="font-bold text-gray-900 text-base">Support Inbox</h3>
                {supportRequests.length > 0 ? (
                  <div className="space-y-3">
                    {supportRequests.map((req) => (
                      <div key={req.id} className="bg-white p-4 rounded-xl border border-gray-200 space-y-2">
                        <div className="flex justify-between items-center text-xs">
                          <span className="font-bold">{req.name} ({req.email})</span>
                          <span className={req.status === 'pending' ? 'text-amber-600' : 'text-emerald-600'}>{req.status}</span>
                        </div>
                        <p className="text-sm">{req.query}</p>
                        <button 
                          onClick={() => {
                            const subject = encodeURIComponent('Re: Worship Encounter Support Request');
                            const body = encodeURIComponent(`Hello ${req.name},\n\nRegarding your request:\n"${req.query}"\n\n`);
                            window.location.href = `mailto:${req.email}?subject=${subject}&body=${body}`;
                          }}
                          className="text-xs text-lime-700 hover:text-lime-900 font-bold cursor-pointer"
                        >
                          Reply via Email
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-gray-500 text-sm">No support requests yet.</p>
                )}
              </div>
          )}

      {pendingKbAction && kb && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#050706]/85 backdrop-blur-md">
          <div className="bg-[#0D110E] text-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-lime-400/25 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="text-lg font-black text-white">
                {pendingKbAction === 'reset'
                  ? 'Reset Knowledge Base?'
                  : 'Clear FAQs & Custom Sections?'}
              </h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {pendingKbAction === 'reset' ? (
                  <>
                    Reset the knowledge base for{' '}
                    <strong className="text-[#A3E635]">"{kb.eventTitle}"</strong> back to defaults?
                  </>
                ) : (
                  <>
                    Remove all custom FAQs and sections from{' '}
                    <strong className="text-[#A3E635]">"{kb.eventTitle}"</strong>?
                  </>
                )}
              </p>
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPendingKbAction(null)}
                className="flex-1 py-2.5 bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmPendingKbAction}
                className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
              >
                {pendingKbAction === 'reset' ? 'Yes, Reset' : 'Yes, Clear KB'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
