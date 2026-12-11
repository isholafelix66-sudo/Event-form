import React, { useState, useEffect, useMemo } from 'react';
import {
  VolunteerForm,
  VolunteerFormStatus,
  VolunteerRegistration,
  VolunteerProductSettings,
  VolunteerEmailLog,
  Question,
  QuestionType,
  UserAccount,
  ShortLink,
} from '../types';
import { dbService, formatShortUrl, normalizeShortTargetUrl } from '../services/db';
import { useToast } from '../context/ToastContext';
import {
  Plus,
  RefreshCw,
  ExternalLink,
  Copy,
  Edit3,
  Trash2,
  Download,
  Search,
  Users,
  Layers,
  Settings,
  Mail,
  MessageCircle,
  ChevronDown,
  ChevronUp,
  X,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  AlertTriangle,
  Globe,
  ShieldCheck,
  FileJson,
  Calendar,
  Crop,
  Upload,
} from 'lucide-react';
import { ImageCropperModal } from './ImageCropperModal';

interface VolunteerManagerProps {
  ownerId?: string;
  ownerEmail?: string;
  ownerName?: string;
  isUniversalAdmin?: boolean;
  users?: UserAccount[];
  onOpenPublicVolunteerLink?: (slug: string) => void;
  embeddedInAdmin?: boolean;
}

type VolunteerSubTab = 'forms' | 'registrations' | 'settings';

const QUESTION_TYPE_OPTIONS: { value: QuestionType; label: string }[] = [
  { value: 'short_answer', label: 'Short Answer' },
  { value: 'paragraph', label: 'Long Answer / Paragraph' },
  { value: 'multiple_choice', label: 'Multiple Choice' },
  { value: 'checkboxes', label: 'Checkboxes' },
  { value: 'dropdown', label: 'Dropdown' },
  { value: 'yes_no', label: 'Yes / No' },
  { value: 'date', label: 'Date' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone Number' },
  { value: 'number', label: 'Number' },
  { value: 'section_header', label: 'Section Header' },
];

const DEFAULT_FALLBACK_CATEGORIES = [
  'Hospitality & Ushering',
  'Media & Production',
  'Registration & Welcome',
  'Logistics & Operations',
];

function slugifyTitle(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || `volunteer-${Date.now().toString(36)}`
  );
}

function buildEditableStarterFields(categories: string[]): Question[] {
  const ts = Date.now();
  return [
    {
      id: `vq-name-${ts}`,
      type: 'short_answer',
      title: 'Full Name',
      placeholder: 'Enter your full name',
      required: true,
      systemRole: 'full_name',
    },
    {
      id: `vq-email-${ts + 1}`,
      type: 'email',
      title: 'Email Address',
      placeholder: 'you@example.com',
      required: true,
      systemRole: 'email',
    },
    {
      id: `vq-phone-${ts + 2}`,
      type: 'phone',
      title: 'Phone / WhatsApp Number',
      placeholder: '+1 555 000 0000',
      required: false,
      systemRole: 'phone',
    },
    {
      id: `vq-cat-${ts + 3}`,
      type: 'multiple_choice',
      title: 'Volunteer Category / Team',
      options: categories.length > 0 ? [...categories] : [...DEFAULT_FALLBACK_CATEGORIES],
      required: true,
      systemRole: 'category',
    },
  ];
}

function compressVolunteerImageDataUrl(
  srcDataUrl: string,
  maxWidth = 1200,
  maxHeight = 720,
  maxChars = 420000
): Promise<string> {
  return new Promise((resolve) => {
    if (!srcDataUrl) {
      resolve('');
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        let scale = Math.min(1, maxWidth / Math.max(1, img.width), maxHeight / Math.max(1, img.height));
        const qualities = [0.84, 0.72, 0.62, 0.5];
        for (let pass = 0; pass < 3; pass++) {
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) break;
          ctx.fillStyle = '#0A140F';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          for (const q of qualities) {
            const candidate = canvas.toDataURL('image/jpeg', q);
            if (candidate.length <= maxChars) {
              resolve(candidate);
              return;
            }
          }
          scale *= 0.78;
        }
        const fallbackCanvas = document.createElement('canvas');
        fallbackCanvas.width = Math.max(1, Math.round(img.width * scale));
        fallbackCanvas.height = Math.max(1, Math.round(img.height * scale));
        const fCtx = fallbackCanvas.getContext('2d');
        if (fCtx) {
          fCtx.fillStyle = '#0A140F';
          fCtx.fillRect(0, 0, fallbackCanvas.width, fallbackCanvas.height);
          fCtx.drawImage(img, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
          resolve(fallbackCanvas.toDataURL('image/jpeg', 0.45));
          return;
        }
      } catch {
        // fallback below
      }
      resolve(srcDataUrl);
    };
    img.onerror = () => resolve(srcDataUrl);
    img.src = srcDataUrl;
  });
}

export const VolunteerManager: React.FC<VolunteerManagerProps> = ({
  ownerId,
  ownerEmail,
  ownerName,
  isUniversalAdmin = false,
  users = [],
  onOpenPublicVolunteerLink,
  embeddedInAdmin = false,
}) => {
  const { showToast } = useToast();

  const [subTab, setSubTab] = useState<VolunteerSubTab>('forms');
  const [loading, setLoading] = useState(true);

  const [forms, setForms] = useState<VolunteerForm[]>([]);
  const [registrations, setRegistrations] = useState<VolunteerRegistration[]>([]);
  const [emailLogs, setEmailLogs] = useState<VolunteerEmailLog[]>([]);
  const [globalSettings, setGlobalSettings] = useState<VolunteerProductSettings | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<VolunteerProductSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [newDefaultCategoryInput, setNewDefaultCategoryInput] = useState('');
  const [shortLinksByTarget, setShortLinksByTarget] = useState<Record<string, ShortLink>>({});

  // Form filters
  const [formSearch, setFormSearch] = useState('');
  const [formOwnerFilter, setFormOwnerFilter] = useState('all');
  const [formStatusFilter, setFormStatusFilter] = useState<'all' | VolunteerFormStatus>('all');

  // Registration filters
  const [regSearch, setRegSearch] = useState('');
  const [regOwnerFilter, setRegOwnerFilter] = useState('all');
  const [regFormFilter, setRegFormFilter] = useState('all');
  const [regCategoryFilter, setRegCategoryFilter] = useState('all');
  const [regDateFrom, setRegDateFrom] = useState('');
  const [regDateTo, setRegDateTo] = useState('');
  const [expandedRegId, setExpandedRegId] = useState<string | null>(null);

  // Builder Modal State
  const [builderOpen, setBuilderOpen] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [editingFormId, setEditingFormId] = useState<string | null>(null);
  const [formOwnerTargetId, setFormOwnerTargetId] = useState<string>('');
  const [formTitle, setFormTitle] = useState('');
  const [formSlug, setFormSlug] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formStatus, setFormStatus] = useState<VolunteerFormStatus>('draft');
  const [formWhatsappLink, setFormWhatsappLink] = useState('');
  const [formCategories, setFormCategories] = useState<string[]>(DEFAULT_FALLBACK_CATEGORIES);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [formEmailSubject, setFormEmailSubject] = useState('');
  const [formConfirmationMsg, setFormConfirmationMsg] = useState('');
  const [formHeaderImage, setFormHeaderImage] = useState('');
  const [headerImgPreviewError, setHeaderImgPreviewError] = useState(false);
  const [cropImageSrc, setCropImageSrc] = useState<string | null>(null);
  const [formQuestions, setFormQuestions] = useState<Question[]>([]);

  // Delete Modals
  const [formToDelete, setFormToDelete] = useState<VolunteerForm | null>(null);
  const [regToDelete, setRegToDelete] = useState<VolunteerRegistration | null>(null);

  const loadAll = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const scopeOwner = isUniversalAdmin ? undefined : ownerId;
      const [loadedForms, loadedRegs, settingsBundle, loadedLogs, loadedShortLinks] = await Promise.all([
        dbService.getVolunteerForms({ ownerId: scopeOwner, isUniversalAdmin }),
        dbService.getVolunteerRegistrations({ ownerId: scopeOwner }, isUniversalAdmin),
        dbService
          .getVolunteerSettings({
            scope: isUniversalAdmin ? 'global' : 'owner',
            ownerId: scopeOwner,
            isUniversalAdmin,
          })
          .catch(() => null),
        dbService.getVolunteerEmailLogs(scopeOwner, isUniversalAdmin).catch(() => []),
        dbService.getShortLinks(scopeOwner, isUniversalAdmin).catch(() => []),
      ]);
      setForms(loadedForms);
      setRegistrations(loadedRegs);
      setEmailLogs(loadedLogs);
      const nextShortMap: Record<string, ShortLink> = {};
      (loadedShortLinks || []).forEach((sl) => {
        if (sl.active !== false) {
          nextShortMap[normalizeShortTargetUrl(sl.targetUrl)] = sl;
        }
      });
      setShortLinksByTarget(nextShortMap);
      if (loadedForms.length > 0) {
        dbService
          .ensureFormShortLinks(
            {
              volunteerForms: loadedForms,
              existingLinks: loadedShortLinks,
            },
            isUniversalAdmin
          )
          .then((syncedLinks) => {
            const refreshedMap: Record<string, ShortLink> = {};
            (syncedLinks || []).forEach((sl) => {
              if (sl.active !== false) {
                refreshedMap[normalizeShortTargetUrl(sl.targetUrl)] = sl;
              }
            });
            setShortLinksByTarget(refreshedMap);
          })
          .catch(() => {});
      }
      if (settingsBundle) {
        setGlobalSettings(settingsBundle.globalSettings);
        setSettingsDraft(settingsBundle.settings);
      }
    } catch (err: any) {
      if (!silent) {
        showToast(err?.message || 'Unable to load Volunteer Registration data.', 'error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll(false);
  }, [ownerId, isUniversalAdmin]);

  const ownerOptions = useMemo(() => {
    const map = new Map<string, { uid: string; label: string }>();
    if (isUniversalAdmin) {
      users.forEach((u) => {
        if (u?.uid) {
          map.set(u.uid, {
            uid: u.uid,
            label: u.email ? `${u.displayName ? `${u.displayName} (${u.email})` : u.email}` : u.uid,
          });
        }
      });
    }
    forms.forEach((f) => {
      if (f.ownerId && !map.has(f.ownerId)) {
        map.set(f.ownerId, {
          uid: f.ownerId,
          label: f.ownerEmail || f.ownerName || f.ownerId,
        });
      }
    });
    registrations.forEach((r) => {
      if (r.ownerId && !map.has(r.ownerId)) {
        map.set(r.ownerId, {
          uid: r.ownerId,
          label: r.ownerEmail || r.ownerName || r.ownerId,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [isUniversalAdmin, users, forms, registrations]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    forms.forEach((f) => (f.categories || []).forEach((c) => set.add(c)));
    registrations.forEach((r) => {
      if (r.category) set.add(r.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [forms, registrations]);

  const filteredForms = useMemo(() => {
    const q = formSearch.trim().toLowerCase();
    return forms.filter((f) => {
      if (isUniversalAdmin && formOwnerFilter !== 'all' && f.ownerId !== formOwnerFilter) return false;
      if (formStatusFilter !== 'all' && f.status !== formStatusFilter) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.slug.toLowerCase().includes(q) ||
        (f.description || '').toLowerCase().includes(q) ||
        (f.ownerEmail || '').toLowerCase().includes(q) ||
        (f.categories || []).some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [forms, formSearch, formOwnerFilter, formStatusFilter, isUniversalAdmin]);

  const filteredRegistrations = useMemo(() => {
    const q = regSearch.trim().toLowerCase();
    const fromTs = regDateFrom ? new Date(regDateFrom).getTime() : NaN;
    const toTs = regDateTo ? new Date(`${regDateTo}T23:59:59.999Z`).getTime() : NaN;

    return registrations.filter((r) => {
      if (isUniversalAdmin && regOwnerFilter !== 'all' && r.ownerId !== regOwnerFilter) return false;
      if (regFormFilter !== 'all' && r.formId !== regFormFilter) return false;
      if (regCategoryFilter !== 'all' && r.category.toLowerCase() !== regCategoryFilter.toLowerCase()) {
        return false;
      }
      if (Number.isFinite(fromTs) || Number.isFinite(toTs)) {
        const ts = new Date(r.createdAt || 0).getTime();
        if (Number.isFinite(fromTs) && ts < fromTs) return false;
        if (Number.isFinite(toTs) && ts > toTs) return false;
      }
      if (!q) return true;
      const hay = [
        r.fullName,
        r.email,
        r.phone,
        r.category,
        r.formTitle,
        r.ownerEmail,
        r.ownerName,
        JSON.stringify(r.answers || {}),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [
    registrations,
    regSearch,
    regOwnerFilter,
    regFormFilter,
    regCategoryFilter,
    regDateFrom,
    regDateTo,
    isUniversalAdmin,
  ]);

  const regCountByForm = useMemo(() => {
    const counts = new Map<string, number>();
    registrations.forEach((r) => {
      counts.set(r.formId, (counts.get(r.formId) || 0) + 1);
    });
    return counts;
  }, [registrations]);

  const openCreateBuilder = () => {
    const starterCats = settingsDraft?.defaultCategories?.length
      ? [...settingsDraft.defaultCategories]
      : [...DEFAULT_FALLBACK_CATEGORIES];
    setEditingFormId(null);
    setSlugManuallyEdited(false);
    setFormOwnerTargetId(isUniversalAdmin ? ownerId || 'admin-1' : ownerId || '');
    setFormTitle('');
    setFormSlug('');
    setFormDescription('');
    setFormStatus('draft');
    setFormWhatsappLink('');
    setFormCategories(starterCats);
    setNewCategoryInput('');
    setFormEmailSubject('');
    setFormConfirmationMsg('');
    setFormHeaderImage('');
    setHeaderImgPreviewError(false);
    setCropImageSrc(null);
    setFormQuestions(buildEditableStarterFields(starterCats));
    setBuilderOpen(true);
  };

  const openEditBuilder = (form: VolunteerForm) => {
    const existingCats =
      Array.isArray(form.categories) && form.categories.length > 0
        ? [...form.categories]
        : [...DEFAULT_FALLBACK_CATEGORIES];
    const existingQuestions = Array.isArray(form.questions)
      ? form.questions.map((q) => ({ ...q }))
      : [];
    const usesCustomQuestionsOnly = Boolean(
      form.customQuestionsOnly || existingQuestions.some((q) => Boolean(q.systemRole))
    );

    setEditingFormId(form.id);
    setSlugManuallyEdited(true);
    setFormOwnerTargetId(form.ownerId || ownerId || 'admin-1');
    setFormTitle(form.title || '');
    setFormSlug(form.slug || '');
    setFormDescription(form.description || '');
    setFormStatus(form.status || 'draft');
    setFormWhatsappLink(form.whatsappLink || '');
    setFormCategories(existingCats);
    setNewCategoryInput('');
    setFormEmailSubject(form.confirmationEmailSubject || '');
    setFormConfirmationMsg(form.confirmationMessage || '');
    setFormHeaderImage(form.headerImage || '');
    setHeaderImgPreviewError(false);
    setCropImageSrc(null);
    setFormQuestions(
      usesCustomQuestionsOnly
        ? existingQuestions
        : [...buildEditableStarterFields(existingCats), ...existingQuestions]
    );
    setBuilderOpen(true);
  };

  const handleAddCategory = () => {
    const clean = newCategoryInput.trim().slice(0, 80);
    if (!clean) return;
    if (formCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setNewCategoryInput('');
      return;
    }
    const nextCats = [...formCategories, clean];
    setFormCategories(nextCats);
    setFormQuestions((prev) =>
      prev.map((q) => (q.systemRole === 'category' ? { ...q, options: nextCats } : q))
    );
    setNewCategoryInput('');
  };

  const handleRemoveCategory = (cat: string) => {
    if (formCategories.length <= 1) {
      showToast('Keep at least one volunteer category.', 'error');
      return;
    }
    const nextCats = formCategories.filter((c) => c !== cat);
    setFormCategories(nextCats);
    setFormQuestions((prev) =>
      prev.map((q) => (q.systemRole === 'category' ? { ...q, options: nextCats } : q))
    );
  };

  const handleAddQuestion = (preset?: 'full_name' | 'email' | 'phone' | 'category') => {
    const id = `vq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (preset === 'full_name') {
      setFormQuestions((prev) => [
        ...prev,
        { id, type: 'short_answer', title: 'Full Name', placeholder: 'Enter your full name', required: true, systemRole: 'full_name' },
      ]);
      return;
    }
    if (preset === 'email') {
      setFormQuestions((prev) => [
        ...prev,
        { id, type: 'email', title: 'Email Address', placeholder: 'you@example.com', required: true, systemRole: 'email' },
      ]);
      return;
    }
    if (preset === 'phone') {
      setFormQuestions((prev) => [
        ...prev,
        { id, type: 'phone', title: 'Phone / WhatsApp Number', placeholder: '+1 555 000 0000', required: false, systemRole: 'phone' },
      ]);
      return;
    }
    if (preset === 'category') {
      setFormQuestions((prev) => [
        ...prev,
        {
          id,
          type: 'multiple_choice',
          title: 'Volunteer Category / Team',
          options: formCategories.length > 0 ? [...formCategories] : [...DEFAULT_FALLBACK_CATEGORIES],
          required: true,
          systemRole: 'category',
        },
      ]);
      return;
    }
    setFormQuestions((prev) => [
      ...prev,
      {
        id,
        type: 'short_answer',
        title: 'New Question',
        placeholder: '',
        required: false,
        options: ['Option 1', 'Option 2'],
      },
    ]);
  };

  const updateQuestion = (index: number, patch: Partial<Question>) => {
    setFormQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== index) return q;
        const next = { ...q, ...patch };
        if (next.systemRole === 'category' && Array.isArray(patch.options) && patch.options.length > 0) {
          setFormCategories(patch.options);
        }
        return next;
      })
    );
  };

  const moveQuestion = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= formQuestions.length) return;
    setFormQuestions((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeQuestion = (index: number) => {
    setFormQuestions((prev) => prev.filter((_, i) => i !== index));
  };

  const handleHeaderImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (PNG, JPG, WebP).', 'error');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showToast('Please choose an image smaller than 15MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async (event) => {
      const rawDataUrl = typeof event.target?.result === 'string' ? event.target.result : '';
      if (!rawDataUrl) {
        showToast('Could not read the selected image file.', 'error');
        return;
      }
      const compressed = await compressVolunteerImageDataUrl(rawDataUrl, 1200, 720, 420000);
      setFormHeaderImage(compressed);
      setHeaderImgPreviewError(false);
      setCropImageSrc(compressed);
      void dbService
        .uploadMediaDataUrl(
          compressed,
          {
            resourceType: 'volunteer_header',
            resourceId: editingFormId || undefined,
            ownerId: formOwnerTargetId || ownerId,
          },
          isUniversalAdmin
        )
        .then((persistentUrl) => {
          if (persistentUrl && persistentUrl !== compressed) {
            setFormHeaderImage((curr) => (curr === compressed ? persistentUrl : curr));
          }
        })
        .catch(() => {});
    };
    reader.onerror = () => {
      showToast('Failed to load the selected image file.', 'error');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      showToast('Volunteer form title is required.', 'error');
      return;
    }

    const cleanWhatsapp = formWhatsappLink.trim();
    if (cleanWhatsapp && !dbService.sanitizeVolunteerHttpUrl(cleanWhatsapp)) {
      showToast('WhatsApp group link must start with https:// or http://', 'error');
      return;
    }

    const requireLink = globalSettings?.requireWhatsappLinkOnPublish !== false;
    if (formStatus === 'published' && requireLink && !cleanWhatsapp) {
      showToast('Please configure the WhatsApp group invitation link before publishing.', 'error');
      return;
    }

    setSavingForm(true);
    try {
      const targetUser = isUniversalAdmin
        ? users.find((u) => u.uid === formOwnerTargetId)
        : undefined;

      const catQuestion = formQuestions.find((q) => q.systemRole === 'category');
      const finalCategories =
        catQuestion && Array.isArray(catQuestion.options) && catQuestion.options.length > 0
          ? catQuestion.options
          : formCategories;

      const saved = await dbService.saveVolunteerForm(
        {
          id: editingFormId || undefined,
          title: formTitle.trim(),
          slug: formSlug.trim() || slugifyTitle(formTitle),
          description: formDescription.trim(),
          status: formStatus,
          whatsappLink: cleanWhatsapp,
          categories: finalCategories,
          confirmationEmailSubject: formEmailSubject.trim(),
          confirmationMessage: formConfirmationMsg.trim(),
          headerImage: formHeaderImage.trim(),
          questions: formQuestions,
          customQuestionsOnly: true,
          ownerId: isUniversalAdmin ? formOwnerTargetId || 'admin-1' : ownerId,
          ownerEmail: isUniversalAdmin
            ? targetUser?.email || ownerEmail
            : ownerEmail,
          ownerName: isUniversalAdmin
            ? targetUser?.displayName || ownerName
            : ownerName,
        },
        isUniversalAdmin
      );

      setForms((prev) => {
        const exists = prev.some((f) => f.id === saved.id);
        return exists ? prev.map((f) => (f.id === saved.id ? saved : f)) : [saved, ...prev];
      });
      setBuilderOpen(false);
      showToast(
        saved.status === 'published'
          ? `Volunteer form "${saved.title}" saved and published!`
          : `Volunteer form "${saved.title}" saved.`,
        'success'
      );

      // Auto-generate persistent short links for both the volunteer form URL and its WhatsApp group invite
      const volTarget = `/#v=${saved.slug}`;
      dbService
        .getOrCreateShortLink(
          {
            targetUrl: volTarget,
            title: `Volunteer: ${saved.title || saved.slug}`,
            category: 'volunteer_form',
            resourceId: saved.id,
            ownerId: saved.ownerId || ownerId,
          },
          isUniversalAdmin
        )
        .then((sl) => setShortLinksByTarget((prev) => ({ ...prev, [volTarget]: sl })))
        .catch(() => {});

      if (saved.whatsappLink && /^https?:\/\//i.test(saved.whatsappLink.trim())) {
        const waTarget = saved.whatsappLink.trim();
        dbService
          .getOrCreateShortLink(
            {
              targetUrl: waTarget,
              title: `WhatsApp Group: ${saved.title || saved.slug}`,
              category: 'whatsapp',
              resourceId: saved.id,
              ownerId: saved.ownerId || ownerId,
            },
            isUniversalAdmin
          )
          .then((sl) => setShortLinksByTarget((prev) => ({ ...prev, [normalizeShortTargetUrl(waTarget)]: sl })))
          .catch(() => {});
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not save volunteer form.', 'error');
    } finally {
      setSavingForm(false);
    }
  };

  const handleQuickStatusChange = async (form: VolunteerForm, nextStatus: VolunteerFormStatus) => {
    try {
      const saved = await dbService.saveVolunteerForm(
        {
          ...form,
          status: nextStatus,
        },
        isUniversalAdmin
      );
      setForms((prev) => prev.map((f) => (f.id === saved.id ? saved : f)));
      showToast(`"${saved.title}" is now ${nextStatus}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Unable to update form status.', 'error');
    }
  };

  const confirmDeleteForm = async () => {
    if (!formToDelete) return;
    const target = formToDelete;
    setFormToDelete(null);
    try {
      await dbService.deleteVolunteerForm(target.id, true, isUniversalAdmin);
      setForms((prev) => prev.filter((f) => f.id !== target.id));
      setRegistrations((prev) => prev.filter((r) => r.formId !== target.id));
      showToast(`Deleted volunteer form "${target.title}".`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete volunteer form.', 'error');
    }
  };

  const confirmDeleteRegistration = async () => {
    if (!regToDelete) return;
    const target = regToDelete;
    setRegToDelete(null);
    try {
      await dbService.deleteVolunteerRegistration(target.id, isUniversalAdmin);
      setRegistrations((prev) => prev.filter((r) => r.id !== target.id));
      showToast(`Removed volunteer record for ${target.fullName}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete volunteer registration.', 'error');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    setSavingSettings(true);
    try {
      const saved = await dbService.saveVolunteerSettings(
        {
          ...settingsDraft,
          scope: isUniversalAdmin ? 'global' : 'owner',
        },
        isUniversalAdmin
      );
      setSettingsDraft(saved);
      if (isUniversalAdmin) {
        setGlobalSettings(saved);
      }
      showToast(
        isUniversalAdmin
          ? 'Platform-wide Volunteer Product settings saved.'
          : 'Workspace Volunteer Email template saved.',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Unable to save volunteer settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const copyPublicUrl = async (form: VolunteerForm) => {
    const targetUrl = `/#v=${form.slug}`;
    const existing = shortLinksByTarget[targetUrl];
    let linkToCopy = existing ? formatShortUrl(existing.code) : `${window.location.origin}/#v=${form.slug}`;
    if (!existing) {
      try {
        const sl = await dbService.getOrCreateShortLink(
          {
            targetUrl,
            title: `Volunteer: ${form.title || form.slug}`,
            category: 'volunteer_form',
            resourceId: form.id,
            ownerId: form.ownerId || ownerId,
          },
          isUniversalAdmin
        );
        setShortLinksByTarget((prev) => ({ ...prev, [targetUrl]: sl }));
        linkToCopy = formatShortUrl(sl.code);
      } catch {
        // fallback cleanly
      }
    }
    try {
      await navigator.clipboard.writeText(linkToCopy);
      showToast(
        linkToCopy.includes('/s/')
          ? `Short volunteer link copied: ${linkToCopy}`
          : 'Public volunteer form link copied!',
        'success'
      );
    } catch {
      showToast(`Link ready: ${linkToCopy}`, 'info');
    }
  };

  const copyShortWhatsappUrl = async (form: VolunteerForm) => {
    const waUrl = form.whatsappLink?.trim();
    if (!waUrl) return;
    const norm = normalizeShortTargetUrl(waUrl);
    const existing = shortLinksByTarget[norm];
    let linkToCopy = existing ? formatShortUrl(existing.code) : waUrl;
    if (!existing) {
      try {
        const sl = await dbService.getOrCreateShortLink(
          {
            targetUrl: norm,
            title: `WhatsApp Group: ${form.title || form.slug}`,
            category: 'whatsapp',
            resourceId: form.id,
            ownerId: form.ownerId || ownerId,
          },
          isUniversalAdmin
        );
        setShortLinksByTarget((prev) => ({ ...prev, [norm]: sl }));
        linkToCopy = formatShortUrl(sl.code);
      } catch {
        // fallback cleanly
      }
    }
    try {
      await navigator.clipboard.writeText(linkToCopy);
      showToast(
        linkToCopy.includes('/s/')
          ? `Short WhatsApp invite copied: ${linkToCopy}`
          : 'WhatsApp invite link copied!',
        'success'
      );
    } catch {
      showToast(`WhatsApp link ready: ${linkToCopy}`, 'info');
    }
  };

  const openPublicForm = (slug: string) => {
    if (onOpenPublicVolunteerLink) {
      onOpenPublicVolunteerLink(slug);
    } else {
      window.location.hash = `v=${slug}`;
    }
  };

  const publishedCount = forms.filter((f) => f.status === 'published').length;
  const emailsSentCount = registrations.filter((r) => r.confirmationEmailStatus === 'SENT').length;

  return (
    <div className="space-y-6 pb-10 text-[#E8E8E8]">
      {/* Header Banner */}
      {!embeddedInAdmin ? (
        <div className="bg-[#0F1B15] rounded-[28px] p-6 sm:p-8 border border-white/10 shadow-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <div className="text-[11px] font-black uppercase tracking-widest text-[#C0FD02] flex items-center gap-2">
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Independent Volunteer Product</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Volunteer Registration
            </h1>
            <p className="text-xs sm:text-sm text-[#E8E8E8]/70 max-w-2xl leading-relaxed">
              Create standalone volunteer registration forms with custom categories and per-form WhatsApp group invites. Volunteers join your WhatsApp group immediately after registering and receive an automatic confirmation email.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void loadAll(false)}
              className="px-4 py-2.5 rounded-xl bg-[#16231C] hover:bg-white/10 border border-white/15 text-xs font-bold text-[#E8E8E8] inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={openCreateBuilder}
              className="px-5 py-2.5 rounded-xl bg-[#C0FD02] hover:brightness-95 text-[#0A140F] text-xs font-black inline-flex items-center gap-2 transition cursor-pointer shadow-lg shadow-[#C0FD02]/15 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Create Volunteer Form</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-[#0D110E] rounded-2xl p-5 border border-lime-400/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-wider text-[#A3E635]">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Universal Admin · Platform-Wide Volunteer Control</span>
            </div>
            <h2 className="text-lg font-black text-white">All Volunteer Forms &amp; Registrations</h2>
            <p className="text-xs text-zinc-400">
              Unrestricted oversight across every account, volunteer database export, and global settings.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAll(false)}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={openCreateBuilder}
              className="px-4 py-2 rounded-xl bg-[#A3E635] hover:bg-[#96D926] text-[#050706] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>New Volunteer Form</span>
            </button>
          </div>
        </div>
      )}

      {/* Platform status notice if disabled */}
      {globalSettings && globalSettings.productEnabled === false && (
        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-amber-200 text-xs flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />
          <div>
            <strong>Volunteer Registration is currently paused platform-wide.</strong>{' '}
            {isUniversalAdmin
              ? 'Re-enable it under Volunteer Settings whenever ready.'
              : 'Public volunteer forms will remain unavailable until resumed by the Universal Administrator.'}
          </div>
        </div>
      )}

      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-[#0F1B15] rounded-2xl border border-white/10 p-4 sm:p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#E8E8E8]/55">
            Volunteer Forms
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white tabular-nums mt-1">
            {forms.length}
          </div>
          <div className="text-[11px] text-[#C0FD02] font-semibold mt-1">
            {publishedCount} published
          </div>
        </div>

        <div className="bg-[#0F1B15] rounded-2xl border border-white/10 p-4 sm:p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#E8E8E8]/55">
            Registered Volunteers
          </div>
          <div className="text-2xl sm:text-3xl font-black text-[#C0FD02] tabular-nums mt-1">
            {registrations.length}
          </div>
          <div className="text-[11px] text-[#E8E8E8]/60 mt-1">
            Separate volunteer store
          </div>
        </div>

        <div className="bg-[#0F1B15] rounded-2xl border border-white/10 p-4 sm:p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#E8E8E8]/55">
            Active Teams / Categories
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white tabular-nums mt-1">
            {categoryOptions.length}
          </div>
          <div className="text-[11px] text-[#E8E8E8]/60 mt-1">
            Direct WhatsApp join
          </div>
        </div>

        <div className="bg-[#0F1B15] rounded-2xl border border-white/10 p-4 sm:p-5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#E8E8E8]/55">
            Confirmation Emails
          </div>
          <div className="text-2xl sm:text-3xl font-black text-white tabular-nums mt-1">
            {emailsSentCount}
          </div>
          <div className="text-[11px] text-[#E8E8E8]/60 mt-1">
            {emailLogs.length} total log entries
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="bg-[#0F1B15] p-1.5 rounded-2xl border border-white/10 inline-flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setSubTab('forms')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
            subTab === 'forms'
              ? 'bg-[#C0FD02] text-[#0A140F]'
              : 'text-[#E8E8E8]/75 hover:bg-white/5 hover:text-white'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Volunteer Forms ({forms.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('registrations')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
            subTab === 'registrations'
              ? 'bg-[#C0FD02] text-[#0A140F]'
              : 'text-[#E8E8E8]/75 hover:bg-white/5 hover:text-white'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Registered Volunteers ({registrations.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('settings')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 transition cursor-pointer whitespace-nowrap ${
            subTab === 'settings'
              ? 'bg-[#C0FD02] text-[#0A140F]'
              : 'text-[#E8E8E8]/75 hover:bg-white/5 hover:text-white'
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          <span>{isUniversalAdmin ? 'Platform Settings & Email Logs' : 'Email Template & Logs'}</span>
        </button>
      </div>

      {/* ================================================================= */}
      {/* SUB-TAB 1: VOLUNTEER FORMS                                        */}
      {/* ================================================================= */}
      {subTab === 'forms' && (
        <div className="space-y-4">
          <div className="bg-[#0F1B15] p-4 rounded-2xl border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#E8E8E8]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={formSearch}
                onChange={(e) => setFormSearch(e.target.value)}
                placeholder={
                  isUniversalAdmin
                    ? 'Search volunteer forms by title, slug, category, or owner...'
                    : 'Search volunteer forms by title, slug, or category...'
                }
                className="w-full pl-10 pr-4 py-2 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white placeholder-white/35 focus:outline-none focus:border-[#C0FD02]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isUniversalAdmin && (
                <select
                  value={formOwnerFilter}
                  onChange={(e) => setFormOwnerFilter(e.target.value)}
                  className="px-3 py-2 bg-[#0A140F] border border-white/15 rounded-xl text-xs font-semibold text-[#E8E8E8] focus:outline-none focus:border-[#C0FD02] max-w-[220px]"
                >
                  <option value="all">All Owners ({ownerOptions.length})</option>
                  {ownerOptions.map((o) => (
                    <option key={o.uid} value={o.uid}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={formStatusFilter}
                onChange={(e) => setFormStatusFilter(e.target.value as 'all' | VolunteerFormStatus)}
                className="px-3 py-2 bg-[#0A140F] border border-white/15 rounded-xl text-xs font-semibold text-[#E8E8E8] focus:outline-none focus:border-[#C0FD02]"
              >
                <option value="all">All Statuses</option>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="bg-[#0F1B15] rounded-2xl border border-white/10 p-12 text-center">
              <div className="w-7 h-7 border-2 border-[#C0FD02]/30 border-t-[#C0FD02] rounded-full animate-spin mx-auto mb-3" />
              <p className="text-xs text-[#E8E8E8]/60">Loading volunteer registration forms...</p>
            </div>
          ) : filteredForms.length === 0 ? (
            <div className="bg-[#0F1B15] rounded-3xl border border-white/10 p-10 text-center space-y-3">
              <Users className="w-8 h-8 text-[#C0FD02] mx-auto" />
              <h3 className="text-base font-black text-white">No Volunteer Forms Found</h3>
              <p className="text-xs text-[#E8E8E8]/65 max-w-md mx-auto">
                Create a volunteer form with your team categories and WhatsApp group link. Volunteers are registered directly with zero approval delays.
              </p>
              <button
                type="button"
                onClick={openCreateBuilder}
                className="px-5 py-2.5 bg-[#C0FD02] text-[#0A140F] font-black text-xs rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create First Volunteer Form</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredForms.map((form) => {
                const count = regCountByForm.get(form.id) ?? form.registrationCount ?? 0;
                const hasWhatsapp = Boolean(dbService.sanitizeVolunteerHttpUrl(form.whatsappLink));
                return (
                  <div
                    key={form.id}
                    className="bg-[#0F1B15] rounded-3xl border border-white/10 hover:border-[#C0FD02]/35 overflow-hidden flex flex-col justify-between transition"
                  >
                    {form.headerImage && (
                      <div className="w-full h-28 bg-black/40 overflow-hidden border-b border-white/10">
                        <img
                          src={form.headerImage}
                          alt={form.title}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            const parent = (e.currentTarget as HTMLElement).parentElement;
                            if (parent) parent.style.display = 'none';
                          }}
                        />
                      </div>
                    )}
                    <div className="p-5 sm:p-6 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base font-black text-white truncate">{form.title}</h3>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider shrink-0 ${
                                form.status === 'published'
                                  ? 'bg-[#C0FD02] text-[#0A140F]'
                                  : form.status === 'closed'
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                  : 'bg-white/10 text-[#E8E8E8]/80'
                              }`}
                            >
                              {form.status}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-[#E8E8E8]/60 truncate">
                            {shortLinksByTarget[`/#v=${form.slug}`]
                              ? `/s/${shortLinksByTarget[`/#v=${form.slug}`].code}`
                              : `/v/${form.slug}`}
                            {isUniversalAdmin && (form.ownerEmail || form.ownerId)
                              ? ` · Owner: ${form.ownerEmail || form.ownerId}`
                              : ''}
                          </div>
                        </div>

                        <select
                          aria-label={`Status for ${form.title}`}
                          value={form.status}
                          onChange={(e) =>
                            void handleQuickStatusChange(form, e.target.value as VolunteerFormStatus)
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-[#0A140F] border border-white/15 text-[11px] font-bold text-[#E8E8E8] cursor-pointer focus:outline-none focus:border-[#C0FD02] shrink-0"
                        >
                          <option value="draft">Draft</option>
                          <option value="published">Published</option>
                          <option value="closed">Closed</option>
                        </select>
                      </div>

                      {form.description && (
                        <p className="text-xs text-[#E8E8E8]/70 line-clamp-2 leading-relaxed">
                          {form.description}
                        </p>
                      )}

                      <div className="text-xs text-[#E8E8E8]/75 space-y-1">
                        <div>
                          <span className="text-[#E8E8E8]/50">Categories:</span>{' '}
                          <span className="font-semibold text-white">
                            {(form.categories || []).join(', ') || 'General Volunteer'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                          <span className="tabular-nums font-bold text-[#C0FD02]">
                            {count} volunteer{count === 1 ? '' : 's'}
                          </span>
                          <span className="text-white/25">·</span>
                          <span className="tabular-nums text-[#E8E8E8]/65">
                            {(form.questions || []).length} custom question{(form.questions || []).length === 1 ? '' : 's'}
                          </span>
                          <span className="text-white/25">·</span>
                          <span className={hasWhatsapp ? 'text-[#25D366] font-bold' : 'text-amber-300 font-bold'}>
                            {hasWhatsapp ? 'WhatsApp link ready' : 'Missing WhatsApp link'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditBuilder(form)}
                          className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-[#C0FD02]" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setRegFormFilter(form.id);
                            setSubTab('registrations');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Users className="w-3.5 h-3.5 text-[#C0FD02]" />
                          <span>Volunteers ({count})</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setFormToDelete(form)}
                          className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs font-bold text-rose-300 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {hasWhatsapp && (
                          <button
                            type="button"
                            onClick={() => void copyShortWhatsappUrl(form)}
                            title="Copy Short WhatsApp Group Invite Link"
                            className="p-2 rounded-xl bg-[#25D366]/10 hover:bg-[#25D366]/20 border border-[#25D366]/30 text-[#4ADE80] cursor-pointer"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void copyPublicUrl(form)}
                          title={
                            shortLinksByTarget[`/#v=${form.slug}`]
                              ? `Copy Short Link (/s/${shortLinksByTarget[`/#v=${form.slug}`].code})`
                              : 'Generate & Copy Short Link'
                          }
                          className="p-2 rounded-xl bg-[#0A140F] hover:bg-white/10 border border-white/15 text-[#E8E8E8] cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openPublicForm(form.slug)}
                          className="px-3 py-1.5 rounded-xl bg-[#C0FD02] hover:brightness-95 text-[#0A140F] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <span>Open Form</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 2: REGISTERED VOLUNTEERS (INDEPENDENT DATABASE)           */}
      {/* ================================================================= */}
      {subTab === 'registrations' && (
        <div className="space-y-4">
          <div className="bg-[#0F1B15] p-4 rounded-2xl border border-white/10 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#E8E8E8]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={regSearch}
                  onChange={(e) => setRegSearch(e.target.value)}
                  placeholder="Search volunteers by name, email, phone, category, or answer..."
                  className="w-full pl-10 pr-4 py-2 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white placeholder-white/35 focus:outline-none focus:border-[#C0FD02]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={filteredRegistrations.length === 0}
                  onClick={() =>
                    dbService.exportVolunteerRegistrationsCsv(
                      filteredRegistrations,
                      `volunteers-${new Date().toISOString().slice(0, 10)}.csv`
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-[#C0FD02] hover:brightness-95 disabled:opacity-45 text-[#0A140F] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV ({filteredRegistrations.length})</span>
                </button>

                <button
                  type="button"
                  disabled={filteredRegistrations.length === 0}
                  onClick={() =>
                    dbService.exportVolunteerRegistrationsJson(
                      filteredRegistrations,
                      `volunteers-${new Date().toISOString().slice(0, 10)}.json`
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-[#16231C] hover:bg-white/10 disabled:opacity-45 border border-white/15 text-[#E8E8E8] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FileJson className="w-3.5 h-3.5 text-[#C0FD02]" />
                  <span>Export JSON</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
              {isUniversalAdmin && (
                <select
                  value={regOwnerFilter}
                  onChange={(e) => setRegOwnerFilter(e.target.value)}
                  className="px-3 py-2 bg-[#0A140F] border border-white/15 rounded-xl text-xs font-semibold text-[#E8E8E8] focus:outline-none focus:border-[#C0FD02] max-w-[220px]"
                >
                  <option value="all">All Owners ({ownerOptions.length})</option>
                  {ownerOptions.map((o) => (
                    <option key={o.uid} value={o.uid}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={regFormFilter}
                onChange={(e) => setRegFormFilter(e.target.value)}
                className="px-3 py-2 bg-[#0A140F] border border-white/15 rounded-xl text-xs font-semibold text-[#E8E8E8] focus:outline-none focus:border-[#C0FD02] max-w-[220px]"
              >
                <option value="all">All Volunteer Forms ({forms.length})</option>
                {forms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
              </select>

              <select
                value={regCategoryFilter}
                onChange={(e) => setRegCategoryFilter(e.target.value)}
                className="px-3 py-2 bg-[#0A140F] border border-white/15 rounded-xl text-xs font-semibold text-[#E8E8E8] focus:outline-none focus:border-[#C0FD02] max-w-[200px]"
              >
                <option value="all">All Categories ({categoryOptions.length})</option>
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1.5 text-xs">
                <Calendar className="w-3.5 h-3.5 text-[#E8E8E8]/50" />
                <input
                  type="date"
                  aria-label="Filter from date"
                  value={regDateFrom}
                  onChange={(e) => setRegDateFrom(e.target.value)}
                  className="px-2.5 py-1.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-[#E8E8E8] focus:outline-none focus:border-[#C0FD02]"
                />
                <span className="text-[#E8E8E8]/40">to</span>
                <input
                  type="date"
                  aria-label="Filter to date"
                  value={regDateTo}
                  onChange={(e) => setRegDateTo(e.target.value)}
                  className="px-2.5 py-1.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-[#E8E8E8] focus:outline-none focus:border-[#C0FD02]"
                />
              </div>

              {(regSearch || regOwnerFilter !== 'all' || regFormFilter !== 'all' || regCategoryFilter !== 'all' || regDateFrom || regDateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setRegSearch('');
                    setRegOwnerFilter('all');
                    setRegFormFilter('all');
                    setRegCategoryFilter('all');
                    setRegDateFrom('');
                    setRegDateTo('');
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-[#C0FD02] cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
            </div>
          </div>

          {filteredRegistrations.length === 0 ? (
            <div className="bg-[#0F1B15] rounded-2xl border border-white/10 p-10 text-center text-xs text-[#E8E8E8]/60">
              No volunteer registrations match your current filters.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredRegistrations.map((reg) => {
                const isExpanded = expandedRegId === reg.id;
                const parentForm = forms.find((f) => f.id === reg.formId);
                return (
                  <div
                    key={reg.id}
                    className="bg-[#0F1B15] rounded-2xl border border-white/10 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedRegId(isExpanded ? null : reg.id)}
                      className="w-full p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-white/[0.03] transition cursor-pointer"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-sm text-white">{reg.fullName}</span>
                          <span className="text-xs font-mono text-[#E8E8E8]/65">{reg.email}</span>
                          {reg.phone && (
                            <span className="text-xs font-mono text-[#E8E8E8]/55">· {reg.phone}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#E8E8E8]/65 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-bold text-[#C0FD02]">{reg.category}</span>
                          <span>·</span>
                          <span className="text-white/85">{reg.formTitle}</span>
                          {isUniversalAdmin && reg.ownerEmail && (
                            <>
                              <span>·</span>
                              <span>Owner: {reg.ownerEmail}</span>
                            </>
                          )}
                          <span>·</span>
                          <span className="tabular-nums">
                            {new Date(reg.createdAt).toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                            reg.confirmationEmailStatus === 'SENT'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : reg.confirmationEmailStatus === 'FAILED'
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              : 'bg-white/10 text-[#E8E8E8]/70'
                          }`}
                        >
                          Email: {reg.confirmationEmailStatus || 'SKIPPED'}
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-[#E8E8E8]/60" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#E8E8E8]/60" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-4 pb-4 pt-3 border-t border-white/10 bg-[#0A140F] space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-black uppercase tracking-wider text-[#C0FD02]">
                            Volunteer Submission Details
                          </span>
                          <button
                            type="button"
                            onClick={() => setRegToDelete(reg)}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete Record</span>
                          </button>
                        </div>

                        {reg.whatsappLinkShown && (
                          <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-1.5">
                            <span className="text-[#E8E8E8]/55">WhatsApp Group Shown</span>
                            <a
                              href={dbService.sanitizeVolunteerHttpUrl(reg.whatsappLinkShown)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#25D366] font-mono truncate max-w-sm hover:underline"
                            >
                              {reg.whatsappLinkShown}
                            </a>
                          </div>
                        )}

                        {reg.confirmationEmailError && (
                          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/25 text-amber-200 text-[11px]">
                            Email Notice: {reg.confirmationEmailError}
                          </div>
                        )}

                        {Object.entries(reg.answers || {}).length === 0 ? (
                          <div className="text-[#E8E8E8]/50 italic">No extra custom answers submitted.</div>
                        ) : (
                          Object.entries(reg.answers || {}).map(([qKey, ans]) => {
                            const matchedQ = parentForm?.questions?.find((q) => q.id === qKey);
                            const label = matchedQ?.title || qKey;
                            return (
                              <div
                                key={qKey}
                                className="flex flex-col sm:flex-row sm:justify-between gap-1 sm:gap-4 border-b border-white/10 pb-1.5"
                              >
                                <span className="text-[#E8E8E8]/60">{label}</span>
                                <span className="font-semibold text-white sm:text-right break-words">
                                  {Array.isArray(ans) ? ans.join(', ') : String(ans ?? '')}
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 3: SETTINGS & INDEPENDENT VOLUNTEER EMAIL LOGS            */}
      {/* ================================================================= */}
      {subTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Volunteer Settings Card */}
          <form
            onSubmit={handleSaveSettings}
            className="bg-[#0F1B15] rounded-3xl border border-white/10 p-6 space-y-5"
          >
            <div>
              <div className="text-[11px] font-black uppercase tracking-widest text-[#C0FD02]">
                {isUniversalAdmin ? 'Universal Admin · Global Controls' : 'Workspace Volunteer Email'}
              </div>
              <h3 className="text-lg font-black text-white mt-1">
                {isUniversalAdmin
                  ? 'Platform-Wide Volunteer Settings & Email Template'
                  : 'Volunteer Confirmation Email & Default Categories'}
              </h3>
              <p className="text-xs text-[#E8E8E8]/65 mt-1">
                Volunteer confirmation emails use a dedicated template separate from event attendee emails and automatically include the form&apos;s WhatsApp group invitation link.
              </p>
            </div>

            {settingsDraft && (
              <>
                {isUniversalAdmin && (
                  <div className="p-4 rounded-2xl bg-[#0A140F] border border-[#C0FD02]/25 space-y-3">
                    <div className="text-xs font-black text-[#C0FD02] flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5" />
                      <span>Platform-Wide Product Governance</span>
                    </div>

                    <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                      <span>Enable Volunteer Registration Product Platform-Wide</span>
                      <input
                        type="checkbox"
                        checked={settingsDraft.productEnabled}
                        onChange={(e) =>
                          setSettingsDraft((prev) =>
                            prev ? { ...prev, productEnabled: e.target.checked } : prev
                          )
                        }
                        className="w-4 h-4 accent-[#C0FD02]"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                      <span>Require WhatsApp Group Link Before Publishing Forms</span>
                      <input
                        type="checkbox"
                        checked={settingsDraft.requireWhatsappLinkOnPublish}
                        onChange={(e) =>
                          setSettingsDraft((prev) =>
                            prev ? { ...prev, requireWhatsappLinkOnPublish: e.target.checked } : prev
                          )
                        }
                        className="w-4 h-4 accent-[#C0FD02]"
                      />
                    </label>

                    <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
                      <span>Allow Platform SMTP Fallback When Owner SMTP Unset</span>
                      <input
                        type="checkbox"
                        checked={settingsDraft.allowPlatformEmailFallback}
                        onChange={(e) =>
                          setSettingsDraft((prev) =>
                            prev ? { ...prev, allowPlatformEmailFallback: e.target.checked } : prev
                          )
                        }
                        className="w-4 h-4 accent-[#C0FD02]"
                      />
                    </label>
                  </div>
                )}

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold text-[#E8E8E8]/75 mb-1">
                      Confirmation Email Sender Name
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.emailFromName}
                      onChange={(e) =>
                        setSettingsDraft((prev) =>
                          prev ? { ...prev, emailFromName: e.target.value } : prev
                        )
                      }
                      className="w-full px-3.5 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#E8E8E8]/75 mb-1">
                      Confirmation Email Subject Template
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.emailSubjectTemplate}
                      onChange={(e) =>
                        setSettingsDraft((prev) =>
                          prev ? { ...prev, emailSubjectTemplate: e.target.value } : prev
                        )
                      }
                      className="w-full px-3.5 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                    />
                    <span className="text-[10px] text-[#E8E8E8]/45 mt-1 block">
                      Placeholders: {'{{fullName}}'}, {'{{formTitle}}'}, {'{{category}}'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#E8E8E8]/75 mb-1">
                      Confirmation Email Intro Message
                    </label>
                    <textarea
                      rows={3}
                      value={settingsDraft.emailIntroTemplate}
                      onChange={(e) =>
                        setSettingsDraft((prev) =>
                          prev ? { ...prev, emailIntroTemplate: e.target.value } : prev
                        )
                      }
                      className="w-full px-3.5 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#E8E8E8]/75 mb-1">
                      Email Footer Text
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.emailFooterText}
                      onChange={(e) =>
                        setSettingsDraft((prev) =>
                          prev ? { ...prev, emailFooterText: e.target.value } : prev
                        )
                      }
                      className="w-full px-3.5 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#E8E8E8]/75 mb-1.5">
                      Starter Default Categories for New Forms
                    </label>
                    <div className="flex gap-2 mb-2">
                      <input
                        type="text"
                        value={newDefaultCategoryInput}
                        onChange={(e) => setNewDefaultCategoryInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const v = newDefaultCategoryInput.trim();
                            if (v && settingsDraft && !settingsDraft.defaultCategories.includes(v)) {
                              setSettingsDraft({
                                ...settingsDraft,
                                defaultCategories: [...settingsDraft.defaultCategories, v],
                              });
                              setNewDefaultCategoryInput('');
                            }
                          }
                        }}
                        placeholder="Add default category..."
                        className="flex-1 px-3 py-2 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const v = newDefaultCategoryInput.trim();
                          if (v && settingsDraft && !settingsDraft.defaultCategories.includes(v)) {
                            setSettingsDraft({
                              ...settingsDraft,
                              defaultCategories: [...settingsDraft.defaultCategories, v],
                            });
                            setNewDefaultCategoryInput('');
                          }
                        }}
                        className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(settingsDraft.defaultCategories || []).map((cat) => (
                        <span
                          key={cat}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0A140F] border border-white/15 text-xs text-[#E8E8E8]"
                        >
                          <span>{cat}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setSettingsDraft((prev) =>
                                prev && prev.defaultCategories.length > 1
                                  ? {
                                      ...prev,
                                      defaultCategories: prev.defaultCategories.filter((c) => c !== cat),
                                    }
                                  : prev
                              )
                            }
                            className="text-[#E8E8E8]/50 hover:text-rose-400 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingSettings}
                  className="w-full py-3 rounded-xl bg-[#C0FD02] hover:brightness-95 disabled:opacity-50 text-[#0A140F] text-xs font-black cursor-pointer transition"
                >
                  {savingSettings
                    ? 'Saving Volunteer Settings...'
                    : isUniversalAdmin
                    ? 'Save Platform-Wide Volunteer Settings'
                    : 'Save Workspace Volunteer Template'}
                </button>
              </>
            )}
          </form>

          {/* Automated Volunteer Email Logs */}
          <div className="bg-[#0F1B15] rounded-3xl border border-white/10 p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] font-black uppercase tracking-widest text-[#C0FD02] flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5" />
                  <span>Volunteer Email Automation</span>
                </div>
                <h3 className="text-lg font-black text-white mt-1">
                  Confirmation Email Delivery Log ({emailLogs.length})
                </h3>
              </div>
            </div>

            {emailLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#E8E8E8]/55 border border-dashed border-white/10 rounded-2xl">
                No volunteer confirmation emails logged yet. Emails trigger automatically upon form submission.
              </div>
            ) : (
              <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
                {emailLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-3.5 rounded-2xl bg-[#0A140F] border border-white/10 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-white truncate">
                        {log.recipientName} ({log.recipientEmail})
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase shrink-0 ${
                          log.status === 'SENT'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : log.status === 'FAILED'
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-white/10 text-[#E8E8E8]/70'
                        }`}
                      >
                        {log.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#E8E8E8]/65">
                      {log.formTitle} · <span className="text-[#C0FD02]">{log.category}</span>
                      {log.provider ? ` · via ${log.provider}` : ''}
                    </div>
                    {log.errorMessage && (
                      <div className="text-[11px] text-amber-300 leading-snug">{log.errorMessage}</div>
                    )}
                    <div className="text-[10px] text-[#E8E8E8]/45 tabular-nums">
                      {new Date(log.timestamp).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* VOLUNTEER FORM BUILDER MODAL                                      */}
      {/* ================================================================= */}
      {builderOpen && (
        <div className="fixed inset-0 z-50 bg-[#0A140F]/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-[#0F1B15] border border-[#C0FD02]/30 rounded-[28px] max-w-3xl w-full max-h-[92vh] overflow-y-auto p-6 sm:p-8 shadow-2xl space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <div className="text-[11px] font-black uppercase tracking-widest text-[#C0FD02]">
                  Volunteer Form Builder
                </div>
                <h2 className="text-xl font-black text-white mt-0.5">
                  {editingFormId ? 'Edit Volunteer Registration Form' : 'Create Volunteer Registration Form'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setBuilderOpen(false)}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-[#E8E8E8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#E8E8E8] mb-1.5">
                    Form Title <span className="text-[#C0FD02]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormTitle(val);
                      if (!slugManuallyEdited) {
                        setFormSlug(slugifyTitle(val));
                      }
                    }}
                    placeholder="e.g., Summit 2026 Volunteer Sign-Up"
                    className="w-full px-4 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-sm text-white focus:outline-none focus:border-[#C0FD02]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#E8E8E8] mb-1.5">
                    Public URL Slug
                  </label>
                  <div className="flex items-center bg-[#0A140F] border border-white/15 rounded-xl overflow-hidden focus-within:border-[#C0FD02]">
                    <span className="px-3 text-xs font-mono text-[#E8E8E8]/50 border-r border-white/10">
                      /v/
                    </span>
                    <input
                      type="text"
                      value={formSlug}
                      onChange={(e) => {
                        setSlugManuallyEdited(true);
                        setFormSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'));
                      }}
                      placeholder="summit-2026-volunteers"
                      className="flex-1 px-3 py-2.5 bg-transparent text-xs font-mono text-white focus:outline-none"
                    />
                  </div>
                  {formSlug.trim() && shortLinksByTarget[`/#v=${formSlug.trim()}`] && (
                    <div className="mt-1.5 text-[11px] font-mono text-[#C0FD02] truncate">
                      Auto Short Link: {formatShortUrl(shortLinksByTarget[`/#v=${formSlug.trim()}`].code)}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#E8E8E8] mb-1.5">
                    Publish Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as VolunteerFormStatus)}
                    className="w-full px-4 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs font-bold text-white focus:outline-none focus:border-[#C0FD02]"
                  >
                    <option value="draft">Draft (Not Public Yet)</option>
                    <option value="published">Published (Accepting Volunteers)</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>

                {isUniversalAdmin && users.length > 0 && !editingFormId && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-[#E8E8E8] mb-1.5">
                      Assign Owner Account
                    </label>
                    <select
                      value={formOwnerTargetId}
                      onChange={(e) => setFormOwnerTargetId(e.target.value)}
                      className="w-full px-4 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                    >
                      <option value="admin-1">Universal Admin (Platform)</option>
                      {users.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName ? `${u.displayName} (${u.email})` : u.email}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="sm:col-span-2 space-y-2">
                  <label className="block text-xs font-bold text-[#E8E8E8]">
                    Header Banner / Event Picture
                  </label>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="text"
                      inputMode="url"
                      value={formHeaderImage}
                      onChange={(e) => {
                        setFormHeaderImage(e.target.value);
                        setHeaderImgPreviewError(false);
                      }}
                      placeholder="https://example.com/event-banner.jpg or upload from device"
                      className="flex-1 px-4 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white placeholder-white/30 focus:outline-none focus:border-[#C0FD02]"
                    />
                    <label className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-bold text-[#C0FD02] cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload from Device</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleHeaderImageFileChange}
                      />
                    </label>
                  </div>
                  {formHeaderImage && (
                    <div className="relative mt-2 rounded-xl overflow-hidden border border-white/15 h-40 bg-black/40 flex items-center justify-center">
                      {!headerImgPreviewError ? (
                        <img
                          src={formHeaderImage}
                          alt="Header preview"
                          className="w-full h-full object-cover"
                          onError={() => setHeaderImgPreviewError(true)}
                        />
                      ) : (
                        <div className="text-xs text-amber-300 px-4 text-center">
                          Preview could not load from this URL. Try uploading an image file from your device instead.
                        </div>
                      )}
                      <div className="absolute top-2 right-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCropImageSrc(formHeaderImage)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#C0FD02] text-[#0A140F] text-[11px] font-black transition cursor-pointer shadow-md inline-flex items-center gap-1"
                        >
                          <Crop className="w-3 h-3" />
                          <span>Crop &amp; Adjust</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFormHeaderImage('');
                            setHeaderImgPreviewError(false);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-black/80 hover:bg-rose-600 text-white text-[11px] font-bold transition cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#E8E8E8] mb-1.5">
                    Description / Volunteer Brief
                  </label>
                  <textarea
                    rows={3}
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder="Briefly explain roles, schedule, and how volunteers contribute..."
                    className="w-full px-4 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#E8E8E8] mb-1.5">
                    WhatsApp Group Invitation Link{' '}
                    {formStatus === 'published' && <span className="text-[#25D366]">(Recommended / Required)</span>}
                  </label>
                  <input
                    type="url"
                    value={formWhatsappLink}
                    onChange={(e) => setFormWhatsappLink(e.target.value)}
                    placeholder="https://chat.whatsapp.com/YourGroupInviteCode"
                    className="w-full px-4 py-2.5 bg-[#0A140F] border border-[#25D366]/35 rounded-xl text-xs font-mono text-white placeholder-white/30 focus:outline-none focus:border-[#25D366]"
                  />
                  <span className="text-[11px] text-[#E8E8E8]/55 mt-1 block">
                    Volunteers immediately see a prominent Join WhatsApp Group button and receive this link via automated confirmation email.
                  </span>
                </div>
              </div>

              {/* Categories Editor */}
              <div className="p-4 rounded-2xl bg-[#0A140F] border border-white/10 space-y-3">
                <div className="text-xs font-black text-white">Volunteer Categories / Teams</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCategoryInput}
                    onChange={(e) => setNewCategoryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCategory();
                      }
                    }}
                    placeholder="Add volunteer category (e.g., Medical Response, Protocol)..."
                    className="flex-1 px-3.5 py-2 bg-[#0F1B15] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCategory}
                    className="px-4 py-2 rounded-xl bg-[#C0FD02] text-[#0A140F] text-xs font-black cursor-pointer whitespace-nowrap"
                  >
                    Add Category
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {formCategories.map((cat) => (
                    <span
                      key={cat}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0F1B15] border border-white/15 text-xs font-semibold text-white"
                    >
                      <span>{cat}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveCategory(cat)}
                        className="text-[#E8E8E8]/50 hover:text-rose-400 cursor-pointer"
                        title="Remove category"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              {/* Optional Per-Form Confirmation Email Customization */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#E8E8E8] mb-1.5">
                    Custom Confirmation Email Subject (Optional)
                  </label>
                  <input
                    type="text"
                    value={formEmailSubject}
                    onChange={(e) => setFormEmailSubject(e.target.value)}
                    placeholder="Overrides default template subject"
                    className="w-full px-3.5 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#E8E8E8] mb-1.5">
                    Success Screen Message (Optional)
                  </label>
                  <input
                    type="text"
                    value={formConfirmationMsg}
                    onChange={(e) => setFormConfirmationMsg(e.target.value)}
                    placeholder="Shown immediately after form submission"
                    className="w-full px-3.5 py-2.5 bg-[#0A140F] border border-white/15 rounded-xl text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                  />
                </div>
              </div>

              {/* All Editable Form Questions */}
              <div className="p-4 rounded-2xl bg-[#0A140F] border border-white/10 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div>
                    <div className="text-xs font-black text-white">Form Questions (All Editable)</div>
                    <div className="text-[11px] text-[#E8E8E8]/55">
                      Every question and field on this form can be renamed, edited, reordered, or deleted. No automatic questions are added.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAddQuestion()}
                      className="px-3.5 py-2 rounded-xl bg-[#C0FD02] hover:brightness-95 text-xs font-black text-[#0A140F] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Question</span>
                    </button>
                  </div>
                </div>

                {formQuestions.length === 0 ? (
                  <div className="text-xs text-[#E8E8E8]/50 py-4 text-center border border-dashed border-white/10 rounded-xl space-y-2">
                    <p>No questions on this form yet. Add any custom fields below.</p>
                    <div className="flex flex-wrap justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleAddQuestion('full_name')}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-white cursor-pointer"
                      >
                        + Full Name
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddQuestion('email')}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-white cursor-pointer"
                      >
                        + Email Address
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddQuestion('category')}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-white cursor-pointer"
                      >
                        + Category / Team
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {formQuestions.map((q, idx) => {
                      const needsOptions =
                        q.type === 'multiple_choice' || q.type === 'checkboxes' || q.type === 'dropdown';
                      const roleBadge =
                        q.systemRole === 'full_name'
                          ? 'Name Field'
                          : q.systemRole === 'email'
                          ? 'Confirmation Email Field'
                          : q.systemRole === 'phone'
                          ? 'Phone Field'
                          : q.systemRole === 'category'
                          ? 'Category / Team Field'
                          : null;
                      return (
                        <div
                          key={q.id}
                          className="p-3.5 rounded-xl bg-[#0F1B15] border border-white/10 space-y-2.5 text-xs"
                        >
                          {roleBadge && (
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[#C0FD02]">
                              {roleBadge}
                            </div>
                          )}
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                            <input
                              type="text"
                              value={q.title}
                              onChange={(e) => updateQuestion(idx, { title: e.target.value })}
                              placeholder="Question label / prompt"
                              className="flex-1 px-3 py-2 bg-[#0A140F] border border-white/15 rounded-lg text-xs text-white font-semibold focus:outline-none focus:border-[#C0FD02]"
                            />
                            <select
                              value={q.type}
                              onChange={(e) =>
                                updateQuestion(idx, { type: e.target.value as QuestionType })
                              }
                              className="px-3 py-2 bg-[#0A140F] border border-white/15 rounded-lg text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                            >
                              {QUESTION_TYPE_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => moveQuestion(idx, -1)}
                                disabled={idx === 0}
                                title="Move up"
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveQuestion(idx, 1)}
                                disabled={idx === formQuestions.length - 1}
                                title="Move down"
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeQuestion(idx)}
                                title="Delete field"
                                className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {q.type !== 'section_header' && !needsOptions && q.type !== 'yes_no' && (
                            <input
                              type="text"
                              value={q.placeholder || ''}
                              onChange={(e) => updateQuestion(idx, { placeholder: e.target.value })}
                              placeholder="Input placeholder (optional)"
                              className="w-full px-3 py-1.5 bg-[#0A140F] border border-white/10 rounded-lg text-[11px] text-[#E8E8E8]/85 placeholder-white/30 focus:outline-none focus:border-[#C0FD02]"
                            />
                          )}

                          {needsOptions && (
                            <div>
                              <label className="block text-[10px] font-bold text-[#E8E8E8]/55 uppercase mb-1">
                                Choices (comma-separated)
                              </label>
                              <input
                                type="text"
                                value={(q.options || []).join(', ')}
                                onChange={(e) =>
                                  updateQuestion(idx, {
                                    options: e.target.value
                                      .split(',')
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  })
                                }
                                placeholder="Option A, Option B, Option C"
                                className="w-full px-3 py-1.5 bg-[#0A140F] border border-white/15 rounded-lg text-xs text-white focus:outline-none focus:border-[#C0FD02]"
                              />
                            </div>
                          )}

                          {q.type !== 'section_header' && (
                            <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-[#E8E8E8]/75 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(q.required)}
                                onChange={(e) => updateQuestion(idx, { required: e.target.checked })}
                                className="w-3.5 h-3.5 accent-[#C0FD02]"
                              />
                              <span>Required question</span>
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setBuilderOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-[#E8E8E8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-6 py-2.5 rounded-xl bg-[#C0FD02] hover:brightness-95 disabled:opacity-50 text-[#0A140F] text-xs font-black inline-flex items-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{savingForm ? 'Saving...' : editingFormId ? 'Save Changes' : 'Save Volunteer Form'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ImageCropperModal
        isOpen={Boolean(cropImageSrc)}
        imageSrc={cropImageSrc || ''}
        title="Crop Event Header Picture"
        defaultAspect="16:9"
        maxOutputWidth={1200}
        onCancel={() => setCropImageSrc(null)}
        onError={(msg) => showToast(msg, 'error')}
        onApply={async (croppedDataUrl) => {
          const optimized = await compressVolunteerImageDataUrl(croppedDataUrl, 1200, 720, 420000);
          setFormHeaderImage(optimized);
          setHeaderImgPreviewError(false);
          setCropImageSrc(null);
          const persistentUrl = await dbService.uploadMediaDataUrl(
            optimized,
            {
              resourceType: 'volunteer_header',
              resourceId: editingFormId || undefined,
              ownerId: formOwnerTargetId || ownerId,
            },
            isUniversalAdmin
          );
          if (persistentUrl && persistentUrl !== optimized) {
            setFormHeaderImage(persistentUrl);
          }
          showToast('Header picture cropped and saved persistently!', 'success');
        }}
      />

      {/* Delete Volunteer Form Confirmation */}
      {formToDelete && (
        <div className="fixed inset-0 z-50 bg-[#0A140F]/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0F1B15] border border-rose-500/35 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-center">
            <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto" />
            <h3 className="text-lg font-black text-white">Delete Volunteer Form?</h3>
            <p className="text-xs text-[#E8E8E8]/70 leading-relaxed">
              This removes <strong className="text-white">&quot;{formToDelete.title}&quot;</strong> and its associated volunteer registration records.
            </p>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setFormToDelete(null)}
                className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteForm}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-black text-white cursor-pointer"
              >
                Yes, Delete Form
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Volunteer Record Confirmation */}
      {regToDelete && (
        <div className="fixed inset-0 z-50 bg-[#0A140F]/85 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-[#0F1B15] border border-rose-500/35 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl text-center">
            <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto" />
            <h3 className="text-lg font-black text-white">Delete Volunteer Record?</h3>
            <p className="text-xs text-[#E8E8E8]/70 leading-relaxed">
              Remove volunteer submission for <strong className="text-white">{regToDelete.fullName}</strong> ({regToDelete.email})?
            </p>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRegToDelete(null)}
                className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteRegistration}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-black text-white cursor-pointer"
              >
                Yes, Remove Record
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
